/**
 * Reads only Voidwire serves (plus `/v1/search`, which both gateways do):
 * leaderboards and search, a hub's top items, the pool list and pool fees,
 * the player list, item variants, and the indexed coin-pool reads.
 *
 * Wire fixtures follow Voidwire's published swagger
 * (https://api.voidwire.xyz/swagger.json). Each read is pinned on the path
 * and query names it sends, the camelCase shape it returns, and — for the
 * Voidwire-only ones — failing fast with `NotOnGateway` on the Trinary
 * Exchange gateway instead of spending a request on a 404.
 */
import { jest } from '@jest/globals'
import {
  TriexClientError,
  TriexError,
  iterateCoinFills,
  iterateCoinMarkets,
  iterateLeaderboard,
  IndexerClient,
} from '@trinaryex/core'
import { formatItemQuantity } from '../src/index'
import { ReadOnlyClient } from '../src/ReadOnlyClient'
import { TriexClient } from '../src/TriexClient'

const HEX = '0x7f3a9b2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8'
const WALLET =
  '0x2a4b6e7c8d9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b'
const CRED = '0x9f3a1b2c::cred::CRED'
const EVE = '0x1234::eve::EVE'
const U128 = '170141183460469231731687303715884105730'

function mockFetch(payloads: unknown[]): jest.Mock {
  const fn = jest.fn(async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => payloads.shift(),
  }))
  ;(global as any).fetch = fn
  return fn
}

const urlOf = (fetchMock: jest.Mock, i = 0) => fetchMock.mock.calls[i][0] as URL
const query = (url: URL) => Object.fromEntries(url.searchParams)

const client = new IndexerClient('https://api.voidwire.xyz', 'k', 'voidwire')

const topItem = {
  asset_id: '77800',
  volume_raw: '5000000',
  volume: '5',
  units: '12',
  trades: 3,
}
const window = {
  generated_at: 1790000000000,
  window_start: 1787408000000,
  expires_at: 1790003600000,
  quote: { coin_type: CRED, symbol: 'CRED', decimals: 6 },
}

const pair = {
  base_asset_id: EVE,
  base_asset_symbol: 'EVE',
  base_asset_name: null,
  base_asset_decimals: 9,
  quote_asset_id: CRED,
  quote_asset_symbol: 'CRED',
  quote_asset_name: 'Credits',
  quote_asset_decimals: 6,
}
const camelPair = {
  baseCoinType: EVE,
  baseSymbol: 'EVE',
  baseName: null,
  baseDecimals: 9,
  quoteCoinType: CRED,
  quoteSymbol: 'CRED',
  quoteName: 'Credits',
  quoteDecimals: 6,
}
const bookOrder = {
  pool_id: HEX,
  order_id: U128,
  side: 'buy',
  price: '2500000000',
  remaining_quantity: '100',
  filled_quantity: '0',
  expires_at: 1790000000000,
  updated_at: 1789000000000,
}

