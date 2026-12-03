/**
 * Builder-level tests for the low-level PTB builders that have no facade
 * method (swaps, cap-gated deposits/withdrawals, alternative constructors,
 * permissionless maintenance): each pins the Move target, type arguments and
 * argument order against the trinary-exchange `cycle-8` signatures.
 */
import { fromBase64 } from '@mysten/sui/utils'
import { Transaction } from '@mysten/sui/transactions'

import { STILLNESS_PACKAGE_IDS } from '@trinaryex/core'
import * as t from '../src/transactions'
import * as ct from '../src/coins/transactions'

const IDS = STILLNESS_PACKAGE_IDS
const POOL = '0x' + '10'.repeat(32)
const BM = '0x' + 'b1'.repeat(32)
const CAP = '0x' + 'ca'.repeat(32)
const COLLECTION = '0x' + 'f1'.repeat(32)
const OWNER = '0x' + 'ab'.repeat(32)
const CLOCK = '0x' + '6'.padStart(64, '0')

/** Every MoveCall as `{ target, typeArgs, args }`, args described like writes.test.ts. */
function calls(tx: Transaction) {
  const data = tx.getData()
  return data.commands
    .filter((c: any) => c.$kind === 'MoveCall')
    .map((c: any) => ({
      target: `${c.MoveCall.module}::${c.MoveCall.function}`,
      typeArgs: c.MoveCall.typeArguments,
      args: c.MoveCall.arguments.map((arg: any) => {
        if (arg.$kind !== 'Input') return 'result'
        const input = (data.inputs as any[])[arg.Input]
        if (input?.Pure) return `pure:${fromBase64(input.Pure.bytes).length}`
        return input?.UnresolvedObject?.objectId ?? 'unknown'
      }),
    }))
}

const fresh = () => {
  const tx = new Transaction()
  return { tx, bm: tx.object(BM), cap: tx.object(CAP) }
}

