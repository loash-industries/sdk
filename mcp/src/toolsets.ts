import type { ServerMode } from './env.js'
import type { ToolDef } from './tools/types.js'

/**
 * Toolsets: which tools one request sees.
 *
 * The full surface is about 200 tools, and an agent pays for every schema in
 * `tools/list` before its first call. So a request names the slices it needs
 * (`POST /mcp?toolsets=markets,hauling:write`) and gets only those, plus the
 * three discovery tools that reach everything else (`find_tools`,
 * `describe_tool`, `call_tool`). A request that names none gets `starter`.
 *
 * The server is stateless (a fresh server per POST), so there is no session to
 * enable a toolset into: the URL is the selection, and every request carries it.
 *
 * Toolsets filter; they never rename. A tool has one name in every toolset.
 */

/** A domain's read tools. */
export type ReadToolset =
  'markets' | 'coins' | 'hauling' | 'map' | 'explore' | 'keyspace' | 'orgs'

/** A slice of write (prepare) tools. Each includes its domain's reads. */
export type WriteToolset =
  | 'markets:write'
  | 'coins:write'
  | 'hauling:write'
  | 'orgs:write'
  | 'orgs:treasury'
  | 'orgs:storage'
  | 'orgs:admin'
  | 'orgs:agents'

export type ToolsetName = ReadToolset | WriteToolset | 'starter' | 'all'

export interface ToolsetInfo {
  name: ToolsetName
  summary: string
}

/** Every selectable toolset, in the order the docs and errors list them. */
export const TOOLSETS: readonly ToolsetInfo[] = [
  {
    name: 'starter',
    summary:
      'The default: a dozen common reads (markets, balances, open orders, who is behind an address, routes) plus discovery.',
  },
  {
    name: 'markets',
    summary:
      'Item markets: discovery, hubs, order books, prices, the tape, your trading account, orders and fills.',
  },
  {
    name: 'markets:write',
    summary:
      'Item market transactions: account setup and caps, deposits and withdrawals, limit/market orders, cancels, claims.',
  },
  {
    name: 'coins',
    summary: 'Coin (currency-pair) markets: pools, books, quotes, balances.',
  },
  {
    name: 'coins:write',
    summary:
      'Coin market transactions: deposit, withdraw, limit, market, swap, cancel, claim.',
  },
  {
    name: 'hauling',
    summary:
      'Hauling jobs: the job board, one agreement, what you can accept, your to-do list, reputation.',
  },
  {
    name: 'hauling:write',
    summary:
      'Hauling transactions: post, accept, deliver, cancel, default, forfeit, collect.',
  },
  {
    name: 'map',
    summary:
      'Solar systems, routes, characters and tribes, the item catalogue and recipes.',
  },
  {
    name: 'explore',
    summary:
      'Who and where trades the most (30-day volume leaderboards of players and hubs), and one search over characters and organizations.',
  },
  {
    name: 'keyspace',
    summary: 'Encrypted shared data: which keyspaces you can read, their ACLs.',
  },
  {
    name: 'orgs',
    summary:
      'Organization reads: identity, seats, governance configs, proposals, treasury and vault balances.',
  },
  {
    name: 'orgs:write',
    summary:
      'Running an organization: create, members and board, metadata, vote, execute, encrypted entries.',
  },
  {
    name: 'orgs:treasury',
    summary:
      'Organization money: treasury payments, trading as the organization, its own currency.',
  },
  {
    name: 'orgs:storage',
    summary:
      'Organization shared storage: vault init, deposit, withdraw, grant, revoke, rekey.',
  },
  {
    name: 'orgs:admin',
    summary:
      'Organization setup: proposal types and bypasses, sub-units and lifecycle, emergency freeze, upgrades.',
  },
  {
    name: 'orgs:agents',
    summary:
      'Agent seats: give an agent a budget and keep a kill switch — create, arm, fund, pause, resume, reclaim.',
  },
  { name: 'all', summary: 'Every tool. Large: prefer naming toolsets.' },
]

const NAMES = new Set<string>(TOOLSETS.map((t) => t.name))

/**
 * Read tools in `starter`. Chosen for the questions almost every agent asks
 * first; everything else is one `find_tools` away.
 */
export const STARTER_TOOLS: readonly string[] = [
  'market_discover',
  'market_search_items',
  'market_orderbook',
  'market_display_prices',
  'orders_fees',
  'orders_open',
  'account_resolve',
  'account_balances_at_hub',
  'account_currency_balances',
  'characters_by_address',
  'spatial_autocomplete_systems',
  'routing_route',
]

/** Top-level SDK groups → domain. A group missing here fails the test suite. */
const DOMAIN_BY_ROOT: Record<string, ReadToolset> = {
  market: 'markets',
  orders: 'markets',
  account: 'markets',
  balances: 'markets',
  coins: 'coins',
  hauling: 'hauling',
  spatial: 'map',
  routing: 'map',
  characters: 'map',
  world: 'map',
  explore: 'explore',
  keyspace: 'keyspace',
  orgs: 'orgs',
  org: 'orgs',
}

