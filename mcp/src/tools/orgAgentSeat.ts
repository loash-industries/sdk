import { z } from 'zod'
import { ok } from '../result.js'
import { big, objectId, suiAddress, u64 } from '../schemas.js'
import {
  ACTING_SYNTHETIC,
  PREPARE_SUFFIX,
  actingShape,
  openOrg as org,
  plain,
  preparedGovernance,
  runOptionsShape,
} from './orgCommon.js'
import type { ToolDef } from './types.js'

/**
 * Agent seats (`org.agentSeat`): an agent's budget and kill switch, built
 * from a controlled child unit. Reads are `org_agent_seat_*`, writes
 * `prepare_org_agent_seat_*`.
 *
 * The lifecycle is create → configure → fund (repeat to top up) → the agent
 * trades through the seat with the ordinary `prepare_org_*` trading tools
 * (`seat` = the seat's unit id) → pause / resume / reclaim. Every write is a
 * governance write with the three-outcome `intent.outcome` contract.
 */

const seatId = objectId.describe(
  'The agent seat — a child unit prepare_org_agent_seat_create made.',
)
const metadataIpfs = runOptionsShape.metadataIpfs

const ENVELOPE =
  'What the chain enforces: the agent can place, cancel, fund and sweep through the seat alone (one transaction per order, no vote by anyone else), but cannot change the seat’s board, types, configs, freeze or composites without the guardian’s vote; the parent can pause the seat or remove the agent without any vote on the seat. What it does NOT enforce: a budget schedule (top-ups are manual or a keeper’s), per-order size, or where trades go — the agent can trade the whole budget away, including against a counterparty it controls. The budget is the bound.'

export const orgAgentSeatReadTools: ToolDef[] = [
  {
    name: 'org_agent_seat_status',
    title: 'An agent seat’s state',
    description:
      'Head-current state of an agent seat: board size and members, whether the parent has paused it, its treasury balances, its trading account, its trading slots with their cooldowns (the on-chain rate limits), and whether the envelope holds — envelope.holds is false while the seat is unarmed or after a reclaim, and envelope.gaps names any type a lone member could pass.',
    kind: 'read',
    sdkPath: 'org.agentSeat.status',
    inputShape: {
      orgId: objectId.describe(
        'Organization object id — the root or any unit in its tree.',
      ),
      address: suiAddress.describe(
        'The acting address; per-request because this server is keyless.',
      ),
      seat: objectId
        .optional()
        .describe('Unit to open the handle through; not needed for the read.'),
      unitId: seatId,
    },
    syntheticParams: {
      orgId: 'Names the organization whose handle is opened.',
      address:
        'The acting address; per-request because this server is keyless.',
      seat: 'Which unit the handle is opened through.',
    },
    handler: async (ctx, args) => {
      const handle = await ctx
        .writeClient(args.address)
        .org(args.orgId, { seat: args.seat })
      return ok(plain(await handle.agentSeat.status(args.unitId)))
    },
  },
]

