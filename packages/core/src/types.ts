import type { TriexGateway } from './gateways'
import type { Transaction } from '@mysten/sui/transactions'
// `ClientWithCoreApi` is the modern SuiClient interface (what `new SuiClient()`
// satisfies); `@mysten/sui` v2 no longer type-exports a `SuiClient` name.
import type { ClientWithCoreApi } from '@mysten/sui/client'
import type { z } from 'zod'
import type { itemScale } from './schemas'
import type {
  CharacterSummarySchema,
  HubLeaderboardEntrySchema,
  HubLeaderboardPageSchema,
  HubTopItemSchema,
  ItemVariantsPageSchema,
  LeaderboardEntrySchema,
  LeaderboardItemSchema,
  LeaderboardPageSchema,
  LeaderboardQuoteSchema,
  PlayerPageSchema,
  PlayerSchema,
  PoolFeeSchema,
  PoolSummaryPageSchema,
  PoolSummarySchema,
  SearchResultsSchema,
} from './schemas'
import type {
  AssemblyEnrichedSchema,
  AssemblyOwnerSchema,
  AssetBalanceSchema,
  AutocompleteSystemsSchema,
  TradingAccountOwnerSchema,
  BatchSystemsSchema,
  BlueprintFacilitySchema,
  BlueprintItemSchema,
  BlueprintSchema,
  CoordinateSearchSchema,
  CoordinatesSchema,
  CollectionHubSchema,
  DiscoveryOrderSchema,
  DiscoveryResultSchema,
  FillSchema,
  FillsPageSchema,
  HubItemOrderbookSchema,
  HubItemSchema,
  HubEnrichedSchema,
  HubItemsPageSchema,
  HubLocationPageSchema,
  HubLocationSchema,
  ItemBlueprintsSchema,
  ItemRecipeComponentSchema,
  ItemRecipeSchema,
  ItemSearchPageSchema,
  ItemSearchResultSchema,
  HubVaultSchema,
  InventoryBalancesSchema,
  OpenOrderSchema,
  OpenOrdersPageSchema,
  NearbyHubSchema,
  NearbySystemSchema,
  NearbySystemsSchema,
  OrderbookOrderSchema,
  PoolMetadataSchema,
  SolarSystemNameSchema,
  SolarSystemSchema,
  SolarSystemSuggestionSchema,
  SpatialStatsSchema,
  SweepableItemSchema,
  SweepablePoolSchema,
  SweepableSchema,
  TradeSchema,
  TradesPageSchema,
  CharacterLookupSchema,
  CharacterSchema,
  DisplayPriceSchema,
  FillDetailSchema,
  HubEconomicsSchema,
  ItemInfoSchema,
  OrderCharacterSchema,
  OrderCurrencySchema,
  OrderDetailFillSchema,
  OrderDetailSchema,
  OrderHubSchema,
  OrderPartySchema,
  PlatformStatsSchema,
  PoolFeesSchema,
  RecentTradeSchema,
  RecentTradesPageSchema,
  RouteComparisonSchema,
  RouteSchema,
  RoutingStatsSchema,
  StatsQuoteVolumeSchema,
  StatsTopItemSchema,
  StatsTopOrgSchema,
  TribeSchema,
  WaypointSchema,
  WorldItemSchema,
} from './schemas'

// ─── Wallet / executor plumbing (mirrors keyspace) ──────────────────────────

/** A single object change returned by a legacy-shaped executed transaction. */
export interface ObjectChange {
  type: string
  objectId?: string
  objectType?: string
  [key: string]: unknown
}

/**
 * Signs and submits a PTB. Delegated to the caller's wallet (browser) or a
 * keypair (bot). Return the execution result as-is — the SDK normalizes both
 * the v2 core-client `TransactionResult` (`signAndExecuteTransaction({
 * transaction, signer, include: { effects: true, objectTypes: true } })`) and
 * legacy `{ digest, objectChanges }` shapes, and surfaces on-chain failures
 * as typed `TransactionFailed` errors. Include effects/objectTypes (v2) or
 * objectChanges (legacy) so the SDK can capture created object ids.
 */
export type TransactionExecutor = (tx: Transaction) => Promise<unknown>

/** Convenience shape returned by every mutating SDK method. */
export interface TxResult {
  digest: string
  /** Objects created by the transaction, when the executor surfaced them. */
  createdObjects: { objectId: string; objectType: string }[]
  /** The executor's untouched return value. */
  raw: unknown
}

// ─── Networks & on-chain IDs ─────────────────────────────────────────────────

/** Only testnet (the `stillness` world) is supported for now. */
export type TriexNetwork = 'testnet'

/**
 * On-chain package / object IDs the SDK needs. Baked per-network in `config.ts`
 * (source of truth: the `stillness` tenant in triex-app-api); each field is
 * overridable via {@link TriexClientConfig.packageIds}.
 */