/**
 * Organization writes, by SDK group, split by who does them: running an
 * organization day to day, moving its money, its shared storage, and setting
 * it up. Most agents need only the first.
 */
const ORG_WRITE_BY_GROUP: Record<string, WriteToolset> = {
  'orgs.create': 'orgs:write',
  'orgs.createStandalone': 'orgs:write',
  'org.members': 'orgs:write',
  'org.metadata': 'orgs:write',
  'org.governance': 'orgs:write',
  'org.entries': 'orgs:write',
  'org.treasury': 'orgs:treasury',
  'org.orders': 'orgs:treasury',
  'org.currency': 'orgs:treasury',
  'org.vault': 'orgs:storage',
  'org.types': 'orgs:admin',
  'org.capabilities': 'orgs:admin',
  'org.units': 'orgs:admin',
  'org.freeze': 'orgs:admin',
  'org.upgrade': 'orgs:admin',
  'org.agentSeat': 'orgs:agents',
}

/** The domain a tool belongs to, from the SDK method it wraps. */
export function domainOf(tool: ToolDef): ReadToolset {
  const root = tool.sdkPath.split('.')[0]!
  const domain = DOMAIN_BY_ROOT[root]
  if (!domain) {
    throw new Error(
      `Tool ${tool.name} wraps ${tool.sdkPath}, whose group "${root}" has no toolset. Add it to DOMAIN_BY_ROOT in toolsets.ts.`,
    )
  }
  return domain
}

/** The single toolset a tool is listed under. */
export function toolsetOf(tool: ToolDef): ReadToolset | WriteToolset {
  const domain = domainOf(tool)
  if (tool.kind === 'read') return domain
  if (domain !== 'orgs') return `${domain}:write` as WriteToolset
  const parts = tool.sdkPath.split('.')
  const group =
    ORG_WRITE_BY_GROUP[`${parts[0]}.${parts[1]}`] ??
    ORG_WRITE_BY_GROUP[tool.sdkPath]
  if (!group) {
    throw new Error(
      `Organization write ${tool.name} (${tool.sdkPath}) has no toolset. Add its group to ORG_WRITE_BY_GROUP in toolsets.ts.`,
    )
  }
  return group
}

/** The domain whose reads a write toolset brings along. */
function domainOfToolset(name: ReadToolset | WriteToolset): ReadToolset {
  return name.split(':')[0] as ReadToolset
}

/**
 * Parse `?toolsets=`. Undefined (absent) selects `starter`; a malformed or
 * unknown name returns an error string naming the valid ones, since silently
 * dropping it would hand the agent fewer tools than it asked for.
 */
export function parseToolsets(
  raw: unknown,
): { ok: true; names: ToolsetName[] } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, names: ['starter'] }
  const values = Array.isArray(raw) ? raw : [raw]
  const names: ToolsetName[] = []
  for (const value of values) {
    if (typeof value !== 'string') return { ok: false, error: invalid('') }
    for (const part of value.split(',')) {
      const name = part.trim().toLowerCase()
      if (!name) continue
      if (!NAMES.has(name)) return { ok: false, error: invalid(name) }
      if (!names.includes(name as ToolsetName)) names.push(name as ToolsetName)
    }
  }
  if (names.length === 0) return { ok: false, error: invalid('') }
  return { ok: true, names }
}

function invalid(name: string): string {
  const valid = TOOLSETS.map((t) => t.name).join(', ')
  return name
    ? `Unknown toolset "${name}". Valid toolsets: ${valid}.`
    : `Name at least one toolset, e.g. ?toolsets=markets. Valid toolsets: ${valid}.`
}

/**
 * The tools a request registers: those in the named toolsets, minus prepare
 * tools when the server runs in `read` mode (a read-only deployment stays
 * read-only whatever the URL asks for).
 */
export function selectTools(
  all: readonly ToolDef[],
  names: readonly ToolsetName[],
  mode: ServerMode,
): ToolDef[] {
  const allowed = mode === 'read' ? all.filter((t) => t.kind === 'read') : all
  if (names.includes('all')) return [...allowed]

  const wanted = new Set<string>()
  for (const name of names) {
    if (name === 'starter') {
      for (const t of STARTER_TOOLS) wanted.add(`tool:${t}`)
      continue
    }
    if (name === 'all') continue
    wanted.add(`set:${name}`)
    // A write toolset brings its domain's reads: you can't act on what you
    // can't look at.
    if (name.includes(':')) wanted.add(`set:${domainOfToolset(name)}`)
  }
  return allowed.filter(
    (t) => wanted.has(`tool:${t.name}`) || wanted.has(`set:${toolsetOf(t)}`),
  )
}
