import { z } from 'zod'
import { ORDER_STATUSES, ORDER_TYPES, bigintString, openEnum } from '../schemas'

/**
 * Zod schemas for the coin surface of the gateway, pinned against the
 * published swagger (`GET /v1/coins` → `CoinResponse[]`, vendored in
 * test/fixtures/gateway-openapi.json). Same conventions as `schemas.ts`:
 * snake_case wire → camelCase domain, raw on-chain integers → bigint,
 * timestamps → epoch-ms numbers. Supply figures are WHOLE coins (floats) on
 * the wire and stay numbers.
 */

/** A raw integer that may be null (empty side / never traded / unknown). */
const nullableBigint = bigintString.nullable()

/**
 * `CoinMarketResponse` — the coin's most active pool, appended when it has
 * one. The base coin is the coin this entry describes, so `CoinInfoSchema`
 * fills the `base*` fields from it. Fields the gateway stopped sending in
 * 2026-11 (`pool_name`, the base/quote names and the entry fee) are still
 * read when present but are null on the current contract — read fees from
 * `coins.tradeParams()` (the live `FeePolicy`).
 */
export const CoinMarketSchema = z
  .object({
    pool_id: z.string(),
    quote_asset_id: z.string().nullable(),
    quote_asset_symbol: z.string().nullable(),
    quote_asset_decimals: z.number().nullable(),
    best_bid: nullableBigint,
    best_ask: nullableBigint,
    last_price: nullableBigint,
    last_traded_at: z.number().nullable(),
    open_orders: z.number(),
    traders: z.number(),
    price_change_24h: z.number().nullable().optional(),
    // Dropped upstream in 2026-11; kept optional for older gateways.
    pool_name: z.string().nullable().optional(),
    quote_asset_name: z.string().nullable().optional(),
    fee: nullableBigint.optional(),
    fee_rate: z.number().nullable().optional(),
  })
  .transform((v) => ({
    /** The representative (most active) pool for this coin. */
    poolId: v.pool_id,
    poolName: v.pool_name ?? null,
    /** Fully-qualified quote coin type (CRED for permissionless pools). */
    quoteCoinType: v.quote_asset_id,
    quoteSymbol: v.quote_asset_symbol,
    quoteName: v.quote_asset_name ?? null,
    quoteDecimals: v.quote_asset_decimals,
    /**
     * Entry-tier TAKER rate, 1e9-scaled; null on the current contract. Order
     * funding reads the live `FeePolicy` on-chain (`coins.tradeParams`).
     */
    feeRateScaled: v.fee ?? null,
    /** `feeRateScaled / 1e9`; null on the current contract. */
    feeRate: v.fee_rate ?? null,
    /** Raw 1e9-scaled prices; null when that side is empty / never traded. */
    bestBid: v.best_bid,
    bestAsk: v.best_ask,
    lastPrice: v.last_price,
    /** Epoch ms of the last trade; null if never traded. */
    lastTradedAt: v.last_traded_at,
    openOrders: v.open_orders,
    traders: v.traders,
    /** 24h price change as a fraction (0.0372 = +3.72%); null if unknown. */
    priceChange24h: v.price_change_24h ?? null,
  }))

export const CoinTreasuryHoldingSchema = z
  .object({
    address: z.string(),
    label: z.string().nullable(),
    type: z.string(),
    amount: z.number(),
  })
  .transform((v) => ({
    address: v.address,
    label: v.label,
    /** Holding kind, e.g. treasury / team / vesting / locked. */
    type: v.type,
    /** Whole coins. */
    amount: v.amount,
  }))

export const CoinMintPolicySchema = z
  .object({
    kind: z.enum(['fixed', 'mintable']),
    capped: z.boolean().nullable().optional(),
  })
  .transform((v) => ({ kind: v.kind, capped: v.capped ?? null }))

/** `CoinResponse` — one coin from the token registry, pooled or not. */
export const CoinInfoSchema = z
  .object({
    coin_type: z.string(),
    symbol: z.string().nullable(),
    name: z.string().nullable(),
    decimals: z.number().nullable(),
    icon_url: z.string().nullable(),
    total_supply: z.number().nullable(),
    circulating: z.number().nullable(),
    treasury_holdings: z.array(CoinTreasuryHoldingSchema).nullable(),
    max_supply: z.number().nullable(),
    mint_policy: CoinMintPolicySchema.nullable(),
    immutable: z.boolean().nullable(),
    upgradeable: z.boolean().nullable(),
    // Not on the 2026-11 contract; kept for older gateways.
    verified: z.boolean().nullish(),
    market: CoinMarketSchema.nullable(),
  })
  .transform((v) => ({
    coinType: v.coin_type,
    symbol: v.symbol,
    name: v.name,
    decimals: v.decimals,
    iconUrl: v.icon_url,
    /** Whole coins. */
    totalSupply: v.total_supply,
    /** Whole coins: total minus known treasury holdings. */
    circulating: v.circulating,
    treasuryHoldings: v.treasury_holdings,
    /** Whole coins; null when uncapped. */
    maxSupply: v.max_supply,
    mintPolicy: v.mint_policy,
    /** Metadata cap deleted — metadata can no longer change. */
    immutable: v.immutable,
    upgradeable: v.upgradeable,
    /** Supply facts were read from chain; null when not reported. */
    verified: v.verified ?? null,
    /** The coin's pool (usually vs CRED); null when it has none. */
    market: v.market
      ? {
          ...v.market,
          /** The coin this entry describes is the pool's base. */
          baseCoinType: v.coin_type,
          baseSymbol: v.symbol,
          baseName: v.name,
          baseDecimals: v.decimals,
        }
      : null,
  }))