export interface PackageIds {
  /**
   * Triex CLOB package: trading_account + multicoin_pool. See the Move
   * contracts at https://github.com/loash-industries/trinary-exchange.
   */
  triex: string
  /**
   * The triex package's ORIGINAL id. Struct types (`TradingAccount`, cap and
   * balance-key types) keep the id of the version that defined them, so type
   * filters and dynamic-field key types use this; `moveCall` targets use
   * {@link PackageIds.triex}. Equal to `triex` until the first upgrade.
   */
  triexOriginal: string
  /** Triex CLOB registry (shared object). */
  triexRegistry: string
  /**
   * Triex `fee_policy::FeePolicy` (shared object). Order placement, cancel,
   * cancel-all and modify on a `MultiCoinPool` take it by reference, and from
   * Cycle 8 so does every `trading_account` call that creates an account,
   * mints a cap, makes a proof or moves funds (the package-version gate).
   */
  triexFeePolicy: string
  /**
   * Triex `fee_policy::OperatorPayouts` (shared object, Cycle 8+). Created by
   * `fee_policy::init` in the same transaction as `FeePolicy`; it holds the
   * hub-operator beneficiaries, so `multicoin_pool::claim_operator_share`
   * takes it. Its id comes from the publish transaction's created objects,
   * not `Published.toml`. Unset on cycle-7 networks, which have no such object.
   */
  triexOperatorPayouts?: string
  /** multicoin package (defines the item `Balance` struct type). */
  multicoin: string
  /**
   * warehouse_receipts package (`receipt::redeem_receipt` /
   * `deposit_for_receipt`) — the CURRENT id, for `moveCall` targets.
   */
  warehouseReceipts: string
  /**
   * warehouse_receipts' ORIGINAL id, for type tags and event filters (receipt
   * and vault types keep the id of the version that defined them). Defaults
   * to {@link PackageIds.warehouseReceipts} when unset.
   */
  warehouseReceiptsOriginal?: string
  /**
   * `triex_hub_operator_adapter` package — the adapter `FeePolicy` pins to
   * register or rotate a storage unit's hub-share payout address.
   *
   * TODO(cycle-8, blocked): Cycle 8 moves the adapter onto `OperatorPayouts`
   * and it must be rewritten for the Cycle 8 world before it is published.
   */
  triexHubOperatorAdapter?: string
  /** The CRED trade-currency coin type (`0x…::cred::CRED`). */
  credCoinType: string
  /** World package (character owner-cap borrow/return). */
  world: string
  /** Original world package id (used for owner-cap type args). */
  worldOriginal: string
  /** The Sui `Clock` shared object — always `0x6`. */
  clock: string

  // ─── Armature (organizations & governance) — DESIGN-ARMATURE.md §9 ────────
  //
  // Each upgraded package carries a `*Original` sibling. `moveCall` targets use
  // the CURRENT id; dynamic-field key types and `StructType` filters must use
  // the ORIGINAL, because objects keep the type tag of the package version that
  // created them. Cycle 7 fresh-published every package; on `stillness` only
  // armature_trading has been upgraded since (v2), so its pair differs.

  /** armature_framework: ou, board_voting, proposal, composite, treasury_vault, controller. */
  armature: string
  armatureOriginal: string
  /** armature_proposals: the governance payload types and their `execute_*` dispatchers. */
  armatureProposals: string
  armatureProposalsOriginal: string
  /** armature_trading: governance-wrapped CLOB operations. */
  armatureTrading: string
  armatureTradingOriginal: string
  /** armature_vault: `ou_receipt_vault` (shared storage) + `acl` principals. */
  armatureVault: string
  armatureVaultOriginal: string
  /** `ou_receipt_vault::OuReceiptVaultRegistry` shared object (not a package). */
  ouReceiptVaultRegistry: string

  // ─── Hauling agreements (armature-vault kit) ─────────────────────────────
  // Optional: a network without hauling leaves them unset, and the hauling
  // writes throw `ValidationFailed` there.

  /** `hauling_agreements`: hauling + terms + config. */
  haulingAgreements?: string
  /** The shared hauling `Config` every post reads (fees, currencies). */
  haulingConfig?: string
  /** `agreements` (spec, payout, request) — CURRENT id, for calls. */
  agreements?: string
  /** `agreements`' ORIGINAL id, for type tags (`spec::Spec`). */
  agreementsOriginal?: string
  /** `roles` (`acl::Principal`) — claim-gate principals; CURRENT id, for calls. */
  roles?: string
  /**
   * `roles`' ORIGINAL id, for type tags (`acl::Principal`). Defaults to
   * `roles`, which is right while `roles` has never been upgraded.
   */
  rolesOriginal?: string
  /** `agreement_roles` — claim gates (`claim::requirement` / `satisfy`). */
  agreementRoles?: string
}

// ─── Client config ──────────────────────────────────────────────────────────

