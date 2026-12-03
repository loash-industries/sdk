import { Transaction } from '@mysten/sui/transactions'
import type {
  TransactionObjectArgument,
  TransactionResult,
} from '@mysten/sui/transactions'
import type { ClientWithCoreApi } from '@mysten/sui/client'
import { normalizeSuiAddress } from '@mysten/sui/utils'

import { OrgHandle, OrgsWriteApi } from '@trinaryex/armature'
import { CoinsApi } from './coins/CoinsApi'
import {
  prepareCoinInput,
  getTradingAccountCoinBalance,
  prepareWalletCoinInput,
  sourceItemsIntoTradingAccount,
  fetchCharacterInfo,
  fetchSsuOwnerInfo,
  findOwnedTradingAccountCaps,
  getPoolTradingFees,
  getTradingAccountAllowList,
  getTradingAccountCurrencyBalance,
  getTradingAccountItemBalance,
  getWalletCurrencyBalance,
  toSsuObjectId,
  tradingAccountCapType,
  POOL_CREATION_FEE,
  cancelAllOrdersItem,
  cancelOrderItem,
  cancelOrdersItem,
  cleanExpiredOrdersItem,
  MAX_CLEAN_EXPIRED_ORDERS,
  claimOperatorShareItem,
  createPermissionlessPoolItem,
  depositCoin,
  depositCoinWithCap,
  generateProofAsOwner,
  generateProofAsTrader,
  mintTradingAccountCap,
  modifyOrderItem,
  newTradingAccount,
  placeLimitOrderItem,
  placeMarketOrderItem,
  redeemReceipt,
  registerTradingAccount,
  revokeTradingAccountCap,
  shareTradingAccount,
  withdrawAllCoin,
  withdrawAllMulticoin,
  withdrawCoin,
  withdrawMulticoin,
  foldPendingTurnover,
  withdrawSettledAmounts,
  foldPendingCoinTurnover,
  withdrawSettledCoinAmounts,
} from '@trinaryex/markets'
import {
  ExploreApi,
  resolvePackageIds,
  GATEWAY_URLS,
  resolveGateway,
  TriexClientError,
  TriexError,
  transactionCheckpoint,
  applyLivePackageIds,
  fetchLivePackageIds,
  type PackageIdRefresh,
  executeAndNormalize,
  findCreatedObject,
  GTC_EXPIRE,
  computeBidQuoteDeposit,
  IndexerClient,
} from '@trinaryex/core'
import { HaulingWriteApi } from '@trinaryex/hauling'
import type {
  NormalizedExecution,
  AssemblyEnriched,
  AssemblyOwner,
  AutocompleteSystems,
  TradingAccountOwner,
  BatchSystems,
  BatchSystemsParams,
  CoordinateSearch,
  CoordinateSearchParams,
  BalancesAtHubParams,
  CancelAllOrdersParams,
  CancelOrderParams,
  CancelOrdersParams,
  CleanExpiredOrdersParams,
  ClaimOperatorShareParams,
  ClaimSettledParams,
  CreatePoolParams,
  CreateSharedAccountParams,
  CreateSharedAccountResult,
  CreatePoolResult,
  MintCapParams,
  MintCapResult,
  PoolSelector,
  RevokeCapParams,
  TradingAccountCaps,
  TradingFeesParams,
  CurrencyBalances,
  DepositCurrencyParams,
  DepositItemsParams,
  DiscoveryFilters,
  DiscoveryResult,
  EnsureAccountResult,
  FillsPage,
  FillsParams,
  MinCheckpoint,
  OpenOrdersParams,
  HubEnriched,
  HubItemOrderbook,
  HubItemsPage,
  HubLocationFilters,
  HubLocationPage,
  ItemSearchOptions,
  ItemSearchPage,
  InventoryBalances,
  LimitOrderParams,
  LocationPageParams,
  MarketOrderParams,
  ModifyOrderParams,
  NearbyHub,
  NearbyHubsParams,
  NearbyHubsBySystemParams,
  NearbySystems,
  NearbySystemsParams,
  OpenOrdersPage,
  PackageIds,
  PoolMetadata,
  SolarSystem,
  SolarSystemName,
  SpatialStats,
  Sweepable,
  TradeHubDetail,
  TradesPage,
  TradesParams,
  TradingAccount,
  TraderConfig,
  TransactionExecutor,
  TriexClientConfig,
  TxResult,
  WithdrawCurrencyParams,
  WithdrawItemsParams,
  Character,
  CharacterLookup,
  DisplayPrice,
  DisplayPriceParams,
  DisplayPricesParams,
  FillDetail,
  HubEconomics,
  ItemInfo,
  ItemBlueprints,
  Blueprint,
  OrderDetail,
  OrderLookupParams,
  PlatformStats,
  PoolFees,
  RecentTradesPage,
  RecentTradesParams,
  Route,
  RouteComparison,
  RouteParams,
  RouteShipParams,
  RoutingStats,
  Tribe,
  WorldItem,
  CursorPageParams,
  HubTopItem,
  HubTopItemsParams,
  ItemVariantsPage,
  ItemVariantsParams,
  PlayerPage,
  PoolFee,
  PoolFeeParams,
  PoolSummaryPage,
  PoolsParams,
} from '@trinaryex/core'
import type { TradingFees } from '@trinaryex/markets'

/**
 * High-level, full-featured trading client for Trinary Exchange.
 *
 * Reads go through the indexer (Voidwire by default, `x-api-key`) except
 * currency balances, which are head-current fullnode reads; writes are built
 * as Sui PTBs and handed to the caller-supplied `executor` to sign. The API
 * surface is grouped: `account`, `balances`, `market`, `orders`, `spatial`,
 * `routing`, `characters`, `world`, `coins` (and `orgs`).
 *
 * Write flows mirror triex-app-api's production composition: the balance
 * manager is created on demand INSIDE the same PTB as the first operation,
 * deposits cover only the deficit (BM balance is consumed first), and every
 * order is atomic — deposit + proof + place in one transaction that rolls
 * back as a unit.
 *
 * ERRORS — every failure is a `TriexClientError` with a stable `code`. The
 * per-method `@throws` tags below list method-specific codes; in addition,
 * every indexer-backed method can throw `Unauthorized` (bad/missing key),
 * `RateLimited` (CU budget exhausted; carries `retryAfterMs`),
 * `IndexerError` (5xx/unexpected), and `UnexpectedResponse` (schema drift).
 */
export class TriexClient {
  readonly suiClient: ClientWithCoreApi
  readonly ids: PackageIds
  readonly indexer: IndexerClient
  private readonly executor?: TransactionExecutor
  private readonly address?: string
  /** Read-your-writes cache of resolved trading account ids, per owner (§12). */
  private readonly cachedTradingAccountIds = new Map<string, string>()
  /** Trader mode: a TradeCap on someone else's shared account (`config.trader`). */
  private readonly trader?: TraderConfig
  /** The account `config.tradingAccountId` / `config.trader` names, if any. */
  private readonly pinnedTradingAccountId?: string

  readonly account: AccountApi
  readonly balances: BalancesApi
  readonly market: MarketApi
  readonly orders: OrdersApi
  readonly spatial: SpatialApi
  readonly routing: RoutingApi
  readonly characters: CharactersApi
  readonly world: WorldApi
  /**
   * Cross-cutting discovery: the 30-day CRED-volume leaderboards (players
   * and public hubs) and one search over characters and organizations.
   */
  readonly explore: ExploreApi
  /**
   * Organization identity & discovery (Armature), plus `create()` /
   * `createStandalone()`. Address-taking methods default to the configured
   * player. Acting AS an organization lives on the
   * handle from `client.org(id)` — see DESIGN-ARMATURE.md §5.1.
   */
  readonly orgs: OrgsWriteApi
  /**
   * Coin (currency-pair) markets on `triex::pool` — reads (fullnode +
   * `/v1/coins`) and trading. See DESIGN-COINS.md.
   */
  readonly coins: CoinsApi
  /**
   * Hauling agreements: the job board, agreements in full, what a player can
   * accept and must do next, reputations and stats — and the writes: post,
   * accept, deliver, cancel, default, forfeit, collect, deleteCap.
   * Player-scoped reads default to the configured address.
   */
  readonly hauling: HaulingWriteApi

  /** The configured tenant; undefined leaves the gateway's default. */
  readonly tenant: string | undefined

  /** Package-id fields the caller pinned; a live refresh never moves them. */
  private readonly pinnedIds: ReadonlySet<string>

  /**
   * Construct a client and move its package ids to the live versions
   * (`refreshPackageIds`). A failed fetch keeps the baked ids rather than
   * failing construction; the returned client's `lastPackageIdRefresh` says
   * what happened.
   */
  static async connect(
    config: TriexClientConfig,
    opts?: { tenant?: string; url?: string },
  ): Promise<TriexClient> {
    const client = new TriexClient(config)
    try {
      await client.refreshPackageIds(opts)
    } catch {
      // Baked ids stay in force; the fetch error is not fatal here.
    }
    return client
  }

  /** What the last `refreshPackageIds` did; null before the first. */
  lastPackageIdRefresh: PackageIdRefresh | null = null

  constructor(config: TriexClientConfig) {
    this.suiClient = config.suiClient
    this.executor = config.executor
    this.address = config.address
    if (config.trader) {
      const { tradingAccountId, tradeCapId } = config.trader
      if (!tradingAccountId || !tradeCapId) {
        throw new TriexClientError(
          TriexError.ValidationFailed,
          '`trader` needs both `tradingAccountId` and `tradeCapId`.',
        )
      }
      if (
        config.tradingAccountId &&
        normalizeSuiAddress(config.tradingAccountId) !==
          normalizeSuiAddress(tradingAccountId)
      ) {
        throw new TriexClientError(
          TriexError.ValidationFailed,
          '`tradingAccountId` and `trader.tradingAccountId` name different accounts.',
        )
      }
      this.trader = config.trader
    }
    this.pinnedTradingAccountId =
      config.trader?.tradingAccountId ?? config.tradingAccountId
    this.tenant = config.tenant
    this.ids = resolvePackageIds(config.network ?? 'testnet', config.packageIds)
    this.pinnedIds = new Set(Object.keys(config.packageIds ?? {}))
    const gateway = resolveGateway(config.gateway, config.indexerUrl)
    this.indexer = new IndexerClient(
      config.indexerUrl ?? GATEWAY_URLS[gateway],
      config.apiKey,
      gateway,
      config.tenant,
    )

    this.account = new AccountApi(this)
    this.balances = new BalancesApi(this)
    this.market = new MarketApi(this)
    this.orders = new OrdersApi(this)
    this.spatial = new SpatialApi(this)
    this.routing = new RoutingApi(this)
    this.characters = new CharactersApi(this)
    this.world = new WorldApi(this)
    this.explore = new ExploreApi(this.indexer)
    this.orgs = new OrgsWriteApi(
      this.indexer,
      (addr) => this.requireAddress(addr),
      {
        suiClient: this.suiClient,
        ids: this.ids,
        requireExecutor: () => this.requireExecutor(),
      },
    )
    this.coins = new CoinsApi(this)
    this.hauling = new HaulingWriteApi({
      queries: this.indexer.hauling,
      indexer: this.indexer,
      suiClient: this.suiClient,
      ids: this.ids,
      requireAddress: (addr) => this.requireAddress(addr),
      requireExecutor: () => this.requireExecutor(),
    })
  }

