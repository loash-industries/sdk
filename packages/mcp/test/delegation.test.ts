import { jest } from '@jest/globals'
import { normalizeStructTag, normalizeSuiAddress } from '@mysten/sui/utils'
import { createContext } from '../src/context.js'
import { loadConfig } from '../src/env.js'
import { ALL_TOOLS } from '../src/registry.js'

/**
 * Delegating trading to an agent, end to end through the prepare tools: the
 * owner's prepare_account_create_shared, and the trading tools in trader mode
 * (tradingAccountId + tradeCapId). Each builds real bytes against a fullnode
 * stub; the Move calls in them are the assertion.
 */
const config = loadConfig({
  TRIEX_MCP_MODE: 'prepare',
  VOIDWIRE_API_URL: 'https://api.example.test',
  TRIEX_GATEWAY: 'triex',
} as NodeJS.ProcessEnv)

const OWNER = '0x'.padEnd(66, 'a')
const AGENT = '0x'.padEnd(66, '9')
const SHARED = '0x'.padEnd(66, 'b')
const TRADE_CAP = '0x'.padEnd(66, 'c')
const POOL = '0x'.padEnd(66, '1')
const BASE = normalizeStructTag('0x' + 'aa'.repeat(32) + '::wbtc::WBTC')
const DIGEST = '11111111111111111111111111111111'

const tool = (name: string) => {
  const t = ALL_TOOLS.find((x) => x.name === name)
  if (!t) throw new Error(`no tool ${name}`)
  return t
}
const body = (res: { content: { text: string }[] }) =>
  JSON.parse(res.content[0]!.text)

/**
 * Fullnode stub: the TradeCap is owned by the agent, every other object
 * (the shared account, pools, registry, clock) is shared. `getMoveFunction`
 * answers with `arity` `&mut` object parameters.
 */
function fakeSui(arity: Record<string, number>): any {
  const impl: Record<string, (args: any) => any> = {
    listOwnedObjects: () => ({ objects: [] }),
    getObjects: ({ objectIds }: { objectIds: string[] }) => ({
      objects: objectIds.map((objectId) => ({
        objectId,
        version: '7',
        digest: DIGEST,
        owner:
          objectId === TRADE_CAP
            ? { $kind: 'AddressOwner', AddressOwner: AGENT }
            : { $kind: 'Shared', Shared: { initialSharedVersion: '1' } },
      })),
    }),
    getMoveFunction: ({ name }: { name: string }) => {
      const n = arity[name]
      if (n === undefined)
        throw new Error(`getMoveFunction(${name}) not stubbed`)
      return {
        function: {
          parameters: Array.from({ length: n }, () => ({
            reference: 'mutable',
            body: {
              $kind: 'datatype',
              datatype: { typeName: '0x2::object::UID', typeParameters: [] },
            },
          })),
        },
      }
    },
  }
  return {
    core: new Proxy(
      {},
      {
        get: (_t, name: string) =>
          name === 'resolveTransactionPlugin'
            ? () => undefined
            : async (args: any) => {
                const fn = impl[name]
                if (!fn) throw new Error(`core.${name} not stubbed`)
                return fn(args)
              },
      },
    ),
  }
}

afterEach(() => jest.restoreAllMocks())

describe('prepare_account_create_shared', () => {
  it('creates, hands the agent a TradeCap, registers and shares — one transaction', async () => {
    const ctx = createContext(
      'tenant-key',
      config,
      fakeSui({ new: 1, mint_trade_cap: 2, register_trading_account: 2 }),
    )
    const triex = normalizeSuiAddress(ctx.writeClient(OWNER).ids.triex)

    const res = await tool('prepare_account_create_shared').handler(ctx, {
      sender: OWNER,
      trader: AGENT,
    })
    expect(res.isError).toBeFalsy()
    const prepared = body(res)

    expect(prepared.intent.targets).toEqual([
      `${triex}::trading_account::new`,
      `${triex}::trading_account::mint_trade_cap`,
      `${triex}::trading_account::register_trading_account`,
      `${normalizeSuiAddress('0x2')}::transfer::public_share_object`,
    ])
    expect(prepared.intent.targets.join(' ')).not.toMatch(/withdraw/)
    expect(prepared.intent.params).toEqual({
      trader: AGENT,
      depositCap: false,
      initialDeposit: '0',
    })
    expect(prepared.intent.worstCaseSpend).toBeUndefined()
    expect(prepared.sender).toBe(OWNER)
  })
})