export const orgAgentSeatPrepareTools: ToolDef[] = [
  {
    name: 'prepare_org_agent_seat_create',
    title: 'Prepare: create an agent seat',
    description:
      'Step 1 of 2. Create the seat: a child unit of the acting unit (CreateSubOU) whose only board member is guardian (default: sender). The agent is seated later, by prepare_org_agent_seat_configure, once the envelope is in place. CreateSubOU must be enabled on the parent. On a multi-member parent board this is "proposed"; the new unit id is a created ::ou::OU in the effects of whichever transaction executes it.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'org.agentSeat.create',
    inputShape: {
      ...actingShape,
      name: z.string().min(1),
      metadataUri: z
        .string()
        .min(1)
        .describe('Already-uploaded charter metadata.'),
      guardian: suiAddress
        .optional()
        .describe(
          'The human-side seat member whose vote the envelope needs. Default: sender. Must not be the agent.',
        ),
      unitId: objectId
        .optional()
        .describe('Parent unit to create the seat under (default: the seat).'),
      metadataIpfs,
    },
    syntheticParams: ACTING_SYNTHETIC,
    handler: (ctx, args) =>
      preparedGovernance(
        ctx,
        args.sender,
        'org_agent_seat_create',
        { name: args.name, guardian: args.guardian ?? args.sender },
        async () =>
          (await org(ctx, args)).agentSeat.create(
            {
              name: args.name,
              metadataUri: args.metadataUri,
              guardian: args.guardian,
            },
            { unitId: args.unitId, metadataIpfs: args.metadataIpfs },
          ),
      ),
  },
  {
    name: 'prepare_org_agent_seat_configure',
    title: 'Prepare: arm an agent seat',
    description:
      'Step 2 of 2, signed by the GUARDIAN while they are the seat’s only member. One transaction: enable the trading slots (item markets at quoteType, coin pools of each baseTypes coin; never pool creation or item-vault moves), open the seat’s trading account, lift every envelope-changing type to a 100% quorum, and seat the agent last. Executes or is refused — never proposes. orderCooldownMs / fundingCooldownMs are on-chain per-slot rate limits on placing orders and on moving budget into the trading account. ' +
      ENVELOPE +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'org.agentSeat.configure',
    inputShape: {
      ...actingShape,
      unitId: seatId,
      agent: suiAddress.describe('The agent’s address.'),
      orderCooldownMs: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Minimum ms between two placements of one order slot.'),
      fundingCooldownMs: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Minimum ms between two treasury → trading-account moves.'),
      quoteType: z.string().optional().describe('Default CRED.'),
      baseTypes: z
        .array(z.string().min(1))
        .optional()
        .describe('Coin-pool base coins the agent may trade.'),
      metadataIpfs,
    },
    syntheticParams: ACTING_SYNTHETIC,
    handler: (ctx, args) =>
      preparedGovernance(
        ctx,
        args.sender,
        'org_agent_seat_configure',
        { unitId: args.unitId, agent: args.agent },
        async () =>
          (await org(ctx, args)).agentSeat.configure(
            {
              unitId: args.unitId,
              agent: args.agent,
              orderCooldownMs: args.orderCooldownMs,
              fundingCooldownMs: args.fundingCooldownMs,
              quoteType: args.quoteType,
              baseTypes: args.baseTypes,
            },
            { metadataIpfs: args.metadataIpfs },
          ),
      ),
  },
  {
    name: 'prepare_org_agent_seat_fund',
    title: 'Prepare: top up an agent seat',
    description:
      'Move budget from the seat’s PARENT treasury into the seat’s treasury (SendCoinToOU<T> on the parent; enable it with prepare_org_enable_send_coin_to_org). There is no on-chain schedule: "funded on a schedule" means calling this on one, by hand or from a keeper holding a parent seat.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'org.agentSeat.fund',
    inputShape: {
      ...actingShape,
      unitId: seatId,
      amount: u64.describe('Raw base units, as a decimal string.'),
      coinType: z.string().optional().describe('Default CRED.'),
      metadataIpfs,
    },
    syntheticParams: ACTING_SYNTHETIC,
    handler: (ctx, args) =>
      preparedGovernance(
        ctx,
        args.sender,
        'org_agent_seat_fund',
        { unitId: args.unitId, amount: args.amount },
        async () =>
          (await org(ctx, args)).agentSeat.fund(
            {
              unitId: args.unitId,
              amount: big(args.amount),
              coinType: args.coinType,
            },
            { metadataIpfs: args.metadataIpfs },
          ),
      ),
  },
  {
    name: 'prepare_org_agent_seat_pause',
    title: 'Prepare: pause an agent seat',
    description:
      'Kill switch: the parent pauses the seat through its SubOUControl. Every seat execution stops, but orders already resting on a book stay and can still fill.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'org.agentSeat.pause',
    inputShape: { ...actingShape, unitId: seatId, metadataIpfs },
    syntheticParams: ACTING_SYNTHETIC,
    handler: (ctx, args) =>
      preparedGovernance(
        ctx,
        args.sender,
        'org_agent_seat_pause',
        { unitId: args.unitId },
        async () =>
          (await org(ctx, args)).agentSeat.pause(
            { unitId: args.unitId },
            { metadataIpfs: args.metadataIpfs },
          ),
      ),
  },
  {
    name: 'prepare_org_agent_seat_resume',
    title: 'Prepare: resume an agent seat',
    description:
      'Lift the parent’s pause on a seat (UnpauseSubOUExecution).' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'org.agentSeat.resume',
    inputShape: { ...actingShape, unitId: seatId, metadataIpfs },
    syntheticParams: ACTING_SYNTHETIC,
    handler: (ctx, args) =>
      preparedGovernance(
        ctx,
        args.sender,
        'org_agent_seat_resume',
        { unitId: args.unitId },
        async () =>
          (await org(ctx, args)).agentSeat.resume(
            { unitId: args.unitId },
            { metadataIpfs: args.metadataIpfs },
          ),
      ),
  },
  {
    name: 'prepare_org_agent_seat_reclaim',
    title: 'Prepare: take an agent seat back',
    description:
      'Remove the agent from the seat’s board through the PARENT’s control (ControllerBatchRemoveMembers) — never a vote on the seat, where the agent could withhold its own. The guardian is then the sole member and winds the seat down with the ordinary tools (cancel and sweep with seat = the seat, then send the treasury home). pause: true also pauses in the same transaction; resume before winding down.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'org.agentSeat.reclaim',
    inputShape: {
      ...actingShape,
      unitId: seatId,
      agent: suiAddress.describe('The agent to remove.'),
      pause: z.boolean().optional(),
      metadataIpfs,
    },
    syntheticParams: ACTING_SYNTHETIC,
    handler: (ctx, args) =>
      preparedGovernance(
        ctx,
        args.sender,
        'org_agent_seat_reclaim',
        { unitId: args.unitId, agent: args.agent, pause: !!args.pause },
        async () =>
          (await org(ctx, args)).agentSeat.reclaim(
            { unitId: args.unitId, agent: args.agent, pause: args.pause },
            { metadataIpfs: args.metadataIpfs },
          ),
      ),
  },
]
