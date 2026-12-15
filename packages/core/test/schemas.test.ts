/**
 * Wire-format fixtures below mirror the pinned etl-api spec
 * (dynamic-config-registry/upstream-specs/etl-api.json) — field names, casing,
 * and string-encoded integers are exactly what the gateway returns.
 */
import {
  DiscoveryResultSchema,
  HubItemsPageSchema,
  HubLocationSchema,
  HubVaultSchema,
  InventoryBalancesSchema,
  ItemSearchPageSchema,
  ItemVariantsPageSchema,
  OpenOrdersPageSchema,
  OrderbookSchema,
  FillsPageSchema,
  PoolMetadataSchema,
  PoolResolveSchema,
  SweepableSchema,
  TradesPageSchema,
  parseWith,
} from '../src/schemas'
import { HaulingItemsSchema } from '../src/hauling/schemas'
import { TriexClientError, TriexError } from '../src/errors'

const HEX = '0x7f3a9b2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8'
const MAX_U64 = '18446744073709551615'

describe('DiscoveryResultSchema', () => {
  it('maps the snake_case page into camelCase orders with bigints', () => {
    const parsed = DiscoveryResultSchema.parse({
      data: [
        {
          pool_id: HEX,
          order_id: '42',
          price: '1500',
          is_bid: true,
          trading_account_id: HEX,
          remaining_quantity: '7',
          filled_quantity: '3',
          expires_at: null,
          last_activity_at: 1755043200000,
          asset_id: '70810',
          collection_id: HEX,
          hub_id: null,
          hub_name: null,
          hub_state: 'online',
          quote_asset_id: '0x9f::cred::CRED',
          quote_asset_symbol: 'CRED',
          quote_asset_decimals: 9,
          trader_address: null,
          trader_name: null,
        },
      ],
      next_cursor: 'MTAw',
      prev_cursor: null,
    })
    expect(parsed.orders).toHaveLength(1)
    const o = parsed.orders[0]
    expect(o.poolId).toBe(HEX)
    expect(o.price).toBe(1500n)
    expect(o.isBid).toBe(true)
    expect(o.remainingQuantity).toBe(7n)
    expect(o.expiresAt).toBeNull() // GTC
    expect(o.lastActivityAt).toBe(1755043200000)
    expect(parsed.nextCursor).toBe('MTAw')
    expect(parsed.prevCursor).toBeNull()
  })
})

describe('PoolResolveSchema', () => {
  it('passes through a resolved pool and a null miss', () => {
    expect(PoolResolveSchema.parse({ pool_id: HEX }).poolId).toBe(HEX)
    expect(PoolResolveSchema.parse({ pool_id: null }).poolId).toBeNull()
  })
})

describe('OrderbookSchema', () => {
  it('parses resting orders and derives remainingQuantity', () => {
    const parsed = OrderbookSchema.parse({
      bids: [
        {
          encodedOrderId: '170141183460469231731687303715884105728',
          quantity: '10',
          filledQuantity: '4',
          expireTimestamp: MAX_U64,
          lastUpdatedTimestamp: '1755043200000',
          epoch: '0',
          status: 0,
          price: '1500',
        },
      ],
      asks: [],
    })
    const bid = parsed.bids[0]
    expect(bid.orderId).toBe('170141183460469231731687303715884105728')
    expect(bid.quantity).toBe(10n)
    expect(bid.remainingQuantity).toBe(6n)
    expect(bid.expireTimestamp).toBe(BigInt(MAX_U64)) // GTC survives as bigint
    expect(bid.price).toBe(1500n)
    expect(parsed.asks).toEqual([])
  })
})

describe('PoolMetadataSchema', () => {
  const base = {
    pool_id: HEX,
    pool_name: 'Carbon / CRED',
    base_asset_symbol: 'CARBON',
    base_asset_name: 'Carbon',
    base_asset_decimals: 0,
    quote_asset_symbol: 'CRED',
    quote_asset_name: null,
    quote_asset_decimals: 9,
    storage_unit_id: HEX,
    asset_id: '70810',
    collection_id: HEX,
  }

  it('converts the 1e9-scaled fee string to bigint', () => {
    const parsed = PoolMetadataSchema.parse({
      ...base,
      fee: '20000000',
      fee_rate: 0.02,
    })
    expect(parsed.feeRateScaled).toBe(20_000_000n)
    expect(parsed.feeRate).toBe(0.02)
    expect(parsed.quoteAssetDecimals).toBe(9)
  })

  it('treats a null fee as 0n', () => {
    const parsed = PoolMetadataSchema.parse({
      ...base,
      fee: null,
      fee_rate: null,
    })
    expect(parsed.feeRateScaled).toBe(0n)
  })
})

