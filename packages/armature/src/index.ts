// @trinaryex/armature — organizations, the org handle, shared storage and agent seats.
//
// Most users want `@trinaryex/sdk`, which re-exports this package's public
// surface alongside every other product. This entry exports every module in
// the package, including the helpers the packages above it build on.

export * from './OrgClient'
export * from './OrgClientGroups'
export * from './OrgsApi'
export * from './actions'
export * from './agentSeat'
export * from './create'
export * from './currency'
export * from './executors'
export * from './governance'
export * from './harness'
export * from './lifecycle'
export * from './plan'
export * from './proposals'
export * from './trading'
export * from './transactions'
export * from './treasury'
export * from './tree'
export * from './upgrade'
export * from './vault'
export * as armatureTransactions from './transactions'
