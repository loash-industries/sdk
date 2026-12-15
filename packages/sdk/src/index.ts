// ─── Clients ─────────────────────────────────────────────────────────────────
export { TriexClient } from './TriexClient'
export type {
  AccountApi,
  BalancesApi,
  CharactersApi,
  MarketApi,
  OrdersApi,
  RoutingApi,
  SpatialApi,
  WorldApi,
} from './TriexClient'
export { ReadOnlyClient } from './ReadOnlyClient'
export { setClientName, getClientName } from '@trinaryex/core'
export { OrgsApi } from '@trinaryex/armature'
export { OrgHandle } from '@trinaryex/armature'
export type { OrgHandleDeps, RunOutcome } from '@trinaryex/armature'
export { OrgQueries, MAX_BATCH_IDS } from '@trinaryex/core'
export { HaulingApi } from '@trinaryex/hauling'
export { HaulingWriteApi } from '@trinaryex/hauling'
export type {
  HaulingItem,
  HaulingWriteDeps,
  PostAgreementParams,
  PostedAgreement,
} from '@trinaryex/hauling'
export { haulingTransactions } from '@trinaryex/hauling'
export type { HaulingPrincipal, WantSpec } from '@trinaryex/hauling'
export { HangarCapBorrows, sourceItemBalance } from '@trinaryex/markets'
export type { SourceItemBalanceParams } from '@trinaryex/markets'
export { HaulingQueries } from '@trinaryex/core'

// ─── Errors ──────────────────────────────────────────────────────────────────
export {
  TriexError,
  TriexClientError,
  explainMoveAbort,
  explainMoveAbortDetailed,
  parseMoveAbort,
  unpackAbortCode,
} from '@trinaryex/core'
export type { MoveAbortExplanation, AbortCodeBits } from '@trinaryex/core'
export { MOVE_ABORT_CATALOG } from '@trinaryex/core'
export type { MoveAbortEntry, MoveAbortName } from '@trinaryex/core'

// ─── Config ──────────────────────────────────────────────────────────────────
export {
  DEFAULT_INDEXER_URL,
  CLOCK_ID,
  STILLNESS_PACKAGE_IDS,
  CYCLE_8_PACKAGE_IDS,
  unpublishedCycle8Ids,
  NETWORK_PRESETS,
  resolvePackageIds,
} from '@trinaryex/core'

export { DEFAULT_GATEWAY, GATEWAY_URLS, resolveGateway } from '@trinaryex/core'
export type { TriexGateway } from '@trinaryex/core'

// ─── Money helpers ───────────────────────────────────────────────────────────
export {
  toBase,
  fromBase,
  formatItemQuantity,
  receiptDecimalsFor,
  receiptUnitFor,
  ITEM_UNITS_DECIMALS,
  ITEM_MASS_DECIMALS,
  RECEIPT_MAX_DECIMALS,
  ITEM_QUANTITY_KINDS,
  computeItemQuote,
  computeQuoteFee,
  computeBidQuoteDeposit,
  computeAskProceeds,
  estimateMarketBuyCost,
  estimateMarketSellProceeds,
  marketBuyRoundingBuffer,
  TRIEX_PRICE_SCALING,
  MULTICOIN_PRICE_SCALING,
  FEE_RATE_SCALING,
  GTC_EXPIRE,
} from '@trinaryex/core'

// ─── Low-level building blocks (for advanced callers) ────────────────────────
export { IndexerClient } from '@trinaryex/core'
export { transactions } from '@trinaryex/markets'
export {
  getWalletCurrencyBalance,
  getTradingAccountCurrencyBalance,
  getTradingAccountItemBalance,
  getPoolTradingFees,
  getTradingAccountAllowList,
  findOwnedTradingAccountCaps,
  tradingAccountCapType,
  findOwnedItemReceipts,
  fetchCharacterInfo,
  fetchSsuOwnerInfo,
  fetchInventorySlotQuantity,
  toSsuObjectId,
  getObjectRef,
} from '@trinaryex/markets'
export {
  prepareWalletCoinInput,
  sourceItemsIntoTradingAccount,
} from '@trinaryex/markets'
export {
  normalizeExecuteResult,
  executeAndNormalize,
  findCreatedObject,
} from '@trinaryex/core'
export type { NormalizedExecution, CreatedObject } from '@trinaryex/core'

