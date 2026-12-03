import { jest } from '@jest/globals'
import {
  VOIDWIRE_FIXTURE,
  diffGateway,
  loadSpec,
  normalizePath,
  readGatewaySurface,
  readSdkCalls,
} from '../scripts/gateway-surface.mjs'
import {
  DEFAULT_GATEWAY,
  DEFAULT_INDEXER_URL,
  GATEWAY_URLS,
  resolveGateway,
} from '../src'
import { TriexError } from '../src/errors'
import { gatewayPath } from '../src/gateways'
import { IndexerClient } from '../src/queries'
import { ReadOnlyClient } from '../src/ReadOnlyClient'
import { TriexClient } from '../src/TriexClient'

const PAGE = { data: [], next_cursor: null, prev_cursor: null }

function mockFetch(res: object): jest.Mock {
  const fn = jest.fn(async () => ({ ok: true, status: 200, ...res }))
  ;(global as any).fetch = fn
  return fn
}

const requested = (fn: jest.Mock) => (fn.mock.calls[0] as [URL])[0]

/** Call-site paths carry `${}` placeholders; stand in a real-looking segment. */
const concrete = (path: string) => path.replace(/\$\{\}/g, '0xabc')

describe('lock-step with the Voidwire gateway', () => {
  const surface = readGatewaySurface(loadSpec(VOIDWIRE_FIXTURE))
  const calls = readSdkCalls()
  const mapped = calls.map((c) => {
    const group = gatewayPath('voidwire', concrete(c.path)).split('/')[1]
    const path = `/${group}${c.path}`
    return { ...c, path, normalized: normalizePath(path) }
  })
  const diff = diffGateway(surface, mapped)

  it('sends every request to a path Voidwire publishes', () => {
    expect(mapped.length).toBeGreaterThanOrEqual(60)
    expect(diff.unknownEndpoints.map((u) => u.path)).toEqual([])
  })

  it('sends only parameters Voidwire declares, and every required one', () => {
    expect(diff.unknownParams.map((u) => `${u.param} → ${u.path}`)).toEqual([])
    expect(diff.missingRequired.map((m) => `${m.param} → ${m.path}`)).toEqual(
      [],
    )
  })

  it('covers every SDK call site', () => {
    expect(diff.matched.length).toBe(calls.length)
  })
})

describe('gatewayPath', () => {
  it('leaves Trinary Exchange paths alone', () => {
    expect(gatewayPath('triex', '/v1/discovery')).toBe('/v1/discovery')
  })

  it.each([
    ['/v1/hubs/0x1/items', 'hubs'],
    ['/v1/hubs/0x1/items/84210/orderbook', 'trading'],
    ['/v1/orgs/0x1', 'orgs'],
    ['/v1/orgs/0x1/agreements', 'hauling'],
    ['/v1/players/0x1/orgs', 'orgs'],
    ['/v1/players/0x1/accessible-keyspaces', 'orgs'],
    ['/v1/players/0x1/agreements', 'hauling'],
    ['/v1/players/0x1/agreements/claimable', 'hauling'],
    ['/v1/players', 'characters'],
    ['/v1/leaderboard', 'explore'],
    ['/v1/leaderboard/hubs', 'explore'],
    ['/v1/search', 'explore'],
    ['/v1/hubs/0x1/top-items', 'hubs'],
    ['/v1/pools', 'trading'],
    ['/v1/pools/0x1/fee', 'trading'],
    ['/v1/coin-pools/discovery', 'trading'],
    ['/v1/coin-pools/0x1/orders/7', 'trading'],
    ['/v1/trading-accounts/0x1/coin-pools/fills', 'trading'],
    ['/v1/world/items/97937/variants', 'world'],
  ])('puts %s in %s', (path, group) => {
    expect(gatewayPath('voidwire', path)).toBe(`/${group}${path}`)
  })

  it.each([
    '/v1/leaderboard',
    '/v1/leaderboard/hubs',
    '/v1/players',
    '/v1/hubs/0x1/top-items',
    '/v1/pools',
    '/v1/pools/0x1/fee',
    '/v1/coin-pools/discovery',
    '/v1/coin-pools/0x1/metadata',
    '/v1/trading-accounts/0x1/coin-pools/trades',
    '/v1/world/items/97937/variants',
  ])('refuses Voidwire-only %s on the Trinary Exchange gateway', (path) => {
    expect(() => gatewayPath('triex', path)).toThrow(
      expect.objectContaining({ code: TriexError.NotOnGateway }),
    )
  })

  it('keeps the routes both gateways serve on Trinary Exchange', () => {
    for (const path of [
      '/v1/search',
      '/v1/pools/0x1/metadata',
      '/v1/pools/resolve',
      '/v1/trading-accounts/0x1/fills',
      '/v1/players/0x1/orgs',
      '/v1/world/items/97937',
    ]) {
      expect(gatewayPath('triex', path)).toBe(path)
    }
  })

  it('throws for a path in no known group rather than guessing', () => {
    expect(() => gatewayPath('voidwire', '/v1/mystery')).toThrow(
      expect.objectContaining({ code: TriexError.NotOnGateway }),
    )
  })
})

