# @trinaryex/core

The foundation of the [Trinary Exchange SDK](https://www.npmjs.com/package/@trinaryex/sdk)
for EVE Frontier.

**Most users want [`@trinaryex/sdk`](https://www.npmjs.com/package/@trinaryex/sdk)**,
which re-exports everything here alongside the trading, hauling and
organization APIs. Install this package on its own only if you want the read
layer without the rest.

What it covers:

- **Transport**: the HTTP layer, the gateways (Voidwire and Trinary Exchange),
  read-your-writes checkpoints and the `x-triex-client` header.
- **The indexer read client**: `IndexerClient`, one method per endpoint, and the
  zod schemas and types for every response: markets, coin pools, the map,
  players and tribes, the item catalogue and recipes, organizations, hauling
  agreements, and the `explore` leaderboards and search (`ExploreApi`).
- **Errors**: `TriexClientError`, the `TriexError` codes, and Move abort decoding
  with the generated abort catalog.
- **Configuration**: networks, package ids (static presets and live lookup).
- **Utilities**: money and fee math, executor-result normalization, paging
  iterators, `untilIndexed`, and order-book helpers.

`@mysten/sui` (`^2.16 || ^3`) and `zod` (`^4`) are peer dependencies.

Released in lockstep with every other `@trinaryex` package in
[the repository](https://github.com/loash-industries/sdk): the versions always match.

## License

MIT
