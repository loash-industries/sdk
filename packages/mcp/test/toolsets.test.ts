import { jest } from '@jest/globals'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createContext } from '../src/context.js'
import { META_TOOL_NAMES } from '../src/discovery.js'
import { loadConfig } from '../src/env.js'
import { ALL_TOOLS } from '../src/registry.js'
import { createServer } from '../src/server.js'
import {
  parseToolsets,
  selectTools,
  STARTER_TOOLS,
  TOOLSETS,
  toolsetOf,
  type ToolsetName,
} from '../src/toolsets.js'

const prepareConfig = loadConfig({
  TRIEX_MCP_MODE: 'prepare',
  VOIDWIRE_API_URL: 'https://api.example.test',
  TRIEX_GATEWAY: 'triex',
} as NodeJS.ProcessEnv)
const readConfig = loadConfig({
  TRIEX_MCP_MODE: 'read',
  VOIDWIRE_API_URL: 'https://api.example.test',
  TRIEX_GATEWAY: 'triex',
} as NodeJS.ProcessEnv)

async function connect(
  toolsets: ToolsetName[] = ['starter'],
  config = prepareConfig,
) {
  const server = createServer(
    createContext('k', config, {} as any, undefined, toolsets),
  )
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}

/** Rough token count of a tools/list payload: JSON bytes / 4. */
async function listedTokens(toolsets: ToolsetName[]): Promise<number> {
  const { tools } = await (await connect(toolsets)).listTools()
  return Math.round(JSON.stringify(tools).length / 4)
}

afterEach(() => jest.restoreAllMocks())

describe('classification', () => {
  // The gate: a tool wrapping an SDK group no toolset claims fails here, so a
  // new tool cannot land in no toolset and be reachable only via call_tool.
  it.each(ALL_TOOLS.map((t) => [t.name, t] as const))(
    '%s belongs to exactly one toolset',
    (_name, tool) => {
      expect(() => toolsetOf(tool)).not.toThrow()
    },
  )

  it('lists every toolset with at least one tool', () => {
    for (const { name } of TOOLSETS) {
      if (name === 'starter' || name === 'all') continue
      const own = ALL_TOOLS.filter((t) => toolsetOf(t) === name)
      expect([name, own.length > 0]).toEqual([name, true])
    }
  })

  it('names only real read tools in starter', () => {
    const byName = new Map(ALL_TOOLS.map((t) => [t.name, t]))
    for (const name of STARTER_TOOLS) {
      expect([name, byName.get(name)?.kind]).toEqual([name, 'read'])
    }
  })
})

describe('parseToolsets', () => {
  it('defaults to starter when absent', () => {
    expect(parseToolsets(undefined)).toEqual({ ok: true, names: ['starter'] })
  })

  it('reads a comma list, case-insensitively, without duplicates', () => {
    expect(parseToolsets(' Markets, hauling:write ,markets')).toEqual({
      ok: true,
      names: ['markets', 'hauling:write'],
    })
  })

  it('accepts a repeated parameter', () => {
    expect(parseToolsets(['coins', 'map'])).toEqual({
      ok: true,
      names: ['coins', 'map'],
    })
  })

  it.each(['', ' , ', 'nope', 'markets,nope'])(
    'refuses %j and names the valid toolsets',
    (raw) => {
      const res = parseToolsets(raw)
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.error).toContain('orgs:treasury')
    },
  )
})

describe('selectTools', () => {
  const names = (sets: ToolsetName[], mode: 'read' | 'prepare' = 'prepare') =>
    selectTools(ALL_TOOLS, sets, mode).map((t) => t.name)

  it('starter is exactly the starter reads', () => {
    expect(new Set(names(['starter']))).toEqual(new Set(STARTER_TOOLS))
  })

  it('a write toolset brings its domain reads and nothing else', () => {
    const got = selectTools(ALL_TOOLS, ['hauling:write'], 'prepare')
    expect(new Set(got.map(toolsetOf))).toEqual(
      new Set(['hauling', 'hauling:write']),
    )
    expect(got.map((t) => t.name)).toContain('prepare_hauling_deliver')
    expect(got.map((t) => t.name)).toContain('hauling_agreements')
  })

  it('splits organization writes by job', () => {
    const write = names(['orgs:write'])
    expect(write).toContain('prepare_org_vote')
    expect(write).not.toContain('prepare_org_treasury_send')
    expect(names(['orgs:treasury'])).toContain('prepare_org_treasury_send')
    expect(names(['orgs:storage'])).toContain('prepare_org_vault_withdraw')
    expect(names(['orgs:admin'])).toContain('prepare_org_freeze_type')
  })

  it('never lists prepare tools on a read-only server', () => {
    const got = selectTools(ALL_TOOLS, ['markets:write', 'all'], 'read')
    expect(got.length).toBeGreaterThan(0)
    expect(got.every((t) => t.kind === 'read')).toBe(true)
  })

  it('all is everything', () => {
    expect(names(['all'])).toHaveLength(ALL_TOOLS.length)
  })
})

