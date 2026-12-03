#!/usr/bin/env node
// Fails when the SDK's requests have drifted from the gateway's contract.
//
//   npm run check:gateway          # against the vendored contract (hermetic)
//   npm run check:gateway -- --live # against api.trinary.exchange right now
//   npm run check:gateway -- --live --strict
//                                   # …and fail if the vendored copy is stale
//
// The vendored copy makes the check deterministic and offline, which is what
// unit tests need. The live mode is what catches the gateway moving underneath
// us, and it is also how the vendored copy gets refreshed:
//
//   npm run refresh:gateway
//
// Two kinds of drift, and the quiet one is the reason this exists. A moved
// endpoint 404s and announces itself. A renamed query parameter does not: the
// gateway ignores keys it does not recognise, so the call still returns 200
// with a full body, and every layer above believes it asked a narrower
// question than it did.
import { writeFileSync } from 'node:fs'
import {
  SPEC_FIXTURE,
  VOIDWIRE_FIXTURE,
  VOIDWIRE_SPEC_URL,
  contractsDiffer,
  diffGateway,
  fetchSpec,
  loadSpec,
  readGatewaySurface,
  readSdkCalls,
  requestShape,
} from './gateway-surface.mjs'

const live = process.argv.includes('--live')
const refresh = process.argv.includes('--refresh')
// Stale vendored copy → failure rather than a notice. The daily drift job runs
// with this so nobody has to remember `refresh:gateway`; local runs keep the
// softer notice.
const strict = process.argv.includes('--strict')

const spec = live || refresh ? await fetchSpec() : loadSpec()
const voidwire =
  live || refresh ? requestShape(await fetchSpec(VOIDWIRE_SPEC_URL)) : undefined

if (refresh) {
  writeFileSync(SPEC_FIXTURE, JSON.stringify(spec, null, 2) + '\n')
  console.log(
    `Refreshed ${SPEC_FIXTURE.split('/').slice(-3).join('/')} — ${Object.keys(spec.paths ?? {}).length} paths, API version ${spec.info?.version ?? '?'}`,
  )
}

if (refresh) {
  writeFileSync(VOIDWIRE_FIXTURE, JSON.stringify(voidwire, null, 2) + '\n')
}

// Same for the reduced Voidwire contract, which packages/sdk/test/voidwire.test.ts uses to
// check the group each request is sent to.
let staleVoidwire = false
if (live && !refresh) {
  try {
    staleVoidwire = contractsDiffer(loadSpec(VOIDWIRE_FIXTURE), voidwire)
  } catch {
    staleVoidwire = true
  }
}

// A stale fixture does not break anything today, but it quietly weakens the
// hermetic test: that suite can only ever check the SDK against the contract as
// it was vendored. Say so while we have the live document in hand.
let staleFixture = false
if (live && !refresh) {
  try {
    // Prose-only edits (descriptions, examples) do not count: the hermetic
    // suite cannot be weakened by them.
    staleFixture = contractsDiffer(loadSpec(), spec)
  } catch {
    staleFixture = true // missing or unreadable
  }
}

const surface = readGatewaySurface(spec)
const allCalls = readSdkCalls()

// Reads only Voidwire serves (`VOIDWIRE_ONLY` in packages/core/src/gateways.ts) are not on
// this contract by design: the SDK refuses them on `gateway: 'triex'` before
// sending anything. A call is set aside here only when Voidwire publishes it
// (under any product group) and this gateway does not; packages/sdk/test/voidwire.test.ts
// holds those calls to Voidwire's contract, parameters included.
const key = (method, normalized) => `${method} ${normalized}`
const onTriex = new Set(surface.map((op) => key(op.method, op.normalized)))
const onVoidwire = new Set(
  readGatewaySurface(voidwire ?? loadSpec(VOIDWIRE_FIXTURE)).map((op) =>
    key(op.method, op.normalized.replace(/^\/[^/]+/, '')),
  ),
)
const voidwireOnly = allCalls.filter(
  (c) =>
    !onTriex.has(key(c.method, c.normalized)) &&
    onVoidwire.has(key(c.method, c.normalized)),
)
const calls = allCalls.filter((c) => !voidwireOnly.includes(c))
const diff = diffGateway(surface, calls)

