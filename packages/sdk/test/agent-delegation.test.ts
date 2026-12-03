/**
 * Delegating trading to an agent: the owner's `account.createShared()` PTB,
 * and trader mode (`config.trader`) — a client whose address holds a TradeCap
 * on someone else's shared account. Built against a fake fullnode and a
 * capturing executor; nothing executes.
 */
import { jest } from '@jest/globals'
import { bcs } from '@mysten/sui/bcs'
import type { Transaction } from '@mysten/sui/transactions'
import { fromBase64 } from '@mysten/sui/utils'

import { TriexClient } from '../src/TriexClient'
import { STILLNESS_PACKAGE_IDS, TriexError } from '@trinaryex/core'
import { FeeScheduleBcs, MultiCoinBalanceBcs } from '@trinaryex/markets'
import type { TraderConfig } from '@trinaryex/core'

const IDS = STILLNESS_PACKAGE_IDS
const HEX = '0x7f3a9b2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8'
const OWNER = '0x' + 'ab'.repeat(32)
const AGENT = '0x' + 'a9'.repeat(32)
const OWNED_BM = '0x' + 'b1'.repeat(32)
const SHARED_BM = '0x' + 'b2'.repeat(32)
const TRADE_CAP = '0x' + 'ca'.repeat(32)
const DEPOSIT_CAP = '0x' + 'cd'.repeat(32)
const POOL = '0x' + '10'.repeat(32)
const BAG = '0x' + 'ba'.repeat(32)

// ─── fakes ───────────────────────────────────────────────────────────────────

type CoreImpl = Partial<
  Record<
    | 'listCoins'
    | 'listOwnedObjects'
    | 'getObject'
    | 'getDynamicField'
    | 'getDynamicObjectField'
    | 'simulateTransaction',
    (args: any) => any
  >
>

function fakeSuiClient(impl: CoreImpl): any {
  const wrap = (name: keyof CoreImpl) => async (args: any) => {
    const fn = impl[name]
    if (!fn) throw new Error(`fake core.${name} not stubbed for this test`)
    return fn(args)
  }
  return {
    core: {
      listCoins: wrap('listCoins'),
      listOwnedObjects: wrap('listOwnedObjects'),
      getObject: wrap('getObject'),
      getDynamicField: wrap('getDynamicField'),
      getDynamicObjectField: wrap('getDynamicObjectField'),
      simulateTransaction: wrap('simulateTransaction'),
    },
  }
}

const u64 = (n: bigint) => bcs.u64().serialize(n).toBytes()

const scheduleBytes = (tiers: Array<[bigint, bigint, bigint]>) =>
  FeeScheduleBcs.serialize({
    tiers: tiers.map(([min_turnover, taker_fee, maker_fee]) => ({
      min_turnover,
      taker_fee,
      maker_fee,
    })),
  }).toBytes()

/** `getPoolTradingFees` view results: 2.20% taker / 1.80% maker. */
function feeSimulation() {
  const ladder: Array<[bigint, bigint, bigint]> = [
    [0n, 22_000_000n, 18_000_000n],
  ]
  return {
    $kind: 'Transaction',
    Transaction: { digest: 'sim', epoch: '901' },
    commandResults: [
      { returnValues: [{ bcs: bcs.u16().serialize(7).toBytes() }] },
      { returnValues: [{ bcs: scheduleBytes(ladder) }] },
      {
        returnValues: [{ bcs: scheduleBytes(ladder) }, { bcs: u64(900n) }],
      },
      { returnValues: [{ bcs: u64(901n) }] }, // tx_context::epoch
      { returnValues: [{ bcs: u64(2_000n) }] },
    ],
  }
}

/** The shared account: `held` CRED in its balances bag, owned by OWNER. */
function sharedAccount(held: bigint): CoreImpl {
  return {
    getObject: () => ({
      object: { json: { owner: OWNER, balances: { id: BAG } } },
    }),
    getDynamicField: () => ({ dynamicField: { value: { bcs: u64(held) } } }),
  }
}

function itemBalance(amount: bigint) {
  return {
    object: {
      content: MultiCoinBalanceBcs.serialize({
        id: '0x' + 'ee'.repeat(32),
        collection: HEX,
        asset_id: 70810n,
        amount,
      }).toBytes(),
    },
  }
}

function coinPage(balances: bigint[]) {
  return {
    objects: balances.map((b, i) => ({
      objectId: '0x' + String(i + 1).padStart(64, '0'),
      balance: b.toString(),
    })),
    hasNextPage: false,
    cursor: null,
  }
}

