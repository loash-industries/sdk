import { z } from 'zod'
import { ok } from '../result.js'
import {
  big,
  bigOpt,
  coinPoolSelectorShape,
  coinType,
  historyPagingShape,
  locationPagingShape,
  minCheckpointShape,
  objectId,
  orderSide,
  suiAddress,
  u128,
  u64,
} from '../schemas.js'
import type { ToolDef } from './types.js'

/**
 * Coin-pool (currency-pair) market reads — `triex::pool::Pool<Base, Quote>`,
 * a CLOB between two Move coin types, as opposed to the item markets the
 * `market_*` tools read.
 *
 * Two sources. `coins_list` and the history / market-wide tools
 * (`coins_markets`, `coins_market_orders`, `coins_recent_trades`,
 * `coins_pool_metadata`, `coins_order`, `coins_fills`, `coins_trades`) are
 * indexer reads — the coin-pool routes are Voidwire-only. Books, an account's
 * orders and state, fees and quotes are head-current fullnode simulations,
 * served through the shared, credential-free Sui client the read client
 * carries.
 *
 * Units: every amount is RAW base units of its coin as a decimal string, and
 * prices are 1e9-scaled raw (`quote = floor(base × price / 1e9)`), not the
 * item markets' CRED-per-item.
 */

const tradingAccountId = objectId.describe(
  'TradingAccount object id — from account_resolve.',
)