  /**
   * Move this client's `moveCall` targets to the live package versions, from
   * the app's public package-id endpoint — so a routine upgrade (and the
   * retirement of the old version) needs no SDK release. Only upgrades of
   * the configured packages are applied: original ids, type tags and shared
   * objects never change, and ids pinned via `packageIds` stay pinned. Call
   * it again after a `TransactionFailed` for a retired package version.
   * @throws `IndexerError` when the endpoint can't be reached.
   */
  async refreshPackageIds(opts?: {
    tenant?: string
    url?: string
  }): Promise<PackageIdRefresh> {
    const live = await fetchLivePackageIds({
      ...opts,
      tenant: opts?.tenant ?? this.tenant,
    })
    this.lastPackageIdRefresh = applyLivePackageIds(
      this.ids,
      live,
      this.pinnedIds,
    )
    return this.lastPackageIdRefresh
  }

  /**
   * The checkpoint a transaction landed in, for read-your-writes: pass it as
   * `minCheckpoint` and the next indexer read reflects the write, without
   * sleeping or polling for the result.
   *
   * ```ts
   * const placed = await client.orders.limit({ … })
   * const { orders } = await client.orders.openOrders({
   *   minCheckpoint: await client.checkpointOf(placed),
   * })
   * ```
   *
   * Polls the fullnode briefly — a transaction is final a moment before it
   * is checkpointed. Needs a gRPC `suiClient` (`SuiGrpcClient`).
   * @throws `ValidationFailed` for a non-gRPC client; `Timeout`.
   */
  checkpointOf(
    tx: TxResult | string,
    opts?: { timeoutMs?: number; intervalMs?: number },
  ): Promise<bigint> {
    return transactionCheckpoint(
      this.suiClient,
      typeof tx === 'string' ? tx : tx.digest,
      opts,
    )
  }

  /**
   * Open a handle bound to one organization and one seat within it — the entry
   * point for acting AS an organization.
   *
   * `orgIdOrUnitId` may be the top-level organization or any unit in its tree;
   * the whole tree is resolved either way. The seat defaults to the caller's
   * highest-authority board, because that is the one most likely to make an
   * action immediate rather than deferred; `seat` pins a specific unit, and
   * `handle.as(daoId)` switches later.
   *
   * The handle caches the tree and the governance state it reads, so it is
   * worth keeping across a batch of actions and re-opening when you want to
   * observe a config change.
   *
   * @throws `AddressRequired` when no address is configured or passed;
   *   `OrgNotFound` when the id resolves to no organization.
   */
  async org(
    orgIdOrUnitId: string,
    options?: { seat?: string; address?: string },
  ): Promise<OrgHandle> {
    const address = this.requireAddress(options?.address)
    const org = await this.indexer.orgs.get(orgIdOrUnitId)
    return new OrgHandle(
      {
        suiClient: this.suiClient,
        indexer: this.indexer,
        ids: this.ids,
        requireExecutor: () => this.requireExecutor(),
        address,
      },
      org,
      options?.seat,
    )
  }

  /** @internal */
  requireExecutor(): TransactionExecutor {
    if (!this.executor) {
      throw new TriexClientError(
        TriexError.ExecutorRequired,
        'This operation writes on-chain and requires an `executor`.',
      )
    }
    return this.executor
  }

  /** @internal */
  requireAddress(override?: string): string {
    const addr = override ?? this.address
    if (!addr) {
      throw new TriexClientError(
        TriexError.AddressRequired,
        'This operation needs the player address — set `address` in config or pass it per-call.',
      )
    }
    return addr
  }

  /** @internal — the per-call or configured address, or undefined. */
  optionalAddress(override?: string): string | undefined {
    return override ?? this.address
  }

  /**
   * Resolve the player's trading account id. On-chain first (authoritative,
   * head-current — avoids the indexer-lag double-create race, DESIGN.md §12),
   * with an in-client cache (keyed by owner) for read-your-writes.
   * @internal
   */
  async resolveTradingAccountId(address: string): Promise<string | null> {
    const pinned = this.pinnedAccountFor(address)
    if (pinned) return pinned
    const cached = this.cachedTradingAccountIds.get(address)
    if (cached) return cached
    const structType = `${this.ids.triexOriginal}::trading_account::TradingAccount`
    const core = (this.suiClient as any).core
    const page = await core.listOwnedObjects({
      owner: address,
      type: structType,
      limit: 1,
    })
    const objectId: string | undefined = page?.objects?.[0]?.objectId
    if (objectId) this.cachedTradingAccountIds.set(address, objectId)
    return objectId ?? null
  }

  /**
   * @internal — the account `config.tradingAccountId` / `config.trader` pins,
   * when `address` is this client's own (or no address is configured).
   */
  pinnedAccountFor(address: string): string | undefined {
    if (!this.pinnedTradingAccountId) return undefined
    if (
      this.address &&
      normalizeSuiAddress(address) !== normalizeSuiAddress(this.address)
    ) {
      return undefined
    }
    return this.pinnedTradingAccountId
  }

  /** @internal — the trader-mode config, when this client trades by TradeCap. */
  traderConfig(): TraderConfig | undefined {
    return this.trader
  }

  /**
   * @internal — refuse an owner-only operation in trader mode, before
   * anything is built. A TradeCap cannot withdraw (`withdraw*` call
   * `generate_proof_as_owner`, which asserts the sender is the owner), mint,
   * revoke or register.
   */
  refuseInTraderMode(action: string): void {
    if (!this.trader) return
    throw new TriexClientError(
      TriexError.TraderNotPermitted,
      `${action} needs the trading account's owner; this client trades ${this.trader.tradingAccountId} with a TradeCap, which cannot withdraw, mint or revoke caps, register, or deposit items. Ask the owner to do it.`,
    )
  }

  /**
   * @internal — a TradeProof for `bm`: `generate_proof_as_trader` with the
   * configured TradeCap in trader mode, `generate_proof_as_owner` otherwise.
   */
  tradeProof(
    tx: Transaction,
    bm: TransactionObjectArgument,
  ): TransactionObjectArgument {
    return this.trader
      ? generateProofAsTrader(
          tx,
          this.ids,
          bm,
          tx.object(this.trader.tradeCapId),
        )[0]
      : generateProofAsOwner(tx, this.ids, bm)[0]
  }

  /**
   * @internal — trader mode: make sure the shared account holds `target` of
   * `coinType`. The shortfall comes from THIS wallet via `deposit_with_cap`
   * when a DepositCap is configured; otherwise it is an `InsufficientBalance`
   * error, because a TradeCap cannot deposit.
   */
  async fundTraderDeficit(
    tx: Transaction,
    bm: TransactionObjectArgument,
    coinType: string,
    target: bigint,
  ): Promise<void> {
    const trader = this.trader
    if (!trader) throw new Error('fundTraderDeficit outside trader mode')
    const held = await getTradingAccountCoinBalance(
      this.suiClient,
      this.ids,
      trader.tradingAccountId,
      coinType,
    )
    if (held >= target) return
    const label = coinType.split('::').pop() ?? 'coin'
    if (!trader.depositCapId) {
      throw new TriexClientError(
        TriexError.InsufficientBalance,
        `Trading account ${trader.tradingAccountId} holds ${held} ${label} but this order needs ${target}. A TradeCap cannot deposit: ask the owner to fund the account, or configure \`trader.depositCapId\` to top it up from this wallet.`,
      )
    }
    const coin = await prepareCoinInput(
      this.suiClient,
      tx,
      this.requireAddress(),
      coinType,
      target - held,
      `Insufficient ${label} in this wallet to top up the shared trading account (deposit_with_cap).`,
    )
    depositCoinWithCap(
      tx,
      this.ids,
      bm,
      tx.object(trader.depositCapId),
      coin,
      coinType,
    )
  }

  /**
   * @internal — trader mode: a sell must already be covered by items in the
   * shared account; a trader cannot deposit items.
   */
  async requireTraderItems(
    collectionId: string,
    assetId: bigint,
    amount: bigint,
  ): Promise<void> {
    const trader = this.trader
    if (!trader) throw new Error('requireTraderItems outside trader mode')
    const { balance } = await getTradingAccountItemBalance(
      this.suiClient,
      this.ids,
      trader.tradingAccountId,
      collectionId,
      assetId,
    )
    if (balance < amount) {
      throw new TriexClientError(
        TriexError.InsufficientBalance,
        `Trading account ${trader.tradingAccountId} holds ${balance} of item ${assetId} but this sell needs ${amount}. A TradeCap cannot deposit items: ask the owner to deposit them.`,
      )
    }
  }

  /** @internal */
  rememberTradingAccountId(owner: string, id: string): void {
    this.cachedTradingAccountIds.set(owner, id)
  }

  /**
   * @internal — the item pool for a hub + item (indexer: hub vault → pool),
   * or the pool id itself when given directly.
   */
  async resolveItemPoolId(selector: PoolSelector): Promise<string> {
    if ('poolId' in selector) return selector.poolId
    const vault = await this.indexer.hubVault(selector.storageUnitId)
    const poolId = await this.indexer.resolvePool({
      collectionId: vault.collectionId,
      assetId: selector.assetId,
    })
    if (!poolId) {
      throw new TriexClientError(
        TriexError.PoolNotFound,
        `No pool for item ${selector.assetId} at hub ${selector.storageUnitId}.`,
      )
    }
    return poolId
  }