describe('server instructions', () => {
  it('carry the shared conventions once, at initialize', async () => {
    const client = await connect(['starter'])
    const text = client.getInstructions() ?? ''
    for (const term of [
      'find_tools',
      'seat',
      'unitId',
      'proposed',
      'minCheckpoint',
    ])
      expect([term, text.includes(term)]).toEqual([term, true])
  })

  it('do not repeat the title inside annotations', async () => {
    const { tools } = await (await connect(['all'])).listTools()
    for (const t of tools) expect(t.annotations?.title).toBeUndefined()
  })
})

describe('discovery tools', () => {
  it('are listed with every toolset', async () => {
    for (const sets of [['starter'], ['map'], ['all']] as ToolsetName[][]) {
      const { tools } = await (await connect(sets)).listTools()
      for (const meta of META_TOOL_NAMES)
        expect(tools.map((t) => t.name)).toContain(meta)
    }
  })

  it('find_tools searches tools that are not loaded', async () => {
    const client = await connect(['starter'])
    const res: any = await client.callTool({
      name: 'find_tools',
      arguments: { query: 'deliver haul', kind: 'prepare' },
    })
    const top = res.structuredContent.tools[0]
    expect(top).toMatchObject({
      name: 'prepare_hauling_deliver',
      toolset: 'hauling:write',
      kind: 'prepare',
      loaded: false,
    })
  })

  it('find_tools filters by toolset', async () => {
    const client = await connect(['starter'])
    const res: any = await client.callTool({
      name: 'find_tools',
      arguments: { toolset: 'orgs:storage', limit: 100 },
    })
    expect(res.structuredContent.total).toBeGreaterThan(0)
    for (const t of res.structuredContent.tools)
      expect(t.toolset).toBe('orgs:storage')
  })

  it('describe_tool returns the input schema', async () => {
    const client = await connect(['starter'])
    const res: any = await client.callTool({
      name: 'describe_tool',
      arguments: { name: 'hauling_agreement' },
    })
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent.inputSchema.properties).toHaveProperty(
      'agreementId',
    )
  })

  it('call_tool runs a tool outside the loaded toolsets', async () => {
    const fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => null },
      json: async () => [],
    }))
    ;(global as any).fetch = fetch
    const client = await connect(['starter'])
    const res: any = await client.callTool({
      name: 'call_tool',
      arguments: { name: 'world_items', arguments: {} },
    })
    expect(res.isError).toBeFalsy()
    expect(fetch).toHaveBeenCalled()
  })

  it('call_tool validates arguments like a direct call', async () => {
    const client = await connect(['starter'])
    const res: any = await client.callTool({
      name: 'call_tool',
      arguments: { name: 'hauling_agreement', arguments: {} },
    })
    expect(res.isError).toBe(true)
    expect(res.content[0].text).toContain('agreementId')
  })

  it('call_tool cannot reach prepare tools on a read-only server', async () => {
    const client = await connect(['all'], readConfig)
    const res: any = await client.callTool({
      name: 'call_tool',
      arguments: {
        name: 'prepare_hauling_cancel',
        arguments: { sender: '0x1', agreementId: '0x2' },
      },
    })
    expect(res.isError).toBe(true)
    expect(res.content[0].text).toContain('No tool named')
  })
})

/**
 * Token budgets for `tools/list`. An agent pays these before its first call,
 * so they only grow on purpose: raise a budget in the same PR that needs it,
 * and say why. Measured as JSON bytes / 4, which runs close to real counts.
 */
describe('token budgets', () => {
  const BUDGETS: Partial<Record<ToolsetName, number>> = {
    starter: 4_200,
    // +3 Voidwire reads: hub top items, the pool list, indexed pool fees.
    markets: 8_400,
    // +200 / +150: the optional tradingAccountId / tradeCapId / depositCapId
    // inputs that let an agent trade a shared account by TradeCap, and
    // prepare_account_create_shared (the conventions live in the instructions).
    // +700 for the three Voidwire market reads it brings along.
    // +350: prepare_clean_expired_orders (Cycle 8's permissionless sweep of
    // expired item orders; measured 16_930).
    // +50: item decimals / quantityKind on the supply and balance reads, and
    // base units on the item quantity inputs (measured 16_969).
    'markets:write': 17_000,
    // +7 indexed coin-pool reads (markets, all resting orders, the tape,
    // metadata, one order, account fills and trades).
    coins: 5_500,
    // +350: prepare_coin_clean_expired_orders (Cycle 8's permissionless
    // sweep of expired coin orders; measured 12_645).
    'coins:write': 12_650,
    hauling: 4_000,
    'hauling:write': 8_500,
    // +2: the player list and item variants.
    map: 5_200,
    explore: 1_600,
    keyspace: 1_250,
    orgs: 6_700,
    'orgs:write': 16_000,
    'orgs:treasury': 23_500,
    'orgs:storage': 11_300,
    'orgs:admin': 23_200,
    'orgs:agents': 10_500,
  }

  it.each(Object.entries(BUDGETS) as [ToolsetName, number][])(
    '%s stays within %i tokens',
    async (name, budget) => {
      expect(await listedTokens([name])).toBeLessThanOrEqual(budget)
    },
  )
})
