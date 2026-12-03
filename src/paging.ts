import type { OrgDirectoryEntry, OrgDirectoryParams } from './armature/types'
import type {
  AgreementFilters,
  ClaimableAgreement,
  ClaimableAgreementsParams,
  HaulingAgreement,
  PlayerAgreementsParams,
} from './hauling/types'
import type {
  CoinAccountTrade,
  CoinFillsParams,
  CoinMarketOrder,
  CoinMarketOrdersParams,
  CoinMarketsParams,
  CoinPoolMarket,
  CoinRecentTrade,
  CoinRecentTradesParams,
  CoinTradesParams,
} from './coins/types'
import type { IndexerClient } from './queries'
import type {
  CursorPageParams,
  HubLeaderboardEntry,
  LeaderboardEntry,
  LeaderboardParams,
  Player,
  PoolSummary,
  PoolsParams,
  DiscoveryFilters,
  DiscoveryOrder,
  Fill,
  FillsParams,
  HistoryPageParams,
  HubLocation,
  HubLocationFilters,
  LocationPageParams,
  OpenOrder,
  RecentTrade,
  RecentTradesParams,
  Trade,
  TradesParams,
} from './types'

/**
 * Auto-pagination helpers — async generators that follow the wire cursors so
 * analytics tools and bots can stream full histories without hand-rolling
 * pagination.
 *
 * Two cursor dialects, as the gateway serves them:
 *
 * - **Opaque `cursor`** (discovery, hub/item locations): pass `nextCursor`
 *   back as `cursor` until it is null.
 * - **Epoch-ms `before`** (open orders, fills, trades, recent trades): the
 *   page's `nextCursor` IS the timestamp of its last row; pass it back as
 *   `before` (strictly older). It is null once a page comes back short, so
 *   the walk stops without spending a request on an empty page. Rows sharing
 *   the boundary millisecond with a full page's last row are skipped by the
 *   server's strict bound — rare, and unavoidable through this API.
 *
 * `maxItems` caps the walk (default 10_000) so an unbounded market can't run a
 * caller dry — remember every page costs CUs against the API key.
 */

export interface IterateOptions {
  /** Stop after yielding this many items (default 10_000). */
  maxItems?: number
}

/** Stream discovery orders (most-recent activity first) across pages. */
export async function* iterateDiscovery(
  indexer: IndexerClient,
  filters?: DiscoveryFilters,
  options?: IterateOptions,
): AsyncGenerator<DiscoveryOrder> {
  const max = options?.maxItems ?? 10_000
  let cursor = filters?.cursor
  let yielded = 0
  for (;;) {
    const page = await indexer.discovery({ ...filters, cursor })
    for (const order of page.orders) {
      yield order
      if (++yielded >= max) return
    }
    if (!page.nextCursor || page.orders.length === 0) return
    cursor = page.nextCursor
  }
}

/**
 * The epoch-ms `before` bound for the next page, or null when the walk is
 * done. The gateway's `nextCursor` is the last row's timestamp as a string;
 * fall back to the row itself if a cursor ever arrives unparseable.
 */
function nextBefore(
  nextCursor: string | null,
  lastTimestamp: number | undefined,
): number | null {
  if (nextCursor === null || lastTimestamp === undefined) return null
  const parsed = Number(nextCursor)
  return Number.isFinite(parsed) ? parsed : lastTimestamp
}

/** Stream fills (newest first) for a trading account across pages. */
export async function* iterateFills(
  indexer: IndexerClient,
  tradingAccountId: string,
  params?: FillsParams,
  options?: IterateOptions,
): AsyncGenerator<Fill> {
  const max = options?.maxItems ?? 10_000
  let before = params?.before
  let yielded = 0
  for (;;) {
    const page = await indexer.fills(tradingAccountId, { ...params, before })
    for (const fill of page.fills) {
      yield fill
      if (++yielded >= max) return
    }
    const next = nextBefore(page.nextCursor, page.fills.at(-1)?.filledAt)
    if (next === null) return
    before = next
  }
}

