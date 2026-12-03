# @trinaryex/armature

Armature organizations for EVE Frontier on Sui: tribes and their units,
governed by boards and proposals.

**Most users want [`@trinaryex/sdk`](https://www.npmjs.com/package/@trinaryex/sdk)**,
where this is `client.orgs` and `client.org(id)`.

What it covers:

- `OrgsApi` / `OrgsWriteApi`: find, read and create organizations.
- `OrgHandle`: one organization's members, board, proposals and votes,
  treasury, its own currency, emergency freeze, shared storage (vaults),
  trading as the organization, upgrades, and agent seats (a budget and a kill
  switch for an agent).
- The building blocks under them: governance reads, the proposal planner and
  executors, and `armatureTransactions`, the Move call builders.

Design notes: [DESIGN-ARMATURE.md](./DESIGN-ARMATURE.md).

The indexer queries and response schemas for organizations live in
[`@trinaryex/core`](https://www.npmjs.com/package/@trinaryex/core); trading-account
reads come from [`@trinaryex/markets`](https://www.npmjs.com/package/@trinaryex/markets).
`@mysten/sui` (`^2.16 || ^3`) and `zod` (`^4`) are peer dependencies. Released
in lockstep with every other `@trinaryex` package: the versions always match.

## License

MIT
