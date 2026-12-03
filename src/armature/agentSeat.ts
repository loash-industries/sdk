import { normalizeSuiAddress } from '@mysten/sui/utils'

import { TriexClientError, TriexError } from '../errors'
import { executeAndNormalize } from '../execute'
import {
  addMembersAction,
  enableProposalTypeAction,
  removeMembersAction,
  TRADING_TYPE_CONFIG,
  tradingTypeEntries,
  updateProposalConfigAction,
} from './actions'
import {
  type DaoGovernance,
  normalizeMoveType,
  PERMISSIONS,
  singleVoteExecutable,
} from './governance'
import type { OuProposalAction } from './harness'
import { selectStrategy } from './harness'
import {
  createSubOuAction,
  pauseSubOuAction,
  unpauseSubOuAction,
} from './lifecycle'
import type { OrgHandle, RunOutcome } from './OrgClient'
import { buildBatchPlanTx, extractCreatedProposalId } from './plan'
import {
  extractCreatedTradingCustody,
  setupTradingAccountAction,
} from './trading'
import type { ProposalConfigInput } from './transactions'
import { sendCoinToOuAction, type TreasuryCoinBalance } from './treasury'

/**
 * Agent seats (DESIGN-ARMATURE.md §14): a child unit an agent trades through
 * on its own, inside an envelope its parent set and can take back.
 *
 * Nothing here is a new primitive. A seat is a `CreateSubOU` child whose board
 * is `[guardian, agent]`, with the trading types single-vote (so the agent acts
 * alone, one transaction per order) and every type that could change the
 * envelope raised to a 100% quorum (so the agent can never act alone on
 * those). The parent keeps the `SubOUControl`, which is the kill switch:
 * `PauseSubOUExecution` and `ControllerBatchRemoveMembers` need no vote on the
 * seat at all.
 */

/**
 * The seat's own default slots a lone member could otherwise pass on a
 * two-member board (default quorum 50%), by display key. `configure` lifts
 * each to quorum 10000. `EnableProposalType` and `UpdateProposalConfig` are
 * not listed: the chain already holds them to 80% of the whole board
 * (`ou::assert_config_floors`), which one vote out of two never meets.
 */
export const AGENT_SEAT_LOCKED_TYPES = [
  'SetBoard',
  'AddMember',
  'RemoveMember',
  'BatchAddMembers',
  'BatchRemoveMembers',
  'CharterUpdate',
  'DisableProposalType',
  'TransferFreezeAdmin',
  'UnfreezeProposalType',
  'Composite',
] as const

/** Every slot whose being single-vote would let the agent widen its own envelope. */
const GUARDED_TYPES: readonly string[] = [
  ...AGENT_SEAT_LOCKED_TYPES,
  'EnableProposalType',
  'UpdateProposalConfig',
]

/** Rate limits the seat's trading slots carry, enforced on-chain per slot. */
export interface AgentSeatLimits {
  /**
   * Minimum time between two order PLACEMENTS of the same slot
   * (`PlaceLimitOrder<Q>`, `PlaceMarketOrder<Q>`, each `PlaceLimitOrderCoin<B,Q>`).
   * A slot's `cooldown_ms`, checked at execution. Default 0 (no limit).
   * Cancels are never rate-limited, so the agent can always flatten.
   */
  orderCooldownMs?: number
  /**
   * Minimum time between two `DepositCoinToBook<T>` executions (moving budget
   * from the seat's treasury into its trading account). Default 0.
   */
  fundingCooldownMs?: number
}

/** What `configure` enables on the seat. */
export interface AgentSeatConfigureParams extends AgentSeatLimits {
  /** The seat (a child unit `agentSeat.create` made). */
  unitId: string
  /** The agent's address — seated LAST, once the envelope is in place. */
  agent: string
  /** Quote coin of the item markets the agent may trade (default CRED). */
  quoteType?: string
  /** Base coins of coin pools (`Pool<B, quoteType>`) the agent may trade. */
  baseTypes?: string[]
}

/** One trading slot on a seat, as the chain holds it. */
export interface AgentSeatTradingSlot {
  displayKey: string
  moveType: string
  cooldownMs: number
  /** Last execution (epoch ms), null if never. */
  lastExecutedMs: number | null
}

