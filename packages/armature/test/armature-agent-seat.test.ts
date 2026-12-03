/**
 * `org.agentSeat` — an agent's budget and kill switch, composed from the
 * existing groups. Built against a mocked OU chain: no fullnode, no signing.
 *
 * What these pin down is the ENVELOPE, because that is what the chain
 * enforces and what a refactor could quietly weaken: the agent is seated last,
 * every envelope-changing type is lifted to a 100% quorum first, no item- or
 * pool-creating trading type is enabled, and the parent's kill switch never
 * depends on a vote the agent takes part in.
 */
import { jest } from '@jest/globals'
import type { Transaction } from '@mysten/sui/transactions'

import { subOuControlType } from '../src/armature/actions'
import {
  AGENT_SEAT_LOCKED_TYPES,
  agentSeatEnvelopeGaps,
  agentSeatTradingTypes,
} from '../src/armature/agentSeat'
import { PERMISSIONS, type ProposalConfig } from '../src/armature/governance'
import { OrgHandle } from '../src/armature/OrgClient'
import type { Org } from '../src/armature/types'
import { resolvePackageIds } from '../src/config'
import { TriexClientError } from '../src/errors'
import { baseConfig, mockOuChain, type SlotSpec } from './helpers/ouChain'

const hex = (pair: string) => `0x${pair.repeat(32)}`
const ROOT = hex('c1')
const SEAT = hex('c3')
const ALICE = hex('11')
const AGENT = hex('aa')
const ROOT_TREASURY = hex('e8')
const SEAT_TREASURY = hex('d8')

const ids = resolvePackageIds('testnet')
const A = ids.armature
const P = ids.armatureProposals
const CRED = ids.credCoinType

/** tribe_setup's controller config: single-vote, VAULT_BORROW, SubOUControl scope. */
const controller = (moveType: string): SlotSpec => ({
  moveType,
  config: {
    approvalThreshold: 8000,
    permissions: PERMISSIONS.VAULT_BORROW,
    borrowScope: [subOuControlType(A)],
  },
})

const ROOT_SLOTS: SlotSpec[] = [
  { moveType: `${A}::create_subou::CreateSubOU`, displayKey: 'CreateSubOU' },
  {
    moveType: `${P}::send_coin_to_ou::SendCoinToOU<${CRED}>`,
    config: {
      approvalThreshold: 8000,
      permissions: PERMISSIONS.TREASURY_WITHDRAW,
    },
  },
  controller(
    `${P}::controller_batch_remove_members::ControllerBatchRemoveMembers`,
  ),
  controller(`${P}::pause_execution::PauseSubOUExecution`),
  controller(`${P}::pause_execution::UnpauseSubOUExecution`),
]

/** A fresh sub-unit's default slots (`ou::default_type_inits(true)`). */
function seatSlots(lockedQuorum?: number): SlotSpec[] {
  const plain = (key: string, moveType: string): SlotSpec => ({
    moveType: `${A}::${moveType}`,
    displayKey: key,
    config: lockedQuorum ? { quorum: lockedQuorum } : { quorum: 5000 },
  })
  const wholeBoard = (key: string, moveType: string): SlotSpec => ({
    moveType: `${A}::${moveType}`,
    displayKey: key,
    config: { quorum: 8000, approvalThreshold: 10000 },
  })
  return [
    plain('SetBoard', 'set_board::SetBoard'),
    plain('AddMember', 'add_member::AddMember'),
    plain('RemoveMember', 'remove_member::RemoveMember'),
    plain('BatchAddMembers', 'batch_add_members::BatchAddMembers'),
    plain('BatchRemoveMembers', 'batch_remove_members::BatchRemoveMembers'),
    plain('CharterUpdate', 'update_metadata::UpdateMetadata'),
    wholeBoard(
      'EnableProposalType',
      'enable_proposal_type::EnableProposalType',
    ),
    plain('DisableProposalType', 'disable_proposal_type::DisableProposalType'),
    wholeBoard(
      'UpdateProposalConfig',
      'update_proposal_config::UpdateProposalConfig',
    ),
    plain('TransferFreezeAdmin', 'transfer_freeze_admin::TransferFreezeAdmin'),
    plain(
      'UnfreezeProposalType',
      'unfreeze_proposal_type::UnfreezeProposalType',
    ),
    plain('Composite', 'composite_payload::CompositePayload'),
  ]
}

