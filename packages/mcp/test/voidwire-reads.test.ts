import { jest } from '@jest/globals'
import { createContext } from '../src/context.js'
import { loadConfig } from '../src/env.js'
import { ALL_TOOLS, toolsForMode } from '../src/registry.js'

/**
 * The Voidwire-only reads (and `explore_search`, which both gateways serve)
 * wired end to end: tool input → SDK method → the URL that leaves the process,
 * on the default gateway. The parity gate checks names; only an inspected
 * request catches a handler that drops or misplaces an argument.
 */
const voidwire = loadConfig({
  TRIEX_MCP_MODE: 'read',
  VOIDWIRE_API_URL: 'https://api.example.test',
} as NodeJS.ProcessEnv)
const triex = loadConfig({
  TRIEX_MCP_MODE: 'read',
  VOIDWIRE_API_URL: 'https://api.example.test',
  TRIEX_GATEWAY: 'triex',
} as NodeJS.ProcessEnv)

const HEX = '0x'.padEnd(66, 'a')
const EVE = '0x1234::eve::EVE'
const U128 = '170141183460469231731687303715884105730'

function captureFetch(payload: unknown): jest.Mock {
  const fn = jest.fn(async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: { get: () => null },
    json: async () => payload,
  }))
  ;(global as any).fetch = fn
  return fn
}

const tool = (name: string) => ALL_TOOLS.find((t) => t.name === name)!
const urlOf = (fetchMock: jest.Mock) => fetchMock.mock.calls[0]![0] as URL

afterEach(() => jest.restoreAllMocks())

const window = {
  generated_at: 1,
  window_start: 0,
  expires_at: 2,
  quote: { coin_type: EVE, symbol: 'CRED', decimals: 6 },
}
const page = { data: [], next_cursor: null }

const cases: Array<{
  tool: string
  args: Record<string, unknown>
  payload: unknown
  path: string
  query?: Record<string, string>
}> = [
  {
    tool: 'explore_leaderboard',
    args: { orgId: HEX, limit: 10 },
    payload: {
      ...page,
      org_id: HEX,
      ...window,
      summary: { players: 0, active_traders: 0, trades: 0 },
    },
    path: '/explore/v1/leaderboard',
    query: { org_id: HEX, limit: '10' },
  },
  {
    tool: 'explore_hub_leaderboard',
    args: { cursor: 'c' },
    payload: {
      ...page,
      ...window,
      summary: { public_hubs: 0, active_hubs: 0, trades: 0, traders: 0 },
    },
    path: '/explore/v1/leaderboard/hubs',
    query: { cursor: 'c' },
  },
  {
    tool: 'explore_search',
    args: { query: 'rin', orgs: false, enrichOrgs: true },
    payload: { characters: [], orgs: [] },
    path: '/explore/v1/search',
    query: { q: 'rin', orgs: 'false', enrich_orgs: 'true' },
  },
  {
    tool: 'market_hub_top_items',
    args: { hubId: HEX, days: 30 },
    payload: [],
    path: `/hubs/v1/hubs/${HEX}/top-items`,
    query: { days: '30' },
  },
  {
    tool: 'market_pools',
    args: { kind: 'coin', minCheckpoint: '9' },
    payload: page,
    path: '/trading/v1/pools',
    query: { kind: 'coin', min_checkpoint: '9' },
  },
  {
    tool: 'market_pool_fee',
    args: { poolId: HEX, tradingAccountId: HEX },
    payload: {
      pool_id: HEX,
      taker_fee: '1',
      maker_fee: '1',
      taker_fee_rate: 0,
      maker_fee_rate: 0,
    },
    path: `/trading/v1/pools/${HEX}/fee`,
    query: { trading_account_id: HEX },
  },
  {
    tool: 'characters_players',
    args: { limit: 1000 },
    payload: page,
    path: '/characters/v1/players',
    query: { limit: '1000' },
  },
  {
    tool: 'world_item_variants',
    args: { typeId: '97937', sort: 'supply', before: 'n' },
    payload: {
      type_id: '97937',
      name: null,
      supply: '0',
      variant_count: 0,
      as_of_ms: 0,
      variants: [],
      next_cursor: null,
      prev_cursor: null,
    },
    path: '/world/v1/world/items/97937/variants',
    query: { sort: 'supply', before: 'n' },
  },
  {
    tool: 'coins_markets',
    args: { limit: 5 },
    payload: page,
    path: '/trading/v1/coin-pools/discovery',
    query: { limit: '5' },
  },
  {
    tool: 'coins_market_orders',
    args: { coinType: EVE, side: 'sell', tradingAccountId: HEX },
    payload: page,
    path: '/trading/v1/coin-pools/open-orders',
    query: { coin_type: EVE, side: 'sell', trading_account_id: HEX },
  },
  {
    tool: 'coins_recent_trades',
    args: { poolId: HEX, after: 100 },
    payload: page,
    path: '/trading/v1/coin-pools/trades/recent',
    query: { pool_id: HEX, after: '100' },
  },
  {
    tool: 'coins_pool_metadata',
    args: { poolId: HEX },
    payload: {
      base_asset_id: EVE,
      base_asset_symbol: null,
      base_asset_name: null,
      base_asset_decimals: 9,
      quote_asset_id: EVE,
      quote_asset_symbol: null,
      quote_asset_name: null,
      quote_asset_decimals: 6,
      pool_id: HEX,
      pool_name: null,
      min_size: null,
      lot_size: null,
      tick_size: null,
      fee: null,
      fee_rate: null,
      price_scaling: '1000000000',
    },
    path: `/trading/v1/coin-pools/${HEX}/metadata`,
  },
  {
    tool: 'coins_order',
    args: { poolId: HEX, orderId: U128 },
    payload: {
      order_id: U128,
      pool_id: HEX,
      pool_name: null,
      side: 'buy',
      order_type: null,
      status: 'open',
      price: '1',
      quantity: '1',
      remaining_quantity: '1',
      filled_quantity: '0',
      expires_at: 1,
      updated_at: 1,
      trading_account_id: HEX,
      base_asset: { type_string: EVE, symbol: null, name: null, decimals: 9 },
      quote_asset: { type_string: EVE, symbol: null, name: null, decimals: 6 },
      fills: [],
    },
    path: `/trading/v1/coin-pools/${HEX}/orders/${U128}`,
  },
  {
    tool: 'coins_fills',
    args: { tradingAccountId: HEX, side: 'maker', before: 5 },
    payload: page,
    path: `/trading/v1/trading-accounts/${HEX}/coin-pools/fills`,
    query: { side: 'maker', before: '5' },
  },
  {
    tool: 'coins_trades',
    args: { tradingAccountId: HEX, baseCoinType: EVE },
    payload: page,
    path: `/trading/v1/trading-accounts/${HEX}/coin-pools/trades`,
    query: { base_type: EVE },
  },
]