function routeFetch(routes: Array<[string, unknown]>): void {
  ;(global as any).fetch = jest.fn(async (url: unknown) => {
    const hit = routes.find(([p]) => String(url).includes(p))
    return hit
      ? { ok: true, status: 200, statusText: 'OK', json: async () => hit[1] }
      : {
          ok: false,
          status: 404,
          statusText: 'Not Found',
          json: async () => ({}),
        }
  })
}

const VAULT_ROUTE: [string, unknown] = [
  '/vault',
  { hub_id: HEX, collection_id: HEX, vault_config_id: HEX },
]
const RESOLVE_ROUTE: [string, unknown] = [
  '/v1/pools/resolve',
  { pool_id: POOL },
]

function captureExecutor(createdObjects: Array<[string, string]> = []) {
  const captured: { tx?: Transaction } = {}
  const executor = jest.fn(async (tx: Transaction) => {
    captured.tx = tx
    return {
      digest: '0xd1gest',
      objectChanges: createdObjects.map(([objectId, objectType]) => ({
        type: 'created',
        objectId,
        objectType,
      })),
    }
  })
  return { executor, captured }
}

function commandNames(tx: Transaction): string[] {
  return tx
    .getData()
    .commands.map((c: any) =>
      c.$kind === 'MoveCall'
        ? `${c.MoveCall.module}::${c.MoveCall.function}`
        : c.$kind,
    )
}

/** Object ids / pure sizes / `result` for each argument of the first call. */
function moveCallArgs(tx: Transaction, target: string): string[] {
  const data = tx.getData()
  const call = data.commands.find(
    (c: any) =>
      c.$kind === 'MoveCall' &&
      `${c.MoveCall.module}::${c.MoveCall.function}` === target,
  ) as any
  if (!call) throw new Error(`no MoveCall ${target}`)
  return call.MoveCall.arguments.map((arg: any) => {
    if (arg.$kind !== 'Input') return 'result'
    const input = (data.inputs as any[])[arg.Input]
    if (input?.Pure) return `pure:${fromBase64(input.Pure.bytes).length}`
    return input?.UnresolvedObject?.objectId ?? 'unknown'
  })
}

/** The address a TransferObjects command sends to (decoded pure input). */
function transferRecipients(tx: Transaction): string[] {
  const data = tx.getData()
  return (data.commands as any[])
    .filter((c) => c.$kind === 'TransferObjects')
    .map((c) => {
      const input = (data.inputs as any[])[c.TransferObjects.address.Input]
      return bcs.Address.parse(fromBase64(input.Pure.bytes))
    })
}

const TRADER: TraderConfig = {
  tradingAccountId: SHARED_BM,
  tradeCapId: TRADE_CAP,
}

function ownerClient(sui: any, executor: any, tradingAccountId?: string) {
  return new TriexClient({
    suiClient: sui,
    apiKey: 'k',
    indexerUrl: 'https://api.example.test',
    gateway: 'triex' as const,
    address: OWNER,
    executor,
    ...(tradingAccountId ? { tradingAccountId } : {}),
  })
}

function agentClient(sui: any, executor: any, trader: TraderConfig = TRADER) {
  return new TriexClient({
    suiClient: sui,
    apiKey: 'k',
    indexerUrl: 'https://api.example.test',
    gateway: 'triex' as const,
    address: AGENT,
    executor,
    trader,
  })
}

/** Every trading_account::withdraw* (and none may appear in trader mode). */
const isWithdraw = (name: string) =>
  name.startsWith('trading_account::withdraw')

afterEach(() => jest.restoreAllMocks())

// ─── owner: createShared ─────────────────────────────────────────────────────

