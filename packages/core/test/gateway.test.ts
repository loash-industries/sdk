import {
  contractsDiffer,
  diffGateway,
  loadSpec,
  normalizePath,
  readGatewaySurface,
  readSdkCalls,
} from '../../../scripts/gateway-surface.mjs'
import type {
  GatewayOperation,
  SdkCall,
} from '../../../scripts/gateway-surface.mjs'
import { gatewayPath } from '../src/gateways'

/**
 * Lock-step with the upstream gateway.
 *
 * The SDK's own contract is checked against `@trinaryex/sdk`'s consumers by the
 * MCP package's parity gate. This is the layer below: the requests this SDK
 * issues, checked against the gateway's PUBLISHED OpenAPI document.
 *
 * Two kinds of drift, and only one of them announces itself. A moved endpoint
 * 404s in the first integration run. A renamed query parameter does not — the
 * gateway ignores keys it does not recognise rather than rejecting them, so
 * the request still returns 200 with a full body and every layer above
 * believes it asked a narrower question than it did. A filter that stopped
 * filtering looks exactly like a filter that matched everything.
 *
 * Runs against a vendored copy of the contract so it needs no network and no
 * API key. `npm run check:gateway -- --live` checks the same thing against
 * api.trinary.exchange, and `npm run refresh:gateway` updates the fixture.
 */
const spec = loadSpec()
const surface = readGatewaySurface(spec)
const allCalls = readSdkCalls()

/** Whether the SDK sends this call to the Trinary Exchange gateway at all. */
function onTriex(call: SdkCall): boolean {
  try {
    gatewayPath('triex', call.path.replace(/\$\{\}/g, '0xabc'))
    return true
  } catch {
    return false
  }
}

// Reads only Voidwire serves fail fast with `NotOnGateway` on this gateway
// (see `VOIDWIRE_ONLY` in src/gateways.ts); test/voidwire.test.ts holds them
// to Voidwire's contract instead.
const calls = allCalls.filter(onTriex)
const voidwireOnly = allCalls.filter((c) => !onTriex(c))
const diff = diffGateway(surface, calls)

describe('gateway contract', () => {
  it('parses a plausible surface from the vendored document', () => {
    expect(spec.openapi).toMatch(/^3\./)
    expect(surface.length).toBeGreaterThanOrEqual(30)
    expect(surface.every((o) => o.path.startsWith('/'))).toBe(true)
    expect(surface.every((o) => o.method === o.method.toUpperCase())).toBe(true)
  })

  it('reads query parameters and their requiredness', () => {
    const discovery = surface.find(
      (o) => o.path === '/v1/discovery' && o.method === 'GET',
    )
    expect(discovery).toBeDefined()
    expect(discovery!.query.map((p) => p.name)).toEqual(
      expect.arrayContaining(['asset_id', 'limit']),
    )
  })

  it('normalizes both path dialects to one shape', () => {
    expect(normalizePath('/v1/hubs/{hub_id}/items')).toBe('/v1/hubs/{}/items')
    expect(normalizePath('/v1/hubs/${encodeURIComponent(hubId)}/items')).toBe(
      '/v1/hubs/{}/items',
    )
    // Arity is meaningful even though parameter names are not.
    expect(normalizePath('/v1/hubs/{a}/items/{b}/orderbook')).not.toBe(
      normalizePath('/v1/hubs/{a}/items'),
    )
  })
})

describe('stale-contract detection', () => {
  const base = {
    paths: { '/v1/x': { get: { summary: 'X', parameters: [] } } },
    components: {
      schemas: {
        X: {
          type: 'object',
          properties: { a: { type: 'string', description: 'A.' } },
        },
      },
    },
  }

  it('ignores prose-only edits', () => {
    const reworded = structuredClone(base)
    reworded.paths['/v1/x'].get.summary = 'Get an X'
    reworded.components.schemas.X.properties.a.description = 'The A.'
    expect(contractsDiffer(base, reworded)).toBe(false)
  })

  it('flags a field going nullable, a new path and a new parameter', () => {
    const nullable = structuredClone(base) as any
    nullable.components.schemas.X.properties.a.nullable = true
    expect(contractsDiffer(base, nullable)).toBe(true)

    const newPath = structuredClone(base) as any
    newPath.paths['/v1/y'] = { get: {} }
    expect(contractsDiffer(base, newPath)).toBe(true)

    const newParam = structuredClone(base) as any
    newParam.paths['/v1/x'].get.parameters = [{ name: 'q', in: 'query' }]
    expect(contractsDiffer(base, newParam)).toBe(true)
  })

  it('finds the vendored copy current against itself', () => {
    expect(contractsDiffer(spec, loadSpec())).toBe(false)
  })
})