// ─── Analytics & pagination helpers ──────────────────────────────────────────
export {
  aggregateLevels,
  bestBid,
  bestAsk,
  midPrice,
  spread,
  depth,
  vwap,
} from '@trinaryex/core'
export type { BookLevel } from '@trinaryex/core'
export {
  iterateAgreements,
  iterateClaimableAgreements,
  iterateDiscovery,
  iterateFills,
  iterateHubLocations,
  iterateItemLocations,
  iterateOpenOrders,
  iterateOrgDirectory,
  iteratePlayerAgreements,
  iterateRecentTrades,
  iterateTrades,
} from '@trinaryex/core'
export type { IterateOptions } from '@trinaryex/core'

// ─── Voidwire reads: explore, hub top items, pools, players, coin pools ──────
export { ExploreApi } from '@trinaryex/core'
export {
  iterateCoinFills,
  iterateCoinMarketOrders,
  iterateCoinMarkets,
  iterateCoinRecentTrades,
  iterateCoinTrades,
  iterateHubLeaderboard,
  iterateLeaderboard,
  iteratePlayers,
  iteratePools,
} from '@trinaryex/core'
export type {
  CharacterSummary,
  CursorPageParams,
  HubLeaderboardEntry,
  HubLeaderboardPage,
  HubTopItem,
  HubTopItemsParams,
  ItemVariantsPage,
  ItemVariantsParams,
  LeaderboardEntry,
  LeaderboardItem,
  LeaderboardPage,
  LeaderboardParams,
  LeaderboardQuote,
  Player,
  PlayerPage,
  PoolFee,
  PoolFeeParams,
  PoolSummary,
  PoolSummaryPage,
  PoolsParams,
  SearchParams,
  SearchResults,
} from '@trinaryex/core'
export type {
  CoinAccountOrder,
  CoinAccountOrderPage,
  CoinAccountOrdersParams,
  CoinAccountTrade,
  CoinAccountTradePage,
  CoinFillsParams,
  CoinHistoryParams,
  CoinIndexedOrder,
  CoinIndexedOrderbook,
  CoinMarketOrder,
  CoinMarketOrderPage,
  CoinMarketOrdersParams,
  CoinMarketsParams,
  CoinOrderDetail,
  CoinOrderLookupParams,
  CoinPoolMarket,
  CoinPoolMarketPage,
  CoinPoolMetadata,
  CoinRecentTrade,
  CoinRecentTradePage,
  CoinRecentTradesParams,
  CoinTradesParams,
} from '@trinaryex/core'
export { untilIndexed } from '@trinaryex/core'
export { transactionCheckpoint } from '@trinaryex/core'
export {
  PACKAGE_IDS_URL,
  applyLivePackageIds,
  fetchLivePackageIds,
} from '@trinaryex/core'
export type { LivePackageId, PackageIdRefresh } from '@trinaryex/core'
export { READ_YOUR_WRITES } from '@trinaryex/core'

// Known values of the open enumerations in gateway responses (a value outside
// these still parses — see `openEnum` in schemas.ts).
export {
  BLUEPRINT_KINDS,
  DISPLAY_PRICE_TIERS,
  JUMP_TYPES,
  ORDER_STATUSES,
  ORDER_TYPES,
  ROUTE_OPTIMIZATIONS,
} from '@trinaryex/core'