export interface TriexClientConfig {
  /** @mysten/sui SuiClient (fullnode reads + PTB input resolution). */
  suiClient: ClientWithCoreApi
  /** API key sent as `x-api-key` on all indexer reads. */
  apiKey: string
  /** Signs + submits PTBs. Required for any write; omit for read-only use. */
  executor?: TransactionExecutor
  /**
   * The player's Sui address (the signer behind `executor`). Required for write
   * flows that transfer created objects / coins back to the owner. For browser
   * wallets that expose the address dynamically, pass it per-call instead.
   */
  address?: string
  /**
   * Which API gateway serves indexer reads. Defaults to `voidwire` (a Voidwire
   * key, `sk_vw_…`); pass `triex` for a Trinary Exchange key. The `apiKey`
   * must belong to it: keys are not shared between gateways. Without a
   * `gateway`, an `indexerUrl` of `https://api.trinary.exchange` selects
   * `triex`.
   */
  gateway?: TriexGateway
  /**
   * Indexer base URL. Defaults to the `gateway`'s. Changes the host only; the
   * path layout follows `gateway`.
   */
  indexerUrl?: string
  /**
   * EVE Frontier world (tenant) to read, e.g. `liminality`, sent as `tenant` on
   * every indexer read. Omitted, the gateway answers for `stillness`. Coin
   * pools, organizations, keyspaces and the world catalogue are the same on
   * every tenant. Scopes indexer reads only: fullnode reads and transactions
   * take object ids and are not checked against it.
   */
  tenant?: string
  /** Network preset selector. Defaults to `testnet`. */
  network?: TriexNetwork
  /** Per-field overrides of the network's baked-in package IDs. */
  packageIds?: Partial<PackageIds>
  /**
   * The trading account this client operates, as its OWNER — typically a
   * shared account made with `account.createShared()`. Omitted, the client
   * finds the address's wallet-owned account on-chain (and creates one on
   * the first deposit or order). A shared account is never picked up
   * implicitly, so name it here to deposit into, withdraw from, trade or
   * revoke caps on it.
   */
  tradingAccountId?: string
  /**
   * Trade someone else's SHARED trading account with a TradeCap held by this
   * client's `address` (an agent's wallet). Orders, cancels, modifies and
   * claims build `generate_proof_as_trader` proofs; withdrawals, cap minting
   * and revocation, registration and item deposits are refused with
   * `TraderNotPermitted` before anything is built. See {@link TraderConfig}.
   */
  trader?: TraderConfig
}

/**
 * Trader mode: this client's `address` holds a TradeCap (and optionally a
 * DepositCap) on a shared trading account someone else owns.
 */
export interface TraderConfig {
  /** The shared trading account the caps are for. */
  tradingAccountId: string
  /** TradeCap object id, owned by the client's `address`. */
  tradeCapId: string
  /**
   * DepositCap object id, owned by the client's `address`. With it, a bid the
   * account cannot cover is topped up from THIS wallet via `deposit_with_cap`
   * (coins only — items cannot be deposited by a trader). Without it, such an
   * order fails with `InsufficientBalance` before anything is built.
   */
  depositCapId?: string
}

export interface ReadOnlyClientConfig {
  apiKey: string
  /**
   * Which API gateway serves reads. Defaults to `voidwire` (a Voidwire key,
   * `sk_vw_…`); pass `triex` for a Trinary Exchange key. Without a `gateway`,
   * an `indexerUrl` of `https://api.trinary.exchange` selects `triex`.
   */
  gateway?: TriexGateway
  indexerUrl?: string
  /**
   * EVE Frontier world (tenant) to read, e.g. `liminality`, sent as `tenant` on
   * every indexer read. Omitted, the gateway answers for `stillness`. Coin
   * pools, organizations, keyspaces and the world catalogue are the same on
   * every tenant. Scopes indexer reads only: fullnode reads and transactions
   * take object ids and are not checked against it.
   */
  tenant?: string
  network?: TriexNetwork
  packageIds?: Partial<PackageIds>
  /**
   * Optional fullnode client. Only `coins.*` reads use it (coin-pool books,
   * orders and fees are on-chain reads); everything else stays indexer-only.
   */
  suiClient?: ClientWithCoreApi
}

// ─── Domain types (inferred from the pinned wire schemas — see schemas.ts) ───

export type OrderSide = 'buy' | 'sell'