describe('trading prepare tools in trader mode', () => {
  it('prepare_coin_cancel_order proves with the TradeCap on the shared account', async () => {
    const ctx = createContext(
      'tenant-key',
      config,
      fakeSui({ generate_proof_as_trader: 3, cancel_order: 5 }),
    )
    const client = ctx.writeClient(AGENT)
    const triex = normalizeSuiAddress(client.ids.triex)
    const cred = normalizeStructTag(client.ids.credCoinType)

    const res = await tool('prepare_coin_cancel_order').handler(ctx, {
      sender: AGENT,
      tradingAccountId: SHARED,
      tradeCapId: TRADE_CAP,
      poolId: POOL,
      baseCoinType: BASE,
      quoteCoinType: cred,
      orderId: '42',
    })
    expect(res.isError).toBeFalsy()
    const prepared = body(res)

    expect(prepared.intent.targets).toEqual([
      `${triex}::trading_account::generate_proof_as_trader`,
      `${triex}::pool::cancel_order`,
    ])
    expect(prepared.intent.params).toMatchObject({
      tradingAccountId: SHARED,
      tradeCapId: TRADE_CAP,
      orderId: '42',
    })
    expect(prepared.pinnedObjects).toEqual(
      expect.arrayContaining([
        { objectId: SHARED, version: '1', kind: 'shared' },
        { objectId: TRADE_CAP, version: '7', kind: 'owned' },
      ]),
    )
    expect(prepared.sender).toBe(AGENT)
  })

  it('prepare_claim_settled claims into the shared account with a trader proof', async () => {
    const ctx = createContext(
      'tenant-key',
      config,
      fakeSui({
        generate_proof_as_trader: 3,
        withdraw_settled_amounts: 3,
        fold_pending_turnover: 2,
      }),
    )
    const triex = normalizeSuiAddress(ctx.writeClient(AGENT).ids.triex)
    const res = await tool('prepare_claim_settled').handler(ctx, {
      sender: AGENT,
      tradingAccountId: SHARED,
      tradeCapId: TRADE_CAP,
      poolIds: [POOL],
    })
    expect(res.isError).toBeFalsy()
    expect(body(res).intent.targets).toEqual([
      `${triex}::trading_account::generate_proof_as_trader`,
      `${triex}::multicoin_pool::withdraw_settled_amounts`,
      `${triex}::multicoin_pool::fold_pending_turnover`,
    ])
  })

  it('refuses a trader sweep to the wallet before building', async () => {
    const ctx = createContext('tenant-key', config, fakeSui({}))
    await expect(
      tool('prepare_coin_claim_settled').handler(ctx, {
        sender: AGENT,
        tradingAccountId: SHARED,
        tradeCapId: TRADE_CAP,
        pools: [{ poolId: POOL }],
        withdrawCoinTypes: [BASE],
      }),
    ).rejects.toMatchObject({ code: 'TRIEX_TRADER_NOT_PERMITTED' })
  })

  it('needs tradingAccountId with a tradeCapId', async () => {
    const ctx = createContext('tenant-key', config, fakeSui({}))
    await expect(
      tool('prepare_claim_settled').handler(ctx, {
        sender: AGENT,
        tradeCapId: TRADE_CAP,
        poolIds: [POOL],
      }),
    ).rejects.toMatchObject({ code: 'TRIEX_VALIDATION_FAILED' })
  })
})