describe('client configuration', () => {
  it('reads from Voidwire unless told otherwise', async () => {
    const fetchMock = mockFetch({ json: async () => PAGE })
    await new ReadOnlyClient({ apiKey: 'k' }).discover()
    expect(DEFAULT_GATEWAY).toBe('voidwire')
    expect(DEFAULT_INDEXER_URL).toBe('https://api.voidwire.xyz')
    expect(requested(fetchMock).href).toBe(
      'https://api.voidwire.xyz/explore/v1/discovery',
    )
  })

  it.each([
    [
      'ReadOnlyClient',
      () => new ReadOnlyClient({ apiKey: 'k', gateway: 'triex' }).discover(),
    ],
    [
      'TriexClient',
      () =>
        new TriexClient({
          apiKey: 'k',
          suiClient: {} as any,
          gateway: 'triex',
        }).market.discover(),
    ],
  ])(
    '%s reads from Trinary Exchange with `gateway: triex`',
    async (_n, read) => {
      const fetchMock = mockFetch({ json: async () => PAGE })
      await read()
      expect(requested(fetchMock).href).toBe(
        'https://api.trinary.exchange/v1/discovery',
      )
    },
  )

  it('TriexClient reads from Voidwire unless told otherwise', async () => {
    const fetchMock = mockFetch({ json: async () => PAGE })
    await new TriexClient({
      apiKey: 'k',
      suiClient: {} as any,
    }).market.discover()
    expect(requested(fetchMock).href).toBe(
      'https://api.voidwire.xyz/explore/v1/discovery',
    )
  })

  it('keeps the Trinary Exchange layout for an indexerUrl that names that gateway', async () => {
    const fetchMock = mockFetch({ json: async () => PAGE })
    await new ReadOnlyClient({
      apiKey: 'k',
      indexerUrl: 'https://api.trinary.exchange/',
    }).discover()
    expect(requested(fetchMock).href).toBe(
      'https://api.trinary.exchange/v1/discovery',
    )
  })

  it('lets an explicit gateway beat the indexerUrl', () => {
    expect(resolveGateway('voidwire', 'https://api.trinary.exchange')).toBe(
      'voidwire',
    )
    expect(resolveGateway(undefined, 'https://api-dev.example.test')).toBe(
      'voidwire',
    )
    expect(resolveGateway(undefined, 'not a url')).toBe('voidwire')
    expect(resolveGateway()).toBe('voidwire')
  })

  it('reads from Voidwire with `gateway: voidwire`', async () => {
    const fetchMock = mockFetch({ json: async () => PAGE })
    await new ReadOnlyClient({ apiKey: 'k', gateway: 'voidwire' }).discover()
    expect(requested(fetchMock).href).toBe(
      'https://api.voidwire.xyz/explore/v1/discovery',
    )
  })

  it('keeps the gateway path layout when only the host is overridden', async () => {
    const fetchMock = mockFetch({ json: async () => PAGE })
    await new ReadOnlyClient({
      apiKey: 'k',
      gateway: 'voidwire',
      indexerUrl: 'https://api-dev.example.test',
    }).discover()
    expect(requested(fetchMock).href).toBe(
      'https://api-dev.example.test/explore/v1/discovery',
    )
  })

  it('carries the gateway into organization and hauling reads', async () => {
    const indexer = new IndexerClient(GATEWAY_URLS.voidwire, 'k', 'voidwire')
    const notFound = { ok: false, status: 500, json: async () => ({}) }

    let fetchMock = mockFetch(notFound)
    await expect(indexer.orgs.directory()).rejects.toThrow()
    expect(requested(fetchMock).pathname).toBe('/orgs/v1/orgs/directory')

    fetchMock = mockFetch(notFound)
    await expect(indexer.hauling.agreements()).rejects.toThrow()
    expect(requested(fetchMock).pathname).toBe('/hauling/v1/agreements')
  })
})

describe('HTTP 402', () => {
  it('maps to PaymentRequired and passes on the top-up URL', async () => {
    mockFetch({
      ok: false,
      status: 402,
      statusText: 'Payment Required',
      json: async () => ({
        error: 'payment_required',
        reason: 'balance',
        balance_cu: 0,
        top_up_url: 'https://voidwire.xyz/account/billing',
      }),
    })
    const client = new ReadOnlyClient({ apiKey: 'k', gateway: 'voidwire' })
    await expect(client.discover()).rejects.toMatchObject({
      code: TriexError.PaymentRequired,
      status: 402,
      message: expect.stringContaining('https://voidwire.xyz/account/billing'),
    })
  })
})

describe('HTTP 401', () => {
  const unauthorized = {
    ok: false,
    status: 401,
    statusText: 'Unauthorized',
    json: async () => ({}),
  }

  it('names the fix when a non-Voidwire key meets the default gateway', async () => {
    mockFetch(unauthorized)
    await expect(
      new ReadOnlyClient({ apiKey: 'sk_dev_abc' }).discover(),
    ).rejects.toMatchObject({
      code: TriexError.Unauthorized,
      message: expect.stringContaining("pass gateway: 'triex'"),
    })
  })

  it('keeps the generic advice for a Voidwire key', async () => {
    mockFetch(unauthorized)
    const err = await new ReadOnlyClient({ apiKey: 'sk_vw_abc' })
      .discover()
      .catch((e) => e)
    expect(err.code).toBe(TriexError.Unauthorized)
    expect(err.message).toContain('Check your API key')
    expect(err.message).not.toContain("gateway: 'triex'")
  })
})