export type DiscoveryOrder = z.output<typeof DiscoveryOrderSchema>
export type DiscoveryResult = z.output<typeof DiscoveryResultSchema>
export type OrderbookOrder = z.output<typeof OrderbookOrderSchema>
export type PoolMetadata = z.output<typeof PoolMetadataSchema>
export type HubVaultInfo = z.output<typeof HubVaultSchema>
export type HubLocation = z.output<typeof HubLocationSchema>
export type HubLocationPage = z.output<typeof HubLocationPageSchema>
export type NearbyHub = z.output<typeof NearbyHubSchema>
export type HubEnriched = z.output<typeof HubEnrichedSchema>
export type AssemblyOwner = z.output<typeof AssemblyOwnerSchema>
export type AssemblyEnriched = z.output<typeof AssemblyEnrichedSchema>
export type TradingAccountOwner = z.output<typeof TradingAccountOwnerSchema>
export type SolarSystemName = z.output<typeof SolarSystemNameSchema>
export type Coordinates = z.output<typeof CoordinatesSchema>
export type SolarSystem = z.output<typeof SolarSystemSchema>
export type NearbySystem = z.output<typeof NearbySystemSchema>
export type BatchSystems = z.output<typeof BatchSystemsSchema>
export type NearbySystems = z.output<typeof NearbySystemsSchema>
export type CoordinateSearch = z.output<typeof CoordinateSearchSchema>
export type SolarSystemSuggestion = z.output<typeof SolarSystemSuggestionSchema>
export type AutocompleteSystems = z.output<typeof AutocompleteSystemsSchema>
export type SpatialStats = z.output<typeof SpatialStatsSchema>
export type HubItem = z.output<typeof HubItemSchema>
export type HubItemsPage = z.output<typeof HubItemsPageSchema>
export type CollectionHub = z.output<typeof CollectionHubSchema>
export type ItemRecipeComponent = z.output<typeof ItemRecipeComponentSchema>
export type ItemRecipe = z.output<typeof ItemRecipeSchema>
export type ItemSearchResult = z.output<typeof ItemSearchResultSchema>
export type ItemSearchPage = z.output<typeof ItemSearchPageSchema>
export type AssetBalance = z.output<typeof AssetBalanceSchema>
/**
 * The scale an item quantity carries: `decimals`, which describes the quantity
 * next to it, and `quantityKind`. Item base units (hangar, supply): 0 for
 * `units`, 9 for `mass` (1e-9 kg). Receipt units (receipt balances, hauling
 * cargo): 4 for `mass` (0.0001 kg), 0 for `units`. Both null when the indexer
 * did not report them.
 */
export type ItemScale = ReturnType<typeof itemScale>
/** `units` or `mass`; open, so a kind added upstream still type-checks. */
export type ItemQuantityKind = NonNullable<ItemScale['quantityKind']>
export type InventoryBalances = z.output<typeof InventoryBalancesSchema>
export type OpenOrder = z.output<typeof OpenOrderSchema>
export type OpenOrdersPage = z.output<typeof OpenOrdersPageSchema>
export type Fill = z.output<typeof FillSchema>
export type FillsPage = z.output<typeof FillsPageSchema>
export type Trade = z.output<typeof TradeSchema>
export type TradesPage = z.output<typeof TradesPageSchema>
export type SweepablePool = z.output<typeof SweepablePoolSchema>
export type SweepableItem = z.output<typeof SweepableItemSchema>
export type Sweepable = z.output<typeof SweepableSchema>

// Point lookups: one order, one fill.
export type OrderDetail = z.output<typeof OrderDetailSchema>
export type OrderDetailFill = z.output<typeof OrderDetailFillSchema>
export type OrderParty = z.output<typeof OrderPartySchema>
export type OrderCharacter = z.output<typeof OrderCharacterSchema>
export type OrderHub = z.output<typeof OrderHubSchema>
export type OrderCurrency = z.output<typeof OrderCurrencySchema>
export type FillDetail = z.output<typeof FillDetailSchema>

// Market-wide feeds, prices & rankings.
export type RecentTrade = z.output<typeof RecentTradeSchema>
export type RecentTradesPage = z.output<typeof RecentTradesPageSchema>
export type DisplayPrice = z.output<typeof DisplayPriceSchema>
export type HubEconomics = z.output<typeof HubEconomicsSchema>
export type PoolFees = z.output<typeof PoolFeesSchema>
export type PlatformStats = z.output<typeof PlatformStatsSchema>
export type StatsQuoteVolume = z.output<typeof StatsQuoteVolumeSchema>
export type StatsTopItem = z.output<typeof StatsTopItemSchema>
export type StatsTopOrg = z.output<typeof StatsTopOrgSchema>

// Characters & tribes.
export type Character = z.output<typeof CharacterSchema>
export type CharacterLookup = z.output<typeof CharacterLookupSchema>
export type Tribe = z.output<typeof TribeSchema>

// World reference data.
export type WorldItem = z.output<typeof WorldItemSchema>
export type ItemInfo = z.output<typeof ItemInfoSchema>
export type Blueprint = z.output<typeof BlueprintSchema>
export type BlueprintItem = z.output<typeof BlueprintItemSchema>
export type BlueprintFacility = z.output<typeof BlueprintFacilitySchema>
export type ItemBlueprints = z.output<typeof ItemBlueprintsSchema>

// Routing.
export type Route = z.output<typeof RouteSchema>
export type Waypoint = z.output<typeof WaypointSchema>
export type RouteComparison = z.output<typeof RouteComparisonSchema>
export type RoutingStats = z.output<typeof RoutingStatsSchema>

/** Order book for one pool: resting orders (not aggregated price levels). */
export interface Orderbook {
  poolId: string
  /** Bids, highest first. */
  bids: OrderbookOrder[]
  /** Asks, lowest first. */
  asks: OrderbookOrder[]
}

