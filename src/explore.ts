import type { IndexerClient } from './queries'
import type {
  CursorPageParams,
  HubLeaderboardPage,
  LeaderboardPage,
  LeaderboardParams,
  SearchParams,
  SearchResults,
} from './types'

/**
 * Cross-cutting discovery reads — Voidwire's `explore` product group: who and
 * where trades the most (the 30-day CRED-volume leaderboards) and one search
 * over characters and organizations.
 *
 * A group of its own because these answer "who / where" across the whole
 * world rather than a question about one market (`market`), one coin pair
 * (`coins`) or one organization (`orgs`). The same class serves both clients;
 * nothing here needs an address.
 *
 * The leaderboards are Voidwire-only: on `gateway: 'triex'` they throw
 * `NotOnGateway`. `search` is served by both gateways.
 */
export class ExploreApi {
  constructor(private readonly indexer: IndexerClient) {}

  /**
   * Players (wallets, every trading account they own) ranked by CRED volume
   * on item markets over a rolling 30 days: buy/sell split, fills, top item,
   * last trade, plus a summary. `orgId` ranks one organization's members
   * (every tier, including members with no trades). An hourly snapshot —
   * `generatedAt` says when. 50 CU per page; `iterateLeaderboard` walks them.
   * @throws `NotOnGateway` on `gateway: 'triex'`.
   */
  leaderboard(params?: LeaderboardParams): Promise<LeaderboardPage> {
    return this.indexer.leaderboard(params)
  }

  /**
   * Public trade hubs ranked by 30-day CRED volume: fills, distinct traders,
   * items traded, top item, and (live) how many items are for sale / wanted
   * there. Private, unanchored and offline hubs are excluded; public hubs
   * with no fill follow at zero volume. An hourly snapshot. 50 CU per page;
   * `iterateHubLeaderboard` walks them.
   * @throws `NotOnGateway` on `gateway: 'triex'`.
   */
  hubLeaderboard(params?: CursorPageParams): Promise<HubLeaderboardPage> {
    return this.indexer.hubLeaderboard(params)
  }

  /**
   * Search character names and organizations (by name, or exact
   * organization / treasury id) in one call. Both groups by default, each
   * capped at `limit` (default 8, max 50); `enrichOrgs` adds organization
   * icons and descriptions. `orgs.search()` is the organization-only form.
   * 100 CU.
   */
  search(query: string, params?: SearchParams): Promise<SearchResults> {
    return this.indexer.search(query, params)
  }
}