describe('hub schemas', () => {
  it('parses the vault descriptor', () => {
    const parsed = HubVaultSchema.parse({
      hub_id: HEX,
      collection_id: HEX,
      vault_config_id: HEX,
    })
    expect(parsed.vaultConfigId).toBe(HEX)
  })

  it('parses the location / ownership record', () => {
    const parsed = HubLocationSchema.parse({
      hub_id: HEX,
      assembly_item_id: '123456',
      assembly_tenant: 'stillness',
      type_id: '88001',
      owner_cap_id: HEX,
      owner: null,
      solar_system: '30000142',
      x: '-1.2e18',
      y: '0',
      z: '99',
      updated_at: 1755043200000,
      tx_digest: 'digest',
      is_public: true,
      region_id: null,
      solar_system_name: 'Nod',
    })
    expect(parsed.isPublic).toBe(true)
    expect(parsed.solarSystemId).toBe('30000142')
    expect(parsed.ownerCapId).toBe(HEX)
  })

  it('parses the items page', () => {
    const parsed = HubItemsPageSchema.parse({
      data: [{ asset_id: '70810', has_bids: true, has_asks: false }],
      next_cursor: null,
    })
    expect(parsed.items[0]).toEqual({
      assetId: '70810',
      hasBids: true,
      hasAsks: false,
    })
    expect(parsed.nextCursor).toBeNull()
  })
})

describe('InventoryBalancesSchema', () => {
  it('parses all four balance sections', () => {
    const parsed = InventoryBalancesSchema.parse({
      storage_unit_id: HEX,
      collection_id: HEX,
      warehouse: [{ asset_id: '70810', amount: '5' }],
      marketplace: [{ asset_id: '70810', amount: '11' }],
      hangar: [],
      org_vaults: { [HEX]: [{ asset_id: '70810', amount: '2' }] },
    })
    // An indexer that predates item variants sends no scale: null, not a guess.
    expect(parsed.warehouse[0]).toEqual({
      assetId: '70810',
      amount: 5n,
      decimals: null,
      quantityKind: null,
    })
    expect(parsed.marketplace[0].amount).toBe(11n)
    expect(parsed.hangar).toEqual([])
    expect(parsed.orgVaults[HEX][0].amount).toBe(2n)
  })
})

describe('item quantity scale (decimals / quantityKind)', () => {
  it('passes a Mass balance’s decimals and kind through, amount unscaled', () => {
    const parsed = InventoryBalancesSchema.parse({
      storage_unit_id: HEX,
      collection_id: HEX,
      warehouse: [],
      marketplace: [],
      hangar: [
        {
          asset_id: '77811',
          amount: '2500000000',
          decimals: 9,
          quantity_kind: 'mass',
        },
        { asset_id: '70810', amount: '3', decimals: 0, quantity_kind: 'units' },
      ],
      org_vaults: {},
    })
    expect(parsed.hangar).toEqual([
      {
        assetId: '77811',
        amount: 2_500_000_000n,
        decimals: 9,
        quantityKind: 'mass',
      },
      { assetId: '70810', amount: 3n, decimals: 0, quantityKind: 'units' },
    ])
  })

  it('accepts camelCase quantityKind, explicit nulls and a new kind', () => {
    const balance = (extra: object) =>
      InventoryBalancesSchema.parse({
        storage_unit_id: HEX,
        collection_id: HEX,
        warehouse: [{ asset_id: '1', amount: '1', ...extra }],
        marketplace: [],
        hangar: [],
        org_vaults: {},
      }).warehouse[0]
    expect(balance({ decimals: 9, quantityKind: 'mass' })).toMatchObject({
      decimals: 9,
      quantityKind: 'mass',
    })
    expect(balance({ decimals: null, quantity_kind: null })).toMatchObject({
      decimals: null,
      quantityKind: null,
    })
    expect(balance({ decimals: 3, quantity_kind: 'volume' })).toMatchObject({
      decimals: 3,
      quantityKind: 'volume',
    })
  })

  it('carries the scale on item variants, search supply, sweepable and hauling items', () => {
    const variant = {
      asset_id: '77811',
      variant_id: '4',
      name: null,
      supply: '7000000000',
      storage_units: 2,
      last_seen_ms: 5,
      decimals: 9,
      quantity_kind: 'mass',
    }
    const page = ItemVariantsPageSchema.parse({
      type_id: '77811',
      name: 'Fuel',
      supply: '7000000000',
      variant_count: 1,
      as_of_ms: 5,
      variants: [variant],
      next_cursor: null,
      prev_cursor: null,
      decimals: 9,
      quantity_kind: 'mass',
    })
    expect(page).toMatchObject({ decimals: 9, quantityKind: 'mass' })
    expect(page.variants[0]).toMatchObject({
      supply: 7_000_000_000n,
      decimals: 9,
      quantityKind: 'mass',
    })

    const search = ItemSearchPageSchema.parse({
      data: [
        {
          asset_id: '77811',
          name: 'Fuel',
          symbol: null,
          mass: 1,
          recipes: [],
          supply: {
            supply: '7000000000',
            variant_count: 1,
            as_of_ms: 5,
            decimals: 9,
            quantity_kind: 'mass',
          },
          variants: [variant],
        },
      ],
    })
    expect(search.items[0].supply).toMatchObject({
      decimals: 9,
      quantityKind: 'mass',
    })
    expect(search.items[0].variants[0].quantityKind).toBe('mass')

    const sweep = SweepableSchema.parse({
      trading_account_id: HEX,
      as_of_checkpoint: null,
      pools: [],
      items: [
        {
          collection_id: HEX,
          asset_id: '77811',
          amount: '1',
          storage_unit_id: null,
          vault_config_id: null,
          decimals: 9,
          quantity_kind: 'mass',
        },
      ],
    })
    expect(sweep.items[0]).toMatchObject({ decimals: 9, quantityKind: 'mass' })

    const cargo = HaulingItemsSchema.parse({
      collection_id: HEX,
      asset_id: '70810',
      quantity: '4',
      hub_id: null,
      hub_name: null,
      verified: true,
    })
    expect(cargo).toMatchObject({ decimals: null, quantityKind: null })
  })
})