  /**
   * @internal — start a write PTB against the trading account, creating it in
   * this same transaction when the player has none (the app's exact pattern).
   */
  async beginBmTx(owner: string): Promise<{
    tx: Transaction
    bm: TransactionObjectArgument
    existingBmId: string | null
  }> {
    const existingBmId = await this.resolveTradingAccountId(owner)
    const tx = new Transaction()
    const bm = existingBmId
      ? tx.object(existingBmId)
      : newTradingAccount(tx, this.ids)[0]
    return { tx, bm, existingBmId }
  }

  /**
   * @internal — finish a BM write: transfer a freshly-created BM to the owner,
   * execute, capture the new BM id from objectChanges, and map to TxResult.
   */
  async finishBmTx(
    tx: Transaction,
    bm: TransactionObjectArgument,
    existingBmId: string | null,
    owner: string,
  ): Promise<TxResult> {
    if (!existingBmId) tx.transferObjects([bm as TransactionResult], owner)
    const res = await executeAndNormalize(this.requireExecutor(), tx)
    if (!existingBmId) {
      const created = findCreatedTradingAccountId(res)
      if (created) this.rememberTradingAccountId(owner, created)
    }
    return toTxResult(res)
  }

  /**
   * @internal — the player's BM id, or a typed error when none exists.
   *
   * Resolution order: the account `config.tradingAccountId` / `config.trader`
   * pins; else the address's WALLET-OWNED account (fullnode
   * `listOwnedObjects`). A shared account is never found implicitly — it has
   * no address owner — so an owner holding both keeps operating the
   * wallet-owned one unless the client is pointed at the shared one.
   */
  async requireTradingAccountId(owner: string): Promise<string> {
    const id = await this.resolveTradingAccountId(owner)
    if (!id) {
      throw new TriexClientError(
        TriexError.TradingAccountNotFound,
        'No trading account exists for this address yet.',
      )
    }
    return id
  }
}

/** @internal — pull the created TradingAccount id out of executor results. */
function findCreatedTradingAccountId(res: NormalizedExecution): string | null {
  return (
    findCreatedObject(res, '::trading_account::TradingAccount')?.objectId ??
    null
  )
}

const MAX_U128 = (1n << 128n) - 1n

/** Sender for read-only simulations when no address is configured. */
const ZERO_ADDRESS = '0x' + '0'.repeat(64)

/**
 * @internal — order ids are Move `u128` since cycle 7. Accept a bigint or a
 * decimal (or 0x-hex) string, and reject anything outside the u128 range
 * with a typed `ValidationFailed`.
 */
function parseOrderId(orderId: bigint | string): bigint {
  const text = typeof orderId === 'string' ? orderId.trim() : null
  const id =
    text === null
      ? (orderId as bigint)
      : /^(\d+|0x[0-9a-fA-F]+)$/.test(text)
        ? BigInt(text)
        : -1n
  if (id < 0n || id > MAX_U128) {
    throw new TriexClientError(
      TriexError.ValidationFailed,
      `Invalid order id ${String(orderId)}: expected a u128 integer.`,
    )
  }
  return id
}

/**
 * @internal — `clean_expired_orders` takes 1..=`MAX_CLEAN_EXPIRED_ORDERS` ids
 * (`constants::max_fills`); more aborts `ETooManyOrders` on-chain.
 */
function validateCleanExpiredIds(orderIds: (bigint | string)[]): bigint[] {
  if (orderIds.length === 0 || orderIds.length > MAX_CLEAN_EXPIRED_ORDERS) {
    throw new TriexClientError(
      TriexError.ValidationFailed,
      `cleanExpired takes 1 to ${MAX_CLEAN_EXPIRED_ORDERS} order ids per call (got ${orderIds.length}).`,
    )
  }
  return orderIds.map(parseOrderId)
}

/** @internal */
function toTxResult(res: NormalizedExecution): TxResult {
  return {
    digest: res.digest,
    createdObjects: res.createdObjects,
    raw: res.raw,
  }
}

// ─── account ─────────────────────────────────────────────────────────────────

class AccountApi {
  constructor(private readonly c: TriexClient) {}

  /**
   * #1 read — the player's trading account, or null if none exists.
   * @throws `AddressRequired` when no address is configured or passed.
   */
  async get(address?: string): Promise<TradingAccount | null> {
    const owner = this.c.requireAddress(address)
    const id = await this.c.resolveTradingAccountId(owner)
    if (!id) return null
    if (this.c.traderConfig() && this.c.pinnedAccountFor(owner) === id) {
      // A trader's account belongs to someone else: read the real owner.
      const res = await (this.c.suiClient as any).core
        .getObject({ objectId: id, include: { json: true } })
        .catch(() => null)
      const onChainOwner = res?.object?.json?.owner
      if (typeof onChainOwner === 'string') {
        return { tradingAccountId: id, owner: onChainOwner }
      }
    }
    return { tradingAccountId: id, owner }
  }