/** Stream trades (newest first) for a trading account across pages. */
export async function* iterateTrades(
  indexer: IndexerClient,
  tradingAccountId: string,
  params?: TradesParams,
  options?: IterateOptions,
): AsyncGenerator<Trade> {
  const max = options?.maxItems ?? 10_000
  let before = params?.before
  let yielded = 0
  for (;;) {
    const page = await indexer.trades(tradingAccountId, { ...params, before })
    for (const trade of page.trades) {
      yield trade
      if (++yielded >= max) return
    }
    const next = nextBefore(page.nextCursor, page.trades.at(-1)?.tradedAt)
    if (next === null) return
    before = next
  }
}

/** Stream a trading account's resting orders (newest activity first). */
export async function* iterateOpenOrders(
  indexer: IndexerClient,
  tradingAccountId: string,
  params?: HistoryPageParams,
  options?: IterateOptions,
): AsyncGenerator<OpenOrder> {
  const max = options?.maxItems ?? 10_000
  let before = params?.before
  let yielded = 0
  for (;;) {
    const page = await indexer.openOrders(tradingAccountId, {
      ...params,
      before,
    })
    for (const order of page.orders) {
      yield order
      if (++yielded >= max) return
    }
    const next = nextBefore(page.nextCursor, page.orders.at(-1)?.updatedAt)
    if (next === null) return
    before = next
  }
}

/**
 * Stream the universe-wide trade feed (newest first). Pages are at most 50
 * rows at 50 CU each, so a deep history walk is expensive — bound it with
 * `after` (only trades newer than a time) or `maxItems`.
 */
export async function* iterateRecentTrades(
  indexer: IndexerClient,
  params?: RecentTradesParams,
  options?: IterateOptions,
): AsyncGenerator<RecentTrade> {
  const max = options?.maxItems ?? 10_000
  let before = params?.before
  let yielded = 0
  for (;;) {
    const page = await indexer.recentTrades({ ...params, before })
    for (const trade of page.trades) {
      yield trade
      if (++yielded >= max) return
    }
    const next = nextBefore(page.nextCursor, page.trades.at(-1)?.tradedAt)
    if (next === null) return
    before = next
  }
}

/** Stream every indexed hub location matching `filters` (50 CU per page). */
export async function* iterateHubLocations(
  indexer: IndexerClient,
  filters?: HubLocationFilters,
  options?: IterateOptions,
): AsyncGenerator<HubLocation> {
  const max = options?.maxItems ?? 10_000
  let cursor = filters?.cursor
  let yielded = 0
  for (;;) {
    const page = await indexer.hubLocations({ ...filters, cursor })
    for (const location of page.locations) {
      yield location
      if (++yielded >= max) return
    }
    if (!page.nextCursor || page.locations.length === 0) return
    cursor = page.nextCursor
  }
}

/** Stream every hub location offering `assetId` for sale (50 CU per page). */
export async function* iterateItemLocations(
  indexer: IndexerClient,
  assetId: string,
  params?: LocationPageParams,
  options?: IterateOptions,
): AsyncGenerator<HubLocation> {
  const max = options?.maxItems ?? 10_000
  let cursor = params?.cursor
  let yielded = 0
  for (;;) {
    const page = await indexer.itemLocations(assetId, { ...params, cursor })
    for (const location of page.locations) {
      yield location
      if (++yielded >= max) return
    }
    if (!page.nextCursor || page.locations.length === 0) return
    cursor = page.nextCursor
  }
}

/**
 * Stream the organization discovery directory across pages.
 *
 * The endpoint caps `limit` at 50 and defaults to 8, so a full walk is many
 * requests at 50 CU each — keep `maxItems` tight unless you really want every
 * organization.
 */
export async function* iterateOrgDirectory(
  indexer: IndexerClient,
  params?: OrgDirectoryParams,
  options?: IterateOptions,
): AsyncGenerator<OrgDirectoryEntry> {
  const max = options?.maxItems ?? 10_000
  let cursor = params?.cursor
  let yielded = 0
  for (;;) {
    const page = await indexer.orgs.directory({ ...params, cursor })
    for (const entry of page.entries) {
      yield entry
      if (++yielded >= max) return
    }
    if (!page.nextCursor || page.entries.length === 0) return
    cursor = page.nextCursor
  }
}

