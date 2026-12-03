import { z } from 'zod'

/**
 * Input primitives for tool schemas.
 *
 * u64-ish values cross the MCP boundary as decimal strings — JSON has no
 * bigint, and silently truncating an order price through a double is not an
 * acceptable failure mode. This mirrors the relay-api convention.
 */
export const u64 = z
  .string()
  .regex(/^\d+$/, 'expected a non-negative integer as a decimal string')

const MAX_U128 = (1n << 128n) - 1n

/**
 * A Move `u128` as a decimal string — order ids since cycle 7. Past 2^53, so
 * never a JSON number.
 */
export const u128 = z
  .string()
  .regex(/^\d+$/, 'expected a non-negative integer as a decimal string')
  // The regex check does not stop later checks, so guard BigInt() here.
  .refine(
    (v) => !/^\d+$/.test(v) || BigInt(v) <= MAX_U128,
    'exceeds the u128 range',
  )

/**
 * A signed integer as a decimal string — star-map coordinates in metres.
 *
 * Same reason as `u64`: these run past 2^53 and a JSON number would round
 * them. Unlike `u64` they can be negative, the galactic origin being in the
 * middle of the map rather than at a corner.
 */
export const decimalInt = z
  .string()
  .regex(/^-?\d+$/, 'expected an integer as a decimal string')

export const suiAddress = z
  .string()
  .regex(/^0x[0-9a-fA-F]{1,64}$/, 'expected a 0x-prefixed Sui address')

export const objectId = suiAddress

export const orderSide = z.enum(['buy', 'sell'])

/** The address a prepared transaction is built for. Only its key can sign. */
export const senderShape = {
  sender: suiAddress.describe(
    'Address that will sign; the transaction is built for it.',
  ),
}

/**
 * Operate a SHARED trading account (one made by
 * prepare_account_create_shared) as its owner, instead of the sender's
 * wallet-owned account.
 */
export const accountTargetShape = {
  tradingAccountId: objectId
    .optional()
    .describe(
      'Shared trading account to operate as its owner (from prepare_account_create_shared). Omit for the sender’s own wallet-owned account.',
    ),
}

/**
 * Trade a shared account: as its owner (`tradingAccountId` alone), or as an
 * agent holding a TradeCap on it (`tradingAccountId` + `tradeCapId`).
 */
export const traderShape = {
  tradingAccountId: objectId
    .optional()
    .describe(
      'Shared trading account to trade. Alone: the sender is its owner. With tradeCapId: the sender is an agent trading it by TradeCap.',
    ),
  tradeCapId: objectId
    .optional()
    .describe(
      'TradeCap the sender holds on tradingAccountId (trader mode): orders prove with generate_proof_as_trader, nothing is withdrawn, and a bid the account cannot cover fails unless depositCapId is given.',
    ),
  depositCapId: objectId
    .optional()
    .describe(
      'DepositCap the sender holds on tradingAccountId (trader mode): tops a short bid up from the sender’s wallet via deposit_with_cap.',
    ),
}

export const hubAssetShape = {
  storageUnitId: objectId.describe('Trade hub / storage unit object id.'),
  assetId: z.string().describe('EVE Frontier item asset id, e.g. "70810".'),
}

/**
 * A fully-qualified Move coin type, `0x…::module::NAME` — the identity of a
 * coin on the coin-pool surface, where an item's numeric asset id would be on
 * the item surface. The SDK normalizes it, so short addresses (`0x2::sui::SUI`)
 * are fine.
 */
export const coinType = z
  .string()
  .regex(
    /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*(<.+>)?$/,
    'expected a fully-qualified coin type, 0x…::module::NAME',
  )

/**
 * Which coin pool a call targets: `poolId`, or `baseCoinType` (+
 * `quoteCoinType`, default CRED). Give all three to skip every lookup — the
 * SDK then trusts the pairing as given.
 */
export const coinPoolSelectorShape = {
  poolId: objectId
    .optional()
    .describe('Coin pool object id. Give this or baseCoinType.'),
  baseCoinType: coinType
    .optional()
    .describe(
      'Base coin type, e.g. "0x…::wbtc::WBTC". Give this or poolId; resolved via the on-chain pool registry.',
    ),
  quoteCoinType: coinType
    .optional()
    .describe('Quote coin type; defaults to CRED, the permissionless quote.'),
}

const limitShape = {
  limit: z.number().int().positive().max(200).optional(),
}

/**
 * Paging comes in two flavours and they are not interchangeable.
 *
 * Discovery is cursor-paged; order history is windowed by timestamp. Offering
 * a `cursor` on a history read is worse than offering no paging at all — the
 * SDK drops the property it does not recognise, so a caller that pages by
 * cursor re-reads page one forever and nothing reports a problem.
 */
export const cursorPagingShape = {
  ...limitShape,
  cursor: z.string().optional(),
}

export const historyPagingShape = {
  ...limitShape,
  before: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Unix ms upper bound, exclusive.'),
  after: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Unix ms lower bound, exclusive.'),
}

/**
 * The location listings declare `limit` as 1–100 in the gateway contract, so
 * they get their own bound rather than borrowing the looser shared one.
 */
export const locationPagingShape = {
  limit: z.number().int().positive().max(100).optional(),
  cursor: z.string().optional(),
}

/**
 * Read-your-writes, for the reads the gateway supports it on: only serve data
 * that includes this indexer checkpoint (the SDK's `checkpointOf(tx)` after a
 * write). A decimal string — checkpoints run past 2^53.
 */
export const minCheckpointShape = {
  minCheckpoint: u64
    .optional()
    .describe(
      'Read-your-writes: wait for this indexer checkpoint (e.g. your last transaction’s).',
    ),
}

/** Item search takes a limit and nothing else. */
export const searchPagingShape = limitShape

/** Parse a decimal string into a bigint after zod has validated its shape. */
export function big(value: string): bigint {
  return BigInt(value)
}

/** Parse an optional decimal string into an optional bigint. */
export function bigOpt(value: string | undefined): bigint | undefined {
  return value === undefined ? undefined : BigInt(value)
}
