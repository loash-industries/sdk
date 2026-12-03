import { Transaction } from '@mysten/sui/transactions'
import { normalizeSuiAddress } from '@mysten/sui/utils'
import { TransactionCaptured } from '../src/capture.js'
import { toolsForMode } from '../src/registry.js'
import {
  orgAgentSeatPrepareTools,
  orgAgentSeatReadTools,
} from '../src/tools/orgAgentSeat.js'
import { toolsetOf } from '../src/toolsets.js'

/**
 * The agent-seat tools: names on the prefixes a toolset keys on, arguments
 * that reach `org.agentSeat.*` intact, and the three-outcome contract.
 */

const ORG = '0x'.padEnd(66, 'c')
const SENDER = '0x'.padEnd(66, 'a')
const SEAT = '0x'.padEnd(66, 'd')
const AGENT = '0x'.padEnd(66, 'e')
const ARM = normalizeSuiAddress('0x' + 'ab'.repeat(32))

const body = (res: { content: { text: string }[] }) =>
  JSON.parse(res.content[0]!.text)

function ctxWith(agentSeat: unknown) {
  return {
    apiKey: 'k',
    config: {} as never,
    readClient: () => ({}) as never,
    keyspaceClient: () => ({}) as never,
    suiClient: () => ({}) as never,
    writeClient: () => ({ org: async () => ({ agentSeat }) }) as never,
  } as never
}

const tool = (name: string) => {
  const t = [...orgAgentSeatReadTools, ...orgAgentSeatPrepareTools].find(
    (x) => x.name === name,
  )
  if (!t) throw new Error(`no tool ${name}`)
  return t
}

describe('agent-seat tool surface', () => {
  it('reads are org_agent_seat_*, writes prepare_org_agent_seat_*', () => {
    for (const t of orgAgentSeatReadTools) {
      expect(t.kind).toBe('read')
      expect(t.name).toMatch(/^org_agent_seat_/)
      expect(t.sdkPath).toMatch(/^org\.agentSeat\./)
    }
    for (const t of orgAgentSeatPrepareTools) {
      expect(t.kind).toBe('prepare')
      expect(t.name).toMatch(/^prepare_org_agent_seat_/)
      expect(t.sdkPath).toMatch(/^org\.agentSeat\./)
    }
  })

  it('read mode registers the status read but none of the writes', () => {
    const names = toolsForMode('read').map((t) => t.name)
    expect(names).toContain('org_agent_seat_status')
    for (const t of orgAgentSeatPrepareTools) {
      expect(names).not.toContain(t.name)
    }
  })

  it('writes are the orgs:agents toolset, the read is in orgs', () => {
    for (const t of orgAgentSeatPrepareTools) {
      expect(toolsetOf(t)).toBe('orgs:agents')
    }
    for (const t of orgAgentSeatReadTools) expect(toolsetOf(t)).toBe('orgs')
  })

  it('configure says what the chain does NOT enforce', () => {
    const d = tool('prepare_org_agent_seat_configure').description
    expect(d).toMatch(/budget is the bound/)
    expect(d).toMatch(/never proposes/i)
  })
})

describe('agent-seat arguments reach the SDK', () => {
  it('configure forwards the envelope and the RunOptions', async () => {
    let seen: unknown[] = []
    const ctx = ctxWith({
      configure: async (...a: unknown[]) => {
        seen = a
        return { status: 'blocked', code: 'not-permitted', reason: 'stub' }
      },
    })
    const out = body(
      await tool('prepare_org_agent_seat_configure').handler(ctx, {
        orgId: ORG,
        sender: SENDER,
        unitId: SEAT,
        agent: AGENT,
        orderCooldownMs: 2000,
        baseTypes: ['0x2::sui::SUI'],
        metadataIpfs: 'ipfs://why',
      }),
    )
    expect(seen).toEqual([
      {
        unitId: SEAT,
        agent: AGENT,
        orderCooldownMs: 2000,
        fundingCooldownMs: undefined,
        quoteType: undefined,
        baseTypes: ['0x2::sui::SUI'],
      },
      { metadataIpfs: 'ipfs://why' },
    ])
    expect(out).toMatchObject({
      prepared: false,
      code: 'not-permitted',
      reason: 'stub',
    })
  })

  it('fund passes the amount as a bigint', async () => {
    let seen: any
    const ctx = ctxWith({
      fund: async (p: unknown) => {
        seen = p
        return { status: 'blocked', code: 'x', reason: 'stub' }
      },
    })
    await tool('prepare_org_agent_seat_fund').handler(ctx, {
      orgId: ORG,
      sender: SENDER,
      unitId: SEAT,
      amount: '18446744073709551615',
    })
    expect(seen).toEqual({
      unitId: SEAT,
      amount: 18446744073709551615n,
      coinType: undefined,
    })
  })

  it('status reads the seat it is asked about', async () => {
    let seen: unknown
    const ctx = ctxWith({
      status: async (unitId: string) => {
        seen = unitId
        return { unitId, envelope: { holds: true, gaps: [] } }
      },
    })
    const out = body(
      await tool('org_agent_seat_status').handler(ctx, {
        orgId: ORG,
        address: SENDER,
        unitId: SEAT,
      }),
    )
    expect(seen).toBe(SEAT)
    expect(out.envelope.holds).toBe(true)
  })
})

describe('agent-seat outcomes', () => {
  it('create on a voting parent is reported as "proposed"', async () => {
    const tx = new Transaction()
    tx.moveCall({
      target: `${ARM}::board_voting::submit_proposal`,
      arguments: [tx.pure.u64(1n)],
    })
    const ctx = {
      ...(ctxWith({
        create: async () => {
          throw new TransactionCaptured(tx)
        },
      }) as object),
      suiClient: () =>
        ({
          core: new Proxy(
            {},
            {
              get: (_t, name: string) =>
                name === 'resolveTransactionPlugin'
                  ? () => undefined
                  : async () => {
                      throw new Error(`core.${name} not stubbed`)
                    },
            },
          ),
        }) as never,
    } as never
    const out = body(
      await tool('prepare_org_agent_seat_create').handler(ctx, {
        orgId: ORG,
        sender: SENDER,
        name: 'Agent',
        metadataUri: 'ipfs://seat',
      }),
    )
    expect(out.intent.outcome).toBe('proposed')
    expect(out.intent.params.guardian).toBe(SENDER)
  })
})
