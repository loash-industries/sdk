import type { z } from 'zod'
import type { BookLevel } from '../book'
import type { OrderSide, TxResult } from '../types'
import type {
  CoinAccountOrderPageSchema,
  CoinAccountOrderSchema,
  CoinAccountTradePageSchema,
  CoinAccountTradeSchema,
  CoinIndexedOrderSchema,
  CoinIndexedOrderbookSchema,
  CoinInfoSchema,
  CoinMarketOrderPageSchema,
  CoinMarketOrderSchema,
  CoinMarketSchema,
  CoinMintPolicySchema,
  CoinOrderDetailSchema,
  CoinPoolMarketPageSchema,
  CoinPoolMarketSchema,
  CoinPoolMetadataSchema,
  CoinRecentTradePageSchema,
  CoinRecentTradeSchema,
  CoinTreasuryHoldingSchema,
} from './schemas'

// ─── On-chain order shape ────────────────────────────────────────────────────
// Read from the chain by `@trinaryex/markets` (coins/onchain), declared here
// because `CoinOrderbook` below embeds it.

/** Order status codes (`constants::LIVE` … `EXPIRED`). */
export const COIN_ORDER_STATUS = [
  'live',
  'partially_filled',
  'filled',
  'canceled',
  'expired',
] as const

/** One resting coin-pool order (raw units). */
export interface CoinBookOrder {
  /** Move `u128` order id as a decimal string (exceeds 2^53). */
  orderId: string
  tradingAccountId: string
  isBid: boolean
  /** Raw 1e9-scaled price. */
  price: bigint
  /** Original quantity (base). */
  quantity: bigint
  filledQuantity: bigint
  remainingQuantity: bigint
  /** Epoch ms; MAX_U64 = good-til-cancelled. */
  expireTimestamp: bigint
  /** Maker rate snapshotted at placement, whole basis points. */
  makerFeeBps: number
  cancelRetentionBps: number
  status: (typeof COIN_ORDER_STATUS)[number] | 'unknown'
  /** Sui epoch the order was placed in. */
  epoch: bigint
}

// ─── Indexer shapes (inferred from the pinned wire schemas) ─────────────────

export type CoinInfo = z.output<typeof CoinInfoSchema>
export type CoinMarket = z.output<typeof CoinMarketSchema>
export type CoinTreasuryHolding = z.output<typeof CoinTreasuryHoldingSchema>
export type CoinMintPolicy = z.output<typeof CoinMintPolicySchema>

// ─── Pool selection ──────────────────────────────────────────────────────────

/**
 * Which coin pool a call targets. Give `poolId`, or `baseCoinType` (with
 * `quoteCoinType`, default CRED), or all three to skip every lookup. Coin
 * types are fully-qualified Move types (`0x…::module::NAME`).
 */
export interface CoinPoolSelector {
  poolId?: string
  baseCoinType?: string
  /** Defaults to the network's CRED type. */
  quoteCoinType?: string
}

/** A resolved coin pool: its id and its `<Base, Quote>` type arguments. */
export interface CoinPool {
  poolId: string
  baseCoinType: string
  quoteCoinType: string
}

// ─── Reads ───────────────────────────────────────────────────────────────────

export interface CoinOrderbook extends CoinPool {
  /** Resting bids, best (highest) first, expired orders excluded. */
  bids: CoinBookOrder[]
  /** Resting asks, best (lowest) first, expired orders excluded. */
  asks: CoinBookOrder[]
  /** `bids` aggregated by price, book order. */
  bidLevels: BookLevel[]
  /** `asks` aggregated by price, book order. */
  askLevels: BookLevel[]
  /** More bids rest beyond the requested depth. */
  hasMoreBids: boolean
  hasMoreAsks: boolean
}

export interface CoinOrderbookParams extends CoinPoolSelector {
  /** Orders to read per side (default 100). */
  depth?: number
}

export interface CoinAccountParams extends CoinPoolSelector {
  /**
   * Trading account to read. `TriexClient` defaults to the player's own;
   * `ReadOnlyClient` requires it.
   */
  tradingAccountId?: string
}

export interface CoinTradeParamsParams extends CoinPoolSelector {
  /** Also resolve this account's own tier and rates. */
  tradingAccountId?: string
}