describe('explore', () => {
  it('reads the player leaderboard, scoped to an organization', async () => {
    const fetchMock = mockFetch([
      {
        data: [
          {
            rank: 1,
            address: WALLET,
            character_name: null,
            volume_raw: '9000000',
            volume: '9',
            buy_volume_raw: '4000000',
            buy_volume: '4',
            sell_volume_raw: '5000000',
            sell_volume: '5',
            trades: 7,
            top_item: { ...topItem, trades: null },
            last_trade_at: null,
          },
        ],
        next_cursor: 'c2',
        org_id: HEX,
        ...window,
        summary: {
          players: 12,
          active_traders: 4,
          trades: 30,
          volume_raw: '9000000',
          volume: '9',
          top_item: null,
        },
      },
    ])
    const page = await client.leaderboard({
      orgId: HEX,
      limit: 5,
      cursor: 'c1',
    })

    const url = urlOf(fetchMock)
    expect(url.pathname).toBe('/explore/v1/leaderboard')
    expect(query(url)).toEqual({ org_id: HEX, limit: '5', cursor: 'c1' })
    expect(page.entries[0]).toEqual({
      rank: 1,
      address: WALLET,
      characterName: null,
      volumeRaw: 9000000n,
      volume: '9',
      buyVolumeRaw: 4000000n,
      buyVolume: '4',
      sellVolumeRaw: 5000000n,
      sellVolume: '5',
      trades: 7,
      topItem: {
        assetId: '77800',
        volumeRaw: 5000000n,
        volume: '5',
        units: 12n,
        trades: null,
      },
      lastTradeAt: null,
    })
    expect(page).toMatchObject({
      nextCursor: 'c2',
      orgId: HEX,
      generatedAt: 1790000000000,
      quote: { coinType: CRED, symbol: 'CRED', decimals: 6 },
      summary: { players: 12, activeTraders: 4, volumeRaw: 9000000n },
    })
  })

  it('reads the hub leaderboard', async () => {
    const fetchMock = mockFetch([
      {
        data: [
          {
            rank: 1,
            hub_id: HEX,
            solar_system_id: '30000142',
            volume_raw: '5000000',
            volume: '5',
            trades: 3,
            traders: 2,
            items_traded: 1,
            items_for_sale: 4,
            items_wanted: 1,
            top_item: topItem,
            last_trade_at: 1789000000000,
          },
        ],
        next_cursor: null,
        ...window,
        summary: {
          public_hubs: 9,
          active_hubs: 1,
          trades: 3,
          traders: 2,
          volume_raw: '5000000',
          volume: '5',
          top_item: topItem,
        },
      },
    ])
    const page = await client.hubLeaderboard()
    expect(urlOf(fetchMock).pathname).toBe('/explore/v1/leaderboard/hubs')
    expect(urlOf(fetchMock).search).toBe('')
    expect(page.entries[0]).toMatchObject({
      hubId: HEX,
      solarSystemId: '30000142',
      itemsForSale: 4,
      itemsWanted: 1,
      topItem: { assetId: '77800', trades: 3 },
    })
    expect(page.summary).toMatchObject({ publicHubs: 9, activeHubs: 1 })
  })

  it('searches characters and organizations in one call', async () => {
    const fetchMock = mockFetch([
      {
        characters: [
          { object_id: HEX, address: WALLET, name: 'Rin', tribe_id: null },
        ],
        orgs: [
          {
            org_id: HEX,
            name: 'Haulers Guild',
            treasury_id: HEX,
            root_org_id: HEX,
            root_name: 'Haulers Guild',
            depth: 0,
          },
        ],
      },
    ])
    const found = await client.search('rin', { limit: 3, enrichOrgs: true })
    const url = urlOf(fetchMock)
    expect(url.pathname).toBe('/explore/v1/search')
    expect(query(url)).toEqual({ q: 'rin', limit: '3', enrich_orgs: 'true' })
    expect(found.characters).toEqual([
      { characterId: HEX, address: WALLET, name: 'Rin', tribeId: null },
    ])
    expect(found.orgs[0]).toMatchObject({ orgId: HEX, depth: 0 })
  })

  it('answers an empty group when the gateway leaves it out', async () => {
    mockFetch([{ orgs: [] }])
    expect(await client.search('x', { characters: true, orgs: false })).toEqual(
      { characters: [], orgs: [] },
    )
  })

  it('is one group on both clients', async () => {
    const page = {
      characters: [],
      orgs: [],
    }
    let fetchMock = mockFetch([page])
    await new ReadOnlyClient({ apiKey: 'k' }).explore.search('a')
    expect(urlOf(fetchMock).pathname).toBe('/explore/v1/search')

    fetchMock = mockFetch([page])
    await new TriexClient({
      apiKey: 'k',
      suiClient: {} as any,
      gateway: 'triex',
    }).explore.search('a')
    expect(urlOf(fetchMock).pathname).toBe('/v1/search')
  })
})