/**
 * Wire result of the one-call hub-item market read (`poolId` null when the
 * hub trades but no market exists for the item yet).
 */
export type HubItemMarket = z.output<typeof HubItemOrderbookSchema>

/**
 * Order book for one item at a trade hub, with the hub/pool context the
 * single-call endpoint returns alongside the resting orders.
 */
export interface HubItemOrderbook extends Orderbook {
  hubId: string
  /** Item collection backing the hub's vault (PTB input, §6.1). */
  collectionId: string
  /** The hub vault's configuration object; null when not yet indexed. */
  vaultConfigId: string | null
  /** Pool metadata (decimals, fee rate, names); null if the indexer lacks it. */
  metadata: PoolMetadata | null
}

/** Trade-hub detail — the vault descriptor + indexed location/ownership. */
export interface TradeHubDetail {
  hubId: string
  /** Item collection backing the hub's vault (PTB input, §6.1). */
  collectionId: string
  /** The hub vault's configuration object (PTB input, §6.1). */
  vaultConfigId: string
  /**
   * Location / ownership / visibility — null when the hub's location is not
   * revealed (etl-api 404s those; most hubs are private).
   */
  location: HubLocation | null
}

/** The player's on-chain trading account. */
export interface TradingAccount {
  tradingAccountId: string
  owner: string
}

/**
 * CRED balances for a player — read from the FULLNODE (head-current), because
 * the indexer's inventory endpoint serves item balances only.
 */
export interface CurrencyBalances {
  /** CRED held as wallet coins (base units). */
  wallet: bigint
  /** CRED held inside the trading account (base units); 0n when no BM. */
  tradingAccount: bigint
  /** Resolved trading account, when one exists. */
  tradingAccountId: string | null
}

// ─── Method params ──────────────────────────────────────────────────────────

export interface EnsureAccountResult {
  tradingAccountId: string
  created: boolean
}

export interface DiscoveryFilters {
  /** Comma-joined server-side; trade hub IDs and/or item collection IDs (max 100). */
  storageUnitIds?: string[]
  /** Numeric item type / asset id. */
  assetId?: string
  /** Only orders owned by this trading account ("my orders"). */
  tradingAccountId?: string
  /** Default `both`. */
  side?: 'buy' | 'sell' | 'both'
  /** Restrict to location-revealed (public) hubs. */
  publicOnly?: boolean
  /**
   * With `storageUnitIds`: orders on those hubs OR on any public hub (without
   * `storageUnitIds` it behaves like `publicOnly`).
   */
  includePublic?: boolean
  /** Drop orders on hubs that are offline; hubs of unknown state stay. */
  excludeOffline?: boolean
  cursor?: string
  /** Rows per page (default and max 100). */
  limit?: number
}

/**
 * A batch solar-system lookup takes ids OR names — never both, and never
 * neither. Modelled as a union so the compiler rejects the mistake the
 * gateway would answer with a 400.
 */
export type BatchSystemsParams =
  | { solarSystemIds: number[]; solarSystemNames?: never }
  | { solarSystemNames: string[]; solarSystemIds?: never }

/** Radius search around a named or numbered solar system. */
export interface NearbySystemsParams {
  /** Solar system name (case-insensitive) or numeric id. */
  solarSystem: string
  /** Search radius in light years (positive, max 10,000). */
  radiusLy: number
  /** Systems to return, nearest first (default 100, max 1,000). */
  limit?: number
}

/**
 * Radius search around an arbitrary point — for origins that are not
 * themselves a solar system, such as a ship or structure position read from
 * the chain.
 */
export interface CoordinateSearchParams {
  /** Origin coordinates in METRES, as decimal strings (they exceed 2^53). */
  x: string
  y: string
  z: string
  /** Search radius in light years (positive, max 10,000). */
  radiusLy: number
  /** Systems to return, nearest first (default 100, max 1,000). */
  limit?: number
}

/** Filters for the universe-wide hub location listing. */
export interface HubLocationFilters {
  /** Numeric solar system id to restrict to. */
  solarSystemId?: number
  /** Tenant (world) to list, overriding the client's `tenant`. */
  tenant?: string
  /** Only hubs that have trading initialised (a vault exists). */
  hasVault?: boolean
  cursor?: string
  /** Rows per page (1–100, default 50). */
  limit?: number
}

/** Cursor paging for the location listings (1–100 rows, default 50). */
export interface LocationPageParams {
  cursor?: string
  limit?: number
}

/**
 * Proximity search around a hub. `rangeLy` is the gateway's `range`: light
 * years, default and maximum 3500.
 */
export interface NearbyHubsParams {
  hubId: string
  rangeLy?: number
  /** Only hubs with open orders for this item type, e.g. `"70810"`. */
  assetId?: string
}

/**
 * Proximity search around a solar system rather than a hub — the form to use
 * when the origin hub is private and publishes no location.
 */