describe('order-status schemas', () => {
  it('parses an open-orders page (encoded_order_id optional)', () => {
    const parsed = OpenOrdersPageSchema.parse({
      data: [
        {
          pool_id: HEX,
          order_id: '170141211044891661156',
          side: 'buy',
          price: '1500',
          remaining_quantity: '7',
          filled_quantity: '3',
          expires_at: 1755043200000,
          updated_at: 1755043100000,
          asset_id: '77800',
          storage_unit_id: HEX,
          quote_asset_symbol: 'CRED',
          quote_asset_decimals: 9,
        },
      ],
      next_cursor: null,
    })
    expect(parsed.orders[0].side).toBe('buy')
    expect(parsed.orders[0].encodedOrderId).toBeUndefined()
    expect(parsed.orders[0].remainingQuantity).toBe(7n)
  })

  it('reads a good-til-cancelled open order as expiresAt null', () => {
    // The gateway sends `expires_at: null` for an order with no expiry, which
    // is what the SDK places by default (GTC_EXPIRE). Rejecting it would fail
    // the whole page for any account with one resting GTC order.
    const parsed = OpenOrdersPageSchema.parse({
      data: [
        {
          pool_id: HEX,
          order_id: '9',
          side: 'sell',
          price: '1500',
          remaining_quantity: '1',
          filled_quantity: '0',
          expires_at: null,
          updated_at: 1755043100000,
          asset_id: '77800',
          storage_unit_id: HEX,
          quote_asset_symbol: 'CRED',
          quote_asset_decimals: 9,
        },
      ],
      next_cursor: null,
    })
    expect(parsed.orders[0].expiresAt).toBeNull()
  })

  it('reads a private hub (no reported location) with null placement fields', () => {
    const parsed = HubLocationSchema.parse({
      hub_id: HEX,
      assembly_item_id: null,
      assembly_tenant: null,
      type_id: null,
      owner_cap_id: HEX,
      owner: null,
      solar_system: null,
      x: null,
      y: null,
      z: null,
      updated_at: 1755043100000,
      tx_digest: 'abc',
      is_public: false,
      region_id: null,
      solar_system_name: null,
    })
    expect(parsed).toMatchObject({
      hubId: HEX,
      assemblyItemId: null,
      solarSystemId: null,
      x: null,
      ownerCapId: HEX,
    })
  })

  it('parses a fills page', () => {
    const parsed = FillsPageSchema.parse({
      data: [
        {
          event_digest: 'abc:0',
          pool_id: HEX,
          order_id: '9',
          counterparty_trading_account_id: HEX,
          price: '1500',
          base_quantity: '2',
          quote_quantity: '3000',
          fee: '60',
          role: 'maker',
          taker_is_bid: true,
          filled_at: 1755043200000,
        },
      ],
      next_cursor: 'x',
    })
    expect(parsed.fills[0].quoteQuantity).toBe(3000n)
    expect(parsed.fills[0].fee).toBe(60n)
    expect(parsed.fills[0].role).toBe('maker')
  })

  it('parses a trades page', () => {
    const parsed = TradesPageSchema.parse({
      data: [
        {
          event_digest: 'abc:1',
          pool_id: HEX,
          order_id: '9',
          counterparty_trading_account_id: HEX,
          price: '1500',
          base_quantity: '2',
          quote_quantity: '3000',
          fee: '0',
          role: 'taker',
          side: 'sell',
          traded_at: 1755043200000,
          asset_id: '77800',
          storage_unit_id: HEX,
        },
      ],
      next_cursor: null,
    })
    expect(parsed.trades[0].side).toBe('sell')
    expect(parsed.trades[0].tradedAt).toBe(1755043200000)
  })
})

describe('parseWith', () => {
  it('wraps zod failures in a typed TriexClientError', () => {
    try {
      parseWith(HubVaultSchema, { nope: true }, 'hubVault')
      throw new Error('expected parseWith to throw')
    } catch (e) {
      expect(e).toBeInstanceOf(TriexClientError)
      expect((e as TriexClientError).code).toBe(TriexError.UnexpectedResponse)
      expect((e as TriexClientError).message).toContain('hubVault')
    }
  })
})