/** A seat, read head-current from the chain (plus the indexer's member list). */
export interface AgentSeatStatus {
  unitId: string
  /** The controlling parent unit, null when the seat has been spun out. */
  parentId: string | null
  /** True while the parent holds the seat's `SubOUControl`. */
  controlled: boolean
  /** Head-current board size. An armed seat has 2: guardian and agent. */
  boardSize: number
  /** Board members per the indexer (may lag the chain). */
  members: string[]
  /** The parent's pause — the kill switch. */
  controllerPaused: boolean
  /** The seat's own pause flag. */
  executionPaused: boolean
  treasuryId: string | null
  balances: TreasuryCoinBalance[]
  /** Per the indexer; null until it has seen `SetupTradingAccount`. */
  tradingAccountId: string | null
  /** Enabled `armature_trading` slots with their cooldowns. */
  trading: AgentSeatTradingSlot[]
  envelope: {
    /**
     * True when no single member can pass any type that could change the
     * envelope (board, type registry, configs, freeze, composites). False on
     * a seat that is not armed yet, or has been reclaimed (board of 1).
     */
    holds: boolean
    /** Display keys a lone vote could pass that it should not. */
    gaps: string[]
  }
}

/** @internal — a required id or a typed error naming it. */
function need<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined || v === '') {
    throw new TriexClientError(TriexError.ValidationFailed, `Missing ${what}.`)
  }
  return v
}

const sameAddress = (a: string, b: string) =>
  normalizeSuiAddress(a) === normalizeSuiAddress(b)

/** One trading slot a seat gets, with the config it is enabled under. */
export interface AgentSeatTradingType {
  typeKey: string
  moveType: string
  config: ProposalConfigInput
}

/**
 * The trading slots a seat gets: the `armature_trading` types for item
 * markets at `quoteType` and coin pools of each base, EXCEPT the three that
 * could move value anywhere but the seat's own treasury or a trade:
 *
 * - `CreateMulticoinPool` spends the treasury on a pool-creation fee;
 * - `SweepMulticoinToOuVault` / `DepositFromOuVaultToBook` move items through
 *   an `OuReceiptVault`, whose deposit gate trusts the SENDER's roles — an
 *   agent holding a deposit role on a vault it controls could sweep the seat's
 *   items there.
 *
 * Funding and sweeping of each base coin (`DepositCoinToBook<B>`,
 * `SweepCoinToTreasury<B>`) are added beside the quote coin's. Every slot is
 * single-vote (quorum 1 bps); placements and deposits carry the cooldowns.
 * Pure.
 */
export function agentSeatTradingTypes(
  opts: AgentSeatLimits & {
    /** The DEFINING (original) `armature_trading` id — slots carry it. */
    armatureTrading: string
    quoteType: string
    baseTypes?: string[]
  },
): AgentSeatTradingType[] {
  const pkg = opts.armatureTrading
  const excluded = new Set(
    [
      'create_multicoin_pool::CreateMulticoinPool',
      'sweep_multicoin_to_ou_vault::SweepMulticoinToOuVault',
      'deposit_from_ou_vault_to_book::DepositFromOuVaultToBook',
    ].map((s) => `${pkg}::${s}`),
  )
  const entries = tradingTypeEntries(pkg, opts.quoteType, opts.baseTypes)
    .filter((e) => !excluded.has(e.typeKey))
    .map((e) => ({
      typeKey: e.typeKey,
      moveType: e.moveType,
      bits: e.permissions,
    }))
  for (const base of opts.baseTypes ?? []) {
    const deposit = `${pkg}::deposit_coin_to_book::DepositCoinToBook<${base}>`
    const sweep = `${pkg}::sweep_coin_to_treasury::SweepCoinToTreasury<${base}>`
    entries.push(
      {
        typeKey: deposit,
        moveType: deposit,
        bits: PERMISSIONS.TREASURY_WITHDRAW,
      },
      { typeKey: sweep, moveType: sweep, bits: 0 },
    )
  }
  const cooldownFor = (moveType: string): number => {
    if (
      /::(place_limit_order|place_market_order|place_limit_order_coin)::/.test(
        moveType,
      )
    ) {
      return opts.orderCooldownMs ?? 0
    }
    if (/::deposit_coin_to_book::/.test(moveType)) {
      return opts.fundingCooldownMs ?? 0
    }
    return 0
  }
  return entries.map((e) => ({
    typeKey: e.typeKey,
    moveType: e.moveType,
    config: {
      ...TRADING_TYPE_CONFIG,
      cooldownMs: cooldownFor(e.moveType),
      ...(e.bits ? { approvalThreshold: 8000, permissions: e.bits } : {}),
    },
  }))
}