/**
 * Stream the hauling job board across pages (50 CU each). Filters as
 * `hauling.agreements`; `limit` sets the page size.
 */
export async function* iterateAgreements(
  indexer: IndexerClient,
  filters?: AgreementFilters,
  options?: IterateOptions,
): AsyncGenerator<HaulingAgreement> {
  const max = options?.maxItems ?? 10_000
  let cursor = filters?.cursor
  let yielded = 0
  for (;;) {
    const page = await indexer.hauling.agreements({ ...filters, cursor })
    for (const agreement of page.agreements) {
      yield agreement
      if (++yielded >= max) return
    }
    if (!page.nextCursor || page.agreements.length === 0) return
    cursor = page.nextCursor
  }
}

/** Stream every agreement an address plays a part in (50 CU per page). */
export async function* iteratePlayerAgreements(
  indexer: IndexerClient,
  params: PlayerAgreementsParams & { address: string },
  options?: IterateOptions,
): AsyncGenerator<HaulingAgreement> {
  const max = options?.maxItems ?? 10_000
  let cursor = params.cursor
  let yielded = 0
  for (;;) {
    const page = await indexer.hauling.playerAgreements({ ...params, cursor })
    for (const agreement of page.agreements) {
      yield agreement
      if (++yielded >= max) return
    }
    if (!page.nextCursor || page.agreements.length === 0) return
    cursor = page.nextCursor
  }
}

/** Stream every agreement an address can accept (50 CU per page). */
export async function* iterateClaimableAgreements(
  indexer: IndexerClient,
  params: ClaimableAgreementsParams & { address: string },
  options?: IterateOptions,
): AsyncGenerator<ClaimableAgreement> {
  const max = options?.maxItems ?? 10_000
  let cursor = params.cursor
  let yielded = 0
  for (;;) {
    const page = await indexer.hauling.claimable({ ...params, cursor })
    for (const agreement of page.agreements) {
      yield agreement
      if (++yielded >= max) return
    }
    if (!page.nextCursor || page.agreements.length === 0) return
    cursor = page.nextCursor
  }
}

// ─── Voidwire-only reads ─────────────────────────────────────────────────────

/** Walk an opaque-`cursor` feed: `fetch(cursor)` → `[rows, nextCursor]`. */
async function* walkCursor<T>(
  first: string | undefined,
  fetch: (cursor: string | undefined) => Promise<[T[], string | null]>,
  options?: IterateOptions,
): AsyncGenerator<T> {
  const max = options?.maxItems ?? 10_000
  let cursor = first
  let yielded = 0
  for (;;) {
    const [rows, next] = await fetch(cursor)
    for (const row of rows) {
      yield row
      if (++yielded >= max) return
    }
    if (!next || rows.length === 0) return
    cursor = next
  }
}

/** Walk an epoch-ms `before` feed; `at` reads a row's timestamp. */
async function* walkBefore<T>(
  first: number | undefined,
  fetch: (before: number | undefined) => Promise<[T[], string | null]>,
  at: (row: T) => number,
  options?: IterateOptions,
): AsyncGenerator<T> {
  const max = options?.maxItems ?? 10_000
  let before = first
  let yielded = 0
  for (;;) {
    const [rows, nextCursor] = await fetch(before)
    for (const row of rows) {
      yield row
      if (++yielded >= max) return
    }
    const last = rows.at(-1)
    const next = nextBefore(
      nextCursor,
      last === undefined ? undefined : at(last),
    )
    if (next === null) return
    before = next
  }
}

/** Stream the player leaderboard, best first (50 CU per page). */
export function iterateLeaderboard(
  indexer: IndexerClient,
  params?: LeaderboardParams,
  options?: IterateOptions,
): AsyncGenerator<LeaderboardEntry> {
  return walkCursor(
    params?.cursor,
    async (cursor) => {
      const page = await indexer.leaderboard({ ...params, cursor })
      return [page.entries, page.nextCursor]
    },
    options,
  )
}