describe('market, characters and world', () => {
  it('reads a hub’s top items', async () => {
    const fetchMock = mockFetch([
      [
        {
          asset_id: '77800',
          trades: 3,
          units: '12',
          volume_raw: '5000000',
          volume: '5',
          quote_type: CRED,
          quote_symbol: 'CRED',
          quote_decimals: 6,
          last_traded_at: 1789000000000,
        },
      ],
    ])
    const items = await new ReadOnlyClient({ apiKey: 'k' }).hubTopItems(HEX, {
      days: 30,
      limit: 5,
    })
    const url = urlOf(fetchMock)
    expect(url.pathname).toBe(`/hubs/v1/hubs/${HEX}/top-items`)
    expect(query(url)).toEqual({ days: '30', limit: '5' })
    expect(items[0]).toMatchObject({
      assetId: '77800',
      units: 12n,
      volumeRaw: 5000000n,
      quoteType: CRED,
    })
  })

  it('lists pools and keeps a kind added upstream', async () => {
    const fetchMock = mockFetch([
      {
        data: [
          {
            pool_id: HEX,
            kind: 'item',
            base_type: null,
            quote_type: CRED,
            collection_id: HEX,
            asset_id: '77800',
            storage_unit_id: HEX,
            created_checkpoint: '123',
            created_at: 1780000000000,
            created_tx_digest: 'D1',
          },
          {
            pool_id: HEX,
            kind: 'perp',
            base_type: EVE,
            quote_type: CRED,
            collection_id: null,
            asset_id: null,
            storage_unit_id: null,
            created_checkpoint: '124',
            created_at: 1780000000001,
            created_tx_digest: 'D2',
          },
        ],
        next_cursor: 'n',
      },
    ])
    const page = await client.pools({ kind: 'item', minCheckpoint: 5n })
    expect(urlOf(fetchMock).pathname).toBe('/trading/v1/pools')
    expect(query(urlOf(fetchMock))).toEqual({
      kind: 'item',
      min_checkpoint: '5',
    })
    expect(page.pools.map((p) => p.kind)).toEqual(['item', 'perp'])
    expect(page.pools[0]).toMatchObject({
      assetId: '77800',
      createdCheckpoint: 123n,
    })
    expect(page.nextCursor).toBe('n')
  })

  it('reads a pool’s fees, and one account’s fee state', async () => {
    const fetchMock = mockFetch([
      {
        pool_id: HEX,
        taker_fee: '20000000',
        maker_fee: '10000000',
        taker_fee_rate: 0.02,
        maker_fee_rate: 0.01,
      },
      {
        pool_id: HEX,
        trading_account_id: HEX,
        class: 1,
        tier: 2,
        taker_fee: '15000000',
        maker_fee: '5000000',
        taker_fee_rate: 0.015,
        maker_fee_rate: 0.005,
        turnover: '700',
        to_next_tier: null,
        cancel_retention_bps: 50,
        active_schedule: {
          tiers: [{ min_turnover: '0', taker_fee: '1', maker_fee: '2' }],
        },
        next_schedule: { tiers: [] },
        next_effective_epoch: '9',
        epoch: '8',
        as_of_checkpoint: '77',
      },
    ])
    const pool = await client.poolFee(HEX)
    expect(urlOf(fetchMock).pathname).toBe(`/trading/v1/pools/${HEX}/fee`)
    expect(pool).toEqual({
      poolId: HEX,
      takerFee: 20000000n,
      makerFee: 10000000n,
      takerFeeRate: 0.02,
      makerFeeRate: 0.01,
      account: null,
    })

    const mine = await client.poolFee(HEX, { tradingAccountId: HEX })
    expect(urlOf(fetchMock, 1).searchParams.get('trading_account_id')).toBe(HEX)
    expect(mine.account).toEqual({
      tradingAccountId: HEX,
      feeClass: 1,
      tier: 2,
      turnover: 700n,
      toNextTier: null,
      cancelRetentionBps: 50,
      activeSchedule: [{ minTurnover: 0n, takerFee: 1n, makerFee: 2n }],
      nextSchedule: [],
      nextEffectiveEpoch: 9n,
      epoch: 8n,
      asOfCheckpoint: 77n,
    })
  })

  it('lists players', async () => {
    const fetchMock = mockFetch([
      {
        data: [
          {
            address: WALLET,
            name: 'Rin',
            tenant: 'stillness',
            created_at: 1,
          },
        ],
        next_cursor: null,
      },
    ])
    const page = await new ReadOnlyClient({ apiKey: 'k' }).players({
      limit: 1000,
    })
    expect(urlOf(fetchMock).pathname).toBe('/characters/v1/players')
    expect(page).toEqual({
      players: [
        { address: WALLET, name: 'Rin', tenant: 'stillness', createdAt: 1 },
      ],
      nextCursor: null,
    })
  })

  it('lists an item type’s variants by supply', async () => {
    const fetchMock = mockFetch([
      {
        type_id: '97937',
        name: 'Rift Ore',
        supply: '900',
        variant_count: 2,
        as_of_ms: 5,
        variants: [
          {
            asset_id: '97937',
            variant_id: null,
            name: null,
            supply: '600',
            storage_units: 4,
            last_seen_ms: 5,
          },
        ],
        next_cursor: 'b',
        prev_cursor: null,
      },
    ])
    const page = await client.itemVariants('97937', {
      sort: 'storage_units',
      limit: 10,
      before: 'a',
    })
    const url = urlOf(fetchMock)
    expect(url.pathname).toBe('/world/v1/world/items/97937/variants')
    expect(query(url)).toEqual({
      sort: 'storage_units',
      limit: '10',
      before: 'a',
    })
    expect(page).toMatchObject({
      typeId: '97937',
      supply: 900n,
      variants: [{ assetId: '97937', supply: 600n, storageUnits: 4 }],
      nextCursor: 'b',
    })
    // An indexer without variant scales reports them as unknown.
    expect(page).toMatchObject({ decimals: null, quantityKind: null })
    expect(page.variants[0]).toMatchObject({
      decimals: null,
      quantityKind: null,
    })
  })

  it('passes a Mass variant’s decimals and quantity kind through', async () => {
    mockFetch([
      {
        type_id: '77811',
        name: 'Fuel',
        supply: '2500000000',
        variant_count: 1,
        as_of_ms: 5,
        decimals: 9,
        quantity_kind: 'mass',
        variants: [
          {
            asset_id: '17257178595',
            variant_id: '4',
            name: null,
            supply: '2500000000',
            storage_units: 1,
            last_seen_ms: 5,
            decimals: 9,
            quantity_kind: 'mass',
          },
        ],
        next_cursor: null,
        prev_cursor: null,
      },
    ])
    const page = await client.itemVariants('77811')
    const [v] = page.variants
    expect(v).toMatchObject({
      supply: 2_500_000_000n,
      decimals: 9,
      quantityKind: 'mass',
    })
    expect(formatItemQuantity(v.supply, v)).toBe('2.5')
  })
})