describe('SDK requests', () => {
  it('finds the request layer', () => {
    expect(calls.length).toBeGreaterThanOrEqual(10)
    expect(calls.every((c) => c.method === 'GET')).toBe(true)
  })

  it('reads every call site statically', () => {
    // A call whose path or query is assembled dynamically cannot be checked
    // against the contract at all, so it is a gap in coverage, not a pass.
    expect(diff.unverifiable.map((c) => `${c.file}:${c.line}`)).toEqual([])
  })
})

describe('lock-step with the gateway', () => {
  it('calls only endpoints the gateway publishes', () => {
    expect(
      diff.unknownEndpoints.map(
        (u) => `${u.method} ${u.path} (${u.file}:${u.line})`,
      ),
    ).toEqual([])
  })

  it('sends only query parameters the endpoint declares', () => {
    expect(
      diff.unknownParams.map(
        (u) =>
          `${u.param} → ${u.method} ${u.path} (declares: ${u.declared.join(', ')})`,
      ),
    ).toEqual([])
  })

  it('sends every required query parameter', () => {
    expect(
      diff.missingRequired.map((m) => `${m.param} → ${m.method} ${m.path}`),
    ).toEqual([])
  })

  it('accounts for every call site exactly once', () => {
    expect(diff.matched.length + diff.unverifiable.length).toBe(calls.length)
  })

  it('keeps Voidwire-only reads to routes this gateway really does not publish', () => {
    // A route listed as Voidwire-only that the Trinary Exchange gateway
    // starts serving should come off the list, not stay unreachable here.
    expect(voidwireOnly.length).toBeGreaterThan(0)
    const published = new Set(surface.map((op) => op.normalized))
    expect(
      voidwireOnly
        .filter((c) => published.has(c.normalized))
        .map((c) => c.path),
    ).toEqual([])
  })
})

/**
 * Coverage the other way round: every operation the gateway publishes has an
 * SDK method, unless it is deprecated or explicitly owned elsewhere. A new
 * route therefore shows up here as a failing test rather than as a count in
 * an informational log line nobody reads.
 */
describe('the SDK wraps the published surface', () => {
  /**
   * Published operations intentionally not wrapped here, and why. Entries
   * may go stale once wrapped — the assertion is a subset, so that is fine.
   */
  const NOT_WRAPPED_HERE = new Set([
    // Coin (currency-pair) markets — wrapped by the coin-pool module.
    'GET /v1/coins',
  ])

  it('wraps every live, non-deprecated operation', () => {
    const missing = diff.unusedEndpoints
      .filter((op) => !op.deprecated)
      .map((op) => `${op.method} ${op.path}`)
      .filter((key) => !NOT_WRAPPED_HERE.has(key))
    expect(missing).toEqual([])
  })

  it('reads deprecation from either the OpenAPI flag or the gateway extension', () => {
    const ops = readGatewaySurface({
      paths: {
        '/v1/old': { get: { deprecated: true } },
        '/v1/legacy': {
          get: { 'x-deprecation-date': '2026-08-20T00:00:00Z' },
        },
        '/v1/current': { get: {} },
      },
    })
    const byPath = Object.fromEntries(ops.map((o) => [o.path, o.deprecated]))
    expect(byPath).toEqual({
      '/v1/old': true,
      '/v1/legacy': true,
      '/v1/current': false,
    })
  })
})

/**
 * A gate that cannot fail is not a gate. These drive `diffGateway` with
 * doctored inputs to prove each failure mode is actually detected.
 */