/** Dry-run of a wallet swap against the live book (no state change). */
export interface CoinSwapQuoteParams extends CoinPoolSelector {
  /** `buy` spends quote for base; `sell` spends base for quote. */
  side: OrderSide
  /** Raw amount of the coin being spent (quote for buys, base for sells). */
  amountIn: bigint
  /**
   * Price at this account's tier (`get_quantity_out_for_account`). Omit to
   * price at the entry rung — what `coins.swap` is actually charged.
   */
  tradingAccountId?: string
}

export interface CoinSwapQuote {
  side: OrderSide
  amountIn: bigint
  /** Net received: base for buys, quote after the taker fee for sells. */
  amountOut: bigint
  /** Part of `amountIn` the book could not absorb (returned to you). */
  unspent: bigint
}

export interface CoinMarketEstimateParams extends CoinPoolSelector {
  side: OrderSide
  /** Base quantity of the market order. */
  quantity: bigint
  /** Book depth to walk (default 100 = `COIN_MAX_FILLS`). */
  depth?: number
  /**
   * Taker rate (1e9-scaled) to price at. Defaults to the conservative
   * entry-rung taker rate (max of active and staged schedules).
   */
  takerFeeRateScaled?: bigint
}

export interface CoinBalancesParams {
  coinType: string
  /** Defaults to the configured player (`TriexClient`). */
  address?: string
}

/** One coin's balances for a player (fullnode, head-current). */
export interface CoinBalances {
  coinType: string
  /** Held as wallet `Coin` objects (raw). */
  wallet: bigint
  /** Held inside the trading account (raw); 0n when none exists. */
  tradingAccount: bigint
  tradingAccountId: string | null
}

// ─── Writes ──────────────────────────────────────────────────────────────────

export interface CoinDepositParams {
  coinType: string
  amount: bigint
}

export interface CoinWithdrawParams {
  coinType: string
  /** Omit to withdraw the whole balance. */
  amount?: bigint
}

export interface CoinLimitOrderParams extends CoinPoolSelector {
  side: OrderSide
  /** Raw 1e9-scaled price (see `coinPriceToRaw`). */
  price: bigint
  /** Base quantity (raw); ≥ `coinMinOrderQuantity(price)`. */
  quantity: bigint
  /** Epoch ms; defaults to good-til-cancelled (MAX_U64). */
  expireAt?: bigint
  /** 0 = none (default), 1 = IOC, 2 = FOK, 3 = POST_ONLY. */
  orderType?: number
  /** 0 = allowed (default), 1 = cancel taker, 2 = cancel maker. */
  selfMatchingOption?: number
  /**
   * Override the quote held for a bid. Defaults to
   * `computeCoinBidDeposit(price, quantity, conservativeBidFeeRate(...))`.
   */
  quoteDeposit?: bigint
}

export interface CoinMarketOrderParams extends CoinPoolSelector {
  side: OrderSide
  /** Base quantity (raw). */
  quantity: bigint
  /**
   * Quote held for a market BUY (cost incl. taker fee). Defaults to the exact
   * cost against the current on-chain book (`estimateMarket(...).totalQuote`);
   * if the book moves against you the order aborts and rolls back — pass
   * extra headroom here to tolerate that. Unspent quote stays in the account.
   */
  quoteBudget?: bigint
  /** 0 = allowed (default), 1 = cancel taker, 2 = cancel maker. */
  selfMatchingOption?: number
}

export interface CoinSwapParams extends CoinPoolSelector {
  /** `buy` spends quote for base; `sell` spends base for quote. */
  side: OrderSide
  /** Raw amount of the coin being spent, taken from the wallet. */
  amountIn: bigint
  /**
   * Minimum output or the swap aborts. Defaults to the dry-run output less
   * `slippageBps`.
   */
  minOut?: bigint
  /** Tolerance applied to the dry-run when `minOut` is omitted (default 50). */
  slippageBps?: number
}

export interface CoinSwapResult extends TxResult {
  /** The `minOut` the swap enforced. */
  minOut: bigint
}

export interface CoinCancelOrderParams extends CoinPoolSelector {
  /** Move `u128` order id (decimal string or bigint). */
  orderId: bigint | string
}

export interface CoinCancelOrdersParams extends CoinPoolSelector {
  orderIds: Array<bigint | string>
}

/**
 * `coins.cleanExpired` — sweep expired orders off one coin pool (Cycle 8,
 * permissionless).
 */