describe('indexed coin-pool reads', () => {
  const ro = () => new ReadOnlyClient({ apiKey: 'k' })

  it('lists coin markets without a fullnode', async () => {
    const fetchMock = mockFetch([
      {
        data: [
          {
            ...pair,
            pool_id: HEX,
            pool_name: null,
            fee: '20000000',
            fee_rate: 0.02,
            maker_fee: null,
            maker_fee_rate: null,
            best_bid: '2400000000',
            best_ask: null,
            open_orders: 3,
            traders: 2,
            last_price: null,
            last_traded_at: null,
          },
        ],
        next_cursor: null,
      },
    ])
    const page = await ro().coins.markets({ limit: 10 })
    expect(urlOf(fetchMock).pathname).toBe('/trading/v1/coin-pools/discovery')
    expect(page.markets[0]).toEqual({
      poolId: HEX,
      poolName: null,
      ...camelPair,
      feeRateScaled: 20000000n,
      feeRate: 0.02,
      makerFeeRateScaled: null,
      makerFeeRate: null,
      bestBid: 2400000000n,
      bestAsk: null,
      openOrders: 3,
      traders: 2,
      lastPrice: null,
      lastTradedAt: null,
    })
  })

  it('lists resting orders across every coin book, filtered', async () => {
    const fetchMock = mockFetch([
      {
        data: [
          {
            ...bookOrder,
            ...pair,
            trading_account_id: HEX,
            trader_address: WALLET,
            trader_name: null,
          },
        ],
        next_cursor: null,
      },
    ])
    const page = await ro().coins.marketOrders({
      coinType: EVE,
      side: 'buy',
      poolId: HEX,
    })
    const url = urlOf(fetchMock)
    expect(url.pathname).toBe('/trading/v1/coin-pools/open-orders')
    expect(query(url)).toEqual({ coin_type: EVE, side: 'buy', pool_id: HEX })
    expect(page.orders[0]).toMatchObject({
      orderId: U128,
      encodedOrderId: null,
      price: 2500000000n,
      remainingQuantity: 100n,
      baseCoinType: EVE,
      traderAddress: WALLET,
    })
  })

  it('reads the coin tape with human-readable and raw values', async () => {
    const fetchMock = mockFetch([
      {
        data: [
          {
            ...pair,
            pool_id: HEX,
            price: '2.5',
            quantity: '0.0000001',
            side: 'sell',
            order_type: null,
            traded_at: 10,
            tx_digest: 'T',
            fee_rate_bps: 200,
            fee_amount: '0.01',
            price_raw: '2500000000',
            quantity_raw: '100',
          },
        ],
        next_cursor: '10',
      },
    ])
    const page = await ro().coins.recentTrades({ poolId: HEX, before: 99 })
    expect(urlOf(fetchMock).pathname).toBe(
      '/trading/v1/coin-pools/trades/recent',
    )
    expect(query(urlOf(fetchMock))).toEqual({ pool_id: HEX, before: '99' })
    expect(page.trades[0]).toMatchObject({
      price: '2.5',
      priceRaw: 2500000000n,
      quantityRaw: 100n,
      side: 'sell',
    })
  })

  it('reads coin pool metadata and one order with its fills', async () => {
    const fetchMock = mockFetch([
      {
        ...pair,
        pool_id: HEX,
        pool_name: 'EVE/CRED',
        min_size: '10',
        lot_size: '1',
        tick_size: '1000',
        fee: null,
        fee_rate: null,
        maker_fee: null,
        maker_fee_rate: null,
        price_scaling: '1000000000',
      },
      {
        order_id: U128,
        pool_id: HEX,
        pool_name: null,
        side: 'buy',
        order_type: 'limit_buy',
        status: 'filled',
        price: '2500000000',
        quantity: '100',
        remaining_quantity: '0',
        filled_quantity: '100',
        expires_at: 1790000000000,
        updated_at: 1789000000000,
        trading_account_id: HEX,
        base_asset: {
          type_string: EVE,
          symbol: 'EVE',
          name: null,
          decimals: 9,
        },
        quote_asset: {
          type_string: CRED,
          symbol: 'CRED',
          name: null,
          decimals: 6,
        },
        fills: [
          {
            event_digest: 'E',
            price: '2500000000',
            base_quantity: '100',
            quote_quantity: '250',
            fee: '5',
            role: 'maker',
            counterparty_trading_account_id: HEX,
            traded_at: 1789000000000,
          },
        ],
      },
    ])
    const coins = ro().coins
    const meta = await coins.poolMetadata(HEX)
    expect(urlOf(fetchMock).pathname).toBe(
      `/trading/v1/coin-pools/${HEX}/metadata`,
    )
    expect(meta).toMatchObject({
      poolName: 'EVE/CRED',
      minSize: 10n,
      tickSize: 1000n,
      feeRateScaled: null,
      priceScaling: 1000000000n,
    })

    const order = await coins.order({ poolId: HEX, orderId: BigInt(U128) })
    expect(urlOf(fetchMock, 1).pathname).toBe(
      `/trading/v1/coin-pools/${HEX}/orders/${U128}`,
    )
    expect(order).toMatchObject({
      status: 'filled',
      orderType: 'limit_buy',
      baseAsset: { coinType: EVE, decimals: 9 },
      fills: [{ eventDigest: 'E', fee: 5n, role: 'maker' }],
    })
  })

  it('reads an account’s coin fills and trades', async () => {
    const fill = {
      event_digest: 'E',
      pool_id: HEX,
      order_id: U128,
      counterparty_trading_account_id: HEX,
      price: '2500000000',
      base_quantity: '100',
      quote_quantity: '250',
      fee: '5',
      role: 'taker',
    }
    const fetchMock = mockFetch([
      {
        data: [{ ...fill, taker_is_bid: true, filled_at: 10 }],
        next_cursor: null,
      },
      {
        data: [{ ...fill, ...pair, side: 'buy', traded_at: 10 }],
        next_cursor: null,
      },
    ])
    const coins = ro().coins
    const fills = await coins.fills({
      tradingAccountId: HEX,
      side: 'taker',
      poolId: HEX,
    })
    expect(urlOf(fetchMock).pathname).toBe(
      `/trading/v1/trading-accounts/${HEX}/coin-pools/fills`,
    )
    expect(query(urlOf(fetchMock))).toEqual({ side: 'taker', pool_id: HEX })
    expect(fills.fills[0]).toMatchObject({ fee: 5n, takerIsBid: true })

    const trades = await coins.trades({
      tradingAccountId: HEX,
      baseCoinType: EVE,
    })
    expect(urlOf(fetchMock, 1).pathname).toBe(
      `/trading/v1/trading-accounts/${HEX}/coin-pools/trades`,
    )
    expect(query(urlOf(fetchMock, 1))).toEqual({ base_type: EVE })
    expect(trades.trades[0]).toMatchObject({ side: 'buy', baseCoinType: EVE })
  })

  it('needs an account on ReadOnlyClient', async () => {
    mockFetch([])
    await expect(ro().coins.fills()).rejects.toMatchObject({
      code: TriexError.AddressRequired,
    })
  })

  it('reads the indexer-only coin routes', async () => {
    const fetchMock = mockFetch([
      { pool_id: null },
      { bids: [bookOrder], asks: [] },
      { data: [{ ...bookOrder, ...pair }], next_cursor: null },
    ])
    expect(
      await client.resolveCoinPool({ baseType: EVE, quoteType: CRED }),
    ).toBeNull()
    expect(query(urlOf(fetchMock))).toEqual({
      base_type: EVE,
      quote_type: CRED,
    })
    const book = await client.coinPoolOrderbook(HEX)
    expect(book.bids[0]).toMatchObject({ price: 2500000000n, side: 'buy' })
    const mine = await client.coinOpenOrders(HEX, { limit: 5 })
    expect(urlOf(fetchMock, 2).pathname).toBe(
      `/trading/v1/trading-accounts/${HEX}/coin-pools/open-orders`,
    )
    expect(mine.orders[0]).toMatchObject({ quoteCoinType: CRED })
  })
})