describe('account.createShared', () => {
  const created: Array<[string, string]> = [
    [SHARED_BM, `${IDS.triexOriginal}::trading_account::TradingAccount`],
    [TRADE_CAP, `${IDS.triexOriginal}::trading_account::TradeCap`],
    [DEPOSIT_CAP, `${IDS.triexOriginal}::trading_account::DepositCap`],
  ]

  it('creates, mints a TradeCap to the trader, registers and shares in one PTB', async () => {
    const { executor, captured } = captureExecutor(created.slice(0, 2))
    const res = await ownerClient(
      fakeSuiClient({}),
      executor,
    ).account.createShared({ trader: AGENT })
    const tx = captured.tx!
    expect(commandNames(tx)).toEqual([
      'trading_account::new',
      'trading_account::mint_trade_cap',
      'TransferObjects',
      'trading_account::register_trading_account',
      'transfer::public_share_object',
    ])
    expect(transferRecipients(tx)).toEqual([AGENT])
    expect(
      moveCallArgs(tx, 'trading_account::register_trading_account'),
    ).toEqual(['result', IDS.triexRegistry])
    const share = (tx.getData().commands as any[]).find(
      (c) => c.MoveCall?.function === 'public_share_object',
    ).MoveCall
    expect(share.typeArguments).toEqual([
      `${IDS.triexOriginal}::trading_account::TradingAccount`,
    ])
    expect(res).toMatchObject({
      tradingAccountId: SHARED_BM,
      tradeCapId: TRADE_CAP,
      depositCapId: null,
    })
  })

  it('optionally mints a DepositCap to the trader and funds the account from the owner wallet', async () => {
    const sui = fakeSuiClient({ listCoins: () => coinPage([5_000n]) })
    const { executor, captured } = captureExecutor(created)
    const res = await ownerClient(sui, executor).account.createShared({
      trader: AGENT,
      depositCap: true,
      initialDeposit: 1_000n,
    })
    const tx = captured.tx!
    expect(commandNames(tx)).toEqual([
      'trading_account::new',
      'trading_account::mint_trade_cap',
      'TransferObjects',
      'trading_account::mint_deposit_cap',
      'TransferObjects',
      'SplitCoins',
      'trading_account::deposit',
      'trading_account::register_trading_account',
      'transfer::public_share_object',
    ])
    expect(transferRecipients(tx)).toEqual([AGENT, AGENT])
    expect(commandNames(tx).some(isWithdraw)).toBe(false)
    expect(res.depositCapId).toBe(DEPOSIT_CAP)
  })

  it('never transfers the account itself (it is shared, not owned)', async () => {
    const { executor, captured } = captureExecutor()
    await ownerClient(fakeSuiClient({}), executor).account.createShared({
      trader: AGENT,
    })
    expect(transferRecipients(captured.tx!)).not.toContain(OWNER)
  })

  it('rejects a non-positive initial deposit before building', async () => {
    const { executor } = captureExecutor()
    await expect(
      ownerClient(fakeSuiClient({}), executor).account.createShared({
        trader: AGENT,
        initialDeposit: 0n,
      }),
    ).rejects.toMatchObject({ code: TriexError.ValidationFailed })
    expect(executor).not.toHaveBeenCalled()
  })
})

// ─── account resolution ──────────────────────────────────────────────────────

describe('trading account resolution', () => {
  it('without a pin, the owner keeps resolving its WALLET-OWNED account', async () => {
    const listOwnedObjects = jest.fn(() => ({
      objects: [{ objectId: OWNED_BM }],
    }))
    const { executor, captured } = captureExecutor()
    await ownerClient(
      fakeSuiClient({ listOwnedObjects }),
      executor,
    ).account.withdrawCurrency()
    expect(listOwnedObjects).toHaveBeenCalled()
    expect(moveCallArgs(captured.tx!, 'trading_account::withdraw_all')).toEqual(
      [OWNED_BM, IDS.triexFeePolicy],
    )
  })

  it('config.tradingAccountId points the owner at its shared account', async () => {
    const { executor, captured } = captureExecutor()
    await ownerClient(fakeSuiClient({}), executor, SHARED_BM).account.revokeCap(
      {
        capId: TRADE_CAP,
      },
    )
    expect(
      moveCallArgs(captured.tx!, 'trading_account::revoke_trade_cap'),
    ).toEqual([SHARED_BM, 'pure:32'])
  })

  it('trader mode reports the shared account with its on-chain owner', async () => {
    const sui = fakeSuiClient(sharedAccount(0n))
    expect(await agentClient(sui, undefined).account.get()).toEqual({
      tradingAccountId: SHARED_BM,
      owner: OWNER,
    })
  })

  it('rejects an incomplete or contradictory trader config', () => {
    expect(
      () =>
        new TriexClient({
          suiClient: fakeSuiClient({}),
          apiKey: 'k',
          trader: { tradingAccountId: SHARED_BM, tradeCapId: '' },
        }),
    ).toThrow(expect.objectContaining({ code: TriexError.ValidationFailed }))
    expect(
      () =>
        new TriexClient({
          suiClient: fakeSuiClient({}),
          apiKey: 'k',
          tradingAccountId: OWNED_BM,
          trader: TRADER,
        }),
    ).toThrow(expect.objectContaining({ code: TriexError.ValidationFailed }))
  })
})