  /**
   * Create a SHARED trading account owned by the client address and hand an
   * agent a TradeCap on it, in one transaction:
   * `trading_account::new` → `mint_trade_cap` → transfer to `trader`
   * [→ `mint_deposit_cap` → transfer] [→ `deposit` of `initialDeposit` CRED]
   * → `register_trading_account` → `transfer::public_share_object`.
   *
   * The agent can then place, modify and cancel orders and claim settled
   * proceeds (a client with `config.trader`), but never withdraw: `withdraw*`
   * require the owner's signature or a WithdrawCap. It can still LOSE value
   * through bad trades, so what you deposit bounds what is at risk. Revoke the
   * cap with `revokeCap()` on a client pointed at the account
   * (`config.tradingAccountId`).
   *
   * A new account is needed because Sui only shares an object in the
   * transaction that creates it — the wallet-owned account cannot be
   * converted. The shared account is not picked up implicitly by this client
   * afterwards (see `config.tradingAccountId`). Shared objects go through
   * consensus, so its transactions are slightly slower.
   * @throws `TraderNotPermitted` in trader mode; `ValidationFailed`
   *   (non-positive `initialDeposit`); `AddressRequired` | `ExecutorRequired`;
   *   `InsufficientBalance` when the wallet cannot cover `initialDeposit`;
   *   `TransactionFailed` on-chain (`EMaxTradingAccountsReached` past 100
   *   registered accounts).
   */
  async createShared(
    params: CreateSharedAccountParams,
  ): Promise<CreateSharedAccountResult> {
    this.c.refuseInTraderMode('Creating a shared trading account')
    if (params.initialDeposit !== undefined && params.initialDeposit <= 0n) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'initialDeposit must be positive (omit it to deposit nothing).',
      )
    }
    const trader = normalizeSuiAddress(params.trader)
    const owner = this.c.requireAddress()
    const executor = this.c.requireExecutor()
    const tx = new Transaction()
    const [bm] = newTradingAccount(tx, this.c.ids)
    const tradeCap = mintTradingAccountCap(tx, this.c.ids, bm, 'trade')
    tx.transferObjects([tradeCap], trader)
    if (params.depositCap) {
      const depositCap = mintTradingAccountCap(tx, this.c.ids, bm, 'deposit')
      tx.transferObjects([depositCap], trader)
    }
    if (params.initialDeposit !== undefined) {
      const coin = await prepareWalletCoinInput(
        this.c.suiClient,
        tx,
        owner,
        this.c.ids.credCoinType,
        params.initialDeposit,
        'Insufficient CRED in the wallet for the initial deposit.',
      )
      depositCoin(tx, this.c.ids, bm, coin)
    }
    registerTradingAccount(tx, this.c.ids, bm)
    shareTradingAccount(tx, this.c.ids, bm)
    const res = await executeAndNormalize(executor, tx)
    return {
      ...toTxResult(res),
      tradingAccountId: findCreatedTradingAccountId(res),
      tradeCapId:
        findCreatedObject(res, tradingAccountCapType(this.c.ids, 'trade'))
          ?.objectId ?? null,
      depositCapId: params.depositCap
        ? (findCreatedObject(res, tradingAccountCapType(this.c.ids, 'deposit'))
            ?.objectId ?? null)
        : null,
    }
  }

  /**
   * #1 write — idempotently create the trading account if missing.
   * @throws `AddressRequired` | `ExecutorRequired` on missing config;
   *   `TransactionFailed` on an on-chain abort; `UnexpectedResponse` when the
   *   executor result carries no created-object info.
   */
  async ensure(address?: string): Promise<EnsureAccountResult> {
    const owner = this.c.requireAddress(address)
    const existing = await this.c.resolveTradingAccountId(owner)
    if (existing) return { tradingAccountId: existing, created: false }

    const executor = this.c.requireExecutor()
    const tx = new Transaction()
    const bm = newTradingAccount(tx, this.c.ids)
    tx.transferObjects([bm], owner)
    const res = await executeAndNormalize(executor, tx)

    const id = findCreatedTradingAccountId(res)
    if (!id) {
      throw new TriexClientError(
        TriexError.UnexpectedResponse,
        'Trading account created but no created-object info found — have the executor include effects+objectTypes (v2) or objectChanges (legacy).',
      )
    }
    this.c.rememberTradingAccountId(owner, id)
    return { tradingAccountId: id, created: true }
  }

  /**
   * File the trading account under its owner in the on-chain registry
   * (`trading_account::register_trading_account`) — optional bookkeeping that
   * lets `registry::get_trading_account_ids` list it. Owner-only; at most 100
   * accounts per owner.
   * @throws `AddressRequired` | `ExecutorRequired`; `TradingAccountNotFound`;
   *   `TransactionFailed` on-chain (e.g. `EMaxTradingAccountsReached`).
   */
  async register(): Promise<TxResult> {
    this.c.refuseInTraderMode('Registering a trading account')
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    const executor = this.c.requireExecutor()
    const tx = new Transaction()
    registerTradingAccount(tx, this.c.ids, tx.object(tradingAccountId))
    return toTxResult(await executeAndNormalize(executor, tx))
  }

  /**
   * Mint a capability on the trading account and transfer it to `recipient`
   * (default: the owner). A TradeCap yields TradeProofs
   * (`generate_proof_as_trader`), a DepositCap / WithdrawCap moves funds in /
   * out. NOTE: the SDK's default trading account is an address-owned
   * object, so only transactions its owner signs can use it as an input. Caps
   * matter for accounts owned by an object (TRIEX-158) or shared; they do not
   * let another wallet trade a wallet-owned one — use `createShared()` for
   * that.
   * @throws `ValidationFailed` (unknown kind); `AddressRequired` |
   *   `ExecutorRequired`; `TradingAccountNotFound`; `TransactionFailed`
   *   on-chain (`EMaxCapsReached` past 1000 live caps).
   */
  async mintCap(params: MintCapParams): Promise<MintCapResult> {
    if (!['trade', 'deposit', 'withdraw'].includes(params.kind)) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        `Unknown cap kind "${params.kind}" — expected trade, deposit or withdraw.`,
      )
    }
    this.c.refuseInTraderMode('Minting a capability')
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    const executor = this.c.requireExecutor()
    const tx = new Transaction()
    const cap = mintTradingAccountCap(
      tx,
      this.c.ids,
      tx.object(tradingAccountId),
      params.kind,
    )
    tx.transferObjects([cap], params.recipient ?? owner)
    const res = await executeAndNormalize(executor, tx)
    const created = findCreatedObject(
      res,
      tradingAccountCapType(this.c.ids, params.kind),
    )
    return { ...toTxResult(res), capId: created?.objectId ?? null }
  }

  /**
   * Revoke a Trade/Deposit/WithdrawCap by id (`revoke_trade_cap` removes any
   * of the three from the allow-list). Owner-only. To revoke an agent's cap
   * on a shared account, point the client at it (`config.tradingAccountId`).
   * @throws `TraderNotPermitted` in trader mode; `AddressRequired` | `ExecutorRequired`; `TradingAccountNotFound`;
   *   `TransactionFailed` (`ECapNotInList` when the id is not listed).
   */
  async revokeCap(params: RevokeCapParams): Promise<TxResult> {
    this.c.refuseInTraderMode('Revoking a capability')
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    const executor = this.c.requireExecutor()
    const tx = new Transaction()
    revokeTradingAccountCap(
      tx,
      this.c.ids,
      tx.object(tradingAccountId),
      params.capId,
    )
    return toTxResult(await executeAndNormalize(executor, tx))
  }

  /**
   * Capabilities around an address (default: the client address): the cap
   * ids live on its trading account's allow-list, and the caps it holds for
   * any account. Fullnode reads.
   * @throws `AddressRequired`.
   */
  async caps(address?: string): Promise<TradingAccountCaps> {
    const owner = this.c.requireAddress(address)
    const [tradingAccountId, held] = await Promise.all([
      this.c.resolveTradingAccountId(owner),
      findOwnedTradingAccountCaps(this.c.suiClient, this.c.ids, owner),
    ])
    const allowListed = tradingAccountId
      ? await getTradingAccountAllowList(this.c.suiClient, tradingAccountId)
      : []
    return { tradingAccountId, allowListed, held }
  }

  /**
   * #5 — deposit CRED from the wallet into the trading account. In trader
   * mode it needs `trader.depositCapId` (`deposit_with_cap`).
   * @throws `ValidationFailed` (non-positive amount); `TraderNotPermitted`
   *   in trader mode without a DepositCap; `AddressRequired` |
   *   `ExecutorRequired`; `InsufficientBalance` when the wallet cannot cover
   *   the amount; `TransactionFailed` on an on-chain abort.
   */
  async depositCurrency(params: DepositCurrencyParams): Promise<TxResult> {
    if (params.amount <= 0n) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'Deposit amount must be positive.',
      )
    }
    const owner = this.c.requireAddress()
    this.c.requireExecutor()
    const trader = this.c.traderConfig()
    if (trader && !trader.depositCapId) {
      this.c.refuseInTraderMode('Depositing without a DepositCap')
    }
    const { tx, bm, existingBmId } = await this.c.beginBmTx(owner)
    const coin = await prepareWalletCoinInput(
      this.c.suiClient,
      tx,
      owner,
      this.c.ids.credCoinType,
      params.amount,
      'Insufficient CRED in the wallet for this deposit.',
    )
    if (trader?.depositCapId) {
      depositCoinWithCap(
        tx,
        this.c.ids,
        bm,
        tx.object(trader.depositCapId),
        coin,
      )
    } else {
      depositCoin(tx, this.c.ids, bm, coin)
    }
    return this.c.finishBmTx(tx, bm, existingBmId, owner)
  }

  /**
   * #4 — deposit items (wallet receipts → hangar) into the trading account.
   * @throws `AddressRequired` | `ExecutorRequired`; `HubNotFound` (unknown
   *   hub); `ValidationFailed` (non-positive amount); `InsufficientBalance`
   *   when receipts+hangar cannot cover; `CollectionMismatch` when receipts
   *   live in a foreign collection; `CharacterNotFound` when hangar sourcing
   *   is needed but no character resolves; `TransactionFailed` on-chain.
   */
  async depositItems(params: DepositItemsParams): Promise<TxResult> {
    this.c.refuseInTraderMode('Depositing items')
    const owner = this.c.requireAddress()
    this.c.requireExecutor()
    const vault = await this.c.indexer.hubVault(params.storageUnitId)
    const ssuObjectId = toSsuObjectId(params.storageUnitId)
    const { tx, bm, existingBmId } = await this.c.beginBmTx(owner)
    for (const item of params.items) {
      await sourceItemsIntoTradingAccount(
        this.c.suiClient,
        tx,
        this.c.ids,
        bm,
        {
          owner,
          ssuObjectId,
          vaultConfigId: vault.vaultConfigId,
          vaultCollectionId: vault.collectionId,
          assetId: BigInt(item.assetId),
          amount: item.amount,
          tradingAccountId: existingBmId,
          deficitMode: false,
        },
      )
    }
    return this.c.finishBmTx(tx, bm, existingBmId, owner)
  }

  /**
   * #13 — withdraw CRED from the trading account to the wallet. Withdraw-all
   * on an empty trading account is an on-chain no-op success.
   * @throws `TraderNotPermitted` in trader mode; `AddressRequired` | `ExecutorRequired`; `TradingAccountNotFound`
   *   when no trading account exists; `TransactionFailed` on-chain (e.g.
   *   partial amount exceeding the balance).
   */
  async withdrawCurrency(params?: WithdrawCurrencyParams): Promise<TxResult> {
    this.c.refuseInTraderMode('Withdrawing')
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    const executor = this.c.requireExecutor()
    const tx = new Transaction()
    const bm = tx.object(tradingAccountId)
    const coin =
      params?.amount !== undefined
        ? withdrawCoin(tx, this.c.ids, bm, params.amount)
        : withdrawAllCoin(tx, this.c.ids, bm)
    tx.transferObjects([coin], owner)
    return toTxResult(await executeAndNormalize(executor, tx))
  }

  /**
   * #12 — withdraw items from the BM into the hangar at a hub: `amount` per
   * item, or the full balance when omitted.
   * @throws `TraderNotPermitted` in trader mode; `ValidationFailed` (non-positive amount); `AddressRequired` |
   *   `ExecutorRequired`; `TradingAccountNotFound`; `HubNotFound`;
   *   `CharacterNotFound` when no on-chain character resolves (pass
   *   `characterId` explicitly); `TransactionFailed` on-chain (e.g.
   *   `EMultiCoinBalanceTooLow` for an amount above the balance).
   */
  async withdrawItems(params: WithdrawItemsParams): Promise<TxResult> {
    this.c.refuseInTraderMode('Withdrawing')
    if (params.items.some((i) => i.amount !== undefined && i.amount <= 0n)) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'Item withdrawal amounts must be positive (omit `amount` to withdraw all).',
      )
    }
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    const executor = this.c.requireExecutor()
    const vault = await this.c.indexer.hubVault(params.storageUnitId)
    const ssuObjectId = toSsuObjectId(params.storageUnitId)

    let characterId = params.characterId
    if (!characterId) {
      const info = await fetchCharacterInfo(this.c.suiClient, this.c.ids, owner)
      if (!info) {
        throw new TriexClientError(
          TriexError.CharacterNotFound,
          `No on-chain character resolved for ${owner} — pass characterId explicitly.`,
        )
      }
      characterId = info.characterId
    }
    // `is_owner` selects OwnerCap<StorageUnit> vs OwnerCap<Character> in the
    // redeem; true only when the player owns this hub.
    const ssuOwner = await fetchSsuOwnerInfo(
      this.c.suiClient,
      ssuObjectId,
      owner,
    )

    const tx = new Transaction()
    const bm = tx.object(tradingAccountId)
    for (const item of params.items) {
      const assetId = BigInt(item.assetId)
      const balance =
        item.amount !== undefined
          ? withdrawMulticoin(
              tx,
              this.c.ids,
              bm,
              vault.collectionId,
              assetId,
              item.amount,
            )
          : withdrawAllMulticoin(
              tx,
              this.c.ids,
              bm,
              vault.collectionId,
              assetId,
            )
      redeemReceipt(tx, this.c.ids, balance, {
        ssuObjectId,
        characterId,
        vaultConfigId: vault.vaultConfigId,
        collectionId: vault.collectionId,
        isOwner: ssuOwner !== null,
      })
    }
    return toTxResult(await executeAndNormalize(executor, tx))
  }

  /**
   * Claimable proceeds + idle BM items (indexer manifest, lags by seconds;
   * pass `minCheckpoint` to read past a write).
   * @throws `AddressRequired`; `TradingAccountNotFound` when no trading
   *   account exists.
   */
  async sweepable(opts?: MinCheckpoint): Promise<Sweepable> {
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    return this.c.indexer.sweepable(tradingAccountId, opts)
  }

  /**
   * Who owns these trading accounts — up to 200 trading account ids per call.
   *
   * `owner` comes back TAGGED (`player:<wallet>` or `ou:<org_id>`) rather than
   * as a bare address, because an account can belong to an organization as
   * easily as to a character. This is how a counterparty id from the order
   * book or a fill turns into a name. 50 CU.
   */
  owners(params: {
    tradingAccountIds: string[]
  }): Promise<TradingAccountOwner[]> {
    return this.c.indexer.tradingAccountOwners(params.tradingAccountIds)
  }

  /**
   * Claim settled (post-fill) proceeds from pools into the trading account,
   * and fold each pool's pending maker-fee turnover into the account's fee
   * tier (`fold_pending_turnover`) so it trades at its real rate everywhere.
   *
   * By default this covers every item AND coin pool the sweepable manifest
   * reports with settled balances or turnover to fold; `poolIds` limits it
   * to those item pools. The proceeds then show up in `balances.currency()`
   * / BM item balances and can be withdrawn. In trader mode the proof comes
   * from the TradeCap; proceeds still settle only into the account.
   * @throws `AddressRequired` | `ExecutorRequired`; `TradingAccountNotFound`;
   *   `ValidationFailed` when there is nothing to claim or fold;
   *   `TransactionFailed` on-chain.
   */
  async claimSettled(params?: ClaimSettledParams): Promise<TxResult> {
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    const executor = this.c.requireExecutor()

    const hasSettled = (b: { base: bigint; quote: bigint; cred: bigint }) =>
      b.base > 0n || b.quote > 0n || b.cred > 0n
    let pools: { poolId: string; quoteCoinType?: string; claim: boolean }[]
    let coinPools: {
      poolId: string
      baseCoinType: string
      quoteCoinType: string
      claim: boolean
    }[] = []
    if (params?.poolIds?.length) {
      pools = params.poolIds.map((poolId) => ({ poolId, claim: true }))
    } else {
      const manifest = await this.c.indexer.sweepable(tradingAccountId)
      pools = manifest.pools
        .filter((p) => hasSettled(p.settled) || p.pendingTurnover > 0n)
        .map((p) => ({
          poolId: p.poolId,
          quoteCoinType: p.quoteAssetId ?? undefined,
          claim: hasSettled(p.settled),
        }))
      coinPools = manifest.coinPools
        .filter((p) => hasSettled(p.settled) || p.pendingTurnover > 0n)
        .map((p) => ({
          poolId: p.poolId,
          baseCoinType: p.baseCoinType,
          quoteCoinType: p.quoteCoinType,
          claim: hasSettled(p.settled),
        }))
    }
    if (pools.length === 0 && coinPools.length === 0) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'Nothing settled to claim — no pools with claimable balances or fee turnover to fold.',
      )
    }

    const tx = new Transaction()
    const bm = tx.object(tradingAccountId)
    const proof = this.c.tradeProof(tx, bm)
    for (const pool of pools) {
      if (pool.claim) {
        withdrawSettledAmounts(tx, this.c.ids, {
          poolId: pool.poolId,
          bm,
          proof,
          quoteCoinType: pool.quoteCoinType,
        })
      }
      foldPendingTurnover(tx, this.c.ids, {
        poolId: pool.poolId,
        bm,
        quoteCoinType: pool.quoteCoinType,
      })
    }
    for (const pool of coinPools) {
      if (pool.claim) {
        withdrawSettledCoinAmounts(tx, this.c.ids, {
          ...pool,
          account: bm,
          proof,
        })
      }
      foldPendingCoinTurnover(tx, this.c.ids, { ...pool, account: bm })
    }
    return toTxResult(await executeAndNormalize(executor, tx))
  }
}