function unit(orgId: string, over: Partial<Org> = {}): Org {
  return {
    orgId,
    charterId: null,
    treasuryId: null,
    capabilityVaultId: null,
    emergencyFreezeId: null,
    name: orgId,
    metadataUri: null,
    metadata: {},
    members: [],
    ous: [],
    tradingAccountId: null,
    subdaoControlCapId: null,
    ...over,
  }
}

function tree(seatMembers: string[]): Org {
  return unit(ROOT, {
    emergencyFreezeId: hex('e1'),
    capabilityVaultId: hex('e2'),
    charterId: hex('e3'),
    treasuryId: ROOT_TREASURY,
    members: [ALICE],
    ous: [
      unit(SEAT, {
        emergencyFreezeId: hex('d4'),
        capabilityVaultId: hex('d5'),
        charterId: hex('d6'),
        treasuryId: SEAT_TREASURY,
        members: seatMembers,
        subdaoControlCapId: hex('d7'),
      }),
    ],
  })
}

interface HarnessOpts {
  address?: string
  /** Seat board (default: the guardian alone, as `create` leaves it). */
  seatMembers?: string[]
  seatSlots?: SlotSpec[]
  created?: Array<{ objectId: string; objectType: string }>
}

function harness(opts: HarnessOpts = {}) {
  const seatMembers = opts.seatMembers ?? [ALICE]
  const txs: Transaction[] = []
  const chain = mockOuChain(
    {
      [ROOT]: {
        members: [ALICE],
        slots: ROOT_SLOTS,
        emergencyFreezeId: hex('e1'),
        treasuryId: ROOT_TREASURY,
      },
      [SEAT]: {
        members: seatMembers,
        controllerCapId: hex('d7'),
        slots: opts.seatSlots ?? seatSlots(),
        emergencyFreezeId: hex('d4'),
        treasuryId: SEAT_TREASURY,
      },
    },
    {
      [SEAT_TREASURY]: { json: { coin_types: { contents: [] } } },
    },
  )
  const executor = jest.fn(async (tx: unknown) => {
    txs.push(tx as Transaction)
    return {
      digest: 'DIGEST',
      objectChanges: (opts.created ?? []).map((c) => ({
        type: 'created',
        ...c,
      })),
    }
  })
  const handle = new OrgHandle(
    {
      suiClient: { core: chain.core } as never,
      indexer: { orgs: { proposals: async () => [] } } as never,
      ids,
      requireExecutor: () => executor,
      address: opts.address ?? ALICE,
    },
    tree(seatMembers),
  )
  return { handle, executor, txs }
}

function commandNames(tx: Transaction): string[] {
  return tx
    .getData()
    .commands.map((c: any) =>
      c.$kind === 'MoveCall'
        ? `${c.MoveCall.module}::${c.MoveCall.function}`
        : c.$kind,
    )
}

/** Type arguments of every `execute_enable_proposal_type<T>` call. */
function enabledTypes(tx: Transaction): string[] {
  return tx
    .getData()
    .commands.filter(
      (c: any) =>
        c.$kind === 'MoveCall' &&
        c.MoveCall.function === 'execute_enable_proposal_type',
    )
    .map((c: any) => c.MoveCall.typeArguments[0])
}

describe('agentSeatTradingTypes', () => {
  const types = agentSeatTradingTypes({
    armatureTrading: ids.armatureTradingOriginal,
    quoteType: CRED,
    baseTypes: ['0x2::sui::SUI'],
    orderCooldownMs: 5_000,
    fundingCooldownMs: 60_000,
  })
  const byStruct = (s: string) => types.filter((t) => t.moveType.includes(s))

  it('leaves out every type that moves value except into the seat or a trade', () => {
    for (const banned of [
      'CreateMulticoinPool',
      'SweepMulticoinToOuVault',
      'DepositFromOuVaultToBook',
    ]) {
      expect(byStruct(banned)).toEqual([])
    }
  })

  it('rate-limits placements and deposits, never cancels or sweeps', () => {
    for (const t of [
      ...byStruct('::PlaceLimitOrder<'),
      ...byStruct('::PlaceMarketOrder<'),
      ...byStruct('::PlaceLimitOrderCoin<'),
    ]) {
      expect(t.config.cooldownMs).toBe(5_000)
    }
    for (const t of byStruct('::DepositCoinToBook<')) {
      expect(t.config.cooldownMs).toBe(60_000)
    }
    for (const t of [
      ...byStruct('::CancelOrder<'),
      ...byStruct('::CancelOrderCoin<'),
      ...byStruct('::SweepCoinToTreasury<'),
    ]) {
      expect(t.config.cooldownMs).toBe(0)
    }
  })

  it('funds and sweeps each base coin, with the treasury bit only on deposits', () => {
    expect(byStruct('DepositCoinToBook<0x2::sui::SUI>')).toHaveLength(1)
    expect(byStruct('SweepCoinToTreasury<0x2::sui::SUI>')).toHaveLength(1)
    for (const t of types) {
      const deposits = t.moveType.includes('::DepositCoinToBook<')
      expect(t.config.permissions ?? 0).toBe(
        deposits ? PERMISSIONS.TREASURY_WITHDRAW : 0,
      )
      // Single-vote for the agent on a board of two.
      expect(2 * t.config.quorum).toBeLessThanOrEqual(10_000)
    }
  })
})