export const CoinListSchema = z.array(CoinInfoSchema)

// ─── Indexed coin-pool reads (Voidwire `/trading/v1/coin-pools/…`) ──────────
//
// The same `Pool<Base, Quote>` markets the fullnode reads cover, as the
// indexer sees them: market-wide lists, history and order lookups that the
// chain cannot answer cheaply. Prices are raw, scaled by the pool's
// `priceScaling` (1e9); quantities are raw base units — except on the public
// tape (`CoinRecentTradeSchema`), which carries human-readable decimals next
// to the raw values.

/** Base/quote coin fields every coin-pool row carries. */
const pairShape = {
  base_asset_id: z.string(),
  base_asset_symbol: z.string().nullable(),
  base_asset_name: z.string().nullable(),
  base_asset_decimals: z.number(),
  quote_asset_id: z.string(),
  quote_asset_symbol: z.string().nullable(),
  quote_asset_name: z.string().nullable(),
  quote_asset_decimals: z.number(),
}

type PairWire = z.output<z.ZodObject<typeof pairShape>>

function pair(v: PairWire) {
  return {
    /** Fully-qualified base coin type. */
    baseCoinType: v.base_asset_id,
    baseSymbol: v.base_asset_symbol,
    baseName: v.base_asset_name,
    baseDecimals: v.base_asset_decimals,
    /** Fully-qualified quote coin type. */
    quoteCoinType: v.quote_asset_id,
    quoteSymbol: v.quote_asset_symbol,
    quoteName: v.quote_asset_name,
    quoteDecimals: v.quote_asset_decimals,
  }
}

/** One coin market from `GET /v1/coin-pools/discovery`, deepest books first. */
export const CoinPoolMarketSchema = z
  .object({
    ...pairShape,
    pool_id: z.string(),
    pool_name: z.string().nullable(),
    fee: nullableBigint,
    fee_rate: z.number().nullable(),
    maker_fee: nullableBigint.optional(),
    maker_fee_rate: z.number().nullable().optional(),
    best_bid: nullableBigint,
    best_ask: nullableBigint,
    open_orders: z.number(),
    traders: z.number(),
    last_price: nullableBigint,
    last_traded_at: z.number().nullable().optional(),
  })
  .transform((v) => ({
    poolId: v.pool_id,
    poolName: v.pool_name,
    ...pair(v),
    /** Entry-tier taker rate, 1e9-scaled; null if unknown. */
    feeRateScaled: v.fee,
    feeRate: v.fee_rate,
    /** Entry-tier maker rate, 1e9-scaled; null if unknown. */
    makerFeeRateScaled: v.maker_fee ?? null,
    makerFeeRate: v.maker_fee_rate ?? null,
    /** Raw 1e9-scaled prices; null when that side is empty. */
    bestBid: v.best_bid,
    bestAsk: v.best_ask,
    /** Orders resting on the book. */
    openOrders: v.open_orders,
    /** Distinct accounts with orders resting. */
    traders: v.traders,
    /** Raw price of the last trade; null if never traded. */
    lastPrice: v.last_price,
    /** Epoch ms of the last trade; null if never traded. */
    lastTradedAt: v.last_traded_at ?? null,
  }))

export const CoinPoolMarketPageSchema = z
  .object({
    data: z.array(CoinPoolMarketSchema),
    next_cursor: z.string().nullable(),
  })
  .transform((v) => ({ markets: v.data, nextCursor: v.next_cursor }))

/** Fields of one resting coin-pool order. */
const bookOrderShape = {
  pool_id: z.string(),
  order_id: z.string(),
  encoded_order_id: z.string().optional(),
  side: z.enum(['buy', 'sell']),
  price: bigintString,
  remaining_quantity: bigintString,
  filled_quantity: bigintString,
  // Null for a good-til-cancelled order on some gateways.
  expires_at: z.number().nullable(),
  updated_at: z.number(),
}