// ─── balances ─────────────────────────────────────────────────────────────────

class BalancesApi {
  constructor(private readonly c: TriexClient) {}

  /**
   * #2 — hub-scoped ITEM balances (indexer). Defaults `address` to the client
   * address and auto-fills `tradingAccountId` when one resolves. Pass
   * `includeHangar: true` to also resolve the character's hangar slot
   * (`inventoryKey`) on-chain when not supplied explicitly.
   */
  /**
   * @throws `AddressRequired` when no address resolves; `HubNotFound` for an
   *   unknown storage unit.
   */
  async atHub(
    params: BalancesAtHubParams & { includeHangar?: boolean },
  ): Promise<InventoryBalances> {
    const address = params.address ?? this.c.requireAddress()
    const tradingAccountId =
      (await this.c.resolveTradingAccountId(address)) ?? undefined
    let inventoryKey = params.inventoryKey
    if (!inventoryKey && params.includeHangar) {
      const info = await fetchCharacterInfo(
        this.c.suiClient,
        this.c.ids,
        address,
      )
      inventoryKey = info?.ownerCapId
    }
    return this.c.indexer.inventoryBalances({
      ...params,
      address,
      tradingAccountId,
      inventoryKey,
    })
  }

  /**
   * #3 — CRED balances (wallet + trading account), read from the FULLNODE:
   * the indexer's inventory endpoint serves items only, and currency values
   * feed write-flow deficit math, which must be head-current (§12).
   */
  /** @throws `AddressRequired`; fullnode transport errors pass through raw. */
  async currency(address?: string): Promise<CurrencyBalances> {
    const owner = this.c.requireAddress(address)
    const [wallet, tradingAccountId] = await Promise.all([
      getWalletCurrencyBalance(
        this.c.suiClient,
        owner,
        this.c.ids.credCoinType,
      ),
      this.c.resolveTradingAccountId(owner),
    ])
    const tradingAccount = tradingAccountId
      ? await getTradingAccountCurrencyBalance(
          this.c.suiClient,
          this.c.ids,
          tradingAccountId,
        )
      : 0n
    return { wallet, tradingAccount, tradingAccountId }
  }
}

// ─── market ────────────────────────────────────────────────────────────────────

class MarketApi {
  constructor(private readonly c: TriexClient) {}

  /** #6 — discover open orders across the universe (most recent first). 150 CU. */
  discover(filters?: DiscoveryFilters): Promise<DiscoveryResult> {
    return this.c.indexer.discovery(filters)
  }

  /**
   * #7 — trade-hub detail: vault descriptor + location (null if unrevealed).
   * Two reads, 40 CU.
   * @throws `HubNotFound` for an unknown hub id.
   */
  async hub(hubId: string, opts?: MinCheckpoint): Promise<TradeHubDetail> {
    const [vault, location] = await Promise.all([
      this.c.indexer.hubVault(hubId, opts),
      this.c.indexer.hubLocation(hubId),
    ])
    return {
      hubId: vault.hubId,
      collectionId: vault.collectionId,
      vaultConfigId: vault.vaultConfigId,
      location,
    }
  }

  /**
   * #8 — items with open orders at a trade hub. 20 CU.
   * @throws `HubNotFound` for an unknown hub id.
   */
  itemsAtHub(hubId: string): Promise<HubItemsPage> {
    return this.c.indexer.hubItems(hubId)
  }

  /**
   * #8a — resolve an item name to its `assetId`: search item types by
   * partial, case-insensitive name (or exact numeric ID). Each match carries
   * display metadata, mass, and crafting recipes; best matches first. 50 CU.
   */
  searchItems(
    query: string,
    opts?: ItemSearchOptions,
  ): Promise<ItemSearchPage> {
    return this.c.indexer.searchItems(query, opts?.limit, opts)
  }

  /**
   * #9a — resolve the pool for an item at a trade hub (hub → vault collection
   * → pool). Two reads, 50 CU.
   * @throws `HubNotFound` for an unknown hub; `PoolNotFound` when no market
   *   exists for the pair.
   */
  async resolvePool(params: {
    storageUnitId: string
    assetId: string
  }): Promise<string> {
    const vault = await this.c.indexer.hubVault(params.storageUnitId)
    const poolId = await this.c.indexer.resolvePool({
      collectionId: vault.collectionId,
      assetId: params.assetId,
    })
    if (!poolId) {
      throw new TriexClientError(
        TriexError.PoolNotFound,
        `No pool for item ${params.assetId} at hub ${params.storageUnitId}.`,
      )
    }
    return poolId
  }

  /**
   * #9 — order book for one item at a trade hub. A single indexer call: the
   * gateway resolves the hub's pool and returns the book with pool metadata
   * embedded. 50 CU.
   * @throws `HubNotFound` for an unknown hub; `PoolNotFound` when no market
   *   exists for the pair.
   */
  async orderbook(params: {
    storageUnitId: string
    assetId: string
  }): Promise<HubItemOrderbook> {
    const book = await this.c.indexer.hubItemOrderbook({
      hubId: params.storageUnitId,
      assetId: params.assetId,
    })
    if (!book.poolId) {
      throw new TriexClientError(
        TriexError.PoolNotFound,
        `No pool for item ${params.assetId} at hub ${params.storageUnitId}.`,
      )
    }
    return { ...book, poolId: book.poolId }
  }

  /**
   * #10/#11 — pool metadata (decimals, fee rate, hub linkage). The fee is
   * the pool's fee-class ENTRY tier — an upper bound on any taker's rate.
   * 20 CU.
   * @throws `PoolNotFound` for an unknown pool id.
   */
  poolMetadata(poolId: string): Promise<PoolMetadata> {
    return this.c.indexer.poolMetadata(poolId)
  }

  // ─── Locations ─────────────────────────────────────────────────────────────

  /**
   * Every indexed hub location, cursor-paged — the universe-wide counterpart
   * to `hub()`. Narrow with `solarSystemId`, `tenant`, or `hasVault` (only
   * hubs where trading is actually initialised). 50 CU per page;
   * `iterateHubLocations` walks every page.
   */
  hubLocations(filters?: HubLocationFilters): Promise<HubLocationPage> {
    return this.c.indexer.hubLocations(filters)
  }

  /**
   * Where an item is currently for sale, cursor-paged: the hub locations with
   * open sell orders for `assetId`. Pair with `orderbook()` to price one.
   * 50 CU per page; `iterateItemLocations` walks every page.
   */
  itemLocations(
    assetId: string,
    opts?: LocationPageParams,
  ): Promise<HubLocationPage> {
    return this.c.indexer.itemLocations(assetId, opts)
  }

  /**
   * Hubs within `rangeLy` light years of a hub (default and max 3500),
   * optionally only those with open orders for one item. 50 CU.
   * @throws `HubNotFound` when the origin hub publishes no location — use
   *   `nearbyHubsBySystem()` for a private origin.
   */
  nearbyHubs(params: NearbyHubsParams): Promise<NearbyHub[]> {
    return this.c.indexer.nearbyHubs(params)
  }

  /**
   * The same proximity search centred on a solar system id or name. Prefer a
   * numeric id — a name resolves only once a player has reported it
   * (cycle 7). 50 CU.
   * @throws `SolarSystemNotFound` when a name can't be resolved.
   */
  nearbyHubsBySystem(params: NearbyHubsBySystemParams): Promise<NearbyHub[]> {
    return this.c.indexer.nearbyHubsBySystem(params)
  }

  /**
   * Batch hub detail for a watchlist — location, market count, and last
   * storage activity for up to 200 hubs in one call. Cheaper than a `hub()`
   * per id, at the cost of the vault descriptor and the resolved system name
   * (feed the ids to `solarSystemNames()` for the latter). 50 CU.
   */
  hubsEnriched(params: { hubIds: string[] }): Promise<HubEnriched[]> {
    return this.c.indexer.hubsEnriched(params.hubIds)
  }