// ─── Types ───────────────────────────────────────────────────────────────────
export type {
  TriexNetwork,
  PackageIds,
  TriexClientConfig,
  ReadOnlyClientConfig,
  TransactionExecutor,
  ObjectChange,
  TxResult,
  OrderSide,
  TradingAccount,
  CurrencyBalances,
  AssetBalance,
  InventoryBalances,
  ItemScale,
  ItemQuantityKind,
  TradeHubDetail,
  HubVaultInfo,
  HubLocation,
  HubLocationPage,
  HubLocationFilters,
  LocationPageParams,
  NearbyHub,
  NearbyHubsParams,
  NearbyHubsBySystemParams,
  HubEnriched,
  AssemblyOwner,
  AssemblyEnriched,
  TradingAccountOwner,
  SolarSystemName,
  Coordinates,
  SolarSystem,
  SolarSystemSuggestion,
  NearbySystem,
  NearbySystems,
  NearbySystemsParams,
  BatchSystems,
  BatchSystemsParams,
  CoordinateSearch,
  CoordinateSearchParams,
  AutocompleteSystems,
  SpatialStats,
  HubItem,
  HubItemsPage,
  ItemRecipe,
  ItemRecipeComponent,
  ItemSearchPage,
  ItemSearchResult,
  CollectionHub,
  Orderbook,
  HubItemOrderbook,
  HubItemMarket,
  OrderbookOrder,
  PoolMetadata,
  DiscoveryOrder,
  DiscoveryResult,
  DiscoveryFilters,
  OpenOrder,
  OpenOrdersPage,
  Fill,
  FillsPage,
  Trade,
  TradesPage,
  BalancesAtHubParams,
  HistoryPageParams,
  MinCheckpoint,
  OpenOrdersParams,
  FillsParams,
  TradesParams,
  Sweepable,
  SweepablePool,
  SweepableItem,
  EnsureAccountResult,
  DepositCurrencyParams,
  DepositItemsParams,
  WithdrawCurrencyParams,
  WithdrawItemsParams,
  LimitOrderParams,
  MarketOrderParams,
  CancelOrderParams,
  CancelAllOrdersParams,
  ModifyOrderParams,
  ClaimSettledParams,
  CancelOrdersParams,
  CleanExpiredOrdersParams,
  PoolSelector,
  TradingFeesParams,
  MintCapParams,
  MintCapResult,
  RevokeCapParams,
  CreateSharedAccountParams,
  CreateSharedAccountResult,
  TraderConfig,
  TradingAccountCaps,
  CreatePoolParams,
  CreatePoolResult,
  ClaimOperatorShareParams,
  // Point lookups: one order, one fill
  OrderDetail,
  OrderDetailFill,
  OrderParty,
  OrderCharacter,
  OrderHub,
  OrderCurrency,
  OrderLookupParams,
  FillDetail,
  // Market-wide feeds, prices & rankings
  RecentTrade,
  RecentTradesPage,
  RecentTradesParams,
  DisplayPrice,
  DisplayPriceParams,
  DisplayPricesParams,
  HubEconomics,
  PoolFees,
  PlatformStats,
  StatsQuoteVolume,
  StatsTopItem,
  StatsTopOrg,
  // Characters & tribes
  Character,
  CharacterLookup,
  Tribe,
  // World reference data
  WorldItem,
  ItemInfo,
  Blueprint,
  BlueprintItem,
  BlueprintFacility,
  ItemBlueprints,
  // Routing
  Route,
  RouteComparison,
  RouteOptimization,
  RouteParams,
  RouteShipParams,
  RoutingStats,
  Waypoint,
} from '@trinaryex/core'
export type {
  OwnedItemReceipt,
  CharacterInfo,
  SsuOwnerInfo,
  ObjectRef,
  OwnedTradingAccountCap,
  FeeTier,
  AccountFeeRates,
  TradingFees,
} from '@trinaryex/markets'
export type {
  TradingAccountCapKind,
  SwapWithTradingAccountArgs,
} from '@trinaryex/markets'
export { POOL_CREATION_FEE } from '@trinaryex/markets'

// ─── Armature: organizations & governance ────────────────────────────────────
export {
  execContextFor,
  findNodeAcross,
  flattenOrg,
  nodeById,
  resolveSeat,
  roleForDepth,
  rootNode,
  seatsFor,
  tradingNode,
} from '@trinaryex/armature'
export type {
  AccessibleKeyspace,
  HubDaoVault,
  KeyspaceMatchVia,
  KeyspaceRole,
  Org,
  OrgActor,
  OrgDirectoryEntry,
  OrgDirectoryPage,
  OrgDirectoryParams,
  OrgMetadata,
  OrgNode,
  OrgSearchParams,
  OrgSearchResult,
  OrgSeat,
  OuExecContext,
  OuParent,
  ProposalCompositeStep,
  ProposalStatus,
  ProposalSummary,
  VaultAclEntry,
  VaultPrincipal,
  VaultRole,
} from '@trinaryex/core'