export interface NearbyHubsBySystemParams {
  /** Solar system id or name to search from. */
  solarSystem: string
  rangeLy?: number
  /** Only hubs with open orders for this item type, e.g. `"70810"`. */
  assetId?: string
}

export interface BalancesAtHubParams {
  /** Trade hub scoping the whole read (the collection derives from it). */
  storageUnitId: string
  /** Wallet whose warehouse (receipt) balances to include. */
  address?: string
  /**
   * Hub or character `owner_cap_id` selecting a hangar to include. Resolved
   * on-chain by the caller for now (Phase 2 adds automatic resolution).
   */
  inventoryKey?: string
  /** Organization (DAO) receipt vault ids to include. */
  vaultIds?: string[]
}

/** Look up one order on one pool (order ids are only unique per pool). */
export interface OrderLookupParams {
  poolId: string
  /**
   * Order id (Move `u128`) — a decimal string or bigint, never a number
   * (it exceeds 2^53). A `0x`-hex string is accepted and sent as decimal.
   */
  orderId: bigint | string
}

/** Filters for the universe-wide recent-trades feed. */
export interface RecentTradesParams extends HistoryPageParams {
  /** Only trades at location-revealed (public) hubs. */
  publicOnly?: boolean
  /** Only trades of this item type (numeric asset id). */
  assetId?: string
  /** Only trades at this trade hub (storage unit object id). */
  hubId?: string
}

/** Item-search options. */
export interface ItemSearchOptions extends MinCheckpoint {
  /** Matches to return. */
  limit?: number
  /**
   * Include each match's `supply` and `variants` (its keys — plain item and
   * neotype variants — with units in storage).
   */
  variants?: boolean
  /** Variant order: `supply` (default) or `storage_units`. */
  variantSort?: 'supply' | 'storage_units'
  /** Variants per match (default 5, max 50). */
  variantLimit?: number
  /** Tenant (world) to count supply in, overriding the client's `tenant`. */
  tenant?: string
}

/**
 * Batch display prices. `itemIds` alone → one vault-independent item-tier
 * price per item; with `storageUnitIds` → the per-hub waterfall per
 * (item, hub) pair. `storageUnitIds` must be one id (applied to every item)
 * or exactly as many as `itemIds` (paired by position).
 */
export interface DisplayPricesParams {
  /** Numeric item ids (max 100). */
  itemIds: string[]
  /** Trade hub or vault collection ids. */
  storageUnitIds?: string[]
  /**
   * Pair mode only: `false` disables falling back to the item-tier price for
   * a pair with no pool at that hub (default: fallback enabled).
   */
  fallback?: boolean
}

/** Price one item, optionally at one hub. */
export interface DisplayPriceParams {
  /** Trade hub or vault collection id to price against. */
  storageUnitId?: string
  /** As {@link DisplayPricesParams.fallback}. */
  fallback?: boolean
}

/** Request-side route modes (the response names them differently). */
export type RouteOptimization = 'fuel' | 'time' | 'balanced'

/** Ship parameters shared by the routing reads. */
export interface RouteShipParams {
  /**
   * Departure system NAME (case-insensitive). Routing takes names only —
   * and since cycle 7 names are player-reported, an unreported name 404s
   * (`RouteNotFound`) even though the system exists. Resolve candidates with
   * `spatial.autocompleteSystems()` first.
   */
  origin: string
  /** Arrival system NAME (case-insensitive); same caveat as `origin`. */
  destination: string
  /** Ship mass in game units (default 1.0); heavier pushes fuel routes to gates. */
  mass?: number
  /** 0–1 preference for stargates over drives, `balanced` only (default 0.5). */
  gateWeight?: number
  /** Ship's jump-drive range in light years (default 50). */
  maxJumpRangeLy?: number
}

export interface RouteParams extends RouteShipParams {
  /** `time` (default), `fuel`, or `balanced`. */
  optimization?: RouteOptimization
}

/** Cursorless history paging: epoch-ms bounds + limit (1–100). */
export interface HistoryPageParams {
  before?: number
  after?: number
  limit?: number
}

/**
 * Read-your-writes for the reads that support it: serve data that includes at
 * least this indexer checkpoint — typically `await client.checkpointOf(tx)`
 * after a write. If the indexer is behind, the gateway waits briefly and the
 * SDK retries a few times before returning whatever it has.
 */
export interface MinCheckpoint {
  minCheckpoint?: bigint | string
}

/** Open-orders paging, with read-your-writes. */
export interface OpenOrdersParams extends HistoryPageParams, MinCheckpoint {}

export interface FillsParams extends HistoryPageParams {
  poolId?: string
  /** The account's role in the fill. */
  side?: 'maker' | 'taker' | 'all'
}

export interface TradesParams extends HistoryPageParams, MinCheckpoint {
  /** The account's role in the trade. */
  side?: 'maker' | 'taker' | 'all'
  assetId?: string
}

export interface DepositCurrencyParams {
  amount: bigint
}