  /** Owner wallet for up to 200 assembly (structure) object ids. 50 CU. */
  assemblyOwners(params: { assemblyIds: string[] }): Promise<AssemblyOwner[]> {
    return this.c.indexer.assemblyOwners(params.assemblyIds)
  }

  /** `assemblyOwners()` plus owner character and assembly name. 50 CU. */
  assembliesEnriched(params: {
    assemblyIds: string[]
  }): Promise<AssemblyEnriched[]> {
    return this.c.indexer.assembliesEnriched(params.assemblyIds)
  }

  /**
   * Display names for up to 200 numeric solar system ids. A name is null
   * until a player has reported it (cycle 7) — display the id then. 50 CU.
   */
  solarSystemNames(params: {
    solarSystemIds: number[]
  }): Promise<SolarSystemName[]> {
    return this.c.indexer.solarSystemNames(params.solarSystemIds)
  }

  // ─── Item-pool lifecycle (on-chain writes) ─────────────────────────────────

  /**
   * Open a new item market: `multicoin_pool::create_permissionless_pool` for
   * `assetId` in the hub's vault collection, paying the 500 CRED creation fee
   * (`POOL_CREATION_FEE`) from the wallet. The pool joins the CRED multicoin
   * default fee class.
   * @throws `AddressRequired` | `ExecutorRequired`; `HubNotFound`;
   *   `InsufficientBalance` when the wallet holds under 500 CRED;
   *   `TransactionFailed` on-chain (`EMulticoinPoolAlreadyExists` when the
   *   market exists, `EQuoteNotApproved`).
   */
  async createPool(params: CreatePoolParams): Promise<CreatePoolResult> {
    const owner = this.c.requireAddress()
    const executor = this.c.requireExecutor()
    const vault = await this.c.indexer.hubVault(params.storageUnitId)
    const tx = new Transaction()
    const fee = await prepareWalletCoinInput(
      this.c.suiClient,
      tx,
      owner,
      this.c.ids.credCoinType,
      POOL_CREATION_FEE,
      'Insufficient CRED in the wallet for the 500 CRED pool creation fee.',
    )
    createPermissionlessPoolItem(tx, this.c.ids, {
      collectionId: vault.collectionId,
      assetId: BigInt(params.assetId),
      creationFee: fee,
    })
    const res = await executeAndNormalize(executor, tx)
    const pool = findCreatedObject(res, '::multicoin_pool::MultiCoinPool<')
    return { ...toTxResult(res), poolId: pool?.objectId ?? null }
  }

  /**
   * Pay out accrued hub-operator fee shares (`claim_operator_share`, batched
   * one call per pool): the operator's share goes to the collection's
   * registered beneficiary, the remainder to the treasury. Since triex v3 both
   * legs are paid into the recipients' address balances (`send_funds`) rather
   * than minted as coin objects, so the result creates no coins. Permissionless —
   * the destinations come from on-chain configuration, so any signer may run
   * it.
   * @throws `ValidationFailed` (no pools); `ExecutorRequired`;
   *   `TransactionFailed` on-chain (`ENoOperatorBeneficiary` when a share is
   *   owed but no beneficiary is registered for the collection).
   */
  async claimOperatorShare(
    params: ClaimOperatorShareParams,
  ): Promise<TxResult> {
    if (params.poolIds.length === 0) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'claimOperatorShare needs at least one pool id.',
      )
    }
    const executor = this.c.requireExecutor()
    const tx = new Transaction()
    for (const poolId of params.poolIds) {
      claimOperatorShareItem(tx, this.c.ids, { poolId })
    }
    return toTxResult(await executeAndNormalize(executor, tx))
  }

  // ─── Market-wide feeds, prices & rankings ──────────────────────────────────

  /**
   * The latest trades across every item market, newest first — the public
   * tape. At most 50 per page; page with `nextCursor` as `before` (or
   * `iterateRecentTrades`), poll with `after`. Unlike `orders.trades()`,
   * `price` / `quantity` / `feeAmount` are HUMAN-READABLE decimal strings
   * already scaled by the quote decimals, and `feeRateBps` is the fill's own
   * effective taker rate. 50 CU.
   */
  recentTrades(params?: RecentTradesParams): Promise<RecentTradesPage> {
    return this.c.indexer.recentTrades(params)
  }

  /**
   * Display prices for up to 100 items — item-wide, or per hub when
   * `storageUnitIds` is given (one id for all, or one per item). This is the
   * PLAIN market price with no trading fee; `tier` says where it came from
   * (`traded` → `item` → `book` → `estimated` → `unknown`). 50 CU.
   * @throws `ValidationFailed` over 100 items or for a mismatched
   *   `storageUnitIds` length.
   */
  displayPrices(params: DisplayPricesParams): Promise<DisplayPrice[]> {
    return this.c.indexer.displayPrices(params)
  }

  /** Display price (no fee) for one item, optionally at one hub. 20 CU. */
  displayPrice(
    itemId: string,
    opts?: DisplayPriceParams,
  ): Promise<DisplayPrice> {
    return this.c.indexer.displayPrice(itemId, opts)
  }

  /**
   * Fee reserve and open-order liquidity depth for up to 200 hubs (raw
   * integers; vanished hubs omitted). 50 CU.
   */
  hubEconomics(params: { hubIds: string[] }): Promise<HubEconomics[]> {
    return this.c.indexer.hubEconomics(params.hubIds)
  }

  /** Pools ranked by unclaimed fee balance (default 20, max 100). 50 CU. */
  topPoolsByFees(opts?: { limit?: number }): Promise<PoolFees[]> {
    return this.c.indexer.topPoolsByFees(opts?.limit)
  }

  /**
   * Platform-wide statistics: trades and active traders by window, volume
   * per quote currency, top items, organization / shared-storage / pilot
   * totals and 30-day daily series. Cached upstream up to 60 s. 50 CU.
   */
  stats(): Promise<PlatformStats> {
    return this.c.indexer.stats()
  }

  /**
   * The items traded at one hub over the last `days` (default 7, max 90),
   * ranked by quote (CRED) volume, raw and human-readable. Cached 30 s
   * upstream. Voidwire only. 30 CU.
   * @throws `NotOnGateway` on `gateway: 'triex'`.
   */
  hubTopItems(hubId: string, opts?: HubTopItemsParams): Promise<HubTopItem[]> {
    return this.c.indexer.hubTopItems(hubId, opts)
  }

  /**
   * Every pool — coin (`Pool<Base, Quote>`) and item (`MultiCoinPool`) —
   * oldest first, with its types, item and hub and when it was created.
   * Filter by `kind`; page with `cursor` (`iteratePools` walks every page).
   * Voidwire only. 30 CU per page.
   * @throws `NotOnGateway` on `gateway: 'triex'`.
   */
  pools(params?: PoolsParams): Promise<PoolSummaryPage> {
    return this.c.indexer.pools(params)
  }

  /**
   * A pool's current taker and maker fees as indexed — or, with
   * `tradingAccountId`, that account's fee class, tier, trailing turnover
   * and the fee schedules. `orders.fees()` is the head-current on-chain
   * read. Voidwire only. 20 CU.
   * @throws `PoolNotFound`; `NotOnGateway` on `gateway: 'triex'`.
   */
  poolFee(poolId: string, opts?: PoolFeeParams): Promise<PoolFee> {
    return this.c.indexer.poolFee(poolId, opts)
  }
}

// ─── spatial ─────────────────────────────────────────────────────────────────

/**
 * The star map: where solar systems are, and what is near what.
 *
 * Separate from `market` on purpose — these reads describe the universe
 * itself, not anything traded in it, and they need no account, no hub, and no
 * signer. Coordinates are metres as decimal strings and distances are light
 * years, because the values run past 2^53 and a double would round them.
 */
class SpatialApi {
  constructor(private readonly c: TriexClient) {}

  /**
   * One solar system by name or numeric id — `"EHK-KH7"` and `"30000142"`
   * both resolve. Names are PLAYER-REPORTED in cycle 7: a name works only
   * once someone has reported it, and `solarSystemName` is null until then;
   * an id always works. 20 CU.
   * @throws `SolarSystemNotFound` when nothing matches.
   */
  system(solarSystem: string): Promise<SolarSystem> {
    return this.c.indexer.solarSystem(solarSystem)
  }

  /**
   * Up to 100 systems in one call, by id or by name (not both). Unmatched
   * identifiers (including unreported names) are omitted, so compare `count`
   * against what you asked for to detect misses. 50 CU.
   * @throws `ValidationFailed` when neither or both selectors are given.
   */
  systems(params: BatchSystemsParams): Promise<BatchSystems> {
    return this.c.indexer.solarSystems(params)
  }

  /**
   * Systems within `radiusLy` light years of another system, nearest first.
   * The origin is excluded. This is the "what is in jump range of here" read.
   * 50 CU.
   * @throws `SolarSystemNotFound` for an unknown origin.
   */
  nearbySystems(params: NearbySystemsParams): Promise<NearbySystems> {
    return this.c.indexer.nearbySystems(params)
  }

  /**
   * The same radius search around an arbitrary point, for an origin that is
   * not itself a system — a ship or structure position read from the chain.
   * 50 CU.
   */
  systemsNearCoordinates(
    params: CoordinateSearchParams,
  ): Promise<CoordinateSearch> {
    return this.c.indexer.systemsNearCoordinates(params)
  }

  /**
   * Name-prefix autocomplete, alphabetical. Returns identifiers only and is
   * served from an in-memory index, so it is much cheaper than `system()` —
   * resolve the chosen suggestion with that. Only player-reported names are
   * indexed, so this is also how to find names `routing` will accept. 20 CU.
   */
  autocompleteSystems(
    query: string,
    opts?: { limit?: number },
  ): Promise<AutocompleteSystems> {
    return this.c.indexer.autocompleteSystems(query, opts?.limit)
  }

  /**
   * How many systems the coordinate index holds, whether it is loaded, and
   * (`knownSolarSystemNames`) how many can currently be looked up by name.
   * 20 CU.
   */
  stats(): Promise<SpatialStats> {
    return this.c.indexer.spatialStats()
  }
}

// ─── routing ─────────────────────────────────────────────────────────────────

/**
 * Travel routes over the stargate network plus jump-drive hops. Origins and
 * destinations are solar system NAMES — and in cycle 7 names are
 * player-reported, so only systems someone has named can be routed between
 * (`spatial.autocompleteSystems()` lists the ones that can). Waypoints
 * through unnamed systems carry a null `solarSystemName`.
 */