describe('agentSeatEnvelopeGaps', () => {
  const configs = (quorum: number) =>
    new Map<string, ProposalConfig>([
      ...AGENT_SEAT_LOCKED_TYPES.map(
        (k) => [k, baseConfig({ quorum })] as [string, ProposalConfig],
      ),
      ['EnableProposalType', baseConfig({ quorum: 8000 })],
      ['UpdateProposalConfig', baseConfig({ quorum: 8000 })],
    ])

  it('is empty on an armed seat (two members, locked types at 100%)', () => {
    expect(agentSeatEnvelopeGaps({ configs: configs(10_000) }, 2)).toEqual([])
  })

  it('names the default 50% types a lone member could pass', () => {
    const gaps = agentSeatEnvelopeGaps({ configs: configs(5000) }, 2)
    expect(gaps).toEqual([...AGENT_SEAT_LOCKED_TYPES])
  })

  it('is everything on a board of one', () => {
    expect(agentSeatEnvelopeGaps({ configs: configs(10_000) }, 1)).toHaveLength(
      AGENT_SEAT_LOCKED_TYPES.length + 2,
    )
  })
})

describe('org.agentSeat.create', () => {
  it('creates a child seated by the guardian alone and returns its id', async () => {
    const NEW = hex('f1')
    const { handle, txs } = harness({
      created: [{ objectId: NEW, objectType: `${A}::ou::OU` }],
    })
    const out = await handle.agentSeat.create({
      name: 'Agent',
      metadataUri: 'ipfs://seat',
    })
    expect(out).toMatchObject({ status: 'executed', unitId: NEW })
    expect(commandNames(txs[0])).toEqual(
      expect.arrayContaining([
        'create_subou::new',
        'lifecycle_ops::execute_create_subou',
      ]),
    )
  })

  it('is blocked, not thrown, when CreateSubOU is not enabled', async () => {
    const { handle, executor } = harness()
    const out = await handle
      .as(SEAT)
      .agentSeat.create({ name: 'x', metadataUri: 'ipfs://x' })
    expect(out.status).toBe('blocked')
    expect(executor).not.toHaveBeenCalled()
  })
})