export interface DepositItemsParams {
  storageUnitId: string
  /** `amount` is item base units (1e-9 kg for `mass`), as the hangar counts. */
  items: { assetId: string; amount: bigint }[]
}

export interface WithdrawCurrencyParams {
  /** Omit to withdraw the full balance. */
  amount?: bigint
}

export interface WithdrawItemsParams {
  storageUnitId: string
  /**
   * Each listed asset is withdrawn from the trading account and redeemed into
   * the hangar at the hub: `amount` receipt units (`withdraw_multicoin`;
   * 0.0001 kg each for `mass`), or the full
   * balance when `amount` is omitted (`withdraw_all_multicoin`, the app's
   * sweep semantics).
   */
  items: { assetId: string; amount?: bigint }[]
  /** Defaults to the on-chain character resolved from the client address. */
  characterId?: string
}

export interface LimitOrderParams {
  storageUnitId: string
  assetId: string
  side: OrderSide
  /**
   * Price in quote (CRED) base units per receipt unit (multicoin scaling = 1):
   * per item for `units`, per 0.0001 kg for `mass`.
   */
  price: bigint
  /** Receipt units (0.0001 kg each for `mass`); a multiple of lot size. */
  quantity: bigint
  /** Epoch milliseconds; defaults to good-til-cancelled (MAX_U64). */
  expireAt?: bigint
  /** 0 = none (default), 1 = IOC, 2 = FOK, 3 = POST_ONLY. */
  orderType?: number
  /** 0 = allowed (default), 1 = cancel taker, 2 = cancel maker. */
  selfMatchingOption?: number
  /**
   * Override the quote (CRED) a bid needs in the trading account; defaults to
   * `computeBidQuoteDeposit(price, quantity, fees.bidEscrowFeeRate)` — the
   * notional plus a fee at the pool's highest taker/maker rate, read
   * on-chain, so the order is never under-funded.
   */
  quoteDeposit?: bigint
}

export interface MarketOrderParams {
  storageUnitId: string
  assetId: string
  side: OrderSide
  /** Receipt units (0.0001 kg each for `mass`). */
  quantity: bigint
  /**
   * Required for market buys — the CRED cost including the taker fee,
   * typically `estimateMarketBuyCost(book.asks, quantity, takerFeeRate)
   * .total`. The trading account is topped up to this amount; note a market
   * buy can spend whatever the account holds, so this is a funding target,
   * not a price cap.
   */
  quoteBudget?: bigint
  /** 0 = allowed (default), 1 = cancel taker, 2 = cancel maker. */
  selfMatchingOption?: number
}

export interface CancelOrderParams {
  storageUnitId: string
  assetId: string
  /**
   * Order id (Move `u128`), from `orders.openOrders()` / discovery. Keep it as
   * a decimal string or bigint — it exceeds 2^53.
   */
  orderId: bigint | string
}

export interface CancelAllOrdersParams {
  storageUnitId: string
  assetId: string
}

export interface ModifyOrderParams extends CancelOrderParams {
  /** New quantity — must be less than original and more than filled. */
  newQuantity: bigint
}

export interface ClaimSettledParams {
  /**
   * Item pools to claim from. Default: every item AND coin pool the sweepable
   * read reports with settled balances or fee turnover to fold.
   */
  poolIds?: string[]
}

export interface CancelOrdersParams {
  storageUnitId: string
  assetId: string
  /** Order ids (Move `u128`) — all must belong to the account, or none cancel. */
  orderIds: (bigint | string)[]
}

/** Identify an item pool by hub + item, or directly by pool id. */
export type PoolSelector =
  { storageUnitId: string; assetId: string } | { poolId: string }

/**
 * `orders.cleanExpired` — sweep expired orders off one item pool (Cycle 8,
 * permissionless).
 */
export type CleanExpiredOrdersParams = PoolSelector & {
  /**
   * Order ids (Move `u128`, decimal string or bigint), at most 100. Ids not on
   * the book or not yet expired are skipped, not aborted on.
   */
  orderIds: (bigint | string)[]
}

export type TradingFeesParams = PoolSelector & {
  /** Whose tier to resolve; defaults to the client address (if any). */
  address?: string
}

export interface MintCapParams {
  /** `trade` (TradeProof), `deposit` or `withdraw`. */
  kind: TradingAccountCapKind
  /** Who receives the cap; defaults to the trading-account owner. */
  recipient?: string
}

export interface MintCapResult extends TxResult {
  /** The minted cap's object id, when the executor surfaced created objects. */
  capId: string | null
}

export interface RevokeCapParams {
  /** Id of a Trade/Deposit/WithdrawCap on the account's allow-list. */
  capId: string
}

export interface CreateSharedAccountParams {
  /**
   * Address that receives the TradeCap — the agent's wallet. It can then
   * place, modify and cancel orders and claim settled proceeds on the new
   * account, but never withdraw.
   */
  trader: string
  /**
   * Also mint a DepositCap for `trader`, so it can top the account up from
   * its own wallet. Default false: only the owner funds the account.
   */
  depositCap?: boolean
  /**
   * CRED (base units) to deposit from the owner's wallet in the same
   * transaction. What the account holds is what the agent can lose.
   */
  initialDeposit?: bigint
}