/** {@link agentSeatTradingTypes} as `EnableProposalType` actions (single-vote only). */
export function agentSeatTradingActions(
  pkgs: { armature: string; armatureProposals: string },
  types: AgentSeatTradingType[],
): OuProposalAction[] {
  return types.map((t) =>
    enableProposalTypeAction(pkgs, {
      kind: 'agent_seat_enable_trading',
      enabledTypeKey: t.typeKey,
      enabledMoveType: t.moveType,
      config: t.config,
      fallbackPolicy: 'single-vote-only',
    }),
  )
}

/**
 * The display keys of guarded types a lone member could pass on a board of
 * `boardSize` — the envelope's gaps. Empty means the envelope holds.
 */
export function agentSeatEnvelopeGaps(
  gov: Pick<DaoGovernance, 'configs'>,
  boardSize: number,
): string[] {
  return GUARDED_TYPES.filter((key) => {
    const config = gov.configs.get(key)
    return !!config && singleVoteExecutable(boardSize, config)
  })
}

/**
 * `org.agentSeat` — an agent's budget and kill switch, built from the
 * existing groups. Governance writes return `RunOutcome` like every other
 * group; `create` may legitimately come back `proposed`.
 *
 * Lifecycle: `create` (parent board) → `configure` (the guardian, alone on the
 * new seat) → `fund` (parent board, repeat to top up) → the agent trades with
 * `client.org(unitId).orders.*` → `pause` / `resume` / `reclaim` (parent
 * board, no vote on the seat).
 */
export class OrgAgentSeatApi {
  constructor(private readonly h: OrgHandle) {}

