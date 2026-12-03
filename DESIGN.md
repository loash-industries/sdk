# `@trinaryex/sdk` — Trinary Exchange Trading SDK

**Status:** COMPLETE (2026-08-22) — all phases plus a full live-testnet trading lifecycle:
real deposits/withdrawals, resting bids picked up by the indexer, modify + cancel + refund
recovery, a REAL market-buy fill (14,999 CRED + exactly 2% fee), taker trade visible in
`/trades`, item held in the BM, settled claims, and a BM-funded limit sell — 12/12
lifecycle + 11/11 integration + 91 unit tests. Schemas verified against the published
swagger. Releases: CI stages each one on npm with trusted publishing (OIDC, no token), and a
maintainer approves it with 2FA.
**Package:** `@trinaryex/sdk` (repo: `sdk/`) — an umbrella SDK; the trading surface is the
first module, with room to grow into a higher-level, full-featured client.
**Audience:** players and bots trading on Trinary Exchange via an API key.
**Target (MVP):** **testnet only**, the **`stillness`** tenant; **only the most-recent (v1)
[CLOB contracts](https://github.com/loash-industries/trinary-exchange)** are supported.
Item↔currency (CRED) markets via `multicoin_pool` ("pools"); coin (currency-pair) pools
were added for cycle 7 as the `coins` group — see [DESIGN-COINS.md](./packages/markets/DESIGN-COINS.md).
**Models after:** [`@trinaryex/keyspace`](https://www.npmjs.com/package/@trinaryex/keyspace)
(client + `executor` pattern, `queries`/`transactions` split, zod validation, vite build,
semantic-release).

---

## 1. What this SDK is (and isn't)

Trinary Exchange is a Sui-based order-book market for an EVE-Frontier game economy.
Players trade **items** (multicoin balances, priced in the **CRED** trade currency) and
**currency** at **trade hubs** (Smart Storage Units / SSUs) through on-chain order books
(the [Trinary Exchange CLOB Move contracts](https://github.com/loash-industries/trinary-exchange)),
settling through a per-player **balance manager** (the on-chain trading account).

The SDK gives a player/bot one object to:

- **Read** market + account state through `api.trinary.exchange` (the `etl-api` indexer),
  authenticated with an **API key** (`x-api-key`).
- **Write** (mutate) by building Sui **programmable transaction blocks (PTBs)** that the
  caller's **wallet or keypair signs** — exactly the keyspace `executor` pattern.

> **The two planes have two different auth models.** The API key authorizes *reads only*.
> Every state change (create account, deposit, withdraw, place order) is an **on-chain
> transaction authorized by the player's Sui signature** — the API key never moves funds.
> This is the single most important thing to communicate to SDK users.

### Non-goals (for MVP)

- No tribe/DAO governance-wrapped trading (the `armature_trading` `board_voting` path in
  triex-app-api). MVP is **personal** balance-manager trading only.
- ~~No cancel/modify order, no claim-settled conveniences~~ — **revised 2026-08-21**:
  cancel/cancelAll/modify, `sweepable`, and `claimSettled` were pulled into the MVP (a
  trading bot is not viable without them). Full multi-hub sweep-all and price-history
  endpoints remain out.
- No custody. The SDK never holds keys; signing is delegated to an `executor`.
- No websocket/relay live order-book streaming (the app's `TradeContext` relay
  subscriptions). MVP is request/response against the indexer.

---

## 2. MVP scope → endpoint / transaction map

Each user story below is tagged **READ** (indexer or fullnode) or **WRITE** (on-chain PTB).
The "Gateway" column is the **current** state in
`dynamic-config-registry/gateway-routes/etl-api.json` (as of 2026-08-21).

| # | User story | Plane | Indexer endpoint / Move entrypoint | Gateway today |
|---|---|---|---|---|
| 1 | Create trading account **iff** none exists (balance manager) | READ+WRITE | READ on-chain `listOwnedObjects` (authoritative; `GET /v1/inventory/balance-manager` stays disabled) → WRITE `trading_account::new()` (+ `transferObjects` to self) | n/a (on-chain read) |
| 2 | Fetch item balances | READ | `GET /v1/inventory/balances` — **hub-scoped** (`storage_unit_id` required): warehouse (wallet receipts, by `owner_address`), marketplace (BM, by `balance_manager_id`), hangar (by `inventory_key` owner-cap id) | **enabled** (50 CU) |
| 3 | Fetch trade-currency (CRED) balance | READ | **fullnode** — wallet coins (`listCoins`) + BM `BalanceKey<CRED>` dynamic field; the indexer inventory endpoint serves *items only* | n/a (fullnode) |
| 4 | Deposit items from hangar → trading account | READ+WRITE | READ `GET /v1/hubs/{hub_id}/vault` (vaultConfigId + collectionId) + on-chain owner-cap/char resolution → WRITE the **direct-from-hangar sequence** (borrow_owner_cap → receipt::deposit_for_receipt → return_owner_cap → trading_account::deposit_multicoin); see §6.1 | **enabled** (vault) |
| 5 | Deposit currency → trading account | WRITE | `trading_account::deposit<CRED>` (wallet coin selected/merged/split) | n/a (on-chain) |
| 6 | Discover items with live buy/sell orders across the universe | READ | `GET /v1/discovery` — **open orders sorted by recency**, with filters (hubs/item/side/bm/public) | **enabled** (150 CU) |
| 7 | Fetch trade-hub details (public/private, owner, location) | READ | `GET /v1/hubs/{hub_id}/vault` + `GET /v1/hubs/{hub_id}/location` (+ `GET /v1/collections/{collection_id}/hub` reverse lookup). `/location` **404s semantically** for unrevealed hubs (most of them) → `TradeHubDetail.location` is nullable. Tribe/fuel are NOT in these responses (post-MVP: hubs economics/enriched routes) | **enabled** |
| 8 | Fetch items with buy/sell orders at a specific storage unit | READ | `GET /v1/hubs/{hub_id}/items` (`has_bids`/`has_asks` flags) | **enabled** |
| 9 | Fetch order book for one item at that storage unit | READ | `GET /v1/hubs/{hub_id}/vault` → `GET /v1/pools/resolve` (**`collection_id`+`asset_id`**, not hub+item) → `GET /v1/pools/{pool_id}/orderbook` (returns resting **orders**, not levels) | **enabled** |
| 10 | Create **limit** buy/sell order | READ+WRITE | READ resolve chain + `GET /v1/pools/{pool_id}/metadata` (fee is 1e9-scaled `fee`, not bps) → WRITE `multicoin_pool::place_limit_order<Quote>` + deposit deficit | **enabled** (reads) |
| 11 | Create **market** buy/sell order | READ+WRITE | as #10 but `multicoin_pool::place_market_order<Quote>` (no price/expiry) | **enabled** (reads) |
| 14 | Read own open orders / fills / trades (bots) | READ | `GET /v1/trading-accounts/{trading_account_id}/open-orders`, `/fills`, `/trades` (epoch-ms `before`/`after` paging; `next_cursor` is the last row's timestamp, null on a short page) | **enabled** |
| 12 | Withdraw items from BM → storage unit | WRITE | `trading_account::withdraw_all_multicoin` → `receipt::redeem_receipt(...ssu, character...)` | n/a (on-chain) |
| 13 | Withdraw currency from BM → wallet | WRITE | `trading_account::withdraw_all<CRED>` + `transferObjects` to self | n/a (on-chain) |

**Phase 0 status (2026-08-21): done.** The market surface (pools, hubs, collections,
balance-manager reads, discovery) was enabled in DCR `62acb22`;
`GET /v1/inventory/balances` followed in `feat/publish-inventory-balances` (already
published to the running gateway). Two inventory routes stay deliberately disabled under
the sluice trust model (D11 — the gateway attaches no caller identity):
`/v1/inventory/balance-manager` (SDK reads on-chain instead — authoritative, §12) and
`/v1/inventory/receipt-objects` (wallet-receipt discovery is PTB *input* resolution and
belongs on the fullnode). Note `/v1/discovery` was repriced 30 → 150 CU (2 rps sustained
on the free/standard tier).

> **"Indexer-only" scopes market/account *data* reads, not PTB input resolution.** Building
> the item deposit/withdraw PTBs (#4, #12) requires live object references — owner-cap
> `version`/`digest` for `tx.receivingRef`, character/SSU owner-cap object IDs — which are
> resolved from the **fullnode `suiClient`**, not the indexer. These are always head-current
> (no lag) and are not "reads" in the indexer sense. The BM-existence check (#1) is likewise
> best done on-chain (`listOwnedObjects`) to avoid the double-create race (§13).

### 2.1 Beyond the stories — full gateway read coverage (2026-10-01)

Every operation the gateway publishes now has an SDK method (bar `/v1/coins`,
owned by the coin-pool module, and the deprecated `/v1/tribes/{id}` alias).
`test/gateway.test.ts` enforces it: a newly published, non-deprecated route
fails the suite until it is wrapped or explicitly excluded, and
`test/schema-conformance.test.ts` parses payloads synthesised from every
wrapped operation's response schema (minimal: required fields only, nullables
null; full: every field) so a requiredness/nullability drift fails CI before it
throws on live data.

| Need | Endpoint | SDK | CU |
|---|---|---|---|
| What became of an order (open / filled / cancelled + fills) | `GET /v1/pools/{pool_id}/orders/{order_id}` | `orders.get` · `ro.order` | 30 |
| One fill, both sides + both fees | `GET /v1/fills/{event_digest}` | `orders.fill` · `ro.fill` | 30 |
| Public tape, all item markets | `GET /v1/trades/recent` | `market.recentTrades` · `iterateRecentTrades` | 50 |
| Plain market price (no fee), item-wide or per hub | `GET /v1/display-prices`, `/{item_id}` | `market.displayPrices` / `displayPrice` | 50 / 20 |
| Hub fee reserve + depth | `GET /v1/hubs/economics` | `market.hubEconomics` | 50 |
| Pools by unclaimed fees | `GET /v1/pools/top-by-fees` | `market.topPoolsByFees` | 50 |
| Platform aggregates | `GET /v1/stats` | `market.stats` | 50 |
| Characters | `GET /v1/characters/{id}`, `/address/{a}`, `/name/{n}`, `/batch` | `characters.get` / `byAddress` / `byName` / `batch` | 20 / 20 / 20 / 50 |
| Tribes | `GET /v1/world/tribes/{tribe_id}` | `characters.tribe` | 20 |
| World items & recipes (CDN, static) | `GET /v1/world/items`, `/{asset_id}`, `/v1/world/recipes`, `/{item_id}` | `world.items` / `item` / `recipes` / `recipesFor` | 20 each |
| Routing (location-api) | `GET /v1/routing/route`, `/compare`, `/stats` | `routing.route` / `compare` / `stats` | 100 / 300 / 20 |
| Hauling agreements: job board, one agreement, config, stats | `GET /v1/agreements`, `/{id}`, `/config`, `/stats` | `hauling.agreements` / `agreement` / `config` / `stats` | 50 / 30 / 20 / 50 |
| Hauling agreements by org and player; to-do list; claimable; reputation | `GET /v1/orgs/{id}/agreements`, `/v1/players/{a}/agreements[/actions\|/claimable\|/reputation]` | `hauling.orgAgreements` / `playerAgreements` / `actions` / `claimable` / `reputation` | 30 / 50 / 30 / 50 / 30 |

Notes that change how results are read:

- **Units on the public tape differ.** `/v1/trades/recent` returns
  HUMAN-READABLE `price` / `quantity` / `fee_amount` (already shifted by the
  quote decimals) — the SDK keeps them as strings. Every other trade/fill read
  is raw integers → `bigint`.
- **Fees (cycle 7).** Pool metadata's `fee` is the fee class's ENTRY tier (the
  higher of old/new while a class change is pending) — an upper bound, right
  for deposit buffers. The fee a fill charged is on the fill; `fee_rate_bps`
  on the tape is derived per fill (`taker_fee × 10000 / quote_quantity`), and
  the indexer now records maker fees too. Display prices carry no fee.
- **Solar system names are player-reported (cycle 7).** location-api fills
  names from EF-Map community reports; until a system is named, its
  `solar_system_name` is null and name lookups 404 (`SolarSystemNotFound` /
  `RouteNotFound`) while id lookups work. Routing is name-only.
  `/v1/spatial/stats` gains `known_solar_system_names`. The SDK accepts both
  the published (string) and post-deploy (nullable) shapes.

---

## 3. Architecture

```
                    ┌────────────────────────────────────────────┐
   player / bot     │                 @trinaryex/sdk               │
   (owns Sui key) ──┤                                              │
                    │   TriexClient (high-level facade)            │
                    │   ├── account   (balance manager lifecycle)  │
                    │   ├── balances  (item + currency reads)      │
                    │   ├── market    (discovery, hubs, orderbook, │
                    │   │              tape, prices, stats)        │
                    │   ├── orders    (limit/market, status reads) │
                    │   ├── spatial · routing  (star map, routes)  │
                    │   └── characters · world (players, items)    │
                    │                                              │
                    │   queries.ts  ──READ──►  api.trinary.exchange│───► etl-api (indexer)
                    │     (fetch + x-api-key + zod validate)       │      (Postgres read models)
                    │                                              │
                    │   transactions.ts ──build PTB──► executor()  │───► player's wallet / keypair
                    │     (pure @mysten/sui Transaction builders)  │      └─► Sui network (CLOB contracts)
                    └────────────────────────────────────────────┘
```

- **Reads** are pure HTTP to the gateway; the SDK adds `x-api-key`, validates responses with
  zod, and returns typed objects. No on-chain reads in MVP (per the indexer-only decision).
- **Writes** are built as `@mysten/sui` `Transaction` objects by pure functions in
  `transactions.ts`, then handed to a caller-supplied `executor(tx)` that signs+executes.
  The SDK reads whatever object IDs / amounts it needs from the **indexer** first (BM id,
  pool id, vault collection id, deposit deficit), then assembles the PTB.

### Why the executor pattern (copied from keyspace)

The SDK stays custody-free and wallet-agnostic. Two canonical executors:

```ts
// Bot / server keypair (@mysten/sui v2 core client)
executor: (tx) =>
  suiClient.signAndExecuteTransaction({
    transaction: tx, signer: keypair,
    include: { effects: true, objectTypes: true },
  })

// Browser wallet (@mysten/dapp-kit) — pass its signAndExecuteTransaction through
executor: (tx) => signAndExecuteTransaction({ transaction: tx })
```

Executor results are **normalized** (`execute.ts`): both the v2 core-client
`TransactionResult` and the legacy `{ digest, objectChanges }` shape work, and on-chain
aborts are rethrown as typed `TransactionFailed` errors with the CLOB abort code
translated (§11 of TRIEX_SYSTEM_DESIGN). Include `effects` + `objectTypes` (v2) or
`objectChanges` (legacy) so created objects — e.g. a freshly-created `BalanceManager` —
are captured for read-your-writes.

Optional: a `sponsor` hook to route execution through the gas-station (sponsored/gasless) so
bots don't need SUI for gas. Post-MVP; the executor signature leaves room (§11, §9 Later).

---

## 4. Package layout (mirrors keyspace)

> The tree below is the original single-package layout. The repository is now
> split into npm workspaces under `packages/` (see "Repository layout" in the
> README); the modules kept their names and moved into the package that owns
> them.

```
sdk/
├── src/
│   ├── index.ts            # public surface (re-exports)
│   ├── TriexClient.ts      # main facade: account/balances/market/orders groups
│   ├── ReadOnlyClient.ts   # indexer-only client (no executor / no signing)
│   ├── config.ts           # network + package-id + tenant resolution, defaults
│   ├── queries.ts          # indexer HTTP client (fetch + x-api-key + zod parse)
│   ├── onchain.ts          # fullnode reads: balances, receipts, character/cap resolution
│   ├── funding.ts          # deficit sourcing: coin merge/split, receipts → hangar
│   ├── execute.ts          # executor-result normalization (v2 + legacy shapes)
│   ├── book.ts             # order-book analytics (levels, mid, spread, vwap)
│   ├── paging.ts           # auto-pagination generators (discovery, fills, trades)
│   ├── transactions.ts     # pure PTB builders (balance_manager, pool, receipt)
│   ├── money.ts            # price scaling, fee/deposit math, decimals helpers
│   ├── types.ts            # config, executor, domain types
│   ├── schemas.ts          # zod schemas for indexer responses (versioned)
│   └── errors.ts           # TriexError enum + TriexClientError class
├── test/                   # vitest/jest unit tests (mock indexer + tx snapshot tests)
├── package.json            # ESM, exports map, peerDeps, semantic-release
├── vite.config.ts          # lib build (ES only) + vite-plugin-dts
├── tsconfig*.json
├── .releaserc.json         # semantic-release (npm publish @trinaryex/sdk)
├── DESIGN.md               # this document
└── README.md              # quick-start + API reference (write after MVP lands)
```

**Toolchain, matched to keyspace:** TypeScript ESM, `vite` lib build (ES only) +
`vite-plugin-dts`, `vitest` (keyspace uses jest; prefer **vitest** to match DCR conventions),
`eslint`/`prettier`, `semantic-release` with conventional commits, published public to npm.
`@mysten/sui` and `zod` are **peerDependencies**; the SDK bundles nothing heavy.

**Org conventions to honor** (`get_conventions scope:general`): path-based `v{N}` API
versioning (we only *consume* v1), **all timestamps are epoch-millisecond numbers** (parse
indexer timestamps as such, expose orders' `expireTimestamp` in ms), conventional-commit /
trunk-based git, no secrets committed.

---

## 5. Public API design

A **layered** design so the package can grow "higher level" later:

- **Low level (stable, testable):** `queries.ts` (one function per indexer endpoint) and
  `transactions.ts` (one pure PTB builder per Move entrypoint). No I/O coupling.
- **High level (ergonomic facade):** `TriexClient` groups methods by domain and orchestrates
  "read to resolve → build PTB → execute" flows.

### 5.1 Construction

```ts
import { SuiGrpcClient } from '@mysten/sui/grpc'
import { TriexClient } from '@trinaryex/sdk'

const client = new TriexClient({
  // @mysten/sui v2 unified client (`.core` API) — no SuiClient/getFullnodeUrl.
  suiClient: new SuiGrpcClient({
    network: 'testnet',
    baseUrl: 'https://fullnode.testnet.sui.io:443',
  }),
  apiKey: process.env.TRIEX_API_KEY!,            // reads → x-api-key
  indexerUrl: 'https://api.trinary.exchange',    // default
  network: 'testnet',                            // selects package-id bundle
  executor: (tx) => signAndExecuteTransaction({ transaction: tx, options: { showObjectChanges: true } }),
  // packageIds optional — resolved from `network` defaults, overridable:
  // packageIds: { triex, multicoin, warehouseReceipts, credCoinType, clock: '0x6', ... }
})
```

`ReadOnlyClient` takes the same config minus `suiClient`/`executor` and exposes the
indexer-backed read surface with explicit identity params — for dashboards/bots that only
observe. Currency balances (a fullnode read) live on `TriexClient.balances.currency()` only.

### 5.2 Methods → user stories

```ts
// account (trading account lifecycle)
client.account.get(address): Promise<TradingAccount | null>            // #1 read (on-chain)
client.account.ensure(): Promise<{ tradingAccountId: string; created: boolean }>  // #1 write (idempotent)

// balances — items are hub-scoped indexer reads; currency is a fullnode read
client.balances.atHub({ storageUnitId, inventoryKey? }): Promise<InventoryBalances>  // #2 (warehouse/marketplace/hangar)
client.balances.currency(address?): Promise<CurrencyBalances>          // #3 (wallet + BM CRED, head-current)

// deposits / withdrawals (#4, #5, #12, #13)
client.account.depositCurrency({ amount }): Promise<TxResult>                  // #5
client.account.depositItems({ storageUnitId, items: [{ assetId, amount }] }): Promise<TxResult>  // #4
client.account.withdrawCurrency({ amount? }): Promise<TxResult>                // #13 (default: all)
client.account.withdrawItems({ storageUnitId, characterId, items }): Promise<TxResult>  // #12

// market discovery / hub info (#6, #7, #8, #9)
client.market.discover(filters?): Promise<DiscoveryResult>            // #6
client.market.hub(hubId): Promise<TradeHubDetail>                     // #7 (vault + location/owner/visibility)
client.market.itemsAtHub(hubId): Promise<HubItemsPage>                // #8
client.market.resolvePool({ storageUnitId, assetId }): Promise<string>  // #9a (vault → resolve)
client.market.orderbook({ storageUnitId, assetId }): Promise<Orderbook>  // #9 (resting orders, not levels)
client.market.poolMetadata(poolId): Promise<PoolMetadata>             // #10/#11 (decimals + 1e9-scaled fee)

// locations — "where is it / who owns it" (Marketplace | Locations)
client.market.hubLocations(filters?): Promise<HubLocationPage>        // every indexed hub, cursor-paged
client.market.itemLocations(assetId, opts?): Promise<HubLocationPage> // hubs selling one item
client.market.nearbyHubs({ hubId, rangeLy?, assetId? }): Promise<NearbyHub[]>          // ≤3500 ly
client.market.nearbyHubsBySystem({ solarSystem, rangeLy?, assetId? }): Promise<NearbyHub[]>  // private origin
client.market.hubsEnriched({ hubIds }): Promise<HubEnriched[]>        // batch ≤200: + poolCount/lastActivityAt
client.market.assemblyOwners({ assemblyIds }): Promise<AssemblyOwner[]>        // batch ≤200
client.market.assembliesEnriched({ assemblyIds }): Promise<AssemblyEnriched[]> // batch ≤200: + character/name
client.market.solarSystemNames({ solarSystemIds }): Promise<SolarSystemName[]> // batch ≤200
client.account.owners({ tradingAccountIds }): Promise<TradingAccountOwner[]>   // batch ≤200: player:/ou: tagged

// spatial — the star map (Universe | Solar Systems); no account or signer
client.spatial.system(nameOrId): Promise<SolarSystem>                 // coords + constellation + region
client.spatial.systems({ solarSystemIds | solarSystemNames }): Promise<BatchSystems>  // max 100, ids XOR names
client.spatial.nearbySystems({ solarSystem, radiusLy, limit? }): Promise<NearbySystems>  // origin excluded
client.spatial.systemsNearCoordinates({ x, y, z, radiusLy, limit? }): Promise<CoordinateSearch>
client.spatial.autocompleteSystems(query, opts?): Promise<AutocompleteSystems>  // prefix index, ids only
client.spatial.stats(): Promise<SpatialStats>                         // star-map coverage

// order status (#14) — epoch-ms before/after paging
client.orders.openOrders(params?): Promise<OpenOrdersPage>
client.orders.fills(params?): Promise<FillsPage>
client.orders.trades(params?): Promise<TradesPage>
client.orders.get({ poolId, orderId }): Promise<OrderDetail>          // any order, any state, + fills
client.orders.fill(eventDigest): Promise<FillDetail>                  // both sides + both fees

// market-wide feeds, prices & rankings (§2.1)
client.market.recentTrades({ before?, after?, limit?, publicOnly?, assetId? }): Promise<RecentTradesPage>
client.market.displayPrices({ itemIds, storageUnitIds?, fallback? }): Promise<DisplayPrice[]>
client.market.displayPrice(itemId, { storageUnitId?, fallback? }?): Promise<DisplayPrice>
client.market.hubEconomics({ hubIds }): Promise<HubEconomics[]>
client.market.topPoolsByFees({ limit? }?): Promise<PoolFees[]>
client.market.stats(): Promise<PlatformStats>

// routing — names only; names are player-reported in cycle 7
client.routing.route({ origin, destination, optimization?, mass?, gateWeight?, maxJumpRangeLy? }): Promise<Route>
client.routing.compare({ origin, destination, mass?, gateWeight?, maxJumpRangeLy? }): Promise<RouteComparison>
client.routing.stats(): Promise<RoutingStats>

// characters & tribes
client.characters.get(characterId, { enrich? }?): Promise<Character>
client.characters.byAddress(address?, { enrich? }?): Promise<Character[]>   // defaults to the player
client.characters.byName(name): Promise<Character[]>
client.characters.batch({ addresses }): Promise<CharacterLookup[]>   // ≤500
client.characters.tribe(tribeId): Promise<Tribe>

// world reference data (static — cache it)
client.world.items(): Promise<WorldItem[]>
client.world.item(assetId): Promise<ItemInfo>
client.world.recipes(): Promise<Blueprint[]>                        // includes `reverse` — skip when costing
client.world.recipesFor(assetId): Promise<ItemBlueprints>           // { producedBy, usedIn }; both [] when untouched

// orders (#10, #11) — each auto-ensures BM + deposits any deficit in one PTB
client.orders.limit({ storageUnitId, assetId, side, price, quantity, expireAt? }): Promise<TxResult>   // #10
client.orders.market({ storageUnitId, assetId, side, quantity, quoteBudget? }): Promise<TxResult>      // #11

// pulled forward from post-MVP (bots are not viable without them):
client.orders.cancel({ storageUnitId, assetId, orderId }) / cancelMany({ …, orderIds }) / cancelAll / modify
client.orders.fees({ storageUnitId, assetId } | { poolId }): Promise<TradingFees>  // ladder + own tier (fullnode)
client.account.sweepable(): Promise<Sweepable>          // claimable proceeds + idle BM items
client.account.claimSettled({ poolIds? })               // withdraw_settled_amounts per pool

// trading-account administration (owner-only)
client.account.register()                               // registry::get_trading_account_ids bookkeeping
client.account.mintCap({ kind, recipient? }) / revokeCap({ capId }) / caps(address?)

// item-pool lifecycle
client.market.createPool({ storageUnitId, assetId })    // 500 CRED, permissionless
client.market.claimOperatorShare({ poolIds })           // hub revenue share, permissionless
```

`side: 'buy' | 'sell'` maps to `isBid`; items are identified by `assetId` (the indexer's
numeric item-type id, a string). `TxResult = { digest: string; objectChanges?: ... }`.
Amounts are `bigint` in base units; the SDK converts human ↔ base using coin/item `decimals`
and applies **price scaling** and **bid-fee overhead** in `money.ts` (see §7). Domain types
are inferred from the pinned zod wire schemas (`schemas.ts`) — single source of truth.

---

## 6. On-chain transaction builders (`transactions.ts`)

Confirmed Move entrypoints (personal, non-governance path), verified against
trinary-exchange `main` (cycle 7 + TRIEX-158): the `balance_manager` module is now
`trading_account` (`BalanceManager` → `TradingAccount`), order ids are `u128`, and
placement / cancel / cancel-many / cancel-all / modify / swaps take the shared `FeePolicy`
(`triexFeePolicy`) right after the pool. All are pure functions that append to a caller's
`Transaction`; the facade fills object IDs from indexer + fullnode reads. Unit tests pin
each target's argument order (`test/writes.test.ts`, `test/transactions.test.ts`).

| Builder | Move target | Notes |
|---|---|---|
| `newTradingAccount` | `trading_account::new()` | `transferObjects([bm], self)` when freshly created |
| `newTradingAccountWithOwner` / `…WithOwnerAndCaps` | `trading_account::new_with_custom_owner(_and_caps)(owner)` | builder only; the `_and_caps` caps go to `owner` on-chain |
| `registerTradingAccount` | `trading_account::register_trading_account(bm, registry)` | `account.register()`; ≤100 per owner |
| `mintTradingAccountCap` | `trading_account::mint_{trade,deposit,withdraw}_cap(bm)` | `account.mintCap()`; ≤1000 live caps |
| `revokeTradingAccountCap` | `trading_account::revoke_trade_cap(bm, &ID)` | `account.revokeCap()`; revokes any of the three cap kinds |
| `generateProofAsOwner` / `generateProofAsTrader` | `trading_account::generate_proof_as_{owner(bm), trader(bm, tradeCap)}` | proof before placing/cancelling/claiming |
| `depositCoin` / `depositCoinWithCap` | `trading_account::deposit<T>(bm, coin)` / `deposit_with_cap<T>(bm, cap, coin)` | coin prepared via list/merge/split of wallet coins |
| `depositMulticoinObject` / `depositMulticoinWithCap` | `trading_account::deposit_multicoin(bm, balance)` / `…_with_cap(bm, cap, balance)` | wallet receipts / hangar receipts into the account |
| `withdrawCoin` / `withdrawAllCoin` / `withdrawCoinWithCap` | `trading_account::withdraw<T>(bm, amount)` / `withdraw_all<T>(bm)` / `withdraw_with_cap<T>(bm, cap, amount)` | #13 |
| `withdrawMulticoin` / `withdrawAllMulticoin` / `withdrawMulticoinWithCap` | `trading_account::withdraw_multicoin(bm, collectionId, assetId, amount)` / `withdraw_all_multicoin(bm, collectionId, assetId)` / `…_with_cap` | #12 step 1 (`withdrawItems` uses the partial form when `amount` is set) |
| `redeemReceipt` | `${warehouseReceipts}::receipt::redeem_receipt(balance, ssu, character, vaultConfig, collection, isOwner)` | #12 step 2 (BM item → hangar) |
| `placeLimitOrderItem` | `multicoin_pool::place_limit_order<Quote>(pool, policy, bm, proof, orderType, selfMatch, price, qty, isBid, expireTs, clock)` | `…_with_quote_fees` is an identical alias |
| `placeMarketOrderItem` | `multicoin_pool::place_market_order<Quote>(pool, policy, bm, proof, selfMatch, qty, isBid, clock)` | IOC at the max/min price |
| `cancelOrderItem` / `cancelOrdersItem` / `cancelAllOrdersItem` | `multicoin_pool::cancel_order(…, orderId u128, clock)` / `cancel_orders(…, vector<u128>, clock)` / `cancel_all_orders(…, clock)` | all `(pool, policy, bm, proof, …)` |
| `modifyOrderItem` | `multicoin_pool::modify_order<Quote>(pool, policy, bm, proof, orderId u128, newQty, clock)` | reduce only |
| `withdrawSettledAmounts` / `…Permissionless` | `multicoin_pool::withdraw_settled_amounts<Quote>(pool, bm, proof)` / `…_permissionless(pool, bm)` | no `FeePolicy` |
| `swapExact{Base,Quote}For{Quote,Base}Item` | `multicoin_pool::swap_exact_*<Quote>(pool, policy, in, credIn, minOut, clock)` | builder only: account-less swaps (temporary account on-chain) |
| `swapExact…WithTradingAccountItem` | `multicoin_pool::swap_exact_*_with_trading_account<Quote>(pool, policy, bm, tradeCap, depositCap, withdrawCap, in, minOut, clock)` | builder only |
| `createPermissionlessPoolItem` | `multicoin_pool::create_permissionless_pool<Quote>(registry, policy, collection, assetId, fee)` | `market.createPool()`; fee = 500 CRED |
| `claimOperatorShareItem` | `multicoin_pool::claim_operator_share<Quote>(pool, policy, registry, clock)` | `market.claimOperatorShare()` |
| `updatePoolAllowedVersionsItem` | `multicoin_pool::update_pool_allowed_versions<Quote>(pool, registry)` | builder only (post-upgrade maintenance) |

**Fee reads** (`onchain.ts` `getPoolTradingFees`, facade `orders.fees()`) are one
simulated transaction (`simulateTransaction` + `commandResults`, nothing executes) of the
view functions `multicoin_pool::{pool_fee_class, pool_fee_schedule,
pool_fee_schedule_next, trade_params_for_account, account_fee_tier,
account_fee_turnover}` and `fee_policy::cancel_retention_bps`.

**Deliberately not wrapped:** `trading_account::new_with_uid_owner_and_caps` (TRIEX-158 —
takes `&mut UID`, so only a Move module that owns the parent object can call it; Armature
uses it), every `TriexAdminCap`-gated function (`create_pool_admin`, `set_pool_fee_class`,
`unregister_pool_admin`, `update_allowed_versions`, `withdraw_pool_fees`, the
`fee_policy` class / operator-share / adapter setters, the `registry` setters), and
`fee_policy::register_operator_beneficiary_with_witness` (callable only through the
admin-registered adapter package's witness).

> `<Quote>` is the CRED coin type (`credCoinType`). Item markets are `multicoin_pool`; the
> item is identified by `collectionId` + `assetId` (u64), not a Move type parameter.

**PTB composition rules learned from the app:**
- One BM per player, **created on demand** inside the same PTB as the first order, then
  transferred to self. `ensure()` makes this explicit/idempotent.
- Orders are built as **atomic** PTBs: `[ensure BM] → deposit deficit → generate_proof →
  place_order`. If placement aborts, the deposit rolls back.
- `clock` is the shared object `0x6`. `expireTimestamp` is **epoch ms**.
- Coin selection helper (`prepareWalletCoinInput`): `listCoins` → accumulate → `mergeCoins`
  → `splitCoins(amount)`; throws a typed `InsufficientBalance` error if short.

### 6.1 Direct-from-hangar item sourcing (resolves OQ-4)

A player can fund an item sell order **directly from their hangar** in the same PTB — the app
does this in `useTriexbookMulticoinOrders.ts`. The SDK ports this as `sourceItemsIntoBm(...)`,
covering a deposit deficit from two sources in order:

1. **Wallet multicoin receipts.** Find owned `${multicoin}::multicoin::Balance` objects for the
   `assetId` in the right collection, then for each:
   `trading_account::deposit_multicoin(bm, object)`.
2. **SSU / character hangar inventory** (only if a deficit remains). For each relevant owner cap
   (SSU owner cap and/or character owner cap):

   ```
   [cap, borrowReceipt] = character::borrow_owner_cap<CapType>(character, receivingRef(capRef))
   [receipt]            = receipt::deposit_for_receipt<CapType>(
                              ssuObject, character, cap, vaultConfigId,
                              vaultCollectionId, assetId /*u64*/, amount /*u32*/)
   character::return_owner_cap<CapType>(character, cap, borrowReceipt)
   trading_account::deposit_multicoin(bm, receipt)
   ```

**RQ-3 resolved (from the app):** the SSU owner-cap type arg is
`${worldOriginalPackageId}::storage_unit::StorageUnit`, the character cap
`${worldOriginalPackageId}::character::Character`; a hub owner drains the SSU slot first,
then the character slot; non-owners use the character cap only. Hangar slots are dynamic
fields on the SSU keyed by owner-cap id (`Field<0x2::object::ID, Inventory>`), which is
also the indexer's `inventory_key`.

**Inputs the SDK must resolve first:**
- `vaultConfigId`, `vaultCollectionId` — from `GET /v1/hubs/{hub_id}/vault` (indexer) keyed off
  the SSU (`storageUnitId` → `0x`-padded 64-hex object id).
- `characterId` + owner-cap object IDs — on-chain (`fetchCharacterInfo` equivalent via
  `suiClient`), plus the cap object's `version`/`digest` for `tx.receivingRef` (fullnode read).
- `worldPackageId` (and `worldOriginalPackageId` for the cap type arg) — from the `stillness`
  package-id set (§8).

The **withdraw-items** path (#12) is the mirror: `withdraw_all_multicoin` → `redeem_receipt`
back into the SSU/hangar (needs `ssu`, `character`, `vaultConfig`, `collection`, `isOwner`).

> This adds `worldPackageId`/`worldOriginalPackageId` and the SSU-owner-cap resolution to the
> SDK's responsibilities — heavier than a plain coin deposit. It's the most involved builder
> in the MVP and the first integration-test target on a live testnet SSU.

---

## 7. Money math (`money.ts`)

- **Coin (currency-pair) pools:** `quote = base * price / TRIEX_PRICE_SCALING`
  where `TRIEX_PRICE_SCALING = 1_000_000_000` (1e9). Full cycle-7 model (maker + taker
  fees, bid deposit bound, minimum size) in DESIGN-COINS.md §3; code in `src/coins/money.ts`.
- **Multicoin (item) pools:** scaling factor `1` → `quote = price * quantity` (confirmed
  against the production app, which passes the unscaled price straight to
  `place_limit_order`; TRIEX_SYSTEM_DESIGN §7's blanket "all prices ×1e9" describes coin
  pools).
- **Fee model (cycle 7).** Every fee is quote-denominated and priced by
  `quote_fee::fee_from_scaled_rate` = `floor(quote × min(rate, 1e9) / 1e9)` (`computeQuoteFee`).
  Rates live in the shared `FeePolicy`: each pool carries a fee class whose ladder
  (`fee_schedule::FeeSchedule`, ≤16 tiers, taker and maker rates non-increasing by tier;
  multicoin launch ladder 2.2%/1.8% → 1.1%/0.9%) is resolved against the account's trailing
  30-epoch **fee turnover** (taker fees paid + maker fees earned at fill, exchange-wide per
  quote). Schedule changes are staged for the next epoch. Who pays what
  (`order_info::calculate_partial_fill_balances`, `state::process_fills`, `fill.move`):
  - bid taker: `floor(taker × matched quote)` once on the aggregate, on top of the quote;
  - bid maker: `floor(maker × resting quote)` escrowed at placement; on cancel / modify-down /
    expiry the class's `cancel_retention_bps` share of the released escrow is kept;
  - ask taker: `floor(taker × matched quote)` out of the proceeds;
  - ask maker: `floor(maker × fill quote)` per fill, out of the proceeds.
- **Bid deposit:** `computeBidQuoteDeposit(price, qty, rate)` = `notional + floor(notional ×
  rate / 1e9)`. The facade passes `TradingFees.bidEscrowFeeRate` = max(tier-0 taker, tier-0
  maker) over the active and staged ladders — tier 0 bounds every tier, and floors are
  subadditive, so the deposit covers any match/rest split at any tier, even across an epoch
  boundary. Surplus stays in the trading account. Asks deposit only items.
- **Quotes:** `estimateMarketBuyCost` (asks low-first, fee on the aggregate — exact for an
  unchanged book, so the old per-fill rounding buffer is gone; `marketBuyRoundingBuffer` is
  deprecated), `estimateMarketSellProceeds` (bids high-first, net of the taker fee),
  `computeAskProceeds`. Use the account's own rate from `orders.fees()`. Pool metadata's
  `fee` is only the entry-tier taker rate (no maker rate, no tiers). Market bids require an
  explicit `quoteBudget`; a market order fills at most 100 makers (`MAX_FILLS`).
- **Decimals:** CRED and each item type carry `decimals` (pool metadata's
  `base_asset_decimals` / `quote_asset_decimals`); the SDK exposes both `bigint` base-unit
  and helper `toBase(human, decimals)` / `fromBase(base, decimals)`.
- **Pool version:** the SDK **always assumes v1** (it supports only the most-recent
  contracts), so v1 fee treatment is hard-coded. No multi-version branching (resolves OQ-6).

> Getting scaling/fees wrong silently over/under-funds orders. `money.ts` is the highest-risk
> unit-test target: snapshot tests against known app values.

---

## 8. Configuration & package IDs (`config.ts`)

**Canonical source (resolves OQ-2):** package IDs live in `triex-app-api`
`src/constants/tenants.ts` under the **`stillness`** tenant (the testnet world; also
`DEFAULT_TENANT`). `triex-app-api` already exposes them at
`GET /api/v1/package-ids?tenant=stillness` (env-override-applied, `Cache-Control: max-age=60`)
— **but that endpoint returns Move *package* IDs only; registry / shared-object IDs are
excluded**. The current stillness trading IDs (for the SDK `testnet` preset):

```
triexPackageId            0x57f5fded64aebd46a202dceccf66f41aa912a28f7de395a4db1d8b60052e442c   (v3, 2026-10-05 — moveCall targets)
triexPackageIdOriginal    0xdbf259ed33d70666379492199137e2ad50fcc1ed1e56acd5780329f7fe982945   (cycle 7 + TRIEX-158 fresh publish — type tags)
triexRegistryId           0x2f37ad133427cabf94653be9a67560f87ea7458eaef2b410f6497808cef722c2   (shared obj — not in /package-ids)
triexFeePolicyId          0xcd63402799fe6b3a3ff2d963f90449e843f178659c349a08a1503db516163748   (shared obj — not in /package-ids)
multicoinPackageId        0xdbb778cba30e7deccf61169fbfbcd10a867654e1e2822facd789a99bd2c4e2ba
warehouseReceiptsPackageId 0xcfd8ce37426e9ed1578795f538e8e5c6a5275d509c651d96586dfb877998194c   (v2, 2026-10-04 — moveCall targets)
warehouseReceiptsOriginal 0x134dfa96ad8bc50d4a2055cd78c91e264feb2fe79facf2d030f8bb466a80bb68   (type tags)
triexHubOperatorAdapter   0x658ee39f76e5c5be53f54cd5923e2409c9fadad0e813d3a5f74278f9311fcf75
credCoinType              0xfbcbd9155669e157ce3999e073930b4c4b67255c3cf88d0d80c76342a31e6710::cred::CRED   (never republished)
worldPackageId            0x7be18d6294e533bedd9a5d70a96ce8d9d4b87a7c74188ba65d3fe966bbed9d92   (= worldOriginalPackageId)
clock                     0x6
```

**SDK strategy:** ship a `testnet`/`stillness` **preset baked into the release** (single
supported world + always-latest contracts per §Contract versioning), each field overridable
via `packageIds`. Optionally hydrate the *package* IDs at runtime from
`/api/v1/package-ids?tenant=stillness` **iff** that route is externalized through the gateway
(it's a `triex-app-api` route, not `etl-api` — needs a gateway route to be reachable at
`api.trinary.exchange`; otherwise it's origin-only). Registry/shared-object IDs
(`triexRegistryId`, vault registry, etc.) stay baked in since `/package-ids` omits them.

---

## 9. Phasing / milestones

- **Phase 0 — Gateway enablement. ✅ DONE 2026-08-21.** Market surface enabled in DCR
  `62acb22`; `GET /v1/inventory/balances` in `feat/publish-inventory-balances` (published
  to the running gateway). Two inventory routes stay disabled by design (D11) with
  fullnode alternatives — see §2. Remaining nit: merge the balances branch to `main` so
  the next `push-gateway.sh` run doesn't revert it.
- **Phase 1 — Read core. ✅ DONE 2026-08-21.** `queries.ts` + `schemas.ts` (pinned against
  the committed etl-api upstream spec — RQ-1) + `ReadOnlyClient`: discovery, hub details,
  items-at-hub, pool resolve (vault → collection+asset chain), orderbook, pool metadata,
  hub-scoped item balances, order-status reads. Currency balances implemented as fullnode
  reads (`onchain.ts`, ported from the app's production hooks). Domain types inferred from
  the zod schemas.
- **Phase 2 — Account lifecycle + deposits/withdrawals. ✅ DONE 2026-08-21.** Deposits
  (coin merge/split; item sourcing wallet-receipts → hangar per §6.1), partial + full
  withdrawals, item redeem into the hangar, `sweepable` + `claimSettled`. All fullnode
  resolution ported from the app (`onchain.ts`, `funding.ts`).
- **Phase 3 — Orders. ✅ DONE 2026-08-21.** limit + market, buy + sell, atomic PTBs with
  create-BM-in-tx and deficit-only funding; GTC default; market-buy rounding buffer;
  cancel / cancelAll / modify pulled forward from post-MVP. Composition unit-tested
  command-by-command against the app's flows (63+ tests).
- **Phase 3.5 — Order-status reads (in MVP).** `balance-managers/{bm}/open-orders`, `/fills`,
  `/trades` — pulled into MVP for bots (story #14). Cheap once the balance-manager routes are
  enabled in Phase 0.
- **Phase 4 — Packaging & docs.** README quick-start, examples (browser wallet + bot
  keypair), semantic-release → publish `@trinaryex/sdk@0.x`.
- **Later (post-MVP):** full sweep-all convenience (multi-hub redeem), tribe/governance
  trading, **gas-station sponsored (gasless) execution** (optional `sponsor` hook), live
  orderbook streaming, mainnet. Coin-pools (currency-pair markets) landed in cycle 7 —
  DESIGN-COINS.md. (Cancel/modify and
  claim-settled were pulled INTO the MVP — a trading bot is not viable without them.)

---

## 10. Auth & developer onboarding

- **Reads:** developer supplies an **API key** in the `x-api-key` header. Keys are minted
  through the Developer API Keys panel / `stele` (surfaced in the app's `/settings`), billed
  per-request in **Compute Units** against a rate-limit tier (`free`/`standard`/`growth`/…;
  see `rate-limit-tiers/tiers.json`). SDK docs link **https://docs.trinary.exchange/docs/api-keys**,
  which directs users to **trinary.exchange/settings** to create the key (resolves OQ-3).
- **Writes:** developer supplies a Sui **signer** (wallet in browser, keypair for bots) via
  `executor`. The SDK never sees private keys. Bots need SUI for gas unless sponsored.

---

## 11. Decisions & remaining questions

### Resolved (2026-08-15)

- **OQ-1 — Gateway enablement is work-to-do, not a policy blocker.** We own the routes and
  will expose them; Phase 0 just needs doing (dev → prd). CU costs default to the values
  already in `etl-api.json`.
- **OQ-2 — Package IDs:** source of truth is the `stillness` tenant in `triex-app-api`
  (`GET /api/v1/package-ids?tenant=stillness`, package IDs only). SDK bakes a `testnet`
  preset; registry/shared IDs baked in (see §8).
- **OQ-3 — Docs:** https://docs.trinary.exchange/docs/api-keys → create key at
  trinary.exchange/settings (§10).
- **OQ-4 — Direct-from-hangar sourcing** fully mapped from `useTriexbookMulticoinOrders.ts`
  (borrow_owner_cap → receipt::deposit_for_receipt → return_owner_cap → deposit_multicoin);
  see §6.1.
- **OQ-5 — Ignore coin-pools.** MVP trades **item↔CRED** via `multicoin_pool` ("pools" family
  only). Coin-pools deferred. **Lifted (cycle 7):** coin pools merged into the main `triex`
  package and are traded through `client.coins` — fullnode reads (the coin-pool indexer
  routes are not on the gateway) plus `GET /v1/coins`; see DESIGN-COINS.md.
- **OQ-6 — Always v1.** SDK supports only the newest contracts; no version branching (§7).
- **OQ-7 — Gas:** left to the caller's `executor`; sponsored/gasless is a **post-MVP** feature
  (optional `sponsor` hook).
- **OQ-8 — testnet only** (stillness).
- **OQ-9 — `/v1/discovery`** = open orders sorted by recency with filters; it's the discovery
  primitive for #6. Finalize `DiscoveryResult` against its response shape in Phase 1.
- **OQ-10 — Order-status reads are IN the MVP** (story #14, Phase 3.5).
- **OQ-11 — Identity:** for now assume **one address ↔ one character ↔ one BM**; the balances
  read stitches wallet + hangar + BM under that assumption.

### Resolved (2026-08-21, Phase 0/1)

- **RQ-1 — Response schemas: pinned** in `schemas.ts` against the committed upstream spec
  (`dynamic-config-registry/upstream-specs/etl-api.json`). Notable deltas from the draft:
  `pools/resolve` is keyed by `collection_id`+`asset_id` (hub flows resolve the vault
  first); the orderbook returns resting **orders**, not aggregated levels; pool metadata
  exposes the fee as a 1e9-scaled `fee` string (no bps field); hub vault/location carry
  no tribe/fuel fields (post-MVP).
- **RQ-4 — `inventory/balances` keying:** hub-scoped (`storage_unit_id` required, one hub
  per call); sections selected by explicit params — `owner_address` → warehouse,
  `balance_manager_id` → marketplace, `inventory_key` (owner-cap id) → hangar. It serves
  **items only** — CRED (#3) is NOT in the endpoint, so currency balances are fullnode
  reads (`balances.currency()`), which write-flow deficit math wants anyway (§12).

### Remaining (resolve during Phase 2/3)

- **RQ-2 — RESOLVED 2026-11-24:** `GET /api/v1/package-ids?tenant=stillness` is public on
  `trinary.exchange` (no key, `max-age=60`); `api.trinary.exchange` does not route it.
  `client.refreshPackageIds()` / `TriexClient.connect()` read it and move `moveCall` targets to
  newer versions of the SAME packages (matching original id). A different original id (a new
  cycle) is skipped, since shared objects change with it and need an SDK release.
- **RQ-3 — RESOLVED 2026-08-21** from the production app (see §6.1): SSU cap type
  `{worldOriginal}::storage_unit::StorageUnit` (hub owners, drained first), character cap
  `{worldOriginal}::character::Character` (everyone). Live-SSU spot check still worthwhile
  once a funded character-owning signer is available.

---

## 12. Indexer lag & consistency

The indexer (etl-api) trails chain head by a few seconds. **This is not a correctness problem
for writes; it's a UX/efficiency concern with two edges to design around.**

**Why writes are safe regardless of lag.** Every mutation is validated against *actual
on-chain state* by Sui validators, and each order is an **atomic PTB** (deposit + proof +
place bundled). A stale indexer read can only ever produce a transaction that **aborts and
rolls back** — never a corrupt state or lost funds:

- Deposit deficit computed from a stale **too-low** balance → harmless over-deposit (funds sit
  safely in the BM, usable by the next order).
- Deposit deficit from a stale **too-high** balance → the order aborts on-chain; retryable.
- Market/limit order sized against a few-seconds-old book → ordinary market slippage.

**Edge 1 — double balance-manager creation (story #1).** "One BM per player" is a *convention*,
not on-chain-enforced, so a stale "no BM" read right after creation could mint a second BM.
Mitigations (all adopted):
1. `account.ensure()` resolves the BM id via an **on-chain `listOwnedObjects`** (a cheap,
   head-current, correctness-critical single lookup), not the indexer.
2. The client **caches the BM id** after first create/read (read-your-writes).
3. Callers may pass a known `balanceManagerId` to skip discovery entirely.

**Edge 2 — read-your-writes after a write (revised 2026-11-24).** Writes return object IDs
from `objectChanges` (new BM id, new order id), and bots should still trust those. For reads
that must reflect a write, the gateway now supports it server-side: 19 reads accept
`min_checkpoint` and every response carries `X-Indexer-Checkpoint`. The SDK uses both:

1. `client.checkpointOf(txResult)` asks the fullnode (gRPC ledger service) which checkpoint
   the transaction landed in, polling briefly because a transaction is final a moment before
   it is checkpointed.
2. Pass that as `minCheckpoint` on the supported reads: open orders, trades, sweepable, the
   pool order book (`indexer.orderbook`), hub vault (`market.hub`), item search,
   organizations (`orgs.get` / `batch` / `forPlayer` / `vaultsAtHub`) and every hauling read.
3. The gateway waits briefly for the indexer; if the response's `X-Indexer-Checkpoint` is
   still behind, `indexerGet` retries with short backoff (`READ_YOUR_WRITES.retryDelaysMs`,
   ~4 s total) before returning what it has. Reads without `minCheckpoint` never retry.

`untilIndexed()` remains for reads without checkpoint support.

**Not affected by lag:** PTB *input* resolution (owner-cap `version`/`digest` for
`tx.receivingRef`, coin/receipt object selection) reads the **fullnode**, which is always
head-current. "Indexer-only" scopes market/account *data*, not transaction inputs.

**Docs stance:** the README states plainly that read endpoints are eventually-consistent
(seconds), on-chain writes are authoritative, and post-write reads should pass
`minCheckpoint: await client.checkpointOf(tx)` where supported, or prefer returned object
IDs. For latency-sensitive bots, note the post-MVP live-stream option.

---

## 13. Appendix — published gateway surface → SDK

The gateway's published OpenAPI document (`https://api.trinary.exchange/swagger.json`,
vendored at `test/fixtures/gateway-openapi.json`) — **68 operations, all `GET`**, as of
2026-11-24 (60 on 2026-10-01, plus the nine hauling-agreement reads, minus the retired
`/v1/tribes/{id}` alias). Upstreams per `dynamic-config-registry/gateway-routes/`: etl-api (market
data), location-api (`/v1/spatial/*`, `/v1/routing/*`) and the public CDN
(`/v1/world/items`, `/v1/world/recipes*`). `npm run check:gateway [-- --live]` lists any
operation the SDK does not wrap.

```
# Market data (etl-api)
GET /v1/discovery                                    150 CU  market.discover · iterateDiscovery
GET /v1/pools/resolve                                 30 CU  market.resolvePool (internal: indexer.resolvePool)
GET /v1/pools/{pool_id}/orderbook                     30 CU  indexer.orderbook
GET /v1/pools/{pool_id}/metadata                      20 CU  market.poolMetadata
GET /v1/pools/{pool_id}/orders/{order_id}             30 CU  orders.get · ro.order
GET /v1/pools/top-by-fees                             50 CU  market.topPoolsByFees
GET /v1/hubs/{hub_id}/items/{asset_id}/orderbook      50 CU  market.orderbook
GET /v1/fills/{event_digest}                          30 CU  orders.fill · ro.fill
GET /v1/trades/recent                                 50 CU  market.recentTrades · iterateRecentTrades
GET /v1/display-prices                                50 CU  market.displayPrices
GET /v1/display-prices/{item_id}                      20 CU  market.displayPrice
GET /v1/stats                                         50 CU  market.stats
# Hubs & locations (etl-api)
GET /v1/hubs/{hub_id}/vault                           20 CU  market.hub (+ write flows)
GET /v1/hubs/{hub_id}/location                        20 CU  market.hub
GET /v1/hubs/{hub_id}/items                           20 CU  market.itemsAtHub
GET /v1/hubs/locations                                50 CU  market.hubLocations · iterateHubLocations
GET /v1/hubs/enriched                                 50 CU  market.hubsEnriched
GET /v1/hubs/economics                                50 CU  market.hubEconomics
GET /v1/hubs/{hub_id}/nearby                          50 CU  market.nearbyHubs
GET /v1/hubs/nearby-by-system                         50 CU  market.nearbyHubsBySystem
GET /v1/items/{item_id}/locations                     50 CU  market.itemLocations · iterateItemLocations
GET /v1/collections/{collection_id}/hub               20 CU  indexer.collectionHub
GET /v1/assemblies/owners                             50 CU  market.assemblyOwners
GET /v1/assemblies/enriched                           50 CU  market.assembliesEnriched
GET /v1/solar-systems/names                           50 CU  market.solarSystemNames
# Trading accounts (etl-api)
GET /v1/inventory/balances                            50 CU  balances.atHub
GET /v1/trading-accounts/{id}/open-orders             30 CU  orders.openOrders · iterateOpenOrders
GET /v1/trading-accounts/{id}/fills                   30 CU  orders.fills · iterateFills
GET /v1/trading-accounts/{id}/trades                  30 CU  orders.trades · iterateTrades
GET /v1/trading-accounts/{id}/sweepable               30 CU  account.sweepable / claimSettled
GET /v1/trading-accounts/owners                       50 CU  account.owners
# Characters, tribes & world (etl-api + public CDN)
GET /v1/characters/{object_id}                        20 CU  characters.get
GET /v1/characters/address/{address}                  20 CU  characters.byAddress
GET /v1/characters/name/{name}                        20 CU  characters.byName
GET /v1/characters/batch                              50 CU  characters.batch
GET /v1/world/tribes/{tribe_id}                       20 CU  characters.tribe
GET /v1/tribes/{tribe_id}                             20 CU  — deprecated 2026-08-20 alias of the above; not wrapped
GET /v1/world/items                                   20 CU  world.items           (CDN)
GET /v1/world/items/{asset_id}                        20 CU  world.item
GET /v1/world/items/search                            50 CU  market.searchItems
GET /v1/world/recipes                                 20 CU  world.recipes         (CDN)
GET /v1/world/recipes/{item_id}                       20 CU  world.recipesFor      (CDN)
# Star map & routing (location-api)
GET /v1/spatial/systems/{solar_system}                20 CU  spatial.system
GET /v1/spatial/systems                               50 CU  spatial.systems
GET /v1/spatial/systems/{solar_system}/nearby         50 CU  spatial.nearbySystems
GET /v1/spatial/coordinates/nearby                    50 CU  spatial.systemsNearCoordinates
GET /v1/spatial/systems/search/autocomplete           20 CU  spatial.autocompleteSystems
GET /v1/spatial/stats                                 20 CU  spatial.stats
GET /v1/routing/route                                100 CU  routing.route
GET /v1/routing/compare                              300 CU  routing.compare
GET /v1/routing/stats                                 20 CU  routing.stats
# Organizations (etl-api) — Armature module, DESIGN-ARMATURE.md §13.1
GET /v1/orgs · /v1/orgs/{org_id} · /v1/orgs/directory · /v1/orgs/{org_id}/proposals
GET /v1/players/{address}/orgs · /v1/players/{address}/accessible-keyspaces
GET /v1/hubs/{hub_id}/dao-vaults · /v1/search
# Coin (currency-pair) markets — coin-pool module
GET /v1/coins
# Hauling agreements (etl-api) — src/hauling/
GET /v1/agreements                                    50 CU  hauling.agreements     (iterateAgreements)
GET /v1/agreements/{agreement_id}                     30 CU  hauling.agreement
GET /v1/agreements/config                             20 CU  hauling.config
GET /v1/agreements/stats                              50 CU  hauling.stats
GET /v1/orgs/{org_id}/agreements                      30 CU  hauling.orgAgreements
GET /v1/players/{address}/agreements                  50 CU  hauling.playerAgreements (iteratePlayerAgreements)
GET /v1/players/{address}/agreements/actions          30 CU  hauling.actions
GET /v1/players/{address}/agreements/claimable        50 CU  hauling.claimable      (iterateClaimableAgreements)
GET /v1/players/{address}/agreements/reputation       30 CU  hauling.reputation
```

**Deliberately unpublished (D11 — sluice attaches no caller identity):** the remaining
`inventory` family, including the seven POST container mutations and two GETs the SDK
replaces with fullnode reads — `GET /v1/inventory/balance-manager` (story 1: on-chain
`listOwnedObjects` is authoritative) and `GET /v1/inventory/receipt-objects` (story 4:
wallet-receipt discovery is PTB input resolution). `coin-pools/*` stays disabled by choice —
the `coins` group reads coin pools from the fullnode instead and uses only `GET /v1/coins`.

> Remember a merge to `main` does **not** update the running gateway — run
> `scripts/push-gateway.sh --env <env>` in dynamic-config-registry. location-api's
> cycle-7 names change (nullable `solar_system_name`, `known_solar_system_names`) is
> deployed but not yet reflected in the published spec; the SDK accepts both shapes.