export const coinTools: ToolDef[] = [
  {
    name: 'coins_list',
    title: 'List coins',
    description:
      'Every coin in the token registry with supply facts and, when it has one, its pool’s market summary (pool id, base/quote coin types and decimals, best bid/ask, last price, entry taker rate) — pooled coins first, most active first. The entry point for coin trading: it turns a symbol into the coin type and pool id every other coins_* and prepare_coin_* tool takes. Supply figures are whole coins; prices and rates are raw 1e9-scaled decimal strings and display-only — use coins_trade_params for live fees.',
    kind: 'read',
    sdkPath: 'coins.list',
    inputShape: {
      coinTypes: z
        .array(coinType)
        .min(1)
        .max(200)
        .optional()
        .describe('Restrict to these coin types (max 200). Omit for all.'),
    },
    handler: async (ctx, args) =>
      ok(
        await ctx
          .readClient()
          .coins.list(args.coinTypes ? { coinTypes: args.coinTypes } : {}),
      ),
  },
  {
    name: 'coins_orderbook',
    title: 'Read a coin order book',
    description:
      'The resting book of one coin pool, read on-chain: bids and asks best-first (expired orders excluded) with order ids, plus per-price levels and whether more rests beyond the depth read. Also echoes the resolved poolId and coin types. Prices are 1e9-scaled raw, quantities raw base units. Use before sizing a coin limit or market order.',
    kind: 'read',
    sdkPath: 'coins.orderbook',
    inputShape: {
      ...coinPoolSelectorShape,
      depth: z
        .number()
        .int()
        .positive()
        .max(1000)
        .optional()
        .describe('Orders to read per side (default 100).'),
    },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.orderbook(args)),
  },
  {
    name: 'coins_trade_params',
    title: 'Read coin-pool fees',
    description:
      'Live fee state of one coin pool from the on-chain FeePolicy: the pool’s fee class, entry-rung taker/maker rates, the staged schedule and the epoch it takes over, and the share of a bid’s maker-fee escrow kept on cancel. With tradingAccountId, also that account’s tier, turnover and rates. Rates are 1e9-scaled (11000000 = 1.10%). prepare_coin_limit_order funds bids from exactly these rates.',
    kind: 'read',
    sdkPath: 'coins.tradeParams',
    inputShape: {
      ...coinPoolSelectorShape,
      tradingAccountId: tradingAccountId
        .optional()
        .describe('Also resolve this trading account’s own tier and rates.'),
    },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.tradeParams(args)),
  },
  {
    name: 'coins_quote',
    title: 'Quote a coin swap',
    description:
      'Dry-run a wallet swap against the live book, fees included: what amountIn buys (side "buy", spending quote) or sells for (side "sell", spending base), and how much of it the book could not absorb. Priced at the entry rung — exactly what prepare_coin_swap is charged — unless tradingAccountId is given. Raw base units as decimal strings; nothing executes.',
    kind: 'read',
    sdkPath: 'coins.quote',
    inputShape: {
      ...coinPoolSelectorShape,
      side: orderSide.describe(
        '"buy" spends quote for base; "sell" the reverse.',
      ),
      amountIn: u64.describe(
        'Raw amount of the coin being spent: quote for buys, base for sells.',
      ),
      tradingAccountId: tradingAccountId
        .optional()
        .describe(
          'Price at this account’s fee tier instead of the entry rung.',
        ),
    },
    handler: async (ctx, args) =>
      ok(
        await ctx
          .readClient()
          .coins.quote({ ...args, amountIn: big(args.amountIn) }),
      ),
  },
  {
    name: 'coins_estimate_market',
    title: 'Estimate a coin market order',
    description:
      'Price a coin market order of `quantity` base against the live book exactly as matching will: filled quantity, gross quote, taker fee, average price, and totalQuote — for a buy, the quote the trading account must hold (pass it as quoteBudget to prepare_coin_market_order); for a sell, what it nets. Raw units; prices 1e9-scaled.',
    kind: 'read',
    sdkPath: 'coins.estimateMarket',
    inputShape: {
      ...coinPoolSelectorShape,
      side: orderSide,
      quantity: u64.describe('Base quantity of the market order, raw units.'),
      depth: z
        .number()
        .int()
        .positive()
        .max(1000)
        .optional()
        .describe('Book depth to walk (default 100, the matching limit).'),
      takerFeeRateScaled: u64
        .optional()
        .describe(
          'Taker rate to price at, 1e9-scaled. Defaults to the conservative entry-rung rate.',
        ),
    },
    handler: async (ctx, args) =>
      ok(
        await ctx.readClient().coins.estimateMarket({
          ...args,
          quantity: big(args.quantity),
          takerFeeRateScaled: bigOpt(args.takerFeeRateScaled),
        }),
      ),
  },
  {
    name: 'coins_open_orders',
    title: 'List coin open orders',
    description:
      'A trading account’s resting orders in one coin pool, read on-chain — order ids (u128 decimal strings), price, original/filled/remaining quantity, expiry. Empty when it has none. These ids feed prepare_coin_cancel_order and prepare_coin_modify_order.',
    kind: 'read',
    sdkPath: 'coins.openOrders',
    inputShape: { ...coinPoolSelectorShape, tradingAccountId },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.openOrders(args)),
  },
  {
    name: 'coins_account',
    title: 'Read coin-pool account state',
    description:
      'A trading account’s state in one coin pool: open order ids, taker/maker volume, settled balances (claimable now via prepare_coin_claim_settled), owed balances, and what its open orders lock. Null when the account has never traded in this pool. Raw base units as decimal strings.',
    kind: 'read',
    sdkPath: 'coins.account',
    inputShape: { ...coinPoolSelectorShape, tradingAccountId },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.account(args)),
  },
  {
    name: 'coins_balances',
    title: 'Check coin balances',
    description:
      'Any coin held by an address: loose in the wallet, and deposited inside its trading account — the any-coin form of account_currency_balances. Works for an address with no trading account (tradingAccount "0", tradingAccountId null). Head-current from the fullnode; raw base units as decimal strings.',
    kind: 'read',
    sdkPath: 'coins.balances',
    inputShape: {
      coinType: coinType.describe('Coin type to read, e.g. "0x2::sui::SUI".'),
      address: suiAddress.describe('Sui address whose balances to read.'),
    },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.balances(args)),
  },
  {
    name: 'coins_markets',
    title: 'List coin markets',
    description:
      'Every coin market from the indexer, deepest books first: pool id and name, base/quote coin types, symbols and decimals, entry taker/maker fees (1e9-scaled), best bid/ask and last price (raw, 1e9-scaled), resting orders and traders, last trade time. The market-wide view coins_list gives per coin. Page by passing nextCursor back as cursor. Voidwire only (NotOnGateway on the Trinary Exchange gateway). Costs 50 CU per page.',
    kind: 'read',
    sdkPath: 'coins.markets',
    inputShape: { ...locationPagingShape },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.markets(args)),
  },
  {
    name: 'coins_market_orders',
    title: 'List resting coin orders',
    description:
      'Orders resting on every coin book (or one, with poolId), newest activity first, from the indexer — each with its pair and its owner: tradingAccountId, traderAddress and traderName (character or organization). Filter by tradingAccountId, poolId, coinType (either side of the pair) and side. Raw 1e9-scaled prices, raw base-unit quantities. coins_open_orders is the head-current on-chain read for one account in one pool. Page by passing nextCursor back as cursor. Voidwire only. Costs 50 CU per page.',
    kind: 'read',
    sdkPath: 'coins.marketOrders',
    inputShape: {
      tradingAccountId: tradingAccountId
        .optional()
        .describe('Only this trading account’s orders.'),
      poolId: objectId.optional().describe('Only this coin pool’s orders.'),
      coinType: coinType
        .optional()
        .describe('Only markets with this coin as base or quote.'),
      side: z.enum(['buy', 'sell', 'both']).optional(),
      ...locationPagingShape,
      ...minCheckpointShape,
    },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.marketOrders(args)),
  },
  {
    name: 'coins_recent_trades',
    title: 'Read the coin tape',
    description:
      'The latest trades across every coin market (or one, with poolId), newest first. price, quantity and feeAmount are HUMAN-READABLE decimal strings; priceRaw (1e9-scaled) and quantityRaw (base units) are raw. side is the taker’s. Page back by passing nextCursor as `before`, poll for new trades with `after`. Voidwire only. Costs 50 CU per page.',
    kind: 'read',
    sdkPath: 'coins.recentTrades',
    inputShape: {
      poolId: objectId.optional().describe('Only this coin pool’s trades.'),
      limit: z.number().int().positive().max(100).optional(),
      before: historyPagingShape.before,
      after: historyPagingShape.after,
    },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.recentTrades(args)),
  },
  {
    name: 'coins_pool_metadata',
    title: 'Get coin pool metadata',
    description:
      'A coin pool’s indexed metadata: base/quote coin types, symbols, names and decimals, pool name, min/lot/tick size (raw base units), entry taker and maker fee (1e9-scaled, with decimal rates) and priceScaling, the divisor for raw prices. coins_trade_params is the live on-chain fee read for sizing an order. Voidwire only. Costs 20 CU.',
    kind: 'read',
    sdkPath: 'coins.poolMetadata',
    inputShape: { poolId: objectId.describe('Coin pool object id.') },
    handler: async (ctx, args) =>
      ok(await ctx.readClient().coins.poolMetadata(args.poolId)),
  },
  {
    name: 'coins_order',
    title: 'Look up a coin order',
    description:
      'One coin-market order, whatever became of it: status open, filled or cancelled, order type, original/remaining/filled quantity, price, trading account, base and quote coin, and its fill history (price, quantities, fee, role, counterparty). Answers for orders that have left the book, which coins_open_orders cannot. Raw integers as decimal strings. Voidwire only. Costs 30 CU.',
    kind: 'read',
    sdkPath: 'coins.order',
    inputShape: {
      poolId: objectId.describe('Coin pool the order rests (or rested) on.'),
      orderId: u128.describe(
        'Order id (Move u128) as a decimal string — past 2^53, never a JSON number.',
      ),
    },
    handler: async (ctx, args) => ok(await ctx.readClient().coins.order(args)),
  },
  {
    name: 'coins_fills',
    title: 'List coin fills',
    description:
      'A trading account’s coin-market fills, newest first, from its own side: pool, order id, counterparty, price (1e9-scaled), base and quote quantity, the fee it paid, and its role (maker/taker). Filter by poolId and side (role). Page back by passing nextCursor as `before`. Voidwire only. Costs 30 CU per page.',
    kind: 'read',
    sdkPath: 'coins.fills',
    inputShape: {
      tradingAccountId,
      poolId: objectId.optional().describe('Only this coin pool’s fills.'),
      side: z
        .enum(['maker', 'taker', 'all'])
        .optional()
        .describe('The account’s role in the fill (default all).'),
      limit: z.number().int().positive().max(100).optional(),
      before: historyPagingShape.before,
      after: historyPagingShape.after,
      ...minCheckpointShape,
    },
    handler: async (ctx, args) => ok(await ctx.readClient().coins.fills(args)),
  },
  {
    name: 'coins_trades',
    title: 'List coin trades',
    description:
      'A trading account’s coin-market trades, newest first: pool, order id, its side (buy/sell) and role (maker/taker), price (1e9-scaled), base and quote quantity, fee, counterparty, and the pair’s coin types, symbols and decimals. Filter by side (role) and baseCoinType. Page back by passing nextCursor as `before`. Voidwire only. Costs 30 CU per page.',
    kind: 'read',
    sdkPath: 'coins.trades',
    inputShape: {
      tradingAccountId,
      side: z
        .enum(['maker', 'taker', 'all'])
        .optional()
        .describe('The account’s role in the trade (default all).'),
      baseCoinType: coinType
        .optional()
        .describe('Only trades with this base coin.'),
      limit: z.number().int().positive().max(100).optional(),
      before: historyPagingShape.before,
      after: historyPagingShape.after,
      ...minCheckpointShape,
    },
    handler: async (ctx, args) => ok(await ctx.readClient().coins.trades(args)),
  },
]