class RoutingApi {
  constructor(private readonly c: TriexClient) {}

  /**
   * The optimal route for one mode — `time` (default), `fuel`, or `balanced`
   * (weighted by `gateWeight`). Ship `mass` and `maxJumpRangeLy` shape which
   * hops exist and what they cost. 100 CU.
   * @throws `RouteNotFound` when a name is unknown/unreported or the pair is
   *   unreachable under these parameters (a larger `maxJumpRangeLy` may help).
   */
  route(params: RouteParams): Promise<Route> {
    return this.c.indexer.route(params)
  }

  /**
   * All three modes in one consistent call, to show the jumps-vs-fuel
   * trade-off. Priced as three searches: 300 CU.
   * @throws `RouteNotFound` when no mode connects the pair.
   */
  compare(params: RouteShipParams): Promise<RouteComparison> {
    return this.c.indexer.compareRoutes(params)
  }

  /** Graph coverage and the default jump range the drive edges use. 20 CU. */
  stats(): Promise<RoutingStats> {
    return this.c.indexer.routingStats()
  }
}

// ─── characters ──────────────────────────────────────────────────────────────

/**
 * Player characters and their tribes — who is behind an address, an order or
 * an organization seat. Character names are not unique and a wallet can hold
 * several characters, so the by-name and by-address reads return lists.
 */
class CharactersApi {
  constructor(private readonly c: TriexClient) {}

  /**
   * One character by object id; `enrich` adds the on-chain `ownerCapId` and
   * `assemblyId`. 20 CU.
   * @throws `CharacterNotFound`.
   */
  get(characterId: string, opts?: { enrich?: boolean }): Promise<Character> {
    return this.c.indexer.character(characterId, opts)
  }

  /**
   * Every character a wallet holds, newest first — defaults to the
   * configured player's address. 20 CU.
   * @throws `AddressRequired` when no address is configured or passed.
   */
  async byAddress(
    address?: string,
    opts?: { enrich?: boolean },
  ): Promise<Character[]> {
    return this.c.indexer.charactersByAddress(
      this.c.requireAddress(address),
      opts,
    )
  }

  /** Characters whose name matches EXACTLY, newest first. 20 CU. */
  byName(name: string): Promise<Character[]> {
    return this.c.indexer.charactersByName(name)
  }

  /**
   * Resolve up to 500 wallet addresses to characters with tribe names in one
   * call; every address is echoed back, unresolved ones with null fields.
   * 50 CU.
   * @throws `ValidationFailed` over 500 addresses.
   */
  batch(params: { addresses: string[] }): Promise<CharacterLookup[]> {
    return this.c.indexer.charactersBatch(params.addresses)
  }

  /**
   * A tribe (game-world faction — not an on-chain organization) by id.
   * 20 CU.
   * @throws `TribeNotFound`.
   */
  tribe(tribeId: number): Promise<Tribe> {
    return this.c.indexer.tribe(tribeId)
  }

  /**
   * Every player (wallet) with a character, in address order, with its
   * current character on the tenant. Up to 1000 per page; `iteratePlayers`
   * walks every page. Voidwire only. 50 CU per page.
   * @throws `NotOnGateway` on `gateway: 'triex'`.
   */
  players(params?: CursorPageParams): Promise<PlayerPage> {
    return this.c.indexer.players(params)
  }
}

// ─── world ───────────────────────────────────────────────────────────────────

/**
 * Static game reference data: the item catalogue and crafting recipes. It
 * changes only when the game client data does, so fetch once and cache —
 * every call still costs CUs. Ids come back as `assetId` strings, joining
 * onto every market read. (Name search lives on `market.searchItems()`.)
 */
class WorldApi {
  constructor(private readonly c: TriexClient) {}

  /** The full curated item list. 20 CU. */
  items(): Promise<WorldItem[]> {
    return this.c.indexer.worldItems()
  }

  /**
   * Name and group for one item type id. 20 CU.
   * @throws `ItemNotFound`.
   */
  item(assetId: string): Promise<ItemInfo> {
    return this.c.indexer.worldItem(assetId)
  }

  /** Every crafting recipe, as blueprints. 20 CU. */
  recipes(): Promise<Blueprint[]> {
    return this.c.indexer.recipes()
  }

  /**
   * Blueprints producing (`producedBy`) and consuming (`usedIn`) one item —
   * both empty when no blueprint touches it. 20 CU.
   */
  recipesFor(assetId: string): Promise<ItemBlueprints> {
    return this.c.indexer.recipesFor(assetId)
  }

  /**
   * An item type's keys — the plain item and each neotype variant — with
   * units in live storage units, ranked by supply (default) or by storage
   * units holding them, plus the type's total. A 5-minute snapshot. Page
   * down with `nextCursor` as `before`, up with `prevCursor` as `after`.
   * Voidwire only. 30 CU.
   * @throws `ItemNotFound`; `NotOnGateway` on `gateway: 'triex'`.
   */
  itemVariants(
    typeId: string,
    opts?: ItemVariantsParams,
  ): Promise<ItemVariantsPage> {
    return this.c.indexer.itemVariants(typeId, opts)
  }
}

// ─── orders ──────────────────────────────────────────────────────────────────

class OrdersApi {
  constructor(private readonly c: TriexClient) {}

  /**
   * The fee ladder of an item pool and — when an address resolves (param or
   * client config) and has a trading account — the tier, trailing turnover
   * and taker/maker rates that account trades at. Head-current fullnode read
   * (one simulated transaction of view calls; nothing executes).
   *
   * Since cycle 7 both sides pay: bids on top of the quote (taker fee when
   * they match, maker fee escrowed while they rest), asks out of their
   * proceeds. Use `account.takerFeeRate` (or `entryTakerFeeRate`) with
   * `estimateMarketBuyCost` / `estimateMarketSellProceeds`, and
   * `bidEscrowFeeRate` with `computeBidQuoteDeposit`.
   * @throws `HubNotFound` | `PoolNotFound` when resolving by hub + item;
   *   `TransactionFailed` when the view calls abort (unknown pool);
   *   `UnexpectedResponse` when the Sui client cannot return command results.
   */
  async fees(params: TradingFeesParams): Promise<TradingFees> {
    const poolId = await this.c.resolveItemPoolId(params)
    const address = this.c.optionalAddress(params.address)
    const tradingAccountId = address
      ? await this.c.resolveTradingAccountId(address)
      : null
    return getPoolTradingFees(this.c.suiClient, this.c.ids, {
      poolId,
      sender: address ?? ZERO_ADDRESS,
      tradingAccountId,
    })
  }