console.log(
  `Gateway contract: ${surface.length} operations across ${new Set(surface.map((o) => o.path)).size} paths ` +
    `(${live || refresh ? 'live' : 'vendored'}, API version ${spec.info?.version ?? '?'})\n` +
    `SDK requests:     ${calls.length} call sites  ·  matched: ${diff.matched.length}  ·  unverifiable: ${diff.unverifiable.length}\n`,
)

if (voidwireOnly.length) {
  console.log(
    `Voidwire-only:    ${voidwireOnly.length} call site(s), not on this gateway by design\n` +
      voidwireOnly
        .map((c) => `  · ${c.method.padEnd(4)} ${c.path}`)
        .join('\n') +
      '\n',
  )
}

console.log(
  diff.matched
    .map(
      (c) =>
        `  ✓ ${c.method.padEnd(4)} ${c.path.padEnd(58)} ${(c.query ?? []).length} param(s)`,
    )
    .join('\n'),
)

const problems = []

if (diff.unknownEndpoints.length) {
  problems.push(
    'Endpoints the gateway does not publish (these 404 at runtime):\n' +
      diff.unknownEndpoints
        .map(
          (u) =>
            `  ${u.method} ${u.path}  (${u.file}:${u.line})` +
            (u.candidates.length
              ? `\n      did you mean: ${u.candidates.join(' | ')}`
              : ''),
        )
        .join('\n'),
  )
}

if (diff.unknownParams.length) {
  problems.push(
    'Query parameters the endpoint does not declare (SILENTLY IGNORED at runtime):\n' +
      diff.unknownParams
        .map(
          (u) =>
            `  ${u.param} → ${u.method} ${u.path}  (${u.file}:${u.line})\n` +
            `      declares: ${u.declared.join(', ') || '(no query parameters)'}`,
        )
        .join('\n'),
  )
}

if (diff.missingRequired.length) {
  problems.push(
    'Required query parameters the SDK never sends:\n' +
      diff.missingRequired
        .map(
          (m) => `  ${m.param} → ${m.method} ${m.path}  (${m.file}:${m.line})`,
        )
        .join('\n'),
  )
}

if (diff.unverifiable.length) {
  problems.push(
    'Call sites this check could not read statically:\n' +
      diff.unverifiable
        .map(
          (u) =>
            `  ${u.file}:${u.line} — build the path and query as literals, or the gateway contract cannot be checked here`,
        )
        .join('\n'),
  )
}

if (staleFixture && strict) {
  problems.push(
    'The vendored contract (packages/core/test/fixtures/gateway-openapi.json) is stale: the live\n' +
      'gateway publishes different paths, parameters or schemas. The offline suite\n' +
      'only checks the SDK against the vendored copy, so refresh it and fix what fails:\n' +
      '\n  npm run refresh:gateway && npm test',
  )
} else if (staleFixture) {
  console.warn(
    '\nThe vendored contract differs from the live one. Nothing is broken —\n' +
      'the SDK was just checked against the live document and matched — but the\n' +
      'offline suite is still testing against the older copy. Run:\n' +
      '\n  npm run refresh:gateway\n',
  )
}

if (staleVoidwire) {
  const message =
    'The vendored Voidwire contract (packages/core/test/fixtures/voidwire-requests.json) is stale:\n' +
    'api.voidwire.xyz publishes different paths or parameters. Run:\n' +
    '\n  npm run refresh:gateway && npm test'
  if (strict) problems.push(message)
  else console.warn('\n' + message + '\n')
}

if (problems.length) {
  console.error('\n' + problems.join('\n\n'))
  console.error(
    `\nSDK is OUT OF LOCK-STEP with the gateway${live ? ' (live)' : ''}.`,
  )
  process.exit(1)
}

console.log(
  `\nSDK matches the gateway contract.` +
    `\n${diff.unusedEndpoints.length} published operation(s) the SDK does not wrap — informational, not a failure` +
    (diff.unusedEndpoints.length ? ':' : '.'),
)
for (const op of diff.unusedEndpoints) {
  console.log(
    `  · ${op.method.padEnd(4)} ${op.path}${op.deprecated ? '  (deprecated)' : ''}`,
  )
}