describe('trading account builders', () => {
  // Cycle 8: every trading_account entry point that creates an account, mints
  // a cap, makes a proof or moves funds takes `&FeePolicy` (the version gate)
  // — first for the `new*` family, second (after the account) for the rest.
  const FP = IDS.triexFeePolicy

  it('new / new_with_custom_owner(_and_caps): (policy[, owner])', () => {
    const { tx } = fresh()
    t.newTradingAccount(tx, IDS)
    t.newTradingAccountWithOwner(tx, IDS, OWNER)
    t.newTradingAccountWithOwnerAndCaps(tx, IDS, OWNER)
    expect(calls(tx)).toEqual([
      { target: 'trading_account::new', typeArgs: [], args: [FP] },
      {
        target: 'trading_account::new_with_custom_owner',
        typeArgs: [],
        args: [FP, 'pure:32'],
      },
      {
        target: 'trading_account::new_with_custom_owner_and_caps',
        typeArgs: [],
        args: [FP, 'pure:32'],
      },
    ])
  })

  it('mint_{trade,deposit,withdraw}_cap(account, policy)', () => {
    const { tx, bm } = fresh()
    for (const kind of ['trade', 'deposit', 'withdraw'] as const) {
      t.mintTradingAccountCap(tx, IDS, bm, kind)
    }
    expect(calls(tx)).toEqual(
      ['trade', 'deposit', 'withdraw'].map((kind) => ({
        target: `trading_account::mint_${kind}_cap`,
        typeArgs: [],
        args: [BM, FP],
      })),
    )
  })

  it('revoke_trade_cap(account, &capId) is unchanged — no policy', () => {
    const { tx, bm } = fresh()
    t.revokeTradingAccountCap(tx, IDS, bm, CAP)
    expect(calls(tx)[0]).toEqual({
      target: 'trading_account::revoke_trade_cap',
      typeArgs: [],
      args: [BM, 'pure:32'],
    })
  })

  it('register_trading_account(account, registry) is unchanged — no policy', () => {
    const { tx, bm } = fresh()
    t.registerTradingAccount(tx, IDS, bm)
    expect(calls(tx)[0]).toEqual({
      target: 'trading_account::register_trading_account',
      typeArgs: [],
      args: [BM, IDS.triexRegistry],
    })
  })

  it('generate_proof_as_owner(account, policy) / _as_trader(account, policy, tradeCap)', () => {
    const { tx, bm, cap } = fresh()
    t.generateProofAsOwner(tx, IDS, bm)
    t.generateProofAsTrader(tx, IDS, bm, cap)
    expect(calls(tx)).toEqual([
      {
        target: 'trading_account::generate_proof_as_owner',
        typeArgs: [],
        args: [BM, FP],
      },
      {
        target: 'trading_account::generate_proof_as_trader',
        typeArgs: [],
        args: [BM, FP, CAP],
      },
    ])
  })

  it('owner deposits and withdrawals: (account, policy, ...)', () => {
    const { tx, bm } = fresh()
    const coin = tx.object('0x' + 'c0'.repeat(32))
    const ITEM = '0x' + 'c4'.repeat(32)
    t.depositCoin(tx, IDS, bm, coin)
    t.depositMulticoinObject(tx, IDS, bm, ITEM)
    t.withdrawCoin(tx, IDS, bm, 5n)
    t.withdrawAllCoin(tx, IDS, bm)
    t.withdrawAllMulticoin(tx, IDS, bm, COLLECTION, 70810n)
    t.withdrawMulticoin(tx, IDS, bm, COLLECTION, 70810n, 3n)
    expect(calls(tx)).toEqual([
      {
        target: 'trading_account::deposit',
        typeArgs: [IDS.credCoinType],
        args: [BM, FP, '0x' + 'c0'.repeat(32)],
      },
      {
        target: 'trading_account::deposit_multicoin',
        typeArgs: [],
        args: [BM, FP, ITEM],
      },
      {
        target: 'trading_account::withdraw',
        typeArgs: [IDS.credCoinType],
        args: [BM, FP, 'pure:8'],
      },
      {
        target: 'trading_account::withdraw_all',
        typeArgs: [IDS.credCoinType],
        args: [BM, FP],
      },
      {
        target: 'trading_account::withdraw_all_multicoin',
        typeArgs: [],
        args: [BM, FP, 'pure:32', 'pure:8'],
      },
      {
        target: 'trading_account::withdraw_multicoin',
        typeArgs: [],
        args: [BM, FP, 'pure:32', 'pure:8', 'pure:8'],
      },
    ])
  })

  it('cap-gated deposits and withdrawals: (account, policy, cap, ...)', () => {
    const { tx, bm, cap } = fresh()
    const coin = tx.object('0x' + 'c0'.repeat(32))
    const bal = tx.object('0x' + 'c3'.repeat(32))
    t.depositCoinWithCap(tx, IDS, bm, cap, coin)
    t.depositMulticoinWithCap(tx, IDS, bm, cap, bal)
    t.withdrawCoinWithCap(tx, IDS, bm, cap, 5n)
    t.withdrawMulticoinWithCap(tx, IDS, bm, cap, COLLECTION, 70810n, 3n)
    expect(calls(tx)).toEqual([
      {
        target: 'trading_account::deposit_with_cap',
        typeArgs: [IDS.credCoinType],
        args: [BM, FP, CAP, '0x' + 'c0'.repeat(32)],
      },
      {
        target: 'trading_account::deposit_multicoin_with_cap',
        typeArgs: [],
        args: [BM, FP, CAP, '0x' + 'c3'.repeat(32)],
      },
      {
        target: 'trading_account::withdraw_with_cap',
        typeArgs: [IDS.credCoinType],
        args: [BM, FP, CAP, 'pure:8'],
      },
      {
        target: 'trading_account::withdraw_multicoin_with_cap',
        typeArgs: [],
        args: [BM, FP, CAP, 'pure:32', 'pure:8', 'pure:8'],
      },
    ])
  })
})