// ─── Armature: governance core ───────────────────────────────────────────────
export {
  BYPASS_FORBIDDEN_PERMISSIONS,
  configFromBcs,
  cooldownEndsAt,
  fetchDaoGovernance,
  fetchFreezeState,
  fetchIsBoardMember,
  fetchOuState,
  fetchProposalConfig,
  fetchTypeSlots,
  governanceFromSlots,
  hasPermissions,
  HIGH_IMPACT_PERMISSIONS,
  normalizeMoveType,
  packageAliases,
  parseFreezeState,
  parseOuState,
  parseTypeSlot,
  permissionFloor,
  PERMISSIONS,
  remapPackages,
  singleVoteExecutable,
  slotForType,
} from '@trinaryex/armature'
export type {
  DaoGovernance,
  FreezeState,
  OuState,
  ProposalConfig,
  TypeSlot,
} from '@trinaryex/armature'
export {
  canComposite,
  capabilitiesFor,
  COMPOSITE_TYPE_KEY,
  evaluatePaths,
  MAX_COMPOSITE_STEPS,
  selectStrategy,
} from '@trinaryex/armature'
export type {
  BlockCode,
  BlockedPlan,
  CompositeEligibility,
  CompositeIneligibility,
  ExecutionPlan,
  OuCapabilities,
  OuControlAdapter,
  OuOwnAdapter,
  OuProposalAction,
  PathCandidate,
  PathTier,
  ResolvedPlan,
  Strategy,
  StrategyDecision,
} from '@trinaryex/armature'
export {
  appendPlanActions,
  buildBatchPlanTx,
  buildCompositeSubmitTx,
  buildExecuteCompositeTx,
  buildExecutePassedTx,
  buildPlanTx,
  extractCreatedProposalId,
  resolveExecutionPlan,
} from '@trinaryex/armature'
export type { CompositeStep, PlanOptions } from '@trinaryex/armature'
export { armatureTransactions } from '@trinaryex/armature'
export type { ProposalConfigInput } from '@trinaryex/armature'
export {
  addMemberAction,
  addMembersAction,
  COMPOSITE_TYPE_CONFIG,
  DEFAULT_SLOT_TYPES,
  disableBypassTypeAction,
  disableProposalTypeAction,
  enableBypassTypeAction,
  enableCompositeAction,
  enableProposalTypeAction,
  enableSendCoinAction,
  enableSendCoinToOuAction,
  enableTradingActions,
  genericTypeKey,
  GOVERNANCE_TYPE_CONFIG,
  removeMemberAction,
  removeMembersAction,
  sendCoinToOuTypeKey,
  sendCoinTypeKey,
  setBoardAction,
  subOuControlType,
  tradingTypeEntries,
  TRADING_TYPE_CONFIG,
  TREASURY_TYPE_CONFIG,
  updateMetadataAction,
  updateProposalConfigAction,
  WHOLE_BOARD_TYPE_CONFIG,
} from '@trinaryex/armature'
export type {
  ArmaturePkgs,
  ProposalConfigPatch,
  TradingTypeEntry,
} from '@trinaryex/armature'
export {
  compositeStepExecutor,
  defaultSlotType,
  executorForPayload,
  passedProposalAction,
  splitMoveType,
} from '@trinaryex/armature'
export type {
  PassedExecutionContext,
  PassedExecutor,
} from '@trinaryex/armature'
export {
  appendTransferAssets,
  createSubOuAction,
  HIERARCHY_TYPE_CONFIG,
  pauseSubOuAction,
  reclaimCapFromSubOuAction,
  spawnOuAction,
  spinOutSubOuAction,
  transferAssetsAction,
  transferCapToSubOuAction,
  transferFreezeAdminAction,
  unfreezeProposalTypeAction,
  unpauseSubOuAction,
  updateFreezeConfigAction,
  updateFreezeExemptTypesAction,
} from '@trinaryex/armature'
export type { SpinOutConfigs } from '@trinaryex/armature'
export {
  adoptCurrencyAction,
  burnCoinAction,
  configureMintAllowanceAction,
  currencyTypeEntries,
  mintAllowanceAction,
  mintAllowanceBypassTx,
  mintCoinAction,
  returnCurrencyCapAction,
  treasuryCapType,
} from '@trinaryex/armature'
export type { CurrencyTypeEntry } from '@trinaryex/armature'
export {
  appendUpgradeExecution,
  proposeUpgradeAction,
  UPGRADE_POLICY,
} from '@trinaryex/armature'
export type { UpgradeBuild } from '@trinaryex/armature'
export { createTribeTx, tradingTypeInits } from '@trinaryex/armature'
export type { CreateTribeParams, TypeInitInput } from '@trinaryex/armature'
export {
  capTypeOf,
  fetchCapabilityVault,
  fetchEncryptedEntries,
  fetchFrameStepPayload,
  fetchProposal,
  isDeletable,
  isExecutable,
  parseCapabilityVault,
  parseLiveProposal,
  parseProposalConfigJson,
  payloadTypeOf,
} from '@trinaryex/armature'
export type {
  CapabilityVaultContents,
  EncryptedEntry,
  LiveProposal,
} from '@trinaryex/armature'
export { OrgsWriteApi } from '@trinaryex/armature'
export type {
  CreatedOrg,
  CreatedOu,
  CreateOrgParams,
  OrgsWriteDeps,
} from '@trinaryex/armature'
export type { ExecuteOptions, RunOptions } from '@trinaryex/armature'