  /**
   * #10 — place a limit order, atomically: [create BM if missing] → deposit
   * only the deficit (items for sells, CRED+fee for bids; BM balance consumed
   * first) → owner proof → place. Defaults to good-til-cancelled.
   *
   * A bid is funded for its notional plus a fee at the pool's highest
   * taker/maker rate (read on-chain, `TradingFees.bidEscrowFeeRate`), which
   * covers any split between matching and resting at any tier; what the
   * order does not use stays in the trading account. Asks need no quote —
   * their fee comes out of the proceeds.
   *
   * In trader mode (`config.trader`) the proof is `generate_proof_as_trader`
   * and nothing is deposited from the hangar: a sell must already be in the
   * account, and a bid's shortfall is either topped up via
   * `deposit_with_cap` (with `trader.depositCapId`) or an
   * `InsufficientBalance` error.
   * @throws `ValidationFailed` (non-positive price/quantity);
   *   `AddressRequired` | `ExecutorRequired`; `HubNotFound` | `PoolNotFound`;
   *   `InsufficientBalance` when the wallet/hangar cannot fund the deficit;
   *   `CollectionMismatch` | `CharacterNotFound` (sell funding);
   *   `TransactionFailed` on an on-chain abort (message explains which —
   *   max open orders, expired timestamp, …).
   */
  async limit(params: LimitOrderParams): Promise<TxResult> {
    if (params.quantity <= 0n || params.price <= 0n) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'Limit orders need a positive price and quantity.',
      )
    }
    const owner = this.c.requireAddress()
    this.c.requireExecutor()
    const isBid = params.side === 'buy'

    const vault = await this.c.indexer.hubVault(params.storageUnitId)
    const poolId = await this.requirePool(vault.collectionId, params)
    const { tx, bm, existingBmId } = await this.c.beginBmTx(owner)

    if (!isBid && this.c.traderConfig()) {
      await this.c.requireTraderItems(
        vault.collectionId,
        BigInt(params.assetId),
        params.quantity,
      )
    } else if (!isBid) {
      await sourceItemsIntoTradingAccount(
        this.c.suiClient,
        tx,
        this.c.ids,
        bm,
        {
          owner,
          ssuObjectId: toSsuObjectId(params.storageUnitId),
          vaultConfigId: vault.vaultConfigId,
          vaultCollectionId: vault.collectionId,
          assetId: BigInt(params.assetId),
          amount: params.quantity,
          tradingAccountId: existingBmId,
          deficitMode: true,
        },
      )
    } else {
      let quoteAmount = params.quoteDeposit
      if (quoteAmount === undefined) {
        const fees = await getPoolTradingFees(this.c.suiClient, this.c.ids, {
          poolId,
          sender: owner,
        })
        quoteAmount = computeBidQuoteDeposit(
          params.price,
          params.quantity,
          fees.bidEscrowFeeRate,
        )
      }
      if (quoteAmount <= 0n) {
        throw new TriexClientError(
          TriexError.ValidationFailed,
          'Invalid quote deposit amount.',
        )
      }
      await this.depositQuoteDeficit(tx, bm, existingBmId, owner, quoteAmount)
    }

    const proof = this.c.tradeProof(tx, bm)
    placeLimitOrderItem(tx, this.c.ids, {
      poolId,
      bm,
      proof,
      orderType: params.orderType ?? 0,
      selfMatchingOption: params.selfMatchingOption ?? 0,
      price: params.price,
      quantity: params.quantity,
      isBid,
      expireTimestamp: params.expireAt ?? GTC_EXPIRE,
    })
    return this.c.finishBmTx(tx, bm, existingBmId, owner)
  }

  /**
   * #11 — place a market order. Sells fund items like a limit sell (the
   * taker fee comes out of the proceeds); buys REQUIRE `quoteBudget` (cost
   * incl. the taker fee, charged once on the whole matched quote — see
   * `estimateMarketBuyCost`), and the trading account is topped up to it.
   * Unspent quote stays in the trading account.
   * @throws as `limit()`, plus `ValidationFailed` when a buy has no
   *   `quoteBudget`; on-chain `TransactionFailed` includes empty-book /
   *   slippage aborts.
   */
  async market(params: MarketOrderParams): Promise<TxResult> {
    if (params.quantity <= 0n) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'Market orders need a positive quantity.',
      )
    }
    const owner = this.c.requireAddress()
    this.c.requireExecutor()
    const isBid = params.side === 'buy'

    const vault = await this.c.indexer.hubVault(params.storageUnitId)
    const poolId = await this.requirePool(vault.collectionId, params)
    const { tx, bm, existingBmId } = await this.c.beginBmTx(owner)

    if (!isBid && this.c.traderConfig()) {
      await this.c.requireTraderItems(
        vault.collectionId,
        BigInt(params.assetId),
        params.quantity,
      )
    } else if (!isBid) {
      await sourceItemsIntoTradingAccount(
        this.c.suiClient,
        tx,
        this.c.ids,
        bm,
        {
          owner,
          ssuObjectId: toSsuObjectId(params.storageUnitId),
          vaultConfigId: vault.vaultConfigId,
          vaultCollectionId: vault.collectionId,
          assetId: BigInt(params.assetId),
          amount: params.quantity,
          tradingAccountId: existingBmId,
          deficitMode: true,
        },
      )
    } else {
      if (!params.quoteBudget || params.quoteBudget <= 0n) {
        throw new TriexClientError(
          TriexError.ValidationFailed,
          'Market buys require `quoteBudget` (see estimateMarketBuyCost).',
        )
      }
      await this.depositQuoteDeficit(
        tx,
        bm,
        existingBmId,
        owner,
        params.quoteBudget,
      )
    }

    const proof = this.c.tradeProof(tx, bm)
    placeMarketOrderItem(tx, this.c.ids, {
      poolId,
      bm,
      proof,
      quantity: params.quantity,
      isBid,
      selfMatchingOption: params.selfMatchingOption ?? 0,
    })
    return this.c.finishBmTx(tx, bm, existingBmId, owner)
  }

  /**
   * Cancel one resting order (order id from `openOrders()` / discovery).
   * @throws `AddressRequired` | `ExecutorRequired`; `TradingAccountNotFound`;
   *   `HubNotFound` | `PoolNotFound`; `TransactionFailed` — e.g. "Order not
   *   found (big_vector ENotFound)" when already filled/canceled.
   */
  async cancel(params: CancelOrderParams): Promise<TxResult> {
    const { tx, bm, poolId, execute } = await this.beginCancelTx(params)
    const proof = this.c.tradeProof(tx, bm)
    cancelOrderItem(tx, this.c.ids, {
      poolId,
      bm,
      proof,
      orderId: parseOrderId(params.orderId),
    })
    return execute()
  }

  /**
   * Cancel several resting orders on one pool in one call
   * (`cancel_orders`) — all or nothing: if any id fails, none cancel.
   * @throws as `cancel()`, plus `ValidationFailed` for an empty list.
   */
  async cancelMany(params: CancelOrdersParams): Promise<TxResult> {
    if (params.orderIds.length === 0) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'cancelMany needs at least one order id.',
      )
    }
    const orderIds = params.orderIds.map(parseOrderId)
    const { tx, bm, poolId, execute } = await this.beginCancelTx(params)
    const proof = this.c.tradeProof(tx, bm)
    cancelOrdersItem(tx, this.c.ids, { poolId, bm, proof, orderIds })
    return execute()
  }

  /**
   * Sweep expired orders off one item pool (`clean_expired_orders`, Cycle 8).
   * Permissionless: the orders may belong to anyone and no trading account is
   * needed — each owner is credited as if a taker had expired the order
   * (principal back to their settled balance, a bid's escrowed maker fee split
   * on cancel terms) and the signer receives nothing. Ids that are not on the
   * book or have not expired are skipped, so the call succeeds even when
   * another sweeper got there first. Works while trading is halted. Owners
   * then claim with `account.claimSettled`.
   * @throws `ValidationFailed` (no ids, or more than 100); `ExecutorRequired`;
   *   `HubNotFound` | `PoolNotFound` when resolving by hub + item;
   *   `TransactionFailed`.
   */
  async cleanExpired(params: CleanExpiredOrdersParams): Promise<TxResult> {
    const orderIds = validateCleanExpiredIds(params.orderIds)
    const executor = this.c.requireExecutor()
    const poolId = await this.c.resolveItemPoolId(params)
    const tx = new Transaction()
    cleanExpiredOrdersItem(tx, this.c.ids, { poolId, orderIds })
    return toTxResult(await executeAndNormalize(executor, tx))
  }

  /**
   * Cancel every resting order on one pool (no-op success when none rest).
   * Cancelling a bid refunds its escrowed maker fee minus the class's
   * `cancelRetentionBps` share (see `fees()`).
   * @throws as `cancel()` minus the order-id abort.
   */
  async cancelAll(params: CancelAllOrdersParams): Promise<TxResult> {
    const { tx, bm, poolId, execute } = await this.beginCancelTx(params)
    const proof = this.c.tradeProof(tx, bm)
    cancelAllOrdersItem(tx, this.c.ids, { poolId, bm, proof })
    return execute()
  }

  /**
   * Reduce a resting order's quantity (must stay below the original).
   * @throws as `cancel()`, plus `ValidationFailed` (non-positive quantity)
   *   and on-chain aborts for invalid new quantities.
   */
  async modify(params: ModifyOrderParams): Promise<TxResult> {
    if (params.newQuantity <= 0n) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'Modified quantity must be positive.',
      )
    }
    const { tx, bm, poolId, execute } = await this.beginCancelTx(params)
    const proof = this.c.tradeProof(tx, bm)
    modifyOrderItem(tx, this.c.ids, {
      poolId,
      bm,
      proof,
      orderId: parseOrderId(params.orderId),
      newQuantity: params.newQuantity,
    })
    return execute()
  }

  /**
   * #14 — the player's open orders (empty page when no BM exists yet). 30 CU.
   * @throws `AddressRequired`.
   */
  async openOrders(params?: OpenOrdersParams): Promise<OpenOrdersPage> {
    const bm = await this.ownBm()
    if (!bm) return { orders: [], nextCursor: null }
    return this.c.indexer.openOrders(bm, params)
  }

  /**
   * #14 — the player's fills. 30 CU.
   * @throws `AddressRequired`.
   */
  async fills(params?: FillsParams): Promise<FillsPage> {
    const bm = await this.ownBm()
    if (!bm) return { fills: [], nextCursor: null }
    return this.c.indexer.fills(bm, params)
  }

  /**
   * #14 — the player's trades. 30 CU.
   * @throws `AddressRequired`.
   */
  async trades(params?: TradesParams): Promise<TradesPage> {
    const bm = await this.ownBm()
    if (!bm) return { trades: [], nextCursor: null }
    return this.c.indexer.trades(bm, params)
  }

  /**
   * Any order on any pool, by id — including orders that have left the
   * book: `status` says `open`, `filled` or `cancelled`, and `fills` is the
   * order's fill history. How a bot learns what became of an order it placed.
   * Not limited to the player's own orders. 30 CU.
   * @throws `OrderNotFound`; `ValidationFailed` for a non-u128 order id.
   */
  get(params: OrderLookupParams): Promise<OrderDetail> {
    return this.c.indexer.poolOrder(params)
  }

  /**
   * One fill by event digest (the `eventDigest` on fills and trades), with
   * BOTH sides' accounts and fees. 30 CU.
   * @throws `FillNotFound`.
   */
  fill(eventDigest: string): Promise<FillDetail> {
    return this.c.indexer.fill(eventDigest)
  }

  // ─── internals ─────────────────────────────────────────────────────────────

  private ownBm(): Promise<string | null> {
    return this.c.resolveTradingAccountId(this.c.requireAddress())
  }

  private async requirePool(
    collectionId: string,
    params: { storageUnitId: string; assetId: string },
  ): Promise<string> {
    const poolId = await this.c.indexer.resolvePool({
      collectionId,
      assetId: params.assetId,
    })
    if (!poolId) {
      throw new TriexClientError(
        TriexError.PoolNotFound,
        `No pool for item ${params.assetId} at hub ${params.storageUnitId}.`,
      )
    }
    return poolId
  }

  /** Deposit only the CRED the BM is short of `target` (BM balance first). */
  private async depositQuoteDeficit(
    tx: Transaction,
    bm: TransactionObjectArgument,
    existingBmId: string | null,
    owner: string,
    target: bigint,
  ): Promise<void> {
    if (this.c.traderConfig()) {
      return this.c.fundTraderDeficit(tx, bm, this.c.ids.credCoinType, target)
    }
    const bmBalance = existingBmId
      ? await getTradingAccountCurrencyBalance(
          this.c.suiClient,
          this.c.ids,
          existingBmId,
        )
      : 0n
    const deficit = target > bmBalance ? target - bmBalance : 0n
    if (deficit === 0n) return
    const coin = await prepareWalletCoinInput(
      this.c.suiClient,
      tx,
      owner,
      this.c.ids.credCoinType,
      deficit,
      'Insufficient CRED to fund the trading account for this order.',
    )
    depositCoin(tx, this.c.ids, bm, coin)
  }

  /** Cancels/modifies need an EXISTING trading account and a resolved pool. */
  private async beginCancelTx(params: {
    storageUnitId: string
    assetId: string
  }): Promise<{
    tx: Transaction
    bm: TransactionObjectArgument
    poolId: string
    execute: () => Promise<TxResult>
  }> {
    const owner = this.c.requireAddress()
    const tradingAccountId = await this.c.requireTradingAccountId(owner)
    const executor = this.c.requireExecutor()
    const vault = await this.c.indexer.hubVault(params.storageUnitId)
    const poolId = await this.requirePool(vault.collectionId, params)
    const tx = new Transaction()
    const bm = tx.object(tradingAccountId)
    return {
      tx,
      bm,
      poolId,
      execute: async () => toTxResult(await executeAndNormalize(executor, tx)),
    }
  }
}

export type {
  AccountApi,
  BalancesApi,
  CharactersApi,
  MarketApi,
  OrdersApi,
  RoutingApi,
  SpatialApi,
  WorldApi,
}