describe('the gateway gate detects drift', () => {
  const fakeSurface: GatewayOperation[] = [
    {
      path: '/v1/discovery',
      normalized: '/v1/discovery',
      method: 'GET',
      operationId: 'discovery',
      query: [
        { name: 'asset_id', required: false },
        { name: 'storage_unit_ids', required: false },
        { name: 'limit', required: false },
      ],
      pathParams: [],
    },
    {
      path: '/v1/hubs/{hub_id}/items',
      normalized: '/v1/hubs/{}/items',
      method: 'GET',
      operationId: 'hubItems',
      query: [{ name: 'cursor', required: true }],
      pathParams: ['hub_id'],
    },
  ]

  const call = (over: Partial<SdkCall>): SdkCall => ({
    path: '/v1/discovery',
    normalized: '/v1/discovery',
    method: 'GET',
    query: [],
    dynamic: false,
    file: 'src/queries.ts',
    line: 1,
    ...over,
  })

  it('flags an endpoint the gateway does not publish', () => {
    const result = diffGateway(fakeSurface, [
      call({ path: '/v1/discover', normalized: '/v1/discover' }),
    ])
    expect(result.unknownEndpoints.map((u) => u.path)).toEqual(['/v1/discover'])
  })

  it('suggests near misses for a renamed endpoint', () => {
    const result = diffGateway(fakeSurface, [
      call({
        path: '/v1/hubs/${}/inventory',
        normalized: '/v1/hubs/{}/inventory',
      }),
    ])
    expect(result.unknownEndpoints[0]?.candidates).toContain(
      'GET /v1/hubs/{hub_id}/items',
    )
  })

  it('flags a path whose arity changed', () => {
    const result = diffGateway(fakeSurface, [
      call({
        path: '/v1/hubs/${}/items/${}',
        normalized: '/v1/hubs/{}/items/{}',
      }),
    ])
    expect(result.unknownEndpoints).toHaveLength(1)
  })

  it('flags the silent failure: a query parameter the endpoint ignores', () => {
    const result = diffGateway(fakeSurface, [call({ query: ['hub_id'] })])
    expect(result.unknownParams).toHaveLength(1)
    expect(result.unknownParams[0]).toMatchObject({ param: 'hub_id' })
    expect(result.unknownParams[0]?.declared).toContain('storage_unit_ids')
  })

  it('flags a renamed parameter even though the endpoint still resolves', () => {
    // The shape of a real regression: right URL, wrong filter key, HTTP 200.
    const result = diffGateway(fakeSurface, [
      call({ query: ['storage_unit_id'] }), // singular
    ])
    expect(result.unknownParams.map((u) => u.param)).toEqual([
      'storage_unit_id',
    ])
  })

  it('accepts parameters the endpoint declares', () => {
    const result = diffGateway(fakeSurface, [
      call({ query: ['asset_id', 'limit', 'storage_unit_ids'] }),
    ])
    expect(result.unknownParams).toEqual([])
    expect(result.matched).toHaveLength(1)
  })

  it('flags a required parameter the SDK never sends', () => {
    const result = diffGateway(fakeSurface, [
      call({
        path: '/v1/hubs/${}/items',
        normalized: '/v1/hubs/{}/items',
        query: [],
      }),
    ])
    expect(result.missingRequired.map((m) => m.param)).toEqual(['cursor'])
  })

  it('honours an explicit allowance for a parameter outside the document', () => {
    const result = diffGateway(fakeSurface, [call({ query: ['trace_id'] })], {
      allowedExtraParams: ['trace_id'],
    })
    expect(result.unknownParams).toEqual([])
  })

  it('reports a dynamic call site rather than passing it', () => {
    const result = diffGateway(fakeSurface, [call({ dynamic: true })])
    expect(result.unverifiable).toHaveLength(1)
    expect(result.matched).toEqual([])
  })

  it('lists published operations the SDK does not wrap, without failing', () => {
    const result = diffGateway(fakeSurface, [call({ query: [] })])
    expect(result.unusedEndpoints.map((o) => o.path)).toEqual([
      '/v1/hubs/{hub_id}/items',
    ])
  })
})
