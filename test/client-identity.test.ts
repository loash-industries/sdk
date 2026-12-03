import { jest } from '@jest/globals'
import {
  clientIdentityHeaders,
  getClientName,
  setClientName,
} from '../src/clientIdentity'
import { TriexClientError, TriexError } from '../src/errors'
import { indexerGet } from '../src/http'

const realFetch = global.fetch

afterEach(() => {
  setClientName(undefined)
  global.fetch = realFetch
  delete (globalThis as any).window
  delete (globalThis as any).document
})

describe('client identity', () => {
  it('names the SDK by default', () => {
    expect(clientIdentityHeaders()).toEqual({
      'x-triex-client': '@trinaryex/sdk',
    })
  })

  it('puts a configured name first', () => {
    setClientName('  my-hauler/1.2 ')
    expect(getClientName()).toBe('my-hauler/1.2')
    expect(clientIdentityHeaders()).toEqual({
      'x-triex-client': 'my-hauler/1.2 @trinaryex/sdk',
    })
  })

  it.each(['', '   ', 'x'.repeat(101), 'tab\there', 'émoji'])(
    'refuses %j',
    (name) => {
      let err: unknown
      try {
        setClientName(name)
      } catch (e) {
        err = e
      }
      expect(err).toBeInstanceOf(TriexClientError)
      expect((err as TriexClientError).code).toBe(TriexError.ValidationFailed)
      expect(getClientName()).toBeUndefined()
    },
  )

  it('sends nothing from a browser, so reads need no CORS preflight', () => {
    ;(globalThis as any).window = {}
    ;(globalThis as any).document = {}
    setClientName('app')
    expect(clientIdentityHeaders()).toEqual({})
  })

  it('goes on every indexer read, beside the API key', async () => {
    const fetch = jest.fn(async (_url: URL, _init: RequestInit) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ ok: true }),
    }))
    global.fetch = fetch as any
    setClientName('bot/1')
    await indexerGet('https://api.example.test', 'k', '/v1/stats')
    const headers = fetch.mock.calls[0]![1].headers as Record<string, string>
    expect(headers['x-api-key']).toBe('k')
    expect(headers['x-triex-client']).toBe('bot/1 @trinaryex/sdk')
  })
})