// ─── trader mode: item orders ────────────────────────────────────────────────

describe('trader mode — item orders', () => {
  it('a covered bid deposits nothing and proves with the TradeCap', async () => {
    routeFetch([VAULT_ROUTE, RESOLVE_ROUTE])
    const sui = fakeSuiClient({
      ...sharedAccount(10_000n),
      simulateTransaction: () => feeSimulation(),
    })
    const { executor, captured } = captureExecutor()
    await agentClient(sui, executor).orders.limit({
      storageUnitId: HEX,
      assetId: '70810',
      side: 'buy',
      price: 100n,
      quantity: 3n,
    })
    const tx = captured.tx!
    expect(commandNames(tx)).toEqual([
      'trading_account::generate_proof_as_trader',
      'multicoin_pool::place_limit_order',
    ])
    expect(
      moveCallArgs(tx, 'trading_account::generate_proof_as_trader'),
    ).toEqual([SHARED_BM, IDS.triexFeePolicy, TRADE_CAP])
    expect(moveCallArgs(tx, 'multicoin_pool::place_limit_order')[2]).toBe(
      SHARED_BM,
    )
  })

  it('an uncovered bid without a DepositCap fails typed, before executing', async () => {
    routeFetch([VAULT_ROUTE, RESOLVE_ROUTE])
    const sui = fakeSuiClient({
      ...sharedAccount(10n),
      simulateTransaction: () => feeSimulation(),
    })
    const { executor } = captureExecutor()
    const err = await agentClient(sui, executor)
      .orders.limit({
        storageUnitId: HEX,
        assetId: '70810',
        side: 'buy',
        price: 100n,
        quantity: 3n,
      })
      .catch((e) => e)
    expect(err).toMatchObject({ code: TriexError.InsufficientBalance })
    expect(err.message).toMatch(/TradeCap cannot deposit/)
    expect(executor).not.toHaveBeenCalled()
  })

  it('with a DepositCap, an uncovered bid tops up from the agent wallet via deposit_with_cap', async () => {
    routeFetch([VAULT_ROUTE, RESOLVE_ROUTE])
    const listCoins = jest.fn((_args: any) => coinPage([1_000n]))
    const sui = fakeSuiClient({
      ...sharedAccount(10n),
      listCoins,
      simulateTransaction: () => feeSimulation(),
    })
    const { executor, captured } = captureExecutor()
    await agentClient(sui, executor, {
      ...TRADER,
      depositCapId: DEPOSIT_CAP,
    }).orders.market({
      storageUnitId: HEX,
      assetId: '70810',
      side: 'buy',
      quantity: 3n,
      quoteBudget: 400n,
    })
    const tx = captured.tx!
    expect(commandNames(tx)).toEqual([
      'SplitCoins',
      'trading_account::deposit_with_cap',
      'trading_account::generate_proof_as_trader',
      'multicoin_pool::place_market_order',
    ])
    expect(
      moveCallArgs(tx, 'trading_account::deposit_with_cap').slice(0, 3),
    ).toEqual([SHARED_BM, IDS.triexFeePolicy, DEPOSIT_CAP])
    // Coins come from the AGENT's wallet, never the owner's.
    expect(listCoins.mock.calls[0][0]).toMatchObject({ owner: AGENT })
  })

  it('a sell must already be in the account (a trader cannot deposit items)', async () => {
    routeFetch([VAULT_ROUTE, RESOLVE_ROUTE])
    const short = fakeSuiClient({
      getDynamicObjectField: () => itemBalance(2n),
    })
    const { executor } = captureExecutor()
    await expect(
      agentClient(short, executor).orders.limit({
        storageUnitId: HEX,
        assetId: '70810',
        side: 'sell',
        price: 100n,
        quantity: 5n,
      }),
    ).rejects.toMatchObject({ code: TriexError.InsufficientBalance })
    expect(executor).not.toHaveBeenCalled()

    const enough = fakeSuiClient({
      getDynamicObjectField: () => itemBalance(5n),
    })
    const ok = captureExecutor()
    await agentClient(enough, ok.executor).orders.limit({
      storageUnitId: HEX,
      assetId: '70810',
      side: 'sell',
      price: 100n,
      quantity: 5n,
    })
    expect(commandNames(ok.captured.tx!)).toEqual([
      'trading_account::generate_proof_as_trader',
      'multicoin_pool::place_limit_order',
    ])
  })

  it('cancel, cancelMany, cancelAll and modify all use generate_proof_as_trader', async () => {
    routeFetch([VAULT_ROUTE, RESOLVE_ROUTE])
    const sel = { storageUnitId: HEX, assetId: '70810' }
    const runs: Array<(c: TriexClient) => Promise<unknown>> = [
      (c) => c.orders.cancel({ ...sel, orderId: 7n }),
      (c) => c.orders.cancelMany({ ...sel, orderIds: [7n, 8n] }),
      (c) => c.orders.cancelAll(sel),
      (c) => c.orders.modify({ ...sel, orderId: 7n, newQuantity: 1n }),
    ]
    for (const run of runs) {
      const { executor, captured } = captureExecutor()
      await run(agentClient(fakeSuiClient({}), executor))
      const names = commandNames(captured.tx!)
      expect(names[0]).toBe('trading_account::generate_proof_as_trader')
      expect(names).not.toContain('trading_account::generate_proof_as_owner')
      expect(names.some(isWithdraw)).toBe(false)
    }
  })

  it('claimSettled settles into the shared account with a trader proof', async () => {
    const { executor, captured } = captureExecutor()
    await agentClient(fakeSuiClient({}), executor).account.claimSettled({
      poolIds: [POOL],
    })
    const tx = captured.tx!
    expect(commandNames(tx)).toEqual([
      'trading_account::generate_proof_as_trader',
      'multicoin_pool::withdraw_settled_amounts',
      'multicoin_pool::fold_pending_turnover',
    ])
    expect(commandNames(tx).some(isWithdraw)).toBe(false)
    expect(
      moveCallArgs(tx, 'multicoin_pool::withdraw_settled_amounts'),
    ).toEqual([POOL, SHARED_BM, 'result'])
  })
})

