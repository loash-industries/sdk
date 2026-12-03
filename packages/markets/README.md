# @trinaryex/markets

Trinary Exchange item order books and coin pools on Sui, for EVE Frontier.

**Most users want [`@trinaryex/sdk`](https://www.npmjs.com/package/@trinaryex/sdk)**:
its `TriexClient` (`account`, `balances`, `market`, `orders`, `coins`) is the
high-level API over this package. Use this one directly to build the
transactions yourself.

What it covers:

- **Transaction builders** for item markets (`transactions`) and coin pools
  (`coinTransactions`): trading accounts and their capabilities, deposits and
  withdrawals, limit, market and swap orders, cancels, settlement, pool creation.
- **Fullnode reads**: trading-account balances and capabilities, warehouse
  receipts, pool fees, characters and storage units, coin-pool books and
  accounts.
- **Funding**: sourcing items from a hangar into a trading account, and
  preparing coin inputs from a wallet.
- **Coin-pool math**: fees, bid deposits, minimum sizes and market estimates.

Design notes for coin pools: [DESIGN-COINS.md](./DESIGN-COINS.md).

Depends on [`@trinaryex/core`](https://www.npmjs.com/package/@trinaryex/core).
`@mysten/sui` (`^2.16 || ^3`) and `zod` (`^4`) are peer dependencies. Released
in lockstep with every other `@trinaryex` package: the versions always match.

## License

MIT