/** Stream the public hub leaderboard, best first (50 CU per page). */
export function iterateHubLeaderboard(
  indexer: IndexerClient,
  params?: CursorPageParams,
  options?: IterateOptions,
): AsyncGenerator<HubLeaderboardEntry> {
  return walkCursor(
    params?.cursor,
    async (cursor) => {
      const page = await indexer.hubLeaderboard({ ...params, cursor })
      return [page.entries, page.nextCursor]
    },
    options,
  )
}

/** Stream every player with a character, in address order (50 CU per page). */
export function iteratePlayers(
  indexer: IndexerClient,
  params?: CursorPageParams,
  options?: IterateOptions,
): AsyncGenerator<Player> {
  return walkCursor(
    params?.cursor,
    async (cursor) => {
      const page = await indexer.players({ ...params, cursor })
      return [page.players, page.nextCursor]
    },
    options,
  )
}

/** Stream every pool, oldest first (30 CU per page). */
export function iteratePools(
  indexer: IndexerClient,
  params?: PoolsParams,
  options?: IterateOptions,
): AsyncGenerator<PoolSummary> {
  return walkCursor(
    params?.cursor,
    async (cursor) => {
      const page = await indexer.pools({ ...params, cursor })
      return [page.pools, page.nextCursor]
    },
    options,
  )
}

/** Stream every coin market, deepest books first (50 CU per page). */
export function iterateCoinMarkets(
  indexer: IndexerClient,
  params?: CoinMarketsParams,
  options?: IterateOptions,
): AsyncGenerator<CoinPoolMarket> {
  return walkCursor(
    params?.cursor,
    async (cursor) => {
      const page = await indexer.coinMarkets({ ...params, cursor })
      return [page.markets, page.nextCursor]
    },
    options,
  )
}

/** Stream resting orders across every coin book (50 CU per page). */
export function iterateCoinMarketOrders(
  indexer: IndexerClient,
  params?: CoinMarketOrdersParams,
  options?: IterateOptions,
): AsyncGenerator<CoinMarketOrder> {
  return walkCursor(
    params?.cursor,
    async (cursor) => {
      const page = await indexer.coinMarketOrders({ ...params, cursor })
      return [page.orders, page.nextCursor]
    },
    options,
  )
}

/** Stream the coin-market tape, newest first (50 CU per page). */
export function iterateCoinRecentTrades(
  indexer: IndexerClient,
  params?: CoinRecentTradesParams,
  options?: IterateOptions,
): AsyncGenerator<CoinRecentTrade> {
  return walkBefore(
    params?.before,
    async (before) => {
      const page = await indexer.coinRecentTrades({ ...params, before })
      return [page.trades, page.nextCursor]
    },
    (trade) => trade.tradedAt,
    options,
  )
}

/** Stream a trading account's coin fills, newest first (30 CU per page). */
export function iterateCoinFills(
  indexer: IndexerClient,
  tradingAccountId: string,
  params?: Omit<CoinFillsParams, 'tradingAccountId'>,
  options?: IterateOptions,
): AsyncGenerator<Fill> {
  return walkBefore(
    params?.before,
    async (before) => {
      const page = await indexer.coinFills(tradingAccountId, {
        ...params,
        before,
      })
      return [page.fills, page.nextCursor]
    },
    (fill) => fill.filledAt,
    options,
  )
}

/** Stream a trading account's coin trades, newest first (30 CU per page). */
export function iterateCoinTrades(
  indexer: IndexerClient,
  tradingAccountId: string,
  params?: Omit<CoinTradesParams, 'tradingAccountId'>,
  options?: IterateOptions,
): AsyncGenerator<CoinAccountTrade> {
  return walkBefore(
    params?.before,
    async (before) => {
      const page = await indexer.coinTrades(tradingAccountId, {
        ...params,
        before,
      })
      return [page.trades, page.nextCursor]
    },
    (trade) => trade.tradedAt,
    options,
  )
}