describe('item pool builders', () => {
  it('withdraw_settled_amounts_permissionless(pool, account) — no proof', () => {
    const { tx, bm } = fresh()
    t.withdrawSettledAmountsPermissionless(tx, IDS, { poolId: POOL, bm })
    expect(calls(tx)[0]).toEqual({
      target: 'multicoin_pool::withdraw_settled_amounts_permissionless',
      typeArgs: [IDS.credCoinType],
      args: [POOL, BM],
    })
  })

  it('account-less swaps: (pool, policy, in, cred_in, min_out, clock)', () => {
    const { tx } = fresh()
    const coinIn = tx.object('0x' + 'c0'.repeat(32))
    const credIn = tx.object('0x' + 'c1'.repeat(32))
    t.swapExactBaseForQuoteItem(tx, IDS, {
      poolId: POOL,
      baseIn: coinIn,
      credIn,
      minQuoteOut: 1n,
    })
    t.swapExactQuoteForBaseItem(tx, IDS, {
      poolId: POOL,
      quoteIn: coinIn,
      credIn,
      minBaseOut: 1n,
    })
    const expected = [
      POOL,
      IDS.triexFeePolicy,
      '0x' + 'c0'.repeat(32),
      '0x' + 'c1'.repeat(32),
      'pure:8',
      CLOCK,
    ]
    expect(calls(tx)).toEqual([
      {
        target: 'multicoin_pool::swap_exact_base_for_quote',
        typeArgs: [IDS.credCoinType],
        args: expected,
      },
      {
        target: 'multicoin_pool::swap_exact_quote_for_base',
        typeArgs: [IDS.credCoinType],
        args: expected,
      },
    ])
  })

  it('account swaps: (pool, policy, account, trade, deposit, withdraw caps, in, min_out, clock)', () => {
    const { tx, bm } = fresh()
    const caps = {
      tradeCap: tx.object('0x' + 'a1'.repeat(32)),
      depositCap: tx.object('0x' + 'a2'.repeat(32)),
      withdrawCap: tx.object('0x' + 'a3'.repeat(32)),
    }
    const coinIn = tx.object('0x' + 'c0'.repeat(32))
    t.swapExactBaseForQuoteWithTradingAccountItem(tx, IDS, {
      poolId: POOL,
      bm,
      ...caps,
      baseIn: coinIn,
      minQuoteOut: 1n,
    })
    t.swapExactQuoteForBaseWithTradingAccountItem(tx, IDS, {
      poolId: POOL,
      bm,
      ...caps,
      quoteIn: coinIn,
      minBaseOut: 1n,
    })
    const expected = [
      POOL,
      IDS.triexFeePolicy,
      BM,
      '0x' + 'a1'.repeat(32),
      '0x' + 'a2'.repeat(32),
      '0x' + 'a3'.repeat(32),
      '0x' + 'c0'.repeat(32),
      'pure:8',
      CLOCK,
    ]
    expect(calls(tx).map((c) => [c.target, c.args])).toEqual([
      [
        'multicoin_pool::swap_exact_base_for_quote_with_trading_account',
        expected,
      ],
      [
        'multicoin_pool::swap_exact_quote_for_base_with_trading_account',
        expected,
      ],
    ])
  })

  it('claim_operator_share(pool, payouts, registry, clock) — OperatorPayouts, not FeePolicy', () => {
    const { tx } = fresh()
    const PAYOUTS = '0x' + 'd9'.repeat(32)
    t.claimOperatorShareItem(
      tx,
      { ...IDS, triexOperatorPayouts: PAYOUTS },
      { poolId: POOL },
    )
    expect(calls(tx)[0]).toEqual({
      target: 'multicoin_pool::claim_operator_share',
      typeArgs: [IDS.credCoinType],
      args: [POOL, PAYOUTS, IDS.triexRegistry, CLOCK],
    })
  })

  it('claim_operator_share refuses without the OperatorPayouts id', () => {
    const { tx } = fresh()
    expect(() =>
      t.claimOperatorShareItem(
        tx,
        { ...IDS, triexOperatorPayouts: undefined },
        { poolId: POOL },
      ),
    ).toThrow(/triexOperatorPayouts/)
  })

  it('clean_expired_orders(pool, policy, vector<u128>, clock) — permissionless', () => {
    const { tx } = fresh()
    t.cleanExpiredOrdersItem(tx, IDS, { poolId: POOL, orderIds: [1n, 2n] })
    expect(calls(tx)[0]).toEqual({
      target: 'multicoin_pool::clean_expired_orders',
      typeArgs: [IDS.credCoinType],
      // vector<u128> of two: 1-byte length + 2 × 16 bytes.
      args: [POOL, IDS.triexFeePolicy, 'pure:33', CLOCK],
    })
  })

  it('update_pool_allowed_versions(pool, registry)', () => {
    const { tx } = fresh()
    t.updatePoolAllowedVersionsItem(tx, IDS, { poolId: POOL })
    expect(calls(tx)[0]).toEqual({
      target: 'multicoin_pool::update_pool_allowed_versions',
      typeArgs: [IDS.credCoinType],
      args: [POOL, IDS.triexRegistry],
    })
  })

  it('pins the on-chain pool creation fee (constants::pool_creation_fee)', () => {
    expect(t.POOL_CREATION_FEE).toBe(500n * 1_000_000n)
  })
})

describe('coin pool builders', () => {
  it('clean_expired_orders<Base, Quote>(pool, vector<u128>, clock) — no policy', () => {
    const tx = new Transaction()
    const BASE = '0x2::sui::SUI'
    ct.cleanExpiredCoinOrders(tx, IDS, {
      poolId: POOL,
      baseCoinType: BASE,
      quoteCoinType: IDS.credCoinType,
      orderIds: [7n],
    })
    expect(calls(tx)[0]).toEqual({
      target: 'pool::clean_expired_orders',
      typeArgs: [BASE, IDS.credCoinType],
      args: [POOL, 'pure:17', CLOCK],
    })
    expect(ct.MAX_CLEAN_EXPIRED_ORDERS).toBe(100)
  })
})