// ─── trader mode: refusals ───────────────────────────────────────────────────

describe('trader mode — owner-only operations are refused before building', () => {
  const refusals: Array<[string, (c: TriexClient) => Promise<unknown>]> = [
    ['account.withdrawCurrency', (c) => c.account.withdrawCurrency()],
    [
      'account.withdrawCurrency (amount)',
      (c) => c.account.withdrawCurrency({ amount: 1n }),
    ],
    [
      'account.withdrawItems',
      (c) =>
        c.account.withdrawItems({
          storageUnitId: HEX,
          items: [{ assetId: '70810' }],
        }),
    ],
    [
      'account.depositItems',
      (c) =>
        c.account.depositItems({
          storageUnitId: HEX,
          items: [{ assetId: '70810', amount: 1n }],
        }),
    ],
    [
      'account.depositCurrency (no DepositCap)',
      (c) => c.account.depositCurrency({ amount: 1n }),
    ],
    ['account.mintCap', (c) => c.account.mintCap({ kind: 'withdraw' })],
    ['account.revokeCap', (c) => c.account.revokeCap({ capId: TRADE_CAP })],
    ['account.register', (c) => c.account.register()],
    ['account.createShared', (c) => c.account.createShared({ trader: AGENT })],
    ['coins.withdraw', (c) => c.coins.withdraw({ coinType: IDS.credCoinType })],
    [
      'coins.deposit (no DepositCap)',
      (c) => c.coins.deposit({ coinType: IDS.credCoinType, amount: 1n }),
    ],
    [
      'coins.claimSettled with a wallet sweep',
      (c) =>
        c.coins.claimSettled({
          pools: [{ poolId: POOL }],
          withdrawCoinTypes: [IDS.credCoinType],
        }),
    ],
  ]

  it.each(refusals)('%s → TraderNotPermitted', async (_name, run) => {
    const sui = fakeSuiClient({}) // any fullnode read would throw
    const { executor } = captureExecutor()
    await expect(run(agentClient(sui, executor))).rejects.toMatchObject({
      code: TriexError.TraderNotPermitted,
    })
    expect(executor).not.toHaveBeenCalled()
  })

  it('with a DepositCap, depositCurrency uses deposit_with_cap from the agent wallet', async () => {
    const sui = fakeSuiClient({ listCoins: () => coinPage([50n]) })
    const { executor, captured } = captureExecutor()
    await agentClient(sui, executor, {
      ...TRADER,
      depositCapId: DEPOSIT_CAP,
    }).account.depositCurrency({ amount: 50n })
    expect(commandNames(captured.tx!)).toEqual([
      'SplitCoins',
      'trading_account::deposit_with_cap',
    ])
  })
})