describe('org.agentSeat.configure', () => {
  it('arms the seat in one transaction and seats the agent last', async () => {
    const { handle, txs } = harness({
      created: [
        {
          objectId: hex('f2'),
          objectType: `${ids.armatureTrading}::trading_custody::TradingCustody`,
        },
        {
          objectId: hex('f3'),
          objectType: `${hex('0f')}::trading_account::TradingAccount`,
        },
      ],
    })
    const out = await handle.agentSeat.configure({
      unitId: SEAT,
      agent: AGENT,
      orderCooldownMs: 2_000,
    })
    expect(out).toMatchObject({ status: 'executed' })
    expect(txs).toHaveLength(1)
    const names = commandNames(txs[0])

    // Every envelope type is lifted, the account is opened, the agent is last.
    expect(
      names.filter((n) => n === 'update_proposal_config::new'),
    ).toHaveLength(AGENT_SEAT_LOCKED_TYPES.length)
    expect(names).toContain('setup_trading_account::new')
    const lastLock = names.lastIndexOf(
      'admin_ops::execute_update_proposal_config',
    )
    const seatAgent = names.indexOf('batch_add_members::new')
    expect(seatAgent).toBeGreaterThan(lastLock)
    expect(seatAgent).toBeGreaterThan(
      names.indexOf('setup_trading_account::new'),
    )
    expect(names.indexOf('setup_trading_account::new')).toBeGreaterThan(
      names.indexOf('admin_ops::execute_enable_proposal_type'),
    )
    // Never proposes; never through the parent.
    expect(names).not.toContain('board_voting::submit_proposal')
    expect(names).not.toContain('controller_batch_add_members::new')

    const enabled = enabledTypes(txs[0]).join(' ')
    expect(enabled).toContain('::PlaceLimitOrder<')
    expect(enabled).not.toContain('CreateMulticoinPool')
    expect(enabled).not.toContain('SweepMulticoinToOuVault')
  })

  it('is blocked once the seat has more than the guardian on it', async () => {
    const { handle, executor } = harness({ seatMembers: [ALICE, AGENT] })
    const out = await handle.agentSeat.configure({ unitId: SEAT, agent: AGENT })
    expect(out.status).toBe('blocked')
    expect(executor).not.toHaveBeenCalled()
  })

  it('is blocked for a caller who is not the guardian', async () => {
    const { handle, executor } = harness({ address: hex('99') })
    const out = await handle.agentSeat.configure({ unitId: SEAT, agent: AGENT })
    expect(out.status).toBe('blocked')
    expect(executor).not.toHaveBeenCalled()
  })

  it('refuses an agent that is the guardian', async () => {
    const { handle } = harness()
    await expect(
      handle.agentSeat.configure({ unitId: SEAT, agent: ALICE }),
    ).rejects.toBeInstanceOf(TriexClientError)
  })

  it('refuses the root as a seat', async () => {
    const { handle } = harness()
    await expect(
      handle.agentSeat.configure({ unitId: ROOT, agent: AGENT }),
    ).rejects.toBeInstanceOf(TriexClientError)
  })
})

describe('org.agentSeat — the parent’s controls', () => {
  const armed = () =>
    harness({ seatMembers: [ALICE, AGENT], seatSlots: seatSlots(10_000) })

  it('funds the seat from the parent treasury (SendCoinToOU)', async () => {
    const { handle, txs } = armed()
    const out = await handle.agentSeat.fund({ unitId: SEAT, amount: 1_000n })
    expect(out.status).toBe('executed')
    expect(commandNames(txs[0])).toEqual(
      expect.arrayContaining([
        'send_coin_to_ou::new',
        'treasury_ops::execute_send_coin_to_ou',
      ]),
    )
  })

  it('pauses and resumes through the parent’s SubOUControl', async () => {
    const { handle, txs } = armed()
    expect((await handle.agentSeat.pause({ unitId: SEAT })).status).toBe(
      'executed',
    )
    expect((await handle.agentSeat.resume({ unitId: SEAT })).status).toBe(
      'executed',
    )
    expect(commandNames(txs[0])).toContain(
      'subou_ops::execute_pause_subou_execution',
    )
    expect(commandNames(txs[1])).toContain(
      'subou_ops::execute_unpause_subou_execution',
    )
  })

  it('reclaims through the controller, never by a vote on the seat', async () => {
    const { handle, txs } = armed()
    const out = await handle.agentSeat.reclaim({
      unitId: SEAT,
      agent: AGENT,
      pause: true,
    })
    expect(out.status).toBe('executed')
    expect(txs).toHaveLength(1)
    const names = commandNames(txs[0])
    expect(names).toContain(
      'subou_ops::execute_controller_batch_remove_members',
    )
    expect(names).toContain('subou_ops::execute_pause_subou_execution')
    expect(names).not.toContain('batch_remove_members::new')
  })

  it('reports an armed seat’s envelope as holding', async () => {
    const { handle } = armed()
    const s = await handle.agentSeat.status(SEAT)
    expect(s).toMatchObject({
      unitId: SEAT,
      parentId: ROOT,
      controlled: true,
      boardSize: 2,
      controllerPaused: false,
      envelope: { holds: true, gaps: [] },
      balances: [],
    })
  })

  it('reports an unarmed seat’s envelope as open', async () => {
    const { handle } = harness()
    const s = await handle.agentSeat.status(SEAT)
    expect(s.envelope.holds).toBe(false)
    expect(s.envelope.gaps).toContain('EnableProposalType')
  })
})