// ─── Armature: treasury & organization trading ───────────────────────────────
export {
  claimTreasuryCoinsTx,
  depositToTreasuryTx,
  fetchTreasuryCoinBalance,
  fetchTreasuryCoinBalances,
  sendCoinAction,
  sendCoinToOuAction,
  sendSmallPaymentAction,
  toTypeNameKey,
} from '@trinaryex/armature'
export type { TreasuryCoinBalance } from '@trinaryex/armature'
export {
  appendClaimSettled,
  appendClaimSettledCoin,
  cancelOrderAction,
  cancelOrderCoinAction,
  coinPairProposalTypes,
  createMulticoinPoolAction,
  createMulticoinPoolProposalType,
  depositCoinToBookAction,
  depositFromOuVaultToBookAction,
  extractCreatedTradingCustody,
  fetchTradingCustody,
  placeLimitOrderAction,
  placeLimitOrderCoinAction,
  placeMarketOrderAction,
  setupTradingAccountAction,
  sweepCoinToTreasuryAction,
  sweepMulticoinToOuVaultAction,
  tradingProposalTypes,
  withEnabledTypeKey,
} from '@trinaryex/armature'
export type {
  OrderFlags,
  TradingContext,
  TradingCustodyInfo,
  TradingProposalType,
} from '@trinaryex/armature'
export type {
  OrgCoinLimitOrderParams,
  OrgLimitOrderParams,
  OrgTradingAccountCreated,
} from '@trinaryex/armature'

// ─── Armature: shared storage (OuReceiptVault) ───────────────────────────────
export {
  deinitializeOuVaultTx,
  depositReceiptTx,
  fetchOuVaultInfo,
  fetchVaultBalance,
  grantEditOuTx,
  grantTx,
  initializeOuVaultTx,
  principalVec,
  resolveOuVaultId,
  revokeTx,
  roleVec,
  sourceWalletReceipts,
  toStorageUnitId,
  updateRegistryKeyTx,
  VaultKeyBcs,
  withdrawReceiptTx,
} from '@trinaryex/armature'
export type { OuVaultInfo } from '@trinaryex/armature'
export type { OrgSweepSkip } from '@trinaryex/armature'
export {
  AGENT_SEAT_LOCKED_TYPES,
  agentSeatEnvelopeGaps,
  agentSeatTradingActions,
  agentSeatTradingTypes,
  OrgAgentSeatApi,
} from '@trinaryex/armature'
export type {
  AgentSeatConfigureParams,
  AgentSeatLimits,
  AgentSeatStatus,
  AgentSeatTradingSlot,
  AgentSeatTradingType,
} from '@trinaryex/armature'