type BookOrderWire = z.output<z.ZodObject<typeof bookOrderShape>>

function bookOrder(v: BookOrderWire) {
  return {
    poolId: v.pool_id,
    orderId: v.order_id,
    encodedOrderId: v.encoded_order_id ?? null,
    side: v.side,
    /** Raw price, 1e9-scaled. */
    price: v.price,
    /** Raw base units still resting. */
    remainingQuantity: v.remaining_quantity,
    filledQuantity: v.filled_quantity,
    /** Epoch ms; null for good-til-cancelled. */
    expiresAt: v.expires_at,
    updatedAt: v.updated_at,
  }
}

/** One resting order on an indexed coin book. */
export const CoinIndexedOrderSchema = z
  .object(bookOrderShape)
  .transform(bookOrder)

/** `GET /v1/coin-pools/{pool_id}/orderbook` — bids high→low, asks low→high. */
export const CoinIndexedOrderbookSchema = z.object({
  bids: z.array(CoinIndexedOrderSchema),
  asks: z.array(CoinIndexedOrderSchema),
})

/** A resting order on any coin book, with its pair and owner. */
export const CoinMarketOrderSchema = z
  .object({
    ...bookOrderShape,
    ...pairShape,
    trading_account_id: z.string(),
    trader_address: z.string().nullable(),
    trader_name: z.string().nullable(),
  })
  .transform((v) => ({
    ...bookOrder(v),
    ...pair(v),
    tradingAccountId: v.trading_account_id,
    /** Wallet behind the trading account; null when unresolved. */
    traderAddress: v.trader_address,
    /** Character or organization name; null when unresolved. */
    traderName: v.trader_name,
  }))

export const CoinMarketOrderPageSchema = z
  .object({
    data: z.array(CoinMarketOrderSchema),
    next_cursor: z.string().nullable(),
  })
  .transform((v) => ({ orders: v.data, nextCursor: v.next_cursor }))

/** One of a trading account's resting coin orders, with its pair. */
export const CoinAccountOrderSchema = z
  .object({ ...bookOrderShape, ...pairShape })
  .transform((v) => ({ ...bookOrder(v), ...pair(v) }))

export const CoinAccountOrderPageSchema = z
  .object({
    data: z.array(CoinAccountOrderSchema),
    next_cursor: z.string().nullable(),
  })
  .transform((v) => ({ orders: v.data, nextCursor: v.next_cursor }))

const orderType = openEnum(ORDER_TYPES)

/**
 * One trade on the coin-market tape (`GET /v1/coin-pools/trades/recent`).
 * `price`, `quantity` and `feeAmount` are HUMAN-READABLE decimal strings;
 * `priceRaw` / `quantityRaw` are the raw integers.
 */
export const CoinRecentTradeSchema = z
  .object({
    ...pairShape,
    pool_id: z.string(),
    price: z.string(),
    quantity: z.string(),
    side: z.enum(['buy', 'sell']),
    order_type: orderType.nullable(),
    traded_at: z.number(),
    tx_digest: z.string(),
    fee_rate_bps: z.number(),
    fee_amount: z.string(),
    price_raw: bigintString,
    quantity_raw: bigintString,
  })
  .transform((v) => ({
    poolId: v.pool_id,
    ...pair(v),
    /** Human-readable quote per base. */
    price: v.price,
    /** Human-readable base quantity. */
    quantity: v.quantity,
    /** The TAKER's side. */
    side: v.side,
    orderType: v.order_type,
    tradedAt: v.traded_at,
    txDigest: v.tx_digest,
    /** The fill's effective taker rate, basis points. */
    feeRateBps: v.fee_rate_bps,
    /** Human-readable fee, quote units. */
    feeAmount: v.fee_amount,
    /** Raw price, 1e9-scaled. */
    priceRaw: v.price_raw,
    /** Raw base units. */
    quantityRaw: v.quantity_raw,
  }))

export const CoinRecentTradePageSchema = z
  .object({
    data: z.array(CoinRecentTradeSchema),
    next_cursor: z.string().nullable(),
  })
  .transform((v) => ({
    trades: v.data,
    /** Epoch-ms bound for the next (older) page — pass it back as `before`. */
    nextCursor: v.next_cursor,
  }))