  /** @internal — a CHILD unit of this tree, with its parent. */
  private seat(unitId: string) {
    const node = this.h.requireNode(unitId)
    if (!node.parentDaoId) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        `Unit ${unitId} is the root — an agent seat is a child unit its parent controls.`,
      )
    }
    return { node, parent: this.h.requireNode(node.parentDaoId) }
  }

  /**
   * Create the seat: a child unit of the acting unit (`CreateSubOU`) whose
   * only board member is `guardian` (default: the caller). The agent is NOT
   * seated yet — `configure` does that last, after the envelope is in place.
   *
   * `CreateSubOU` is not a default slot; enable it on the parent first
   * (`types.enable`, ≥80% approval). On a multi-member parent board this
   * comes back `proposed`; once the proposal executes, find the new unit's id
   * (a created `::ou::OU`) in that transaction's effects.
   *
   * @returns the outcome, plus `unitId` when it executed in this transaction.
   */
  async create(
    params: { name: string; metadataUri: string; guardian?: string },
    opts?: { unitId?: string; metadataIpfs?: string },
  ): Promise<RunOutcome & { unitId?: string }> {
    const parent = this.h.requireNode(opts?.unitId)
    const action = createSubOuAction(this.h.pkgs(), {
      name: params.name,
      board: [params.guardian ?? this.h.deps.address],
      metadataUri: params.metadataUri,
      capabilityVaultId: need(
        parent.capabilityVaultId,
        `CapabilityVault of ${parent.daoId}`,
      ),
    })
    const plan = await this.h.governance.resolve(action, opts)
    if (plan.blocked) {
      return { status: 'blocked', code: plan.code, reason: plan.reason }
    }
    const res = await executeAndNormalize(
      this.h.deps.requireExecutor(),
      plan.buildTx(),
    )
    this.h.refresh()
    if (!plan.immediate) {
      return {
        status: 'proposed',
        digest: res.digest,
        proposalId: extractCreatedProposalId(res),
      }
    }
    const unitId = res.createdObjects.find((o) =>
      o.objectType.endsWith('::ou::OU'),
    )?.objectId
    return { status: 'executed', digest: res.digest, unitId }
  }

  /**
   * Arm the seat in ONE transaction, signed by the guardian while they are its
   * only board member: enable the trading slots (with the rate limits), open
   * the seat's trading account, raise every envelope-changing type to a 100%
   * quorum, and seat the agent last.
   *
   * Never proposes: it is `executed` or `blocked` (the caller is not the
   * seat's sole member, or a step could not single-vote). It cannot be a
   * composite — enabling a type with a permission bit is a grant, which the
   * chain refuses inside a composite (`EGrantInComposite`) — so it is a batch
   * of single-vote executions that commit or abort together.
   *
   * The seat must be in this handle's tree: right after `create`, re-open the
   * handle once the indexer has the new unit.
   *
   * Idempotent over what is already in place: slots already enabled keep
   * their config (cooldowns included — change those with `types.updateConfig`,
   * which needs both members once the agent sits), locked types are skipped,
   * and an existing trading account is reused. That makes it the way to
   * re-arm a seat with a new agent after `reclaim`.
   */
  async configure(
    params: AgentSeatConfigureParams,
    opts?: { metadataIpfs?: string },
  ): Promise<
    RunOutcome & { tradingAccountId?: string; tradingCustodyId?: string }
  > {
    const { node } = this.seat(params.unitId)
    if (sameAddress(params.agent, this.h.deps.address)) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'The agent must not be the guardian: the envelope holds only while two different members sit on the seat.',
      )
    }
    const ctx = this.h.contextFor(node.daoId)
    const gov = await this.h.gov(node.daoId)
    const boardSize = gov.state?.memberCount ?? node.members.length
    if (boardSize !== 1) {
      return {
        status: 'blocked',
        code: 'not-permitted',
        reason: `Seat ${node.daoId} has ${boardSize} board members; configure runs only while the guardian is its sole member (before the agent is seated).`,
      }
    }
    const ids = this.h.deps.ids
    const enabled = new Set((gov.slots ?? []).map((s) => s.typeName))
    const pending = agentSeatTradingActions(
      this.h.pkgs(),
      agentSeatTradingTypes({
        armatureTrading: ids.armatureTradingOriginal ?? ids.armatureTrading,
        quoteType: params.quoteType ?? ids.credCoinType,
        baseTypes: params.baseTypes,
        orderCooldownMs: params.orderCooldownMs,
        fundingCooldownMs: params.fundingCooldownMs,
      }).filter((t) => !enabled.has(normalizeMoveType(t.moveType))),
    )
    const locks = AGENT_SEAT_LOCKED_TYPES.filter((k) => {
      const c = gov.configs.get(k)
      return !!c && c.quorum < 10_000
    }).map((k) => ({
      ...updateProposalConfigAction(this.h.pkgs(), k, { quorum: 10_000 }),
      fallbackPolicy: 'single-vote-only' as const,
    }))
    const seatAgent: OuProposalAction = {
      ...addMembersAction(this.h.pkgs(), [params.agent]),
      control: undefined,
      fallbackPolicy: 'single-vote-only',
    }

    // Every step but the account setup is resolvable now; each must be the
    // guardian's own single vote, or the bundle is refused before signing.
    for (const action of [...pending, ...locks, seatAgent]) {
      const decision = selectStrategy(
        action,
        ctx,
        await this.h.capsFor(action, ctx),
        this.h.deps.address,
      )
      if (decision.blocked) {
        return {
          status: 'blocked',
          code: decision.code,
          reason: `${action.kind}: ${decision.reason}`,
        }
      }
      if (decision.strategy !== 'own-execute') {
        return {
          status: 'blocked',
          code: 'needs-slow-tier',
          reason: `${action.kind} resolves to ${decision.strategy}; configure needs the guardian's own single vote on the seat.`,
        }
      }
    }

    // `SetupTradingAccount` is enabled EARLIER in this same transaction, so the
    // resolver (which reads the chain as it is now) cannot see its slot; it
    // rides the same own-execute strategy on the same one-member board.
    const setup = node.tradingAccountId
      ? []
      : [
          setupTradingAccountAction({
            armatureTrading: ids.armatureTrading,
            armatureTradingOriginal: ids.armatureTradingOriginal,
          }),
        ]
    const tx = buildBatchPlanTx(
      'own-execute',
      [...pending, ...setup, ...locks, seatAgent],
      ctx,
      ids.armature,
      { readonly: false, metadataIpfs: opts?.metadataIpfs },
    )
    const res = await executeAndNormalize(this.h.deps.requireExecutor(), tx)
    this.h.refresh()
    const made = extractCreatedTradingCustody(res.createdObjects)
    return { status: 'executed', digest: res.digest, ...(made ?? {}) }
  }

  /**
   * Top the seat's treasury up from its parent's (`SendCoinToOU<T>` on the
   * parent, default CRED). This is the ONLY funding path: there is no
   * on-chain schedule, so "funded on a schedule" means calling this on one —
   * by hand, or from a keeper that holds a parent seat. Requires
   * `types.enableSendCoinToOrg(coinType)` on the parent.
   */
  fund(
    params: { unitId: string; amount: bigint; coinType?: string },
    opts?: { metadataIpfs?: string },
  ): Promise<RunOutcome> {
    const { node, parent } = this.seat(params.unitId)
    return this.h.governance.run(
      sendCoinToOuAction(this.h.pkgs(), {
        coinType: params.coinType ?? this.h.deps.ids.credCoinType,
        recipientTreasuryId: need(
          node.treasuryId,
          `TreasuryVault of ${node.daoId}`,
        ),
        amount: params.amount,
        treasuryVaultId: need(
          parent.treasuryId,
          `TreasuryVault of ${parent.daoId}`,
        ),
      }),
      { metadataIpfs: opts?.metadataIpfs, unitId: parent.daoId },
    )
  }

  /**
   * Kill switch: the parent pauses the seat (`PauseSubOUExecution`). Every
   * seat execution stops — the agent cannot place, cancel, deposit or sweep —
   * but orders ALREADY resting on a book stay there and can still fill.
   */
  pause(
    params: { unitId: string },
    opts?: { metadataIpfs?: string },
  ): Promise<RunOutcome> {
    this.seat(params.unitId)
    return this.h.governance.run(pauseSubOuAction(this.h.pkgs()), {
      metadataIpfs: opts?.metadataIpfs,
      unitId: params.unitId,
    })
  }

  /** Lift the parent's pause (`UnpauseSubOUExecution`). */
  resume(
    params: { unitId: string },
    opts?: { metadataIpfs?: string },
  ): Promise<RunOutcome> {
    this.seat(params.unitId)
    return this.h.governance.run(unpauseSubOuAction(this.h.pkgs()), {
      metadataIpfs: opts?.metadataIpfs,
      unitId: params.unitId,
    })
  }

  /**
   * Take the seat back: the parent removes the agent from the seat's board
   * (`ControllerBatchRemoveMembers`), always through the parent's control —
   * never by a vote on the seat, where the agent could withhold its own.
   * The guardian is then the sole member and can wind the seat down with the
   * ordinary groups (cancel and sweep through `client.org(unitId).orders`,
   * then send the treasury home). Pass `pause: true` to pause in the same
   * transaction; a paused seat must be resumed before the guardian can act.
   */
  async reclaim(
    params: { unitId: string; agent: string; pause?: boolean },
    opts?: { metadataIpfs?: string },
  ): Promise<RunOutcome> {
    this.seat(params.unitId)
    const remove: OuProposalAction = {
      ...removeMembersAction(this.h.pkgs(), [params.agent]),
      own: undefined,
    }
    const runOpts = { metadataIpfs: opts?.metadataIpfs, unitId: params.unitId }
    return params.pause
      ? this.h.governance.runBatch(
          [remove, pauseSubOuAction(this.h.pkgs())],
          runOpts,
        )
      : this.h.governance.run(remove, runOpts)
  }

  /**
   * The seat's state, head-current: who sits on it, whether it is paused, its
   * budget, its trading slots and their cooldowns, and whether the envelope
   * holds (no lone member can pass a type that changes it).
   */
  async status(unitId: string): Promise<AgentSeatStatus> {
    const node = this.h.requireNode(unitId)
    const gov = await this.h.gov(node.daoId)
    const state = gov.state
    const boardSize = state?.memberCount ?? node.members.length
    const treasuryId = state?.treasuryId ?? node.treasuryId
    const ids = this.h.deps.ids
    const tradingPkgs = [ids.armatureTrading, ids.armatureTradingOriginal]
      .filter((p): p is string => !!p)
      .map((p) => normalizeMoveType(`${p}::m::T`).split('::')[0])
    const trading = (gov.slots ?? [])
      .filter((s) => tradingPkgs.some((p) => s.typeName.startsWith(`${p}::`)))
      .map((s) => ({
        displayKey: s.displayKey,
        moveType: s.typeName,
        cooldownMs: s.config.cooldownMs,
        lastExecutedMs: s.lastExecutedMs,
      }))
    const gaps = agentSeatEnvelopeGaps(gov, boardSize)
    return {
      unitId: node.daoId,
      parentId: state?.controllerCapId ? node.parentDaoId : null,
      controlled: !!state?.controllerCapId,
      boardSize,
      members: node.members,
      controllerPaused: state?.controllerPaused ?? false,
      executionPaused: state?.executionPaused ?? false,
      treasuryId,
      balances: treasuryId ? await this.h.treasury.balances(treasuryId) : [],
      tradingAccountId: node.tradingAccountId,
      trading,
      envelope: { holds: boardSize >= 2 && gaps.length === 0, gaps },
    }
  }
}