// ─── Hauling agreements ──────────────────────────────────────────────────────
export {
  AGREEMENT_ACTIONS,
  AGREEMENT_ELIGIBILITY,
  AGREEMENT_EVENTS,
  AGREEMENT_ROLES,
  AGREEMENT_STATUSES,
} from '@trinaryex/core'
export type {
  AgreementFilters,
  AgreementPageParams,
  AgreementParams,
  AgreementRole,
  AgreementSort,
  AgreementStatus,
  ClaimableAgreement,
  ClaimableAgreementPage,
  ClaimableAgreementsParams,
  HaulingAction,
  HaulingActionPage,
  HaulingAgreement,
  HaulingAgreementDetail,
  HaulingAgreementPage,
  HaulingClaimPlan,
  HaulingCoin,
  HaulingConfig,
  HaulingItems,
  HaulingReputation,
  HaulingStats,
  OrgAgreementsParams,
  PlayerAgreementsParams,
  PlayerHaulingParams,
} from '@trinaryex/core'

// ─── Coins: currency-pair markets (triex::pool) ──────────────────────────────
export {
  CoinsApi,
  CoinsReadApi,
  DEFAULT_SWAP_SLIPPAGE_BPS,
} from './coins/CoinsApi'
export type { CoinsReadDeps } from './coins/CoinsApi'
export {
  COIN_MAX_FILLS,
  COIN_MAX_PRICE,
  COIN_MIN_PRICE,
  COIN_POOL_CREATION_FEE,
  COIN_PRICE_SCALING,
  coinMinOrderQuantity,
  coinPriceDecimals,
  coinPriceToRaw,
  coinQuoteFee,
  coinQuoteForBase,
  coinSellNet,
  computeCoinBidDeposit,
  conservativeBidFeeRate,
  estimateCoinMarketOrder,
  formatCoinPrice,
} from '@trinaryex/markets'
export type {
  CoinFeeRates,
  CoinMakerOrder,
  CoinMarketEstimate,
} from '@trinaryex/markets'
export { coinTransactions } from '@trinaryex/markets'
export type { CoinPoolTypes } from '@trinaryex/markets'
export {
  COIN_ORDER_STATUS,
  CoinBalancesBcs,
  CoinFeeScheduleBcs,
  CoinOrderBcs,
  CoinOrderPageBcs,
  CoinPoolAccountBcs,
  dryRunCoinQuantityOut,
  fetchCoinAccountOrders,
  fetchCoinBookSide,
  fetchCoinPoolAccount,
  fetchCoinPoolTypes,
  fetchCoinTradeParams,
  getTradingAccountCoinBalance,
  resolveCoinPoolId,
  simulateReturnValues,
} from '@trinaryex/markets'
export type {
  CoinBookOrder,
  CoinBookSide,
  CoinPoolAccount,
  CoinPoolBalances,
  CoinTradeParams,
} from '@trinaryex/markets'
export {
  depositCoinDeficit,
  isSuiCoinType,
  prepareCoinInput,
} from '@trinaryex/markets'
export type {
  CoinAccountParams,
  CoinBalances,
  CoinBalancesParams,
  CoinCancelOrderParams,
  CoinCancelOrdersParams,
  CoinCleanExpiredOrdersParams,
  CoinClaimSettledParams,
  CoinDepositParams,
  CoinInfo,
  CoinLimitOrderParams,
  CoinMarket,
  CoinMarketEstimateParams,
  CoinMarketOrderParams,
  CoinMintPolicy,
  CoinModifyOrderParams,
  CoinOrderbook,
  CoinOrderbookParams,
  CoinPool,
  CoinPoolSelector,
  CoinSwapParams,
  CoinSwapQuote,
  CoinSwapQuoteParams,
  CoinSwapResult,
  CoinTradeParamsParams,
  CoinTreasuryHolding,
  CoinWithdrawParams,
  CreateCoinPoolParams,
  CreateCoinPoolResult,
} from '@trinaryex/core'
