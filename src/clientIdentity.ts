import { TriexClientError, TriexError } from './errors'

/**
 * Who is calling, sent with every indexer read as `x-triex-client`.
 *
 * The gateways meter by API key, which says whose account pays but not what
 * software is spending it. Naming the software lets us count, for example,
 * how much traffic comes through agents and the MCP server rather than
 * people's own scripts. It carries no credentials and nothing about the
 * player.
 *
 * Process-wide on purpose: a bot, a CLI or the MCP server is one piece of
 * software however many clients it constructs.
 *
 * Sent only outside browsers. In a browser a custom header makes every read a
 * CORS preflight, and browser traffic is people using apps, not agents.
 */
const SDK_NAME = '@trinaryex/sdk'
const HEADER = 'x-triex-client'
const MAX_LENGTH = 100
const PRINTABLE = /^[\x20-\x7e]+$/

let clientName: string | undefined

/**
 * Name the software making requests, e.g. `setClientName('my-hauler/1.2')`.
 * Sent as `x-triex-client: my-hauler/1.2 @trinaryex/sdk`. Pass `undefined` to
 * clear it.
 * @throws `ValidationFailed` when the name is empty, longer than 100
 *   characters, or not printable ASCII.
 */
export function setClientName(name: string | undefined): void {
  if (name === undefined) {
    clientName = undefined
    return
  }
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > MAX_LENGTH || !PRINTABLE.test(trimmed)) {
    throw new TriexClientError(
      TriexError.ValidationFailed,
      `Client name must be 1–${MAX_LENGTH} printable ASCII characters.`,
    )
  }
  clientName = trimmed
}

/** The configured client name, if any. */
export function getClientName(): string | undefined {
  return clientName
}

function inBrowser(): boolean {
  return (
    typeof (globalThis as { window?: unknown }).window !== 'undefined' &&
    typeof (globalThis as { document?: unknown }).document !== 'undefined'
  )
}

/** Headers identifying the caller; empty in a browser. */
export function clientIdentityHeaders(): Record<string, string> {
  if (inBrowser()) return {}
  return { [HEADER]: clientName ? `${clientName} ${SDK_NAME}` : SDK_NAME }
}