export interface CoinCleanExpiredOrdersParams extends CoinPoolSelector {
  /**
   * Move `u128` order ids, at most 100. Ids not on the book or not yet
   * expired are skipped, not aborted on.
   */
  orderIds: Array<bigint | string>
}

export interface CoinModifyOrderParams extends CoinCancelOrderParams {
  /** New total quantity: < original, > filled. */
  newQuantity: bigint
}

export interface CoinClaimSettledParams {
  /** Pools to settle from, in one PTB. */
  pools: CoinPoolSelector[]
  /**
   * Also sweep these coin types from the trading account to the wallet after
   * settling (`withdraw_all<T>` each).
   */
  withdrawCoinTypes?: string[]
}

export interface CreateCoinPoolParams {
  baseCoinType: string
  /** Defaults to CRED (the registry-approved quote). */
  quoteCoinType?: string
}

export interface CreateCoinPoolResult extends TxResult {
  /** The new pool's id, when the executor surfaced created objects. */
  poolId: string | null
}

// ─── Indexed coin-pool reads (Voidwire only) ─────────────────────────────────

export type CoinPoolMarket = z.output<typeof CoinPoolMarketSchema>
export type CoinPoolMarketPage = z.output<typeof CoinPoolMarketPageSchema>
export type CoinIndexedOrder = z.output<typeof CoinIndexedOrderSchema>
export type CoinIndexedOrderbook = z.output<typeof CoinIndexedOrderbookSchema>
export type CoinMarketOrder = z.output<typeof CoinMarketOrderSchema>
export type CoinMarketOrderPage = z.output<typeof CoinMarketOrderPageSchema>
export type CoinAccountOrder = z.output<typeof CoinAccountOrderSchema>
export type CoinAccountOrderPage = z.output<typeof CoinAccountOrderPageSchema>
export type CoinRecentTrade = z.output<typeof CoinRecentTradeSchema>
export type CoinRecentTradePage = z.output<typeof CoinRecentTradePageSchema>
export type CoinPoolMetadata = z.output<typeof CoinPoolMetadataSchema>
export type CoinOrderDetail = z.output<typeof CoinOrderDetailSchema>
export type CoinAccountTrade = z.output<typeof CoinAccountTradeSchema>
export type CoinAccountTradePage = z.output<typeof CoinAccountTradePageSchema>

/** Cursor paging over the coin-market list. */
export interface CoinMarketsParams {
  cursor?: string
  limit?: number
}

/** Resting orders across every coin book; filters compose. */
export interface CoinMarketOrdersParams {
  cursor?: string
  limit?: number
  /** Only this trading account's orders. */
  tradingAccountId?: string
  /** Only this pool's orders. */
  poolId?: string
  /** Only markets with this coin as base or quote. */
  coinType?: string
  side?: 'buy' | 'sell' | 'both'
  minCheckpoint?: bigint | string
}

/** Epoch-ms paging: pass a page's `nextCursor` back as `before`. */
export interface CoinHistoryParams {
  before?: number
  after?: number
  limit?: number
}

/** The coin-market tape, optionally for one pool. */
export interface CoinRecentTradesParams extends CoinHistoryParams {
  poolId?: string
}

/** One coin order by pool and id. */
export interface CoinOrderLookupParams {
  poolId: string
  /** Order id (u128) as a bigint or decimal / 0x-hex string. */
  orderId: bigint | string
}

/** A trading account's coin fills. */
export interface CoinFillsParams extends CoinHistoryParams {
  /** `TriexClient` defaults to the player's own account. */
  tradingAccountId?: string
  poolId?: string
  /** The account's role in the fill. */
  side?: 'maker' | 'taker' | 'all'
  minCheckpoint?: bigint | string
}

/** A trading account's coin trades. */
export interface CoinTradesParams extends CoinHistoryParams {
  /** `TriexClient` defaults to the player's own account. */
  tradingAccountId?: string
  /** The account's role in the trade. */
  side?: 'maker' | 'taker' | 'all'
  /** Only trades with this base coin type. */
  baseCoinType?: string
  minCheckpoint?: bigint | string
}

/** A trading account's resting coin orders across every pool. */
export interface CoinAccountOrdersParams extends CoinHistoryParams {
  minCheckpoint?: bigint | string
}