export interface CreateSharedAccountResult extends TxResult {
  /** The new shared account's id (null when the executor surfaced no objects). */
  tradingAccountId: string | null
  /** The TradeCap sent to `trader`. */
  tradeCapId: string | null
  /** The DepositCap sent to `trader`, when one was requested. */
  depositCapId: string | null
}

/** Capabilities around one address's trading account. */
export interface TradingAccountCaps {
  /** The address's own trading account, if any. */
  tradingAccountId: string | null
  /** Cap ids live on that account's allow-list (empty without an account). */
  allowListed: string[]
  /** Caps the address holds, for any account. */
  held: OwnedTradingAccountCap[]
}

export interface CreatePoolParams {
  /** Hub whose vault collection the new market trades. */
  storageUnitId: string
  assetId: string
}

export interface CreatePoolResult extends TxResult {
  /** The new pool's id, when the executor surfaced created objects. */
  poolId: string | null
}

export interface ClaimOperatorShareParams {
  /** Item pools to settle the hub operator's fee share for (batched in one PTB). */
  poolIds: string[]
}

// ─── Voidwire-only reads: explore, hub top items, pools, players, variants ───
//
// Served by Voidwire (the default gateway) only; on `gateway: 'triex'` these
// reads throw `NotOnGateway` (except `explore.search`, which both serve).

export type LeaderboardItem = z.output<typeof LeaderboardItemSchema>
export type LeaderboardQuote = z.output<typeof LeaderboardQuoteSchema>
export type LeaderboardEntry = z.output<typeof LeaderboardEntrySchema>
export type LeaderboardPage = z.output<typeof LeaderboardPageSchema>
export type HubLeaderboardEntry = z.output<typeof HubLeaderboardEntrySchema>
export type HubLeaderboardPage = z.output<typeof HubLeaderboardPageSchema>
export type CharacterSummary = z.output<typeof CharacterSummarySchema>
export type SearchResults = z.output<typeof SearchResultsSchema>
export type HubTopItem = z.output<typeof HubTopItemSchema>
export type PoolSummary = z.output<typeof PoolSummarySchema>
export type PoolSummaryPage = z.output<typeof PoolSummaryPageSchema>
export type PoolFee = z.output<typeof PoolFeeSchema>
export type Player = z.output<typeof PlayerSchema>
export type PlayerPage = z.output<typeof PlayerPageSchema>
export type ItemVariantsPage = z.output<typeof ItemVariantsPageSchema>

/** Cursor paging: pass a page's `nextCursor` back as `cursor`. */
export interface CursorPageParams {
  cursor?: string
  limit?: number
}

/** The player leaderboard: global, or one organization's members. */
export interface LeaderboardParams extends CursorPageParams {
  /** Rank this organization's members (any unit id resolves to its root). */
  orgId?: string
}

/** `/v1/search`: which groups to return and how many of each. */
export interface SearchParams {
  /** Include characters (default true). */
  characters?: boolean
  /** Include organization units (default true). */
  orgs?: boolean
  /** Results per group (default 8, max 50). */
  limit?: number
  /** Resolve each organization's `imageUrl` / `description` (costs a lookup). */
  enrichOrgs?: boolean
}

/** Most-traded items at a hub. */
export interface HubTopItemsParams {
  /** Look-back window in days (1–90, default 7). */
  days?: number
  /** Items to return (1–50, default 10). */
  limit?: number
}

/** Every pool, oldest first. */
export interface PoolsParams extends CursorPageParams, MinCheckpoint {
  /** Only coin pools or only item pools. Ignored with a `cursor`. */
  kind?: 'coin' | 'item'
}

/** A pool's fees, optionally as one trading account pays them. */
export interface PoolFeeParams extends MinCheckpoint {
  /** Answer with this account's tier, turnover and schedules. */
  tradingAccountId?: string
}

/** One item type's keys in storage, ranked. */
export interface ItemVariantsParams extends MinCheckpoint {
  /** `supply` (default) or `storage_units`. */
  sort?: 'supply' | 'storage_units'
  /** Keys per page (default 50, max 200). */
  limit?: number
  /** A page's `nextCursor`: the keys ranked below it. */
  before?: string
  /** A page's `prevCursor`: the keys ranked above it. */
  after?: string
}

// ─── Trading-account capabilities ───────────────────────────────────────────
// Minted and found on chain by `@trinaryex/markets` (transactions, onchain);
// declared here because the account types above embed them.

/** Which `trading_account` capability to mint. */
export type TradingAccountCapKind = 'trade' | 'deposit' | 'withdraw'

/** A trading-account capability object held by an address. */
export interface OwnedTradingAccountCap {
  objectId: string
  kind: TradingAccountCapKind
  /** The account the cap acts on (it may belong to someone else). */
  tradingAccountId: string
}
