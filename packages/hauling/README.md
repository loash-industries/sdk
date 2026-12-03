# @trinaryex/hauling

Hauling agreements for EVE Frontier on Trinary Exchange: escrowed cargo jobs
between hubs.

**Most users want [`@trinaryex/sdk`](https://www.npmjs.com/package/@trinaryex/sdk)**,
where this is `client.hauling` on `TriexClient` and `ReadOnlyClient`.

What it covers:

- `HaulingApi`: the job board, a player's agreements, claimable work,
  reputation and stats.
- `HaulingWriteApi`: post, accept, deliver, cancel, default, forfeit and
  collect agreements, sourcing posted cargo from a hangar.
- `haulingTransactions`: the Move call builders those writes use.

The indexer queries and response schemas it reads through live in
[`@trinaryex/core`](https://www.npmjs.com/package/@trinaryex/core); item
sourcing comes from [`@trinaryex/markets`](https://www.npmjs.com/package/@trinaryex/markets).
`@mysten/sui` (`^2.16 || ^3`) and `zod` (`^4`) are peer dependencies. Released
in lockstep with every other `@trinaryex` package: the versions always match.

## License

MIT