/** `GET /v1/coin-pools/{pool_id}/metadata` — pair, sizes, fees, scaling. */
export const CoinPoolMetadataSchema = z
  .object({
    ...pairShape,
    pool_id: z.string(),
    pool_name: z.string().nullable(),
    min_size: nullableBigint,
    lot_size: nullableBigint,
    tick_size: nullableBigint,
    fee: nullableBigint,
    fee_rate: z.number().nullable(),
    maker_fee: nullableBigint.optional(),
    maker_fee_rate: z.number().nullable().optional(),
    price_scaling: bigintString,
  })
  .transform((v) => ({
    poolId: v.pool_id,
    poolName: v.pool_name,
    ...pair(v),
    /** Raw base units; null when not indexed. */
    minSize: v.min_size,
    lotSize: v.lot_size,
    tickSize: v.tick_size,
    /** Entry-tier taker rate, 1e9-scaled; null if unknown. */
    feeRateScaled: v.fee,
    feeRate: v.fee_rate,
    makerFeeRateScaled: v.maker_fee ?? null,
    makerFeeRate: v.maker_fee_rate ?? null,
    /** Divisor for raw prices (1e9). */
    priceScaling: v.price_scaling,
  }))

const CoinOrderAssetSchema = z
  .object({
    type_string: z.string(),
    symbol: z.string().nullable(),
    name: z.string().nullable(),
    decimals: z.number(),
  })
  .transform((v) => ({
    coinType: v.type_string,
    symbol: v.symbol,
    name: v.name,
    decimals: v.decimals,
  }))

const CoinOrderFillSchema = z
  .object({
    event_digest: z.string(),
    price: bigintString,
    base_quantity: bigintString,
    quote_quantity: bigintString,
    fee: bigintString,
    role: z.enum(['maker', 'taker']),
    counterparty_trading_account_id: z.string(),
    traded_at: z.number(),
  })
  .transform((v) => ({
    eventDigest: v.event_digest,
    price: v.price,
    baseQuantity: v.base_quantity,
    quoteQuantity: v.quote_quantity,
    /** Fee THIS order paid on the fill, raw quote units. */
    fee: v.fee,
    role: v.role,
    counterpartyTradingAccountId: v.counterparty_trading_account_id,
    tradedAt: v.traded_at,
  }))

/**
 * `GET /v1/coin-pools/{pool_id}/orders/{order_id}` — one coin order, whatever
 * became of it, with its fill history.
 */
export const CoinOrderDetailSchema = z
  .object({
    order_id: z.string(),
    pool_id: z.string(),
    pool_name: z.string().nullable(),
    side: z.enum(['buy', 'sell']),
    order_type: orderType.nullable(),
    status: openEnum(ORDER_STATUSES),
    price: bigintString,
    quantity: bigintString,
    remaining_quantity: bigintString,
    filled_quantity: bigintString,
    expires_at: z.number().nullable(),
    updated_at: z.number(),
    trading_account_id: z.string(),
    base_asset: CoinOrderAssetSchema,
    quote_asset: CoinOrderAssetSchema,
    fills: z.array(CoinOrderFillSchema),
  })
  .transform((v) => ({
    orderId: v.order_id,
    poolId: v.pool_id,
    poolName: v.pool_name,
    side: v.side,
    orderType: v.order_type,
    status: v.status,
    /** Raw price, 1e9-scaled. */
    price: v.price,
    /** Original quantity (= remaining + filled), raw base units. */
    quantity: v.quantity,
    remainingQuantity: v.remaining_quantity,
    filledQuantity: v.filled_quantity,
    /** Epoch ms; null for good-til-cancelled. */
    expiresAt: v.expires_at,
    updatedAt: v.updated_at,
    tradingAccountId: v.trading_account_id,
    baseAsset: v.base_asset,
    quoteAsset: v.quote_asset,
    /** Oldest first; empty for an order with no fills. */
    fills: v.fills,
  }))

/** One coin trade from a trading account's perspective, with its pair. */
export const CoinAccountTradeSchema = z
  .object({
    ...pairShape,
    event_digest: z.string(),
    pool_id: z.string(),
    order_id: z.string(),
    counterparty_trading_account_id: z.string(),
    price: bigintString,
    base_quantity: bigintString,
    quote_quantity: bigintString,
    fee: bigintString,
    role: z.enum(['maker', 'taker']),
    side: z.enum(['buy', 'sell']),
    traded_at: z.number(),
  })
  .transform((v) => ({
    eventDigest: v.event_digest,
    poolId: v.pool_id,
    orderId: v.order_id,
    ...pair(v),
    counterpartyTradingAccountId: v.counterparty_trading_account_id,
    /** Raw price, 1e9-scaled. */
    price: v.price,
    baseQuantity: v.base_quantity,
    quoteQuantity: v.quote_quantity,
    /** Fee this account paid, raw quote units. */
    fee: v.fee,
    role: v.role,
    /** This account's side of the trade. */
    side: v.side,
    tradedAt: v.traded_at,
  }))

export const CoinAccountTradePageSchema = z
  .object({
    data: z.array(CoinAccountTradeSchema),
    next_cursor: z.string().nullable(),
  })
  .transform((v) => ({ trades: v.data, nextCursor: v.next_cursor }))
