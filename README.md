# @trinaryex/sdk

[![npm version](https://img.shields.io/npm/v/%40trinaryex%2Fsdk)](https://www.npmjs.com/package/@trinaryex/sdk)
[![license: MIT](https://img.shields.io/npm/l/%40trinaryex%2Fsdk)](#license)

The official TypeScript SDK for building on **EVE Frontier** with the
Trinary Exchange stack. It covers the player-built marketplace, the
organizations that trade on it, the shared storage they keep at trade hubs and
the hauling jobs that move cargo between them. Reads come from live game and
market data through [Voidwire](https://voidwire.xyz). Writes are Sui
transactions that you sign with your own wallet or keypair. The SDK never
holds your key.

| Product | What you can do | Where |
|---|---|---|
| **Item markets** ([Trinary Exchange](https://trinary.exchange/)) | Read order books at trade hubs. Place limit and market orders with automatic funding, follow fills, read fee tiers and claim settled proceeds | `client.market` · `client.orders` · `client.account` · `client.balances` |
| **Coin markets** | Trade currency pairs, usually against CRED: limit, market and swap | `client.coins` |
| **Organizations** ([Armature](./packages/armature/DESIGN-ARMATURE.md)) | Run an organization and its units: members, boards, proposals and votes, treasury, trading as the organization, its own currency, emergency freeze | `client.orgs` · `client.org(id)` |
| **Shared storage** | Keep an organization's vault at a storage unit, and grant or revoke access to it | `org.vault` |
| **Hauling** | Post, accept and deliver escrowed cargo jobs between hubs. Includes the job board, a to-do list and reputation | `client.hauling` |
| **Map, players and world** | Solar systems, routes, characters and tribes, the item catalogue and crafting recipes | `client.spatial` · `client.routing` · `client.characters` · `client.world` |
| **Explore** | 30-day CRED-volume leaderboards of players and public hubs, and one search over characters and organizations | `client.explore` |

Two companion packages cover the rest of the stack:

- **[`@trinaryex/mcp`](./packages/mcp/README.md)** offers this SDK as
  [MCP](https://modelcontextprotocol.io) tools for AI agents. It returns reads
  and *unsigned* transactions. It never signs, never submits and stores no
  credentials, so one hosted server can serve many agents.
- **[`@trinaryex/keyspace`](https://www.npmjs.com/package/@trinaryex/keyspace)**
  shares encrypted data, such as an organization's saved locations, through
  an access list kept on-chain.

Common uses:

- **Trading bots.** Funding and placing an order is one atomic transaction.
  The SDK also covers fills, cancels and settled-proceeds claims.
- **Market analytics.** Discovery feed, order books, spreads, VWAP and
  paginated history.
- **Organization tooling.** Every governance action tells you up front whether
  it will execute now, become a proposal, or be refused.
- **AI agents and CLIs.** Errors carry stable codes, on-chain aborts are
  translated into plain text, and the same surface is available over MCP.

- 🛰️ Browse the markets: **<https://trinary.exchange/>**
- 📚 Full API documentation: **<https://docs.trinary.exchange/>**

> **Status: 6.x on Sui testnet.** Reads default to the `stillness` world
> ([another world](#reading-another-world) takes `tenant`). Every request is
> checked against the gateway's published contract, in CI and daily against
> the live gateway ([details](#lock-step-with-the-gateway)). Write paths are
> exercised on testnet as real players. See [DESIGN.md](./DESIGN.md).

## Two planes, two auth models

| Plane | Auth | What |
|---|---|---|
| **Reads** | API key (`x-api-key`) | markets, order books, hubs, balances, orders, organizations, hauling jobs, the map and players. Billed per request in compute units |
| **Writes** | Your Sui signature | trading, organization governance, shared storage, hauling. The API key never moves funds |

One deliberate exception: **currency (CRED) balances are fullnode reads**, not
API reads — order funding math needs head-current values.

Reads go through [Voidwire](https://voidwire.xyz) by default. Create a
Voidwire key (`sk_vw_…`) on your [Voidwire account page](https://voidwire.xyz/account)
(docs: <https://docs.trinary.exchange/docs/api-keys>). The docs' samples use the
`VOIDWIRE_API_KEY` env var; this README follows that convention. Already have
a Trinary Exchange key? See [Reading through Trinary Exchange](#reading-through-trinary-exchange).

## Install

```bash
npm install @trinaryex/sdk @mysten/sui zod
```

`@mysten/sui` (v2) and `zod` are peer dependencies.

## Quick start

```ts
import { SuiGrpcClient } from '@mysten/sui/grpc'
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519'
import { TriexClient } from '@trinaryex/sdk'

const suiClient = new SuiGrpcClient({
  network: 'testnet',
  baseUrl: 'https://fullnode.testnet.sui.io:443',
})
const keypair = Ed25519Keypair.fromSecretKey(process.env.SUI_PRIVATE_KEY!)

const client = new TriexClient({
  suiClient,
  apiKey: process.env.VOIDWIRE_API_KEY!,
  address: keypair.toSuiAddress(),
  // The SDK normalizes v2 core-client results AND legacy {digest, objectChanges}
  // shapes, and surfaces on-chain aborts as typed errors. Include effects +
  // objectTypes so created objects (e.g. your trading account) are captured.
  executor: (tx) =>
    suiClient.signAndExecuteTransaction({
      transaction: tx,
      signer: keypair,
      include: { effects: true, objectTypes: true },
    }),
})

// Reads
const feed = await client.market.discover({ limit: 20 })
const book = await client.market.orderbook({ storageUnitId, assetId: '70810' })

// Writes (atomic PTBs; the trading account is created on demand)
await client.orders.limit({
  storageUnitId,
  assetId: '70810',
  side: 'buy',
  price: 2_500_000_000n, // CRED base units per item
  quantity: 10n,
})
```

Browser wallets work the same way — pass dapp-kit's `signAndExecuteTransaction`
as the `executor`.

### Read-only (no wallet, no fullnode)

```ts
import { ReadOnlyClient } from '@trinaryex/sdk'

const ro = new ReadOnlyClient({ apiKey: process.env.VOIDWIRE_API_KEY! })
const feed = await ro.discover({ assetId: '70810', side: 'sell' })
```

### Reading through Trinary Exchange

Since 6.0, reads go to [Voidwire](https://voidwire.xyz)
(`https://api.voidwire.xyz`) by default, with a Voidwire key (`sk_vw_…`).
Voidwire serves every read the SDK makes. To keep reading through the Trinary
Exchange gateway with a Trinary Exchange key, pass `gateway: 'triex'`. Keys are
not shared between the two gateways.

A few reads are Voidwire-only — the leaderboards, `market.hubTopItems` /
`pools` / `poolFee`, `characters.players`, `world.itemVariants` and the
indexed coin-pool reads (`coins.markets` / `marketOrders` / `recentTrades` /
`poolMetadata` / `order` / `fills` / `trades`). On `gateway: 'triex'` they
throw `NotOnGateway` without sending a request.

```ts
const ro = new ReadOnlyClient({
  gateway: 'triex',
  apiKey: process.env.TRINARY_API_KEY!,
})
```

`TriexClient` takes the same option; writes are unaffected. Without a
`gateway`, an `indexerUrl` of `https://api.trinary.exchange` also selects
`triex`. A Trinary Exchange key sent to Voidwire fails with `Unauthorized`, and
the error message says to pass `gateway: 'triex'`.

### Reading another world

Reads answer for the `stillness` world by default. Pass `tenant` to read
another, e.g. `tenant: 'liminality'`; it goes on every indexer read, and a
`tenant` passed to a single call overrides it. It doesn't apply to fullnode
reads or transactions, which take object ids.

## Recipes

### Market analytics

```ts
import { aggregateLevels, midPrice, spread, vwap, iterateTrades } from '@trinaryex/sdk'

const book = await ro.orderbook({ storageUnitId, assetId })
console.log('mid', midPrice(book), 'spread', spread(book)?.bps, 'bps')
console.log('bid levels', aggregateLevels(book.bids))

// Stream a trading account's full trade history (auto-pagination) …
const history = []
for await (const trade of iterateTrades(ro.indexer, tradingAccountId)) {
  history.push(trade) // { price, baseQuantity, quoteQuantity, fee, side, tradedAt, … }
}
// … and summarize it.
console.log('lifetime VWAP', vwap(history))
```

### Trading bot loop

```ts
import { estimateMarketBuyCost } from '@trinaryex/sdk'

// 1. Fund + place in ONE atomic transaction: the SDK deposits only the
//    deficit (existing trading-account funds are consumed first), creates
//    the trading account if missing, and rolls everything back on failure.
await client.orders.limit({ storageUnitId, assetId, side: 'sell', price, quantity })

// Market buys need a budget from the current book, at YOUR taker rate
// (fee tiers lower it as your trailing fee turnover grows):
const fees = await client.orders.fees({ storageUnitId, assetId })
const taker = fees.account?.takerFeeRate ?? fees.entryTakerFeeRate
const est = estimateMarketBuyCost(book.asks, quantity, taker)
await client.orders.market({ storageUnitId, assetId, side: 'buy', quantity, quoteBudget: est.total })

// 2. Watch state. The indexer trails the chain by seconds — untilIndexed()
//    packages the poll-until-visible pattern (typed Timeout on give-up).
import { untilIndexed } from '@trinaryex/sdk'
const placed = await untilIndexed(async () => {
  const { orders } = await client.orders.openOrders({ limit: 20 })
  return orders.find((o) => o.assetId === assetId && o.side === 'sell')
}, { label: 'the resting order' })
const { fills } = await client.orders.fills({ after: lastSeen })

// 3. After fills: proceeds sit SETTLED in the pool until claimed.
const claimable = await client.account.sweepable()
if (claimable.pools.length || claimable.coinPools.length) {
  // Claims every pool with settled balances and folds each pool's maker-fee
  // turnover into the account's fee tier (claim regularly to keep your tier).
  await client.account.claimSettled()
}

// 4. Withdraw to the wallet / hangar when done.
await client.account.withdrawCurrency()
await client.account.withdrawItems({ storageUnitId, items: [{ assetId }] })

// Housekeeping.
await client.orders.cancel({ storageUnitId, assetId, orderId })
await client.orders.cancelMany({ storageUnitId, assetId, orderIds })
await client.orders.cancelAll({ storageUnitId, assetId })
```

### Agentic / CLI error handling

Every SDK failure is a `TriexClientError` with a stable `code` — each method's
`@throws` JSDoc lists exactly which codes it can raise, and on-chain aborts are
translated into actionable text:

```ts
import { TriexClientError, TriexError, explainMoveAbort } from '@trinaryex/sdk'

try {
  await client.orders.limit(params)
} catch (e) {
  if (!(e instanceof TriexClientError)) throw e
  switch (e.code) {
    case TriexError.RateLimited:         // CU budget hit — wait e.retryAfterMs
    case TriexError.InsufficientBalance: // top up and retry
    case TriexError.PoolNotFound:        // no market for this item at this hub
    case TriexError.TransactionFailed:   // on-chain abort, e.message explains why
      console.error(e.message)           // e.g. "…Max 100 open orders per trading account…"
  }
}

// Or translate raw Sui errors from anywhere:
explainMoveAbort(rawError) // "No liquidity available (EEmptyOrderbook)" | null

// …or get the parts separately instead of one prose string:
explainMoveAbortDetailed(rawError)
// { module: 'order_info', constant: 'EPOSTOrderCrossesOrderbook', code: 5,
//   explanation: 'POST-ONLY order would cross the book — use a plain limit order',
//   resolution: 'resolved', source: 'packages/triex/sources/book/order_info.move:18', … }
```

A failed transaction's `effects.status.error` carries only the raw `u64` abort code —
no constant name — so the SDK parses that string and resolves the code against
`MOVE_ABORT_CATALOG`, generated from the contract sources. `resolution` tells you
whether the abort was `resolved`, came from a dependency package
(`external-module`), or is a code the catalog doesn't know yet (`unknown-code`).

| Code | Raised when | Recovery |
|---|---|---|
| `Unauthorized` | API key missing/revoked/wrong tier (HTTP 401/403) | fix the key; check it belongs to the configured `gateway` (Voidwire by default; a Trinary Exchange key needs `gateway: 'triex'`) |
| `RateLimited` | compute-unit budget exhausted (HTTP 429) | wait `e.retryAfterMs`, retry |
| `PaymentRequired` | Voidwire allowance and prepaid credits used up (HTTP 402) | buy credits at the URL in `e.message` |
| `NotOnGateway` | the configured `gateway` doesn't serve this read | switch gateway: Voidwire-only reads (leaderboards, pools, coin-pool history, …) need the default `voidwire`; a read Voidwire lacks needs `gateway: 'triex'` |
| `IndexerError` | 5xx / unexpected HTTP failure (`e.status` set) | retry with backoff |
| `UnexpectedResponse` | response didn't match the pinned schema | report — API drift |
| `HubNotFound` / `PoolNotFound` / `TradingAccountNotFound` / `OrderNotFound` / `FillNotFound` / `CharacterNotFound` / `TribeNotFound` / `ItemNotFound` / `SolarSystemNotFound` | unknown id for the target resource | check inputs (a system *name* may simply be unreported yet — try its id) |
| `RouteNotFound` | a route endpoint name is unknown/unreported, or the pair is unreachable with these ship parameters | check names via `spatial.autocompleteSystems`, or raise `maxJumpRangeLy` |
| `TransactionFailed` | the transaction aborted on-chain | `e.message` carries the decoded abort |
| `InsufficientBalance` | wallet/hangar/BM can't fund the operation | deposit / top up |
| `CollectionMismatch` | item receipts from a different deployment | wrong network/receipts |
| `CharacterNotFound` | hangar flows need an on-chain character | pass `characterId` / create one |
| `TransactionFailed` | on-chain abort (message carries the translated reason) | act on the message |
| `AddressRequired` / `ExecutorRequired` / `ApiKeyRequired` / `ValidationFailed` | client-side config/input problems | fix locally |
| `TraderNotPermitted` | a trader-mode client (`config.trader`) tried an owner-only operation — withdraw, mint/revoke a cap, register, deposit items | ask the account's owner |

### Delegating trading to an agent

Give an agent (a bot, an LLM, a friend's script) the right to **trade** your
funds without the right to **take** them: it gets a TradeCap on a trading
account, you keep withdrawal.

```ts
// Owner — one transaction: create a NEW account, mint a TradeCap to the
// agent, fund it, register it, and make it a shared object.
const { tradingAccountId, tradeCapId } = await owner.account.createShared({
  trader: agentAddress,
  initialDeposit: 50_000_000n, // 50 CRED — the most the agent can lose
  // depositCap: true,         // optional: let the agent top it up from ITS wallet
})

// Agent — its own key, trader mode. Orders, cancels, modifies and
// claimSettled prove with `generate_proof_as_trader`.
const agent = new TriexClient({
  suiClient, apiKey, address: agentAddress, executor: agentExecutor,
  trader: { tradingAccountId, tradeCapId },
})
await agent.orders.limit({ storageUnitId, assetId, side: 'buy', price, quantity })
await agent.account.withdrawCurrency() // throws TraderNotPermitted, builds nothing

// Owner again — point a client at the shared account to fund, withdraw or revoke.
const mine = new TriexClient({ suiClient, apiKey, address: ownerAddress, executor, tradingAccountId })
await mine.account.depositCurrency({ amount: 10_000_000n })
await mine.account.revokeCap({ capId: tradeCapId }) // the agent is cut off
await mine.account.withdrawCurrency()
```

**What a TradeCap cannot do.** It cannot withdraw. `trading_account::withdraw`,
`withdraw_all`, `withdraw_multicoin` and `withdraw_all_multicoin` each start
with `generate_proof_as_owner`, which aborts with `EInvalidOwner` unless the
transaction's sender is the account's owner; `withdraw_with_cap` and
`withdraw_multicoin_with_cap` need a WithdrawCap, which `createShared` never
mints. The proof a TradeCap yields (`generate_proof_as_trader`) is accepted
only by the pool's order functions (`place_*_order`, `modify_order`,
`cancel_*`) and `withdraw_settled_amounts`, all of which settle back into the
same trading account. The SDK also refuses, before building anything,
withdrawals, cap minting and revocation, registration and item deposits in
trader mode (`TraderNotPermitted`).

**What it can still do: lose your money.** A TradeCap can buy high and sell
low, pay fees on churn, and — deliberately — trade against an account the
agent's operator controls: rest an ask at an absurd price from their own
account and lift it with yours. Nothing on-chain tells a bad trade from a
malicious one. **Bound the exposure by what you deposit**: the account's
balance is what the agent can lose, so fund it with what you are willing to
lose and top it up as you go. Revoke the cap (`revokeCap`) the moment you stop
trusting the agent; a revoked cap's next proof aborts with `EInvalidTrader`.
A DepositCap only adds funds and carries no extra risk to you.

**Why a new account.** The SDK's default trading account is address-owned, so
only transactions its owner signs can touch it — a TradeCap held by another
wallet is useless on it. A shared account fixes that, and Sui lets an object be
shared only in the transaction that creates it: an existing account **cannot
be converted**. `createShared` therefore always makes a new one.

**Which account a client uses.** `account.get()`, every order and every
deposit/withdraw resolve the account in this order: `config.trader` /
`config.tradingAccountId` if set, otherwise the address's **wallet-owned**
account (found on-chain with `listOwnedObjects`). A shared account has no
address owner, so it is never picked up implicitly: an owner with both keeps
operating the wallet-owned one until a client is pointed at the shared one.
`createShared` always files the new account in the registry
(`registry::get_trading_account_ids`), so it can be found from the owner's
address later.

**Funding in trader mode.** A TradeCap cannot deposit. A bid the account
cannot cover fails with `InsufficientBalance` before anything is built, unless
`trader.depositCapId` is set, in which case the shortfall comes from the
agent's own wallet via `deposit_with_cap`. Sells never pull from a hangar in
trader mode: the items must already be in the account. Coin pools
(`client.coins`) work the same way.

**Latency.** Shared objects go through consensus, so a shared account's
transactions take a little longer to finalize than an owned one's.

`scripts/agent-delegation.mjs` runs the whole flow on testnet with two keys.

### Naming your bot

Outside browsers, every read carries an `x-triex-client` header naming the
software that made it (`@trinaryex/sdk` by default). Add your own name so
usage can be told apart from other scripts on the same key:

```ts
import { setClientName } from '@trinaryex/sdk'
setClientName('my-hauler/1.2') // → x-triex-client: my-hauler/1.2 @trinaryex/sdk
```

It is process-wide, carries nothing about you or your key, and is never sent
from a browser (a custom header would make every read a CORS preflight). The
MCP server names itself `@trinaryex/mcp/<version>`.

## API surface

| Group | Methods |
|---|---|
| `account` | `get` · `ensure` · `createShared` · `register` · `depositCurrency` · `depositItems` · `withdrawCurrency` · `withdrawItems` · `sweepable` · `claimSettled` · `owners` · `mintCap` · `revokeCap` · `caps` |
| `balances` | `atHub` (items: warehouse/marketplace/hangar) · `currency` (CRED wallet + BM, fullnode) |
| `market` | `discover` · `hub` · `itemsAtHub` · `searchItems` · `resolvePool` · `orderbook` · `poolMetadata` · `createPool` · `claimOperatorShare` |
| `market` (feeds & prices) | `recentTrades` · `displayPrices` · `displayPrice` · `hubEconomics` · `topPoolsByFees` · `stats` · `hubTopItems`¹ · `pools`¹ · `poolFee`¹ |
| `market` (locations) | `hubLocations` · `itemLocations` · `nearbyHubs` · `nearbyHubsBySystem` · `hubsEnriched` · `assemblyOwners` · `assembliesEnriched` · `solarSystemNames` |
| `orders` | `fees` · `limit` · `market` · `cancel` · `cancelMany` · `cancelAll` · `cleanExpired` · `modify` · `openOrders` · `fills` · `trades` · `get` (any order, any state) · `fill` (by event digest) |
| `spatial` | `system` · `systems` · `nearbySystems` · `systemsNearCoordinates` · `autocompleteSystems` · `stats` |
| `routing` | `route` · `compare` · `stats` |
| `characters` | `get` · `byAddress` · `byName` · `batch` · `tribe` · `players`¹ |
| `world` | `items` · `item` · `recipes` · `recipesFor` · `itemVariants`¹ |
| `explore` | `leaderboard`¹ · `hubLeaderboard`¹ · `search` (characters + organizations) |
| `hauling` | reads: `agreements` (job board) · `agreement` · `config` · `stats` · `orgAgreements` · `playerAgreements` · `actions` (to-do list) · `claimable` · `reputation`; writes: `post` · `accept` · `deliver` · `cancel` · `default` · `forfeit` · `collect` · `deleteCap` — see below |
| `coins` | `list` · `resolvePool` · `orderbook` · `tradeParams` · `quote` · `estimateMarket` · `openOrders` · `account` · `balances` · `deposit` · `withdraw` · `limit` · `market` · `swap` · `cancel` · `cancelMany` · `cancelAll` · `cleanExpired` · `modify` · `claimSettled` · `createPool`; indexed: `markets`¹ · `marketOrders`¹ · `recentTrades`¹ · `poolMetadata`¹ · `order`¹ · `fills`¹ · `trades`¹ — see below |
| `orgs` | `get` · `batch` · `directory` · `forPlayer` · `search` · `proposals` · `seats` · `tradingAccount` · `accessibleKeyspaces` · `vaultsAtHub` |
| `org(id)` handle | `.governance` · `.members` · `.metadata` · `.types` · `.treasury` · `.orders` · `.vault` — see below |
| helpers | `aggregateLevels` · `midPrice` · `spread` · `depth` · `vwap` · `estimateMarketBuyCost` · `estimateMarketSellProceeds` · `computeBidQuoteDeposit` · `computeAskProceeds` · `computeQuoteFee` · `iterateDiscovery/Fills/Trades/OpenOrders/RecentTrades/HubLocations/ItemLocations/OrgDirectory/Agreements/PlayerAgreements/ClaimableAgreements/Leaderboard/HubLeaderboard/Players/Pools/CoinMarkets/CoinMarketOrders/CoinRecentTrades/CoinFills/CoinTrades` · `untilIndexed` · `client.checkpointOf` / `transactionCheckpoint` · `explainMoveAbort` / `explainMoveAbortDetailed` · `toBase` / `fromBase` |

¹ Voidwire only — `NotOnGateway` on `gateway: 'triex'`.

`ReadOnlyClient` exposes the same reads flat (`ro.recentTrades()`,
`ro.order()`, `ro.character()`, `ro.route()`, `ro.worldItems()`,
`ro.hubTopItems()`, `ro.players()`, …), and `coins`, `orgs`, `hauling` and
`explore` as groups, with identity always explicit. Every read's JSDoc gives its compute-unit cost —
from 20 CU (a single lookup) to 150 CU (`discover`) and 300 CU
(`routing.compare`, three route searches).

Runnable examples live in [`examples/`](./examples).

### Reading the market, the map and the players

```ts
// The public tape — human-readable prices, newest first.
const { trades } = await client.market.recentTrades({ assetId: '77800' })

// What became of an order you placed (open / filled / cancelled + fills).
const order = await client.orders.get({ poolId, orderId })

// Who is behind an address, and their tribe.
const [who] = await client.characters.batch({ addresses: [wallet] })

// Who and where trades the most: 30-day CRED volume, hourly snapshots.
const { entries: topPlayers } = await client.explore.leaderboard({ limit: 10 })
const { entries: topHubs } = await client.explore.hubLeaderboard()
const top = await client.market.hubTopItems(hubId, { days: 7 })
// One search over character names and organizations.
const { characters, orgs } = await client.explore.search('rin')

// Static reference data — fetch once, cache.
const items = await client.world.items()            // assetId strings
const { producedBy, usedIn } = await client.world.recipesFor('77753')
// producedBy: the blueprints that make it (inputs, outputs, kind, facilities)
// usedIn: the blueprints that consume it — both [] if no blueprint touches it

// Routes take system NAMES — see the note below.
const route = await client.routing.route({
  origin: 'U4T-SL7', destination: 'U.L6B.HNX', maxJumpRangeLy: 500,
})
```

> **Solar system names are player-reported (cycle 7).** The star map ships
> with ids, coordinates and stargates, but a system's *name* is known only once
> a player reports it. Until then `solarSystemName` is `null` on every read,
> a lookup **by name** fails (`SolarSystemNotFound` / `RouteNotFound`) while the
> same system resolves **by id**, and routing — which is name-only — cannot
> reach it. Key on `solarSystemId`; use `spatial.autocompleteSystems()` to find
> names that resolve, and `spatial.stats().knownSolarSystemNames` for coverage.

> **Display prices carry no fee.** `market.displayPrice(s)` is the plain
> market price; pool metadata's `feeRateScaled` is the fee class's *entry*
> tier — use `orders.fees()` for maker rates and your own tier — and the rate a fill actually charged is on the fill
> (`fee`, `makerFee`/`takerFee`, `feeRateBps`).

### Hauling agreements

Hauling agreements are on-chain jobs. A lister escrows a reward for moving
cargo from one hub to another, and asks for collateral. A hauler accepts,
locks the collateral and has a fixed time to deliver. Deliver in time and
they're paid; miss the deadline and they default and forfeit the collateral.
The `hauling` group reads them:

```ts
// The job board: open agreements, newest first, filtered like a search.
const { agreements, nextCursor } = await client.hauling.agreements({
  destinationHubId, minReward: 1_000_000_000n, sort: 'reward_desc',
})

// What this player can accept, each with its claim plan (per claim gate:
// satisfy it directly, or through an organization whose board it sits on).
const { agreements: open } = await client.hauling.claimable()

// The to-do list: deliver before the deadline, collect proceeds, cancel a
// listing nobody took. Each names the Move call to make.
const { actions } = await client.hauling.actions()

// One agreement in full, from a viewer's point of view.
const a = await client.hauling.agreement({ agreementId, viewer: wallet })
```

Writes run the whole job lifecycle from the configured player's wallet:

```ts
// Lister: escrow cargo at the pickup hub, ask for it at the destination.
const { agreementId } = await client.hauling.post({
  pickupStorageUnitId, destinationStorageUnitId,
  cargo: [{ assetId: '78437', quantity: 120n }],
  reward: 5_000_000_000n, collateral: 1_000_000_000n,
  acceptWindowMs: 86_400_000, haulDurationMs: 172_800_000,
})
// Hauler: accept (claim gates satisfied per the claim plan), then deliver.
await hauler.hauling.accept({ agreementId })
await hauler.hauling.deliver({ agreementId })
// Lister: collect what the cap received.
await client.hauling.collect({ agreementId })
```

Cargo and deliveries come from wallet-held warehouse receipts first, then
the hangar at that hub (`useHangar: false` to skip it). Coins come from the
wallet, and whatever the contract returns goes back to the player.
`cancel`, `default` (anyone, after the delivery deadline), `forfeit` (the
hauler, before it) and `deleteCap` round it out. Each write reads the
agreement first and refuses, before signing, when its status rules the
action out.

Player-scoped reads (`playerAgreements`, `actions`, `claimable`,
`reputation`) default to the configured address on `TriexClient` and take
`address` on `ReadOnlyClient`. Amounts are raw base units as `bigint`.
`lapsed` (open past the accept deadline) and `overdue` (accepted past the
delivery deadline) are judged at the page's `evaluatedAt`. Every read takes
`minCheckpoint` for read-your-writes after a transaction.

## Coin markets (currency pairs)

`client.coins` trades `triex::pool::Pool<Base, Quote>` order books — one Move
coin against another, usually CRED. Name a pool by `poolId` or by
`baseCoinType` (+ `quoteCoinType`, default CRED):

```ts
import { coinPriceToRaw } from '@trinaryex/sdk'

const pool = { baseCoinType: '0x…::wbtc::WBTC' }        // vs CRED

const book = await client.coins.orderbook({ ...pool, depth: 20 })
const fees = await client.coins.tradeParams(pool)      // live FeePolicy rates

// Limit buy 2 WBTC (8 dp) at 61,250 CRED (6 dp) each — price is 1e9-scaled.
await client.coins.limit({
  ...pool, side: 'buy',
  price: coinPriceToRaw('61250', 8, 6),
  quantity: 200_000_000n,
})
await client.coins.market({ ...pool, side: 'sell', quantity: 50_000_000n })
await client.coins.swap({ ...pool, side: 'buy', amountIn: 1_000_000n }) // wallet → wallet
await client.coins.claimSettled({ pools: [pool], withdrawCoinTypes: ['0x…::wbtc::WBTC'] })
```

- **Two read sources.** Books, fees, an account's open orders and state are
  fullnode view calls (head-current, no API key cost); `ReadOnlyClient` takes
  an optional `suiClient` for these. The indexer serves `coins.list()` and,
  through Voidwire only, the history and market-wide views: `markets()` (every
  coin market), `marketOrders()` (resting orders on every book, with owners),
  `recentTrades()` (the coin tape), `poolMetadata()`, `order()` (any order,
  any state, with fills), and an account's `fills()` / `trades()`.
- **Prices are 1e9-scaled:** `quote = base × price / 1e9`; human price is
  `raw / 10^(9 + quoteDecimals − baseDecimals)` (`coinPriceToRaw` /
  `formatCoinPrice`). No lot/tick size; a resting order needs
  `quantity ≥ coinMinOrderQuantity(price)`.
- **Both sides pay fees, in quote.** Bids pay the taker fee on top and escrow a
  maker fee for the resting part; asks pay out of their proceeds. Bid funding
  is `computeCoinBidDeposit` at the highest entry-rung rate (taker or maker,
  current or staged) — it never under-funds. A market buy holds the exact cost
  against the live book (`estimateMarket`) unless you pass `quoteBudget`.
- `coins.swap` needs no trading account and is charged the entry-rung rate;
  `coins.quote` without `tradingAccountId` is its exact dry-run.

Design notes and Move references: [DESIGN-COINS.md](./packages/markets/DESIGN-COINS.md).

## Organizations & governance (Armature)

An organization is a **tree of DAOs** — a root plus its units — and every write
goes through a governance pipeline whose shape depends on who is calling. Acting
as one means binding both the organization *and* a seat within it:

```ts
const org = await client.org(orgId)   // any unit id resolves the whole tree
org.seats                             // boards you sit on, highest authority first
org.as(officersDaoId)                 // act through a different seat you hold
```

### The same call is not the same transaction

```ts
const outcome = await org.members.add(['0x…'])
switch (outcome.status) {
  case 'executed': break                       // your vote cleared quorum — done
  case 'proposed': outcome.proposalId; break   // the board still has to vote
  case 'blocked':  outcome.reason; break       // no path available, and why
}
```

`blocked` is a **returned value, not a throw** — "you are not on this board" is
an ordinary answer. Real failures still throw `TriexClientError`. Use
`org.governance.resolve(action)` to ask without signing, and
`org.governance.paths(action)` for the full trace of why.

Whether a lone vote suffices is a question about **per-type config**, not about
rank: it clears quorum only when `boardSize × quorum ≤ 10000` and the execution
delay is zero. `org.governance.read()` returns those configs.

### The rest of the handle

| Group | Methods |
|---|---|
| `governance` | `read` · `resolve` · `paths` · `run` · `runBatch` · `runComposite` · `canComposite` · `proposals` · `proposal` · `vote` · `execute` · `expired` · `deleteExpired` · `deleteExhaustedFrame` |
| `members` | `add` · `remove` · `setBoard` |
| `metadata` | `update` |
| `types` | `enable` · `disable` · `updateConfig` · `enableComposite` · `enableSendCoin` · `enableSendCoinToOrg` · `enableSendSmallPayment` · `enableTrading` |
| `capabilities` | `list` · `enableBypass` · `disableBypass` |
| `treasury` | `balances` · `balance` · `deposit` · `claim` · `send` · `sendSmall` · `sendToOrg` |
| `orders` | `ensureAccount` · `deposit` · `limit` · `market` · `cancel` · `buyFromTreasury` · `sellFromVault` · `enableCoinPair` · `limitCoin` · `cancelCoin` · `createPool` · `sweepCoin` · `sweepItems` · `sweepAll` |
| `vault` (shared storage) | `atHub` · `resolve` · `info` · `balance` · `init` · `deposit` · `withdraw` · `grant` · `revoke` · `rekey` · `deinit` |
| `currency` | `enable` · `adopt` · `mint` · `mintAllowance` · `configureAllowance` · `mintWithAllowance` · `burn` · `returnCap` |
| `units` | `create` · `pause` · `unpause` · `transferCap` · `reclaimCap` · `spinOut` · `spawnSuccessor` · `transferAssets` · `destroy` |
| `freeze` | `read` · `freezeType` · `unfreezeType` · `unfreeze` · `setMaxDuration` · `updateExempt` · `transferAdmin` |
| `entries` (encrypted, member-gated) | `list` · `publish` · `update` · `edit` · `rotateEpoch` · `remove` |
| `upgrade` | `propose` |
| `agentSeat` | `create` · `configure` · `fund` · `pause` · `resume` · `reclaim` · `status` |

Four things worth knowing before you call them:

- **Funding a treasury is permissionless.** `treasury.deposit()` needs no seat
  and no vote, and returns a plain `TxResult`. Paying out returns `RunOutcome`
  because it is governance. The return types are the authorization model.
- **Trading never degrades into a proposal.** A limit order deferred by a week
  is priced against a book that no longer exists, and a funded buy split into
  two proposals loses its atomic deposit-then-place guarantee — so these
  `blocked` instead.
- **Shared storage is keyed by (storage unit, organization).** There is no "the
  vault at this hub": anyone can register one at any SSU. `vault.resolve()`
  answers for *your* organization.
- **`types.enableTrading({ bindToBaseType })` is irreversible.** It binds the
  coin-pool order types to one base coin permanently. Leave it unset.

### Agent seats

An agent seat gives an agent a budget and gives you a kill switch. It works the
same for a one-person organization as for a tribe. The seat is a child unit
whose board is you (the *guardian*) and the agent. Trading is single-vote there,
so the agent places each order in one transaction with no vote from anyone
else. Every type that could widen the seat's own permissions needs both votes,
and the parent can stop the seat without any vote on it.

```ts
const org = await client.org(myOrgId)
const { unitId } = await org.agentSeat.create({ name: 'Agent', metadataUri })  // parent board
// …re-open the handle once the indexer has the new unit, then, as the guardian:
await org.agentSeat.configure({ unitId, agent: AGENT, orderCooldownMs: 5_000 })
await org.agentSeat.fund({ unitId, amount: 1_000_000_000n })                   // top up, again later
// the agent: (await agentClient.org(unitId)).orders.limit({ … })
await org.agentSeat.status(unitId)        // budget, cooldowns, envelope.holds
await org.agentSeat.pause({ unitId })     // kill switch; resume({ unitId }) undoes it
await org.agentSeat.reclaim({ unitId, agent: AGENT })  // agent off the board, for good
```

Each write returns `RunOutcome`. `create` comes back `proposed` on a parent
board where one vote is not enough. The parent needs `CreateSubOU` and
`SendCoinToOU<T>` enabled.

**Enforced on-chain:** the agent can spend only what is in the seat's treasury
and trading account. It can place, cancel, fund and sweep, but it cannot create
pools or move items through shared storage. Each order slot is held to its
cooldown. The agent cannot change the seat's board, types or configs, lift a
freeze, or run a composite without the guardian's vote. The parent's pause and
reclaim go through its `SubOUControl`, so the agent cannot block them.

**Not enforced:** nothing tops the seat up on a schedule. You call `fund`
yourself, or a keeper with a parent seat does. Order size is not capped, and the
chain cannot tell a good trade from a bad one. The agent can lose the whole
budget, including by trading against an account it controls, so size the budget
to what you can afford to lose. A pause stops new actions, but orders already
resting on a book can still fill. See DESIGN-ARMATURE.md §14.

## Units & money

- All prices, quantities, and amounts are **`bigint` in raw base units**;
  timestamps are epoch **milliseconds**. Items are identified by `assetId`
  (numeric item-type id as a string).
- Item quantities come in two scales. Supply, balance, sweepable and
  hauling-cargo reads carry `decimals` and `quantityKind`, and `decimals`
  describes the quantity it sits next to:
  - **Item base units** — hangar balances and item supply (`searchItems`,
    `itemVariants`): `units` counts whole items (decimals 0), `mass` is in
    1e-9 kg (decimals 9).
  - **Receipt units** — warehouse receipts and everything held as one
    (warehouse, marketplace and orgVaults balances, sweepable items, hauling
    cargo, order quantities): one unit of a `mass` item is 0.0001 kg
    (decimals 4); a `units` item is still one item (decimals 0).
    `receiptDecimalsFor(itemDecimals)` and `receiptUnitFor(itemDecimals)`
    (base units per receipt unit, `100_000n` for mass) mirror the
    warehouse_receipts contract.

  Depositing items (`account.depositItems`) takes item base units; anything
  that moves a receipt (withdrawals, orders, sweeps, transfers, hauling
  cargo) takes receipt units. `decimals` and `quantityKind` are `null` from an
  indexer that predates them; don't assume whole items then.
  `formatItemQuantity(quantity, row)` scales one for display and returns
  `null` when the scale is unknown.
- Item pools price in CRED base units per receipt unit (no price scaling):
  per item for `units`, per 0.0001 kg for `mass`. Pool
  metadata carries the base/quote `decimals` for display conversion via
  `toBase`/`fromBase`, and `feeRateScaled` — the pool's entry-tier taker rate.
- Fees are quote-denominated, `floor(quote × rate / 1e9)`, and **both sides
  pay**: bids on top of what they owe (taker fee when they match, maker fee
  escrowed while they rest), asks out of their proceeds. Rates come from the
  pool's fee class (multicoin launch ladder: 2.2% taker / 1.8% maker, falling
  with your trailing 30-epoch fee turnover). `orders.fees()` reads the ladder,
  your tier, and the cancel retention (the share of a bid's escrowed maker fee
  kept when you cancel, modify down, or it expires) from the chain.
- A limit bid is funded for `notional + floor(notional × bidEscrowFeeRate /
  1e9)` — the pool's highest rate, so it can never be under-funded; anything
  unused stays in the trading account. Sells need no CRED.
- Order expiry defaults to good-til-cancelled (`GTC_EXPIRE`).

## Package upgrades

The SDK ships with the current package ids baked in. To pick up a package
upgrade without waiting for an SDK release, construct with `connect`:

```ts
const client = await TriexClient.connect({ suiClient, apiKey, executor, address })
// or, on an existing client — e.g. after a TransactionFailed for a retired version:
await client.refreshPackageIds()
```

It reads the app's public package-id endpoint and moves `moveCall` targets
to newer versions of the same packages. Original ids, type tags and shared
objects never move, ids you pin via `packageIds` stay pinned, and a new
deployment (a different original id, as at a cycle rollover) is reported in
`skipped` rather than applied. If the endpoint is unreachable, `connect`
keeps the baked ids.

## Consistency model

The indexer is eventually-consistent (seconds behind head). On-chain writes
are authoritative and atomic — a stale read can only make a transaction abort
and roll back, never lose funds. The SDK reads everything that funds
transactions (trading-account resolution, currency balances, receipts, hangar
slots) from the **fullnode**, head-current. Prefer ids returned from writes
(`TxResult.createdObjects`) over immediate re-reads.

To read your own write back from the indexer, pass the transaction's checkpoint:

```ts
const placed = await client.orders.limit({ … })
const { orders } = await client.orders.openOrders({
  minCheckpoint: await client.checkpointOf(placed), // needs a SuiGrpcClient
})
```

The gateway waits briefly for the indexer to reach that checkpoint, and the SDK
retries a few times (about 4 s in all) if it is still behind. `minCheckpoint`
works on open orders, trades, `account.sweepable`, `market.hub`, item search,
the `orgs` reads, `indexer.orderbook` and every `hauling` read; for anything
else, `untilIndexed()` polls.

## Repository layout

This repository is a set of npm workspaces, released together at one version.
`@trinaryex/sdk` is the package to install: it re-exports everything below, and
its exports are the same as before the split. The others exist so the code has
clear boundaries, and each can be installed on its own.

| Package | Directory | Covers |
|---|---|---|
| [`@trinaryex/core`](./packages/core/README.md) | `packages/core` | HTTP transport and gateways, errors and Move abort decoding, configuration and package ids, money math, executor normalization, paging and waiting, and the indexer read client (`IndexerClient`) with every response schema, including map, player and `explore` reads |
| [`@trinaryex/markets`](./packages/markets/README.md) | `packages/markets` | Item order books and coin pools on chain: transaction builders, fullnode reads, and sourcing items from a hangar |
| [`@trinaryex/hauling`](./packages/hauling/README.md) | `packages/hauling` | Courier agreements: the hauling API and its transactions |
| [`@trinaryex/armature`](./packages/armature/README.md) | `packages/armature` | Organizations: the org handle, governance, treasury, shared storage, trading and agent seats |
| `@trinaryex/sdk` | `packages/sdk` | `TriexClient`, `ReadOnlyClient` and the coins API, composed from the packages above. Its README is this file |
| [`@trinaryex/mcp`](./packages/mcp/README.md) | `packages/mcp` | The MCP server, built against the workspace SDK |

Each package depends only on the ones above it in the table, so there are no
cycles. Tests live next to the package they test (`packages/<name>/test`).
Tests that drive a whole client live in `packages/sdk/test`.

## Develop

```bash
npm install                          # links every workspace package
npm run tscheck && npm test          # unit tests, including the gateway gate
npm run build                        # every package, in dependency order

# Contract checks (no API key needed — /swagger.json is public):
npm run check:gateway                # requests vs the vendored contract
npm run check:gateway -- --live      # requests vs api.trinary.exchange right now
npm run check:schemas -- --live      # response schemas vs the live contract
npm run refresh:gateway              # update the vendored copy

# Live verification (needs .env — see .env.sample):
node --env-file=.env scripts/smoke.mjs        # read surface vs the live gateway
node --env-file=.env scripts/integration.mjs  # write paths on testnet (uses gas)
```

### Lock-step with the gateway

Every request this SDK issues is checked against the gateway's **published
OpenAPI document**, not against a hand-maintained list.
`scripts/gateway-surface.mjs` reads the contract on one side and parses
`packages/core/src/queries.ts` (and the Armature and hauling query modules
next to it) with the TypeScript compiler on the other, then compares them.
Because call sites are read statically, the check needs no API key, no network
and no live account — it runs inside the unit-test budget.

Drift comes in two shapes, and only one announces itself:

- **A moved endpoint** 404s on the first real call. Loud, easy.
- **A renamed query parameter** does not. A gateway ignores keys it does not
  recognise rather than rejecting them, so the request still returns `200` with
  a full body — a filter that stopped filtering is indistinguishable from a
  filter that matched everything, and every layer above believes it asked a
  narrower question than it did.

The gate reports four things: endpoints the contract does not publish, query
parameters the endpoint does not declare, required parameters the SDK never
sends, and call sites too dynamic to read statically — that last one counts as
a gap in coverage rather than a pass.

`packages/core/test/gateway.test.ts` runs it against a vendored copy of the contract, so PR
CI stays hermetic and deterministic, and drives the comparison with doctored
inputs to prove the gate fails when it should. A vendored copy cannot see the
gateway moving underneath us, so a scheduled job runs against the live document
every day — see `.github/workflows/gateway_drift.yml`. It checks both
directions:

- **Requests** (`check:gateway -- --live --strict`): the gate above, plus a
  failure when the vendored copy is structurally stale (prose-only edits to
  descriptions and examples don't count).
- **Responses** (`check:schemas -- --live`): `packages/core/test/schema-conformance.test.ts`
  against the live document. It synthesises payloads from every wrapped
  operation's response schema, so a field going nullable upstream fails here
  the day it is published, before it fails a caller's read.

### Regenerating the abort catalog

`packages/core/src/moveAbortCatalog.generated.ts` is generated from the Move sources of all four
contract repositories: [trinary-exchange](https://github.com/loash-industries/trinary-exchange)
(triex + CRED) and the three Armature repos (`armature`, `armature-vault`,
`armature-trading`), so organization aborts are explained as well as trading ones.
It is committed, so building and testing the SDK never needs those checkouts — only
regenerating does, after an error constant is added, removed or renumbered:

```bash
npm run generate:error-codes -- \
  --contracts <trinary-exchange> \          # or $TRIEX_CONTRACTS            (default ../trinary-exchange)
  --armature <armature> \                    # or $ARMATURE_CONTRACTS         (default ../armature)
  --armature-vault <armature-vault> \        # or $ARMATURE_VAULT_CONTRACTS   (default ../armature-vault)
  --armature-trading <armature-trading>      # or $ARMATURE_TRADING_CONTRACTS (default ../armature-trading)
npm run check:error-codes -- <same flags>    # fail if the catalog is stale
```

Every repository is required; a missing checkout fails rather than shrinking the
catalog.

`check:error-codes` needs the contract checkouts, so it is a local/release step
rather than a CI one. Drift is caught in CI a different way: the curated messages in
`packages/core/src/moveAbort.ts` are keyed by `MoveAbortName`, a union generated from the
contracts, so a renamed or deleted constant fails `npm run tscheck`.

## Links

- [Trinary Exchange](https://trinary.exchange/) — the EVE Frontier
  marketplace: live order books, trade hubs, and market data for the EVE
  Frontier economy
- [API documentation](https://docs.trinary.exchange/) — REST reference,
  guides, and [API keys](https://docs.trinary.exchange/docs/api-keys) for the
  Trinary Exchange trading API
- [Trinary Exchange CLOB contracts](https://github.com/loash-industries/trinary-exchange)
  — the Sui Move order-book contracts this SDK talks to
- [Voidwire](https://voidwire.xyz) — the metered EVE Frontier data API the
  SDK reads through by default; create keys and buy credits there
- [`@trinaryex/sdk` on npm](https://www.npmjs.com/package/@trinaryex/sdk)
- [`@trinaryex/mcp`](./packages/mcp/README.md) — the same surface as MCP tools for AI agents
- [`@trinaryex/keyspace`](https://www.npmjs.com/package/@trinaryex/keyspace) —
  encrypted data shared through on-chain access lists
- Design notes: [DESIGN.md](./DESIGN.md) (architecture, scope, verification
  history) · [DESIGN-ARMATURE.md](./packages/armature/DESIGN-ARMATURE.md) (organizations) ·
  [DESIGN-COINS.md](./packages/markets/DESIGN-COINS.md) (coin markets)

## License

MIT
