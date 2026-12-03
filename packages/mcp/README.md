# @trinaryex/mcp

A **keyless, multi-tenant MCP server** for the Trinary Exchange stack on EVE Frontier. It gives AI agents reads and *unsigned* transactions for item and coin markets, organizations (Armature) and their shared storage, hauling, and map and player data.

Documentation: [docs.trinary.exchange](https://docs.trinary.exchange) (the TriEx trading API and TypeScript SDK). For read-only EVE Frontier data at scale, see [Voidwire](https://voidwire.xyz).

Released in lockstep with [`@trinaryex/sdk`](https://www.npmjs.com/package/@trinaryex/sdk): **the MCP version always equals the SDK version it wraps.** Every package in this repository (`@trinaryex/core`, `markets`, `hauling`, `armature`, `sdk` and this one) is released at the same version from the same commit.

## Two invariants

1. **No private keys.** The server never signs and never submits. Write-shaped tools return *unsigned* transaction bytes; you sponsor, sign and submit them with your own key. Full compromise of this service cannot move funds.
2. **No stored credentials.** Every request carries its own API key in a header. The server forwards it upstream for that request and retains nothing — no key store, no tenant table, no database.

That is what makes one shared deployment safe for a whole fleet of agents.

## Quick start

```bash
docker run -p 8080:8080 \
  -e TRIEX_MCP_MODE=prepare \
  -e SUI_GRPC_URL=https://fullnode.testnet.sui.io:443 \
  ghcr.io/loash-industries/triex-mcp:latest
```

Point an MCP client at `POST /mcp` and send your API key as `x-api-key`. Since 6.0 the server reads through [Voidwire](https://voidwire.xyz) by default, so that is a Voidwire key (`sk_vw_…`); a server run with `TRIEX_GATEWAY=triex` takes Trinary Exchange keys instead.

The image is published to GHCR by the release workflow, tagged with the version
it wraps and `latest`, and built for `linux/amd64` and `linux/arm64`. It runs
unprivileged as `node`, carries a `/healthz` HEALTHCHECK, and ships with SBOM
and provenance attestations — the same supply-chain posture as the npm package.
Build it yourself from the repo root with
`docker build -f packages/mcp/Dockerfile -t triex-mcp .` — the image is built
against the SDK packages in the same checkout.

## Configuration

All configuration is **non-secret** — note the absence of any key, address, or database setting.

| Variable | Default | Purpose |
|---|---|---|
| `TRIEX_MCP_MODE` | `prepare` | `read` registers read tools only; `prepare` adds the prepare tools |
| `PORT` / `HOST` | `8080` / `0.0.0.0` | Listen address |
| `SUI_GRPC_URL` | testnet fullnode | Fullnode used for object resolution and PTB builds |
| `TRIEX_GATEWAY` | SDK default (`voidwire`) | Gateway the callers' keys belong to: `voidwire` (`sk_vw_…` keys) or `triex` (Trinary Exchange keys) |
| `VOIDWIRE_API_URL` | the gateway's | API base URL override (was `TRIEX_API_URL` before 6.0). Without `TRIEX_GATEWAY`, `https://api.trinary.exchange` here selects `triex` |
| `TRIEX_NETWORK` | `testnet` | Network preset |
| `MAX_CONCURRENCY_PER_KEY` | `8` | Fairness cap so one caller cannot starve the fleet |
| `TLS_CERT_PATH` / `TLS_KEY_PATH` | — | Serve HTTPS directly; set both or neither |

## Endpoints

| Route | Purpose |
|---|---|
| `POST /mcp` | MCP Streamable HTTP (stateless). Requires `x-api-key`. Optional `?tenant=` and `?toolsets=`, see below |
| `GET /healthz` | Liveness |
| `GET /readyz` | Readiness, mode and network |

`GET`/`DELETE` on `/mcp` return 405: the server runs stateless, so there are no sessions and no server-initiated streams.

### Choosing a world

Add `?tenant=` to read one EVE Frontier world, e.g. `POST /mcp?tenant=liminality`. It goes on every indexer read that call makes. Without it, reads come from `stillness`. A value that isn't one world name is a 400, and a tool call whose `tenant` input names a different world is refused. Coin markets, organizations, keyspaces and the item catalogue are the same on every world. Fullnode reads and prepared transactions take object ids and are not checked against it.

### Choosing toolsets

The server offers about 230 tools, and an agent pays for every tool's schema in `tools/list` before its first call: roughly 93k tokens for all of them. So a request names the slices it needs with `?toolsets=`, a comma list:

```
POST /mcp?toolsets=markets:write,hauling
POST /mcp?tenant=liminality&toolsets=orgs:write,orgs:treasury
```

Without `?toolsets=` you get `starter`. An unknown name is a 400 that lists the valid ones.

| Toolset | What's in it | ≈ tokens |
|---|---|---|
| `starter` (default) | A dozen common reads: discovery, item search, order book, display prices, fees, open orders, your account and balances, who is behind an address, system names, a route | 4k |
| `markets` | Item markets: discovery, hubs and locations, order books, prices, the tape, your trading account, orders and fills | 8k |
| `markets:write` | Item market transactions: account setup and caps, deposits and withdrawals, orders, cancels, claims | 16k |
| `coins` / `coins:write` | Coin (currency-pair) markets / their transactions | 5k / 12k |
| `hauling` / `hauling:write` | Hauling jobs / post, accept, deliver and the rest of the lifecycle | 4k / 8k |
| `map` | Solar systems, routes, characters and tribes, the item catalogue and recipes | 5k |
| `explore` | Leaderboards of players and hubs by 30-day volume, and one search over characters and organizations | 1.5k |
| `keyspace` | Which keyspaces you can read, and their ACLs | 1k |
| `orgs` | Organization reads: identity, seats, governance configs, proposals, treasury and vault balances | 6k |
| `orgs:write` | Running an organization: create, members and board, metadata, vote, execute, encrypted entries | 15k |
| `orgs:treasury` | Organization money: treasury payments, trading as the organization, its own currency | 21k |
| `orgs:storage` | Organization shared storage: vault init, deposit, withdraw, grant, revoke, rekey | 10k |
| `orgs:admin` | Organization setup: proposal types and bypasses, sub-units and lifecycle, freeze, upgrades | 21k |
| `orgs:agents` | Agent seats: give an agent a budget and keep a kill switch (create, arm, fund, pause, resume, reclaim) | 10k |
| `all` | Everything | 93k |

A write toolset includes its domain's reads (`hauling:write` brings `hauling`), and the token figures include them. On a server run with `TRIEX_MCP_MODE=read`, write toolsets list their reads only. Toolsets only filter: a tool has the same name in all of them.

**Reaching tools you didn't load.** Four tools are listed with every toolset:

- `find_tools`: search every tool by free text, toolset or kind. Each result says whether it is loaded here.
- `describe_tool`: one tool's full description and JSON input schema.
- `call_tool`: run any tool by name. Arguments are validated exactly as in a direct call, and on a read-only server prepare tools stay unreachable.
- `explain_abort`: turn a failed transaction's error text into the Move abort's module, constant, a readable explanation and its source line.

So an agent on `starter` that finds it needs to deliver a haul can `find_tools("deliver haul")`, `describe_tool("prepare_hauling_deliver")` and `call_tool` it, or reconnect with `?toolsets=hauling:write`. The server is stateless, so there is no "enable this toolset" call: the URL is the selection, and every request carries it.

**Upgrading from 6.x.** Before toolsets every request listed every tool. Add `?toolsets=all` to keep that, or better, name the toolsets your agent uses.

**Shared conventions** (what `sender`, `seat` and `unitId` mean, the governance outcomes, how to check a prepared transaction before signing) are sent once in the server's `instructions` at initialize, so parameter descriptions can stay short.

**Prepare tools' `outputSchema`** in `tools/list` gives the envelope's top-level fields with nested parts left open. Every prepare tool returns the same envelope, and repeating its full schema on each one cost about 28k tokens. The full shape is under [The prepare contract](#the-prepare-contract).

### Prompts and resources

**Prompts** are step-by-step plans for common jobs. Each names the tools to use, in order, with the traps along the way:

| Prompt | Arguments | Plan |
|---|---|---|
| `trade-an-item` | `item`, `side`, `sender?` | Find the item and a hub, read the book and your fee rate, check balances, prepare the order, follow fills, claim proceeds |
| `act-for-an-organization` | `orgId`, `sender`, `action?` | Find your seats, predict whether the action executes or becomes a proposal, and see a proposal through vote and execution |
| `haul-cargo` | `role` (`lister` or `hauler`), `sender` | Post and collect a job, or find, accept and deliver one |
| `delegate-trading-to-agent` | `owner`, `agent` | Create a shared trading account the agent trades with a trade cap and can't withdraw from; fund, stop and revoke it |
| `set-up-agent-seat` | `orgId`, `sender`, `agent` | Create, arm and fund an Armature agent seat; pause, resume and reclaim it |

**Resources** hold reference data that would be wasteful to repeat in every `tools/list`. None needs a key or the network.

| URI | Contents |
|---|---|
| `triex://schemas/prepared-transaction` | The full JSON Schema of what every prepare tool returns |
| `triex://toolsets` | Every toolset and what it covers |
| `triex://reference/move-aborts` | Every abort code the Trinary Exchange and Armature contracts declare |

## Tools

**Read** — `market_discover`, `market_search_items`, `market_hub`, `market_items_at_hub`, `market_orderbook`, `market_pool_metadata`, `account_resolve`, `account_balances_at_hub`, `account_currency_balances`, `account_sweepable`, `account_caps`, `orders_fees`, `orders_open`, `orders_fills`, `orders_trades`, `orders_get`, `orders_fill`. `orders_fees` and `account_caps` are head-current fullnode reads: the live fee ladder of an item pool (and, with an address, that account's tier), and the capabilities around a trading account. `orders_get` follows up any order on any pool — open, filled or cancelled, with its fills — and `orders_fill` reads one fill by `eventDigest` with both sides' accounts and fees. `account_balances_at_hub` returns item sections only for the selectors you pass (`tradingAccountId`, `address`, `inventoryKey`, `vaultIds`); name at least one.

**Locations** — `market_hub_locations`, `market_item_locations`, `market_nearby_hubs`, `market_nearby_hubs_by_system`, `market_hubs_enriched`, `market_assembly_owners`, `market_assemblies_enriched`, `market_solar_system_names`, `account_owners`. These answer *where is it* and *who owns it*: start from `market_hub_locations` or `market_item_locations` when you hold no hub id, then `market_nearby_hubs` to widen the search. All are read tools.

**Market feeds & prices** — `market_recent_trades`, `market_display_prices`, `market_display_price`, `market_hub_economics`, `market_top_pools_by_fees`, `market_stats`, `market_hub_top_items`, `market_pools`, `market_pool_fee`. Market-wide answers rather than one hub's book: the public tape, plain display prices, hub liquidity and platform aggregates. Two unit traps: the tape's `price`/`quantity`/`feeAmount` are **human-readable decimals**, unlike every other trade read; and display prices carry **no trading fee** — cost a real trade with `orders_fees` and `market_orderbook`.

**Explore** — `explore_leaderboard`, `explore_hub_leaderboard`, `explore_search`. Who and where trades the most — players (or one organization's members) and public hubs ranked by 30-day CRED volume, from hourly snapshots — and one search over character names and organizations. The leaderboards, `market_hub_top_items`, `market_pools`, `market_pool_fee`, `characters_players`, `world_item_variants` and the indexed `coins_*` reads below are Voidwire-only: on `TRIEX_GATEWAY=triex` they fail with `TRIEX_NOT_ON_GATEWAY`.

**Players, world & routing** — `characters_get`, `characters_by_address`, `characters_by_name`, `characters_batch`, `characters_tribe`, `characters_players`, `world_items`, `world_item`, `world_recipes`, `world_recipes_for`, `world_item_variants`, `routing_route`, `routing_compare`, `routing_stats`. Who is behind an address (`characters_batch` names up to 500 wallets in one call), the static item catalogue and crafting recipes (fetch once and cache), and routes between systems. Routing takes solar system **names only**, and since cycle 7 names are player-reported: a system nobody has named yet fails with `RouteNotFound` even though it exists, so a numeric id is refused at the schema. Find routable names with `spatial_autocomplete_systems`; key results on `solarSystemId`, since `solarSystemName` is null until reported.

**Hauling agreements** — `hauling_agreements`, `hauling_agreement`, `hauling_config`, `hauling_stats`, `hauling_org_agreements`, `hauling_player_agreements`, `hauling_actions`, `hauling_claimable`, `hauling_reputation`. On-chain jobs to move cargo between hubs for an escrowed reward. The job board (filter by hubs, items, reward, parties and gating), one agreement in full, what an address can accept (with a claim plan per gate), its to-do list (each item names its Move call), reputations and protocol stats. Player-scoped tools take `address`. Amounts are raw base units as decimal strings, and every tool takes `minCheckpoint` for read-your-writes. The prepare tools — `prepare_hauling_post`, `prepare_hauling_accept`, `prepare_hauling_deliver`, `prepare_hauling_cancel`, `prepare_hauling_default`, `prepare_hauling_forfeit`, `prepare_hauling_collect`, `prepare_hauling_delete_cap` — build the job lifecycle for `sender`, sourcing coins and item receipts from the sender's wallet (and hangar).

These reads state their compute-unit cost in their descriptions — from 20 CU for a single lookup up to 300 CU for `routing_compare`, which runs three route searches.

**Spatial (star map)** — `spatial_system`, `spatial_systems`, `spatial_nearby_systems`, `spatial_systems_near_coordinates`, `spatial_autocomplete_systems`, `spatial_stats`. Where solar systems are and what is near what — no account, hub or signer needed. Coordinates are metres and distances light years, both as decimal strings: the values exceed 2^53.

**Prepare** — `prepare_create_account`, `prepare_account_create_shared`, `prepare_register_account`, `prepare_mint_account_cap`, `prepare_revoke_account_cap`, `prepare_deposit_currency`, `prepare_deposit_items`, `prepare_withdraw_currency`, `prepare_withdraw_items`, `prepare_claim_settled`, `prepare_limit_order`, `prepare_market_order`, `prepare_cancel_order`, `prepare_cancel_many_orders`, `prepare_cancel_all_orders`, `prepare_clean_expired_orders`, `prepare_modify_order`, `prepare_create_pool`, `prepare_claim_operator_share`.

**Coin markets** — currency-pair pools (`triex::pool::Pool<Base, Quote>`), the coin counterpart of the item markets above. A pool is named by `poolId`, or by `baseCoinType` (+ `quoteCoinType`, default CRED); start from `coins_list`, which turns a symbol into both.

- *Read* — `coins_list`, `coins_orderbook`, `coins_trade_params`, `coins_quote`, `coins_estimate_market`, `coins_open_orders`, `coins_account`, `coins_balances` are fullnode simulations (bar `coins_list`), so they need no indexer route and reflect the chain head. `coins_markets`, `coins_market_orders`, `coins_recent_trades`, `coins_pool_metadata`, `coins_order`, `coins_fills`, `coins_trades` are indexer reads: every market, every resting order with its owner, the coin tape, and order and account history.
- *Prepare* — `prepare_coin_deposit`, `prepare_coin_withdraw`, `prepare_coin_limit_order`, `prepare_coin_market_order`, `prepare_coin_swap`, `prepare_coin_cancel_order`, `prepare_coin_cancel_many_orders`, `prepare_coin_cancel_all_orders`, `prepare_coin_clean_expired_orders`, `prepare_coin_modify_order`, `prepare_coin_claim_settled`, `prepare_coin_create_pool`.

Coin units differ from item units: every amount is **raw base units of its coin**, and prices are **1e9-scaled raw** (`quote = floor(base × price / 1e9)`), not CRED per item. `worstCaseSpend.asset` on a coin tool is the full normalized coin type, since a pool need not be quoted in CRED. Where the SDK would size a figure from a live read — a bid's deposit, a market buy's budget, a swap's `minOut` — the tool runs that read first and passes the result in, so the amount `intent` declares is the amount the bytes commit to.

**Organizations (Armature)** — an organization is a *tree* of DAOs, and almost every question about one is really a question about a specific unit: which board votes, whose treasury, whose shared storage. Any unit id resolves the whole tree, so `orgId` is forgiving, but the answers are per-unit.

104 tools — 23 read, 81 prepare — covering every cycle-7 `orgs.*` and `org.*` method except the closure-taking governance generics (see `EXCLUDED_SDK_PATHS`).

- *Identity & discovery* — `org_get`, `org_batch`, `org_directory`, `org_for_player`, `org_search`, `org_seats`, `org_trading_account`, `org_proposals`, `org_accessible_keyspaces`.
- *Governance reads* — `org_governance` (slots, configs, permission bits, the unit's pause/migration flags and freeze state), `org_proposal` (one proposal's live tally and deadlines; `null` once executed or deleted), `org_expired_proposals`, `org_freeze`, `org_capabilities`, `org_entries`.
- *Treasury reads* — `org_treasury_balances`, `org_treasury_balance`.
- *Shared storage reads* — `org_vaults_at_hub`, `org_vaults_at_hub_for_org`, `org_vault_resolve`, `org_vault_info`, `org_vault_balance`.
- *Create* — `prepare_org_create` (root + officers + members in one transaction), `prepare_org_create_standalone`.
- *Membership & metadata* — `prepare_org_add_members`, `prepare_org_remove_members`, `prepare_org_set_board` (a `{ add, remove }` diff), `prepare_org_update_metadata`.
- *Proposal types* — `prepare_org_enable_type`, `prepare_org_disable_type`, `prepare_org_update_type_config`, `prepare_org_enable_composite`, `prepare_org_enable_send_coin`, `prepare_org_enable_send_coin_to_org`, `prepare_org_enable_send_small_payment`, `prepare_org_enable_trading`, `prepare_org_enable_bypass`, `prepare_org_disable_bypass`.
- *Voting & execution* — `prepare_org_vote`, `prepare_org_execute_proposal`, `prepare_org_delete_expired_proposals`, `prepare_org_delete_exhausted_frame`.
- *Treasury* — `prepare_org_treasury_deposit`, `prepare_org_treasury_claim`, `prepare_org_treasury_send`, `prepare_org_treasury_send_small`, `prepare_org_treasury_send_to_org`.
- *Trading as the organization* — `prepare_org_setup_trading`, `prepare_org_limit_order`, `prepare_org_market_order`, `prepare_org_cancel_order`, `prepare_org_buy_from_treasury`, `prepare_org_sell_from_vault`, `prepare_org_deposit_to_trading`, `prepare_org_enable_coin_pair`, `prepare_org_coin_limit_order`, `prepare_org_coin_cancel_order`, `prepare_org_create_pool`, `prepare_org_sweep_coin`, `prepare_org_sweep_items`, `prepare_org_sweep_all`.
- *Shared storage* — `prepare_org_vault_init`, `prepare_org_vault_deposit`, `prepare_org_vault_withdraw`, `prepare_org_vault_grant`, `prepare_org_vault_revoke`, `prepare_org_vault_rekey`, `prepare_org_vault_deinit`.
- *Currency* — `prepare_org_currency_enable`, `prepare_org_currency_adopt`, `prepare_org_currency_mint`, `prepare_org_currency_mint_allowance`, `prepare_org_currency_configure_allowance`, `prepare_org_currency_mint_with_allowance`, `prepare_org_currency_burn`, `prepare_org_currency_return_cap`.
- *Sub-units & lifecycle* — `prepare_org_unit_create`, `prepare_org_unit_pause`, `prepare_org_unit_unpause`, `prepare_org_unit_transfer_cap`, `prepare_org_unit_reclaim_cap`, `prepare_org_unit_spin_out`, `prepare_org_spawn_successor`, `prepare_org_transfer_assets`, `prepare_org_unit_destroy`.
- *Emergency freeze* — `prepare_org_freeze_type`, `prepare_org_unfreeze_type` (FreezeAdminCap holder, no vote), `prepare_org_unfreeze`, `prepare_org_freeze_set_max_duration`, `prepare_org_freeze_update_exempt`, `prepare_org_freeze_transfer_admin`.
- *Encrypted entries* (member-gated, no vote) — `prepare_org_entry_publish`, `prepare_org_entry_update`, `prepare_org_entry_edit`, `prepare_org_entries_rotate_epoch`, `prepare_org_entry_remove`. These index ciphertext that is already uploaded; encrypting and decrypting need a wallet-signed Seal session and live in `@trinaryex/keyspace`.
- *Upgrades* — `prepare_org_upgrade_propose`.
- *Agent seats* — `org_agent_seat_status`, `prepare_org_agent_seat_create`, `prepare_org_agent_seat_configure`, `prepare_org_agent_seat_fund`, `prepare_org_agent_seat_pause`, `prepare_org_agent_seat_resume`, `prepare_org_agent_seat_reclaim`. A seat is a child unit that gives an agent a budget and gives the parent a kill switch. `create` is signed by the parent board and may come back `proposed`. `configure` is signed by the guardian, the seat's only member at that point. It executes or is refused, and never proposes. The agent then trades through the ordinary `prepare_org_*` trading tools with `seat` set to the seat. Nothing funds the seat on a schedule, so call `prepare_org_agent_seat_fund` yourself or from a keeper.

`seat` and `unitId` are different things. `seat` is the unit you act *through*, meaning whose board votes. `unitId` is the unit you act *on*. A parent's board can target a child it does not sit on, and the action then routes through the parent's `SubOUControl`. Every governance write also takes `metadataIpfs`, which is recorded on the proposal.

### Delegating trading to an agent

An owner can let an agent trade without letting it withdraw:

1. The **owner** calls `prepare_account_create_shared` with `sender` = their address and `trader` = the agent's address (optionally `initialDeposit`, `depositCap`). The bytes create a **new** trading account, mint a TradeCap to the agent, register the account and share it. Read the account and cap ids from the executed transaction's created objects.
2. The **agent** calls the trading prepare tools — `prepare_limit_order`, `prepare_market_order`, `prepare_cancel_*`, `prepare_modify_order`, `prepare_claim_settled` and their `prepare_coin_*` counterparts — with `sender` = its own address plus `tradingAccountId` and `tradeCapId`. The bytes prove with `trading_account::generate_proof_as_trader`; nothing is deposited unless `depositCapId` is passed, so a bid the account cannot cover is refused.
3. The **owner** passes `tradingAccountId` to `prepare_deposit_currency`, `prepare_withdraw_currency`, `prepare_revoke_account_cap` (and the other account tools) to fund, withdraw from or cut off the shared account.

A TradeCap **cannot withdraw**: `trading_account::withdraw*` require the owner's signature (`EInvalidOwner`) or a WithdrawCap, and the trader-mode SDK refuses withdrawals before building. It **can lose value**, though — bad trades, fees, or trades against an account the agent's operator controls — so the deposit is the exposure. Revoke with `prepare_revoke_account_cap`. An existing wallet-owned account cannot be converted (Sui shares an object only in the transaction that creates it), and shared-object transactions go through consensus, so they are a little slower. See the SDK README's "Delegating trading to an agent" for the details.

### Governance actions have three outcomes, not one

This is the one way the org prepare tools differ from every other prepare tool, and skipping it will cost you.

The **same call** resolves differently per caller. For an officer whose lone vote clears quorum it executes now; for someone whose does not it creates a **proposal** the board still has to vote on; for a third caller it is refused outright. So:

- `intent.outcome` is `"executed"` or `"proposed"`. **A `proposed` result has not done the thing yet.** The outcome is read off the built bytes: a transaction that calls `board_voting::submit_proposal` or `composite::submit_composite` creates a proposal. Anything else executes. Permissionless, cap-holder and member-gated writes always report `executed`.
- A refusal returns `prepared: false` with the resolver's `reason` and `code` — an answer, not an error, and there are no bytes to sign.
- Trading tools never degrade into proposals. A limit order deferred by a week is priced against a book that no longer exists, and a funded buy split into two proposals loses its atomic deposit-then-place guarantee, so they return `prepared: false` instead.

`org_governance` is what predicts this: a lone vote clears quorum only when `boardSize × quorum ≤ 10000` and `executionDelayMs` is 0. Pair it with `org_seats` to know which board you are on.

### Two things that bite

**Shared storage is keyed by (storage unit, organization).** There is no "the vault at this hub" — anyone can register one at any SSU, so `org_vaults_at_hub` may well list a stranger's. `org_vault_resolve` answers for *your* organization.

**Some lifecycle steps cannot be undone.** `prepare_org_unit_spin_out` releases a child from its parent for good. `prepare_org_spawn_successor` puts a unit into `Migrating`, after which only `prepare_org_transfer_assets` runs on it.

**Proposals are deleted on-chain once they finish.** Cycle 7 deletes a proposal when it executes and when it is cleaned up after expiry. After that, `org_proposal` returns `null` and only `org_proposals` (the indexer) remembers the outcome. A lapsed proposal shows as `pending` until someone runs `prepare_org_delete_expired_proposals`, which is permissionless and pays the storage rebate to the gas payer.

u64-ish values (prices, quantities, amounts) cross the MCP boundary as **decimal strings**, never JSON numbers.

## Structured output

Every successful tool result carries `structuredContent` alongside the JSON
text: the same value, with u64-ish amounts as decimal strings, and arrays or
primitives wrapped as `{ items }` / `{ value }` (structured content is always
an object). The `prepare_*` tools also declare an `outputSchema`: the
prepared-transaction envelope below, with `prepared: true`, or
`prepared: false` and a `reason` when nothing needs preparing. The server
validates every prepare result against it.

## The prepare contract

Every `prepare_*` tool returns:

```jsonc
{
  "txKindBytes": "<base64 BCS TransactionKind, onlyTransactionKind>",
  "sender": "0x…",
  "intent": {
    "action": "limit_order",
    "targets": ["0x…::multicoin_pool::place_limit_order"],
    "worstCaseSpend": { "asset": "CRED", "amount": "125625000", "kind": "currency" },
    "params": { "side": "buy", "price": "12500000", "quantity": "10" }
  },
  "pinnedObjects": [{ "objectId": "0x…", "version": "42", "kind": "owned" }],
  "builtAtMs": 1757500000000,
  "notes": ["Verify before signing: …", "Sign promptly. …"]
}
```

### Verify before you sign

`intent.targets` is extracted from the **built transaction**, not reconstructed from your arguments — so checking bytes against intent is meaningful. Before signing:

1. Decode `txKindBytes` and confirm its Move call targets equal `intent.targets`.
2. Confirm every target is on your allowlist. **Package ids are normalized to full 32-byte form** (`0x2` → `0x000…002`); normalize your allowlist the same way or it will never match.
3. Bound the spend against `intent.worstCaseSpend`.
4. Dry-run, and compare the balance deltas to the declared intent.

Never blind-sign bytes produced by another process — including this one.

### Staleness

`pinnedObjects` records the object versions the build resolved. Sign promptly, and never hold two prepared transactions over the same owned objects, or you risk equivocation. `builtAtMs` supports programmatic freshness checks.

### Signing and submitting

Take `txKindBytes` to a gas station for sponsorship, or build gas yourself:

```ts
import { Transaction } from '@mysten/sui/transactions'

const tx = Transaction.fromKind(Buffer.from(txKindBytes, 'base64'))
tx.setSender(sender)
tx.setGasOwner(sponsorAddress)
tx.setGasPayment(gasCoins)
// …verify, then sign with your key and submit
```

## Development

This package is the `packages/mcp` workspace of the SDK repository. Install
and build from the repository root, then work here:

```bash
npm ci                 # at the repository root: links every workspace package
npm run build:sdk      # at the root: the SDK packages this server imports
cd packages/mcp
npm test          # unit, parity, schema-snapshot and tenancy suites
npm run tscheck
npm run lint:check && npm run prettier:check
npm run check:parity   # readable lock-step report (builds first)
npm run build && npm start
```

`@trinaryex/sdk` resolves to the workspace's `packages/sdk`, not to a published
version, so the parity gate always grades the SDK in the same checkout. Rebuild
it (`npm run build:sdk` at the root) after changing the SDK.

### Lock-step with the SDK

The tool surface is checked against the SDK's **shipped type declarations**, not against a hand-maintained list. `scripts/sdk-surface.mjs` parses `@trinaryex/sdk`'s `.d.ts` with the TypeScript compiler, which gives four things for free:

- `private` helpers are excluded **structurally** — nothing to keep in sync;
- each method's **return type classifies it**: `Promise<TxResult>`, `EnsureAccountResult` or `RunOutcome` is a write, everything else is a read — including intersections like `RunOutcome & { skipped }`;
- **handle sub-APIs are discovered**, not listed: the org handle's groups (`org.governance`, `org.treasury`, …) come from `OrgHandle`'s own property declarations, so adding a group to the SDK cannot silently escape the gate;
- each method's **parameter types resolve** to the property names it accepts, following them into sibling declaration files;
- it describes the **published contract**, which is what consumers actually see.

Lock-step is enforced in two dimensions.

**Coverage.** Every SDK method is either wrapped by a tool **of the matching kind** — writes by a `prepare_*` tool, reads by a read tool — or listed in `EXCLUDED_SDK_PATHS` with a reason. Covering a write with a read tool fails just as loudly as not covering it at all.

**Arguments.** Every tool input must be a parameter its SDK method actually accepts. This catches the quieter drift: an unrecognised property is not refused anywhere, it is dropped in transit, so the tool answers successfully while ignoring what it was asked. A `hubId` filter on a method that filters by `storageUnitIds` returned the entire market; a `cursor` on a timestamp-windowed read paged forever over page one. Both type-checked, and both passed a coverage-only gate.

Two escape hatches exist, and each demands a written reason:

- `GLOBAL_SYNTHETIC_PARAMS`, or a tool's `syntheticParams` — inputs that are genuinely MCP-level rather than SDK-level. `sender` is the only global one, and it exists precisely because this server is keyless.
- a tool's `derivedParams` — required SDK parameters the handler supplies itself instead of accepting from the caller.

The waivers are themselves checked: one naming a real SDK parameter, or one the tool no longer declares, fails as a stale claim.

Read tools resolve against `ReadOnlyClient` as well as the namespaced APIs, since that is the client they actually call. A group `ReadOnlyClient` exposes whole (`coins`, `orgs`) is the same class on both clients and is not aliased onto its flat methods — otherwise `coins.orderbook` would borrow the item book's `storageUnitId`/`assetId`.

`npm run check:parity` prints the full report:

```
SDK surface: 199 methods (93 read, 106 write)
MCP tools:   135  ·  explicitly excluded: 14
Parameters:  645 across the surface  ·  waivers: 1 global + 124 per-tool

  ✓ write orders.limit               prepare_limit_order
  ✓ read  market.orderbook           market_orderbook
  – read  market.resolvePool         (excluded)
  ✓ write coins.swap                 prepare_coin_swap
  …
MCP covers the SDK surface in lock-step.
```

The same checks run in `test/parity.test.ts` on every PR — and that suite includes cases driving the comparison with doctored inputs, so the gate is proven to fail when it should. CI runs it on **all** PRs, not just ones touching `mcp/`, because the drift it catches usually originates in an SDK change.

The **schema snapshot** turns any consumer-visible input change into a reviewable diff.

## License

MIT