describe('Voidwire reads reach the endpoint their inputs describe', () => {
  it.each(cases)(
    '$tool → $path',
    async ({ tool: name, args, payload, path, query }) => {
      const fetchMock = captureFetch(payload)
      const res = await tool(name).handler(
        createContext('tenant-key', voidwire, {} as any),
        args,
      )
      expect(res.isError).toBeFalsy()
      const url = urlOf(fetchMock)
      expect(url.pathname).toBe(path)
      expect(Object.fromEntries(url.searchParams)).toEqual(query ?? {})
    },
  )

  it('registers every one of them in read mode', () => {
    const names = new Set(toolsForMode('read').map((t) => t.name))
    expect(cases.filter((c) => !names.has(c.tool))).toEqual([])
  })

  it('refuses a Voidwire-only read on the Trinary Exchange gateway without a request', async () => {
    const fetchMock = captureFetch(page)
    await expect(
      tool('explore_leaderboard').handler(
        createContext('tenant-key', triex, {} as any),
        {},
      ),
    ).rejects.toMatchObject({ code: 'TRIEX_NOT_ON_GATEWAY' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('world_item_variants', () => {
  it('answers each key’s decimals and quantityKind, supply left in base units', async () => {
    const mass = { decimals: 9, quantity_kind: 'mass' }
    captureFetch({
      type_id: '77811',
      name: 'Fuel',
      supply: '2500000000',
      variant_count: 1,
      as_of_ms: 0,
      variants: [
        {
          asset_id: '17257178595',
          variant_id: '4',
          name: null,
          supply: '2500000000',
          storage_units: 1,
          last_seen_ms: 0,
          ...mass,
        },
      ],
      next_cursor: null,
      prev_cursor: null,
      ...mass,
    })
    const res = await tool('world_item_variants').handler(
      createContext('tenant-key', voidwire, {} as any),
      { typeId: '77811' },
    )
    const out = JSON.parse((res.content[0] as { text: string }).text)
    expect(out).toMatchObject({ supply: '2500000000', decimals: 9 })
    expect(out.variants[0]).toMatchObject({
      supply: '2500000000',
      decimals: 9,
      quantityKind: 'mass',
    })
  })
})