describe('on the Trinary Exchange gateway', () => {
  const triex = new IndexerClient('https://api.trinary.exchange', 'k', 'triex')

  it.each([
    ['leaderboard', () => triex.leaderboard()],
    ['hubLeaderboard', () => triex.hubLeaderboard()],
    ['hubTopItems', () => triex.hubTopItems(HEX)],
    ['pools', () => triex.pools()],
    ['poolFee', () => triex.poolFee(HEX)],
    ['players', () => triex.players()],
    ['itemVariants', () => triex.itemVariants('97937')],
    ['coinMarkets', () => triex.coinMarkets()],
    ['coinFills', () => triex.coinFills(HEX)],
  ] as Array<[string, () => Promise<unknown>]>)(
    '%s throws NotOnGateway without a request',
    async (_name, read) => {
      const fetchMock = mockFetch([])
      const err: any = await read().catch((e: unknown) => e)
      expect(err).toBeInstanceOf(TriexClientError)
      expect(err.code).toBe(TriexError.NotOnGateway)
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )
})

describe('paging', () => {
  it('walks the leaderboard by cursor', async () => {
    const entry = {
      rank: 1,
      address: WALLET,
      character_name: 'A',
      volume_raw: '1',
      volume: '1',
      buy_volume_raw: '1',
      buy_volume: '1',
      sell_volume_raw: '0',
      sell_volume: '0',
      trades: 1,
      top_item: null,
      last_trade_at: 1,
    }
    const summary = { players: 2, active_traders: 2, trades: 2 }
    const fetchMock = mockFetch([
      { data: [entry], next_cursor: 'c2', ...window, summary },
      { data: [{ ...entry, rank: 2 }], next_cursor: null, ...window, summary },
    ])
    const ranks: number[] = []
    for await (const e of iterateLeaderboard(client, { limit: 1 })) {
      ranks.push(e.rank)
    }
    expect(ranks).toEqual([1, 2])
    expect(urlOf(fetchMock, 1).searchParams.get('cursor')).toBe('c2')
  })

  it('stops at maxItems', async () => {
    const market = {
      ...pair,
      pool_id: HEX,
      pool_name: null,
      fee: null,
      fee_rate: null,
      best_bid: null,
      best_ask: null,
      open_orders: 0,
      traders: 0,
      last_price: null,
    }
    const fetchMock = mockFetch([
      { data: [market, market], next_cursor: 'more' },
    ])
    let n = 0
    for await (const _ of iterateCoinMarkets(client, {}, { maxItems: 1 })) n++
    expect(n).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('walks coin fills by epoch-ms before', async () => {
    const fill = {
      event_digest: 'E',
      pool_id: HEX,
      order_id: U128,
      counterparty_trading_account_id: HEX,
      price: '1',
      base_quantity: '1',
      quote_quantity: '1',
      fee: '0',
      role: 'maker',
      taker_is_bid: false,
    }
    const fetchMock = mockFetch([
      { data: [{ ...fill, filled_at: 30 }], next_cursor: '30' },
      { data: [{ ...fill, filled_at: 20 }], next_cursor: null },
    ])
    const at: number[] = []
    for await (const f of iterateCoinFills(client, HEX)) at.push(f.filledAt)
    expect(at).toEqual([30, 20])
    expect(urlOf(fetchMock, 1).searchParams.get('before')).toBe('30')
  })
})
