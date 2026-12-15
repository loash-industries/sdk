import { POOL_CREATION_FEE, TriexClientError, TriexError } from '@trinaryex/sdk'
import { z } from 'zod'
import { NothingToPrepare, captureTransaction } from '../capture.js'
import { toPrepared } from '../prepare.js'
import type { PreparedIntent, WorstCaseSpend } from '../prepare.js'
import type { AccountTarget, RequestContext } from '../context.js'
import { ok } from '../result.js'
import type { ToolResponse } from '../result.js'
import {
  big,
  bigOpt,
  hubAssetShape,
  accountTargetShape,
  objectId,
  orderSide,
  senderShape,
  suiAddress,
  traderShape,
  u128,
  u64,
} from '../schemas.js'
import type { ToolDef } from './types.js'

export const orderIdSchema = u128.describe(
  'Order id (Move u128) as a decimal string, from open orders or discovery.',
)

/**
 * Run an SDK write call with the capture executor and serialize the built
 * transaction. Nothing is signed and nothing is submitted.
 */
export async function prepared(
  ctx: RequestContext,
  sender: string,
  intent: Omit<PreparedIntent, 'targets'>,
  run: () => Promise<unknown>,
): Promise<ToolResponse> {
  try {
    const tx = await captureTransaction(run)
    return ok(await toPrepared(tx, sender, ctx.suiClient(), intent))
  } catch (e) {
    if (e instanceof NothingToPrepare) {
      return ok({
        prepared: false,
        reason:
          'No transaction is needed for this action in its current state.',
        detail: e.result ?? null,
      })
    }
    throw e
  }
}

export const spend = (
  asset: string,
  amount: string,
  kind: WorstCaseSpend['kind'] = 'currency',
): WorstCaseSpend => ({ asset, amount, kind })

/** Parity waivers for the account-targeting inputs (`accountTargetShape`). */
export const ACCOUNT_TARGET_SYNTHETIC: Record<string, string> = {
  tradingAccountId:
    'Becomes the client config `tradingAccountId` (operate a shared account as its owner); the SDK takes it per client, not per call.',
}

/** Parity waivers for the trader-mode inputs (`traderShape`). */
export const TRADER_SYNTHETIC: Record<string, string> = {
  ...ACCOUNT_TARGET_SYNTHETIC,
  tradeCapId:
    'Becomes the client config `trader.tradeCapId` (trade a shared account by TradeCap); per client in the SDK.',
  depositCapId:
    'Becomes the client config `trader.depositCapId`; per client in the SDK.',
}

/**
 * The account a write client should operate, from `accountTargetShape` /
 * `traderShape` inputs: the sender's own wallet-owned account (undefined), a
 * shared account it owns, or a shared account it trades by TradeCap.
 */
export function accountTarget(
  args: Record<string, unknown>,
): AccountTarget | undefined {
  const tradingAccountId = args.tradingAccountId as string | undefined
  const tradeCapId = args.tradeCapId as string | undefined
  const depositCapId = args.depositCapId as string | undefined
  if (tradeCapId || depositCapId) {
    if (!tradingAccountId || !tradeCapId) {
      throw new TriexClientError(
        TriexError.ValidationFailed,
        'Trader mode needs tradingAccountId and tradeCapId (depositCapId is optional).',
      )
    }
    return {
      trader: {
        tradingAccountId,
        tradeCapId,
        ...(depositCapId ? { depositCapId } : {}),
      },
    }
  }
  return tradingAccountId ? { tradingAccountId } : undefined
}

/** The account-targeting inputs given, echoed into `intent.params`. */
export function targetParams(
  args: Record<string, unknown>,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of ['tradingAccountId', 'tradeCapId', 'depositCapId']) {
    if (typeof args[key] === 'string') out[key] = args[key] as string
  }
  return out
}

export const PREPARE_SUFFIX =
  ' Returns unsigned transaction bytes — this server never signs or submits. Verify the returned intent against the bytes, then sponsor, sign and submit with your own key.'

export const prepareTools: ToolDef[] = [
  {
    name: 'prepare_create_account',
    title: 'Prepare: create trading account',
    description:
      'Build the transaction that creates a TradingAccount for an address. Returns prepared:false when one already exists.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.ensure',
    inputShape: { ...senderShape },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        { action: 'create_account', params: { sender: args.sender } },
        () => ctx.writeClient(args.sender).account.ensure(),
      ),
  },
  {
    name: 'prepare_register_account',
    title: 'Prepare: register trading account',
    description:
      'Build the transaction that files the sender’s existing trading account under its owner in the on-chain registry, so registry lookups can list it. Optional bookkeeping — trading works without it. Owner-only, at most 100 accounts per owner; fails with TradingAccountNotFound when the sender has none (run prepare_create_account first).' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.register',
    inputShape: { ...senderShape },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        { action: 'register_account', params: {} },
        () => ctx.writeClient(args.sender).account.register(),
      ),
  },
  {
    name: 'prepare_account_create_shared',
    title: 'Prepare: shared trading account for an agent',
    description:
      'Build the owner side of delegating trading to an agent: a NEW shared trading account owned by the sender, a TradeCap for `trader` (and a DepositCap if asked), funded with initialDeposit CRED and registered. The TradeCap cannot withdraw, but the agent can lose what the account holds. The new ids are in the executed transaction’s created objects.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.createShared',
    inputShape: {
      ...senderShape,
      trader: suiAddress.describe('The agent’s address.'),
      depositCap: z
        .boolean()
        .optional()
        .describe('Also give the agent a DepositCap. Default false.'),
      initialDeposit: u64
        .optional()
        .describe('CRED base units to deposit from your wallet.'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'account_create_shared',
          params: {
            trader: args.trader,
            depositCap: args.depositCap ?? false,
            initialDeposit: args.initialDeposit ?? '0',
          },
          ...(args.initialDeposit
            ? { worstCaseSpend: spend('CRED', args.initialDeposit) }
            : {}),
        },
        () =>
          ctx.writeClient(args.sender).account.createShared({
            trader: args.trader,
            ...(args.depositCap ? { depositCap: true } : {}),
            ...(args.initialDeposit
              ? { initialDeposit: big(args.initialDeposit) }
              : {}),
          }),
      ),
  },
  {
    name: 'prepare_mint_account_cap',
    title: 'Prepare: mint trading account capability',
    description:
      'Build a mint of a capability on the sender’s trading account, transferred to recipient (default: the sender). "trade" yields trade proofs, "deposit" / "withdraw" move funds in / out. Caps matter for accounts owned by an object or shared; a wallet-owned account can only be used in transactions its owner signs, so a cap does NOT let another wallet trade it — use prepare_account_create_shared for that. Revoke with prepare_revoke_account_cap; list with account_caps.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.mintCap',
    syntheticParams: ACCOUNT_TARGET_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...accountTargetShape,
      kind: z
        .enum(['trade', 'deposit', 'withdraw'])
        .describe('Which capability to mint.'),
      recipient: suiAddress
        .optional()
        .describe('Who receives the cap; defaults to the sender.'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'mint_account_cap',
          params: {
            ...targetParams(args),
            kind: args.kind,
            recipient: args.recipient ?? args.sender,
          },
        },
        () =>
          ctx.writeClient(args.sender, accountTarget(args)).account.mintCap({
            kind: args.kind,
            ...(args.recipient ? { recipient: args.recipient } : {}),
          }),
      ),
  },
  {
    name: 'prepare_revoke_account_cap',
    title: 'Prepare: revoke trading account capability',
    description:
      'Build a revocation of a Trade/Deposit/WithdrawCap from the sender’s trading account allow-list, by cap id (from account_caps.allowListed). Owner-only; the revoked cap object still exists but no longer works. Aborts on-chain when the id is not listed.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.revokeCap',
    syntheticParams: ACCOUNT_TARGET_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...accountTargetShape,
      capId: objectId.describe('Cap object id on the account’s allow-list.'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'revoke_account_cap',
          params: { ...targetParams(args), capId: args.capId },
        },
        () =>
          ctx
            .writeClient(args.sender, accountTarget(args))
            .account.revokeCap({ capId: args.capId }),
      ),
  },
  {
    name: 'prepare_deposit_currency',
    title: 'Prepare: deposit CRED',
    description:
      'Build a deposit of CRED from the wallet into the trading account.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.depositCurrency',
    syntheticParams: ACCOUNT_TARGET_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...accountTargetShape,
      amount: u64.describe('CRED in base units (6 decimals).'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'deposit_currency',
          params: { ...targetParams(args), amount: args.amount },
          worstCaseSpend: spend('CRED', args.amount),
        },
        () =>
          ctx
            .writeClient(args.sender, accountTarget(args))
            .account.depositCurrency({ amount: big(args.amount) }),
      ),
  },
  {
    name: 'prepare_deposit_items',
    title: 'Prepare: deposit items',
    description:
      'Build a deposit of EVE Frontier items from receipts or the hangar into the trading account as warehouse receipts.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.depositItems',
    syntheticParams: ACCOUNT_TARGET_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...accountTargetShape,
      storageUnitId: objectId,
      items: z
        .array(z.object({ assetId: z.string(), amount: u64 }))
        .min(1)
        .describe('Items to deposit: asset id and amount in item base units.'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'deposit_items',
          params: {
            ...targetParams(args),
            storageUnitId: args.storageUnitId,
            items: args.items,
          },
        },
        () =>
          ctx
            .writeClient(args.sender, accountTarget(args))
            .account.depositItems({
              storageUnitId: args.storageUnitId,
              items: args.items.map(
                (i: { assetId: string; amount: string }) => ({
                  assetId: i.assetId,
                  amount: big(i.amount),
                }),
              ),
            }),
      ),
  },
  {
    name: 'prepare_withdraw_currency',
    title: 'Prepare: withdraw CRED',
    description:
      'Build a withdrawal of CRED from the trading account back to the wallet. Omit amount to withdraw the full balance.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.withdrawCurrency',
    syntheticParams: ACCOUNT_TARGET_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...accountTargetShape,
      amount: u64.optional(),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'withdraw_currency',
          params: {
            ...targetParams(args),
            amount: args.amount ?? 'full balance',
          },
        },
        () =>
          ctx
            .writeClient(args.sender, accountTarget(args))
            .account.withdrawCurrency({ amount: bigOpt(args.amount) }),
      ),
  },
  {
    name: 'prepare_withdraw_items',
    title: 'Prepare: withdraw items',
    description:
      'Build a full withdrawal of the listed items from the trading account, redeeming them into the hangar at the hub.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.withdrawItems',
    syntheticParams: ACCOUNT_TARGET_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...accountTargetShape,
      storageUnitId: objectId,
      items: z.array(z.object({ assetId: z.string() })).min(1),
      characterId: objectId.optional(),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'withdraw_items',
          params: {
            ...targetParams(args),
            storageUnitId: args.storageUnitId,
            items: args.items,
          },
        },
        () =>
          ctx
            .writeClient(args.sender, accountTarget(args))
            .account.withdrawItems({
              storageUnitId: args.storageUnitId,
              items: args.items,
              ...(args.characterId ? { characterId: args.characterId } : {}),
            }),
      ),
  },
  {
    name: 'prepare_claim_settled',
    title: 'Prepare: claim proceeds',
    description:
      'Build a claim of unclaimed proceeds from filled orders. Defaults to every pool the sweepable read reports.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'account.claimSettled',
    syntheticParams: TRADER_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...traderShape,
      poolIds: z.array(objectId).optional(),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'claim_settled',
          params: { ...targetParams(args), poolIds: args.poolIds ?? 'all' },
        },
        () =>
          ctx
            .writeClient(args.sender, accountTarget(args))
            .account.claimSettled(
              args.poolIds ? { poolIds: args.poolIds } : undefined,
            ),
      ),
  },
  {
    name: 'prepare_limit_order',
    title: 'Prepare: limit order',
    description:
      'Build a limit order: creates the trading account if missing, deposits only the deficit, and places the order — one atomic transaction.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'orders.limit',
    syntheticParams: TRADER_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...traderShape,
      ...hubAssetShape,
      side: orderSide,
      price: u64.describe('CRED base units per receipt unit.'),
      quantity: u64.describe('Receipt units; a multiple of lot size.'),
      expireAt: u64
        .optional()
        .describe('Unix ms; omit for good-til-cancelled.'),
      orderType: z
        .number()
        .int()
        .min(0)
        .max(3)
        .optional()
        .describe('0=LIMIT, 1=IOC, 2=FOK, 3=POST_ONLY.'),
      selfMatchingOption: z.number().int().min(0).max(2).optional(),
      quoteDeposit: u64
        .optional()
        .describe('Override the computed CRED deposit for a bid.'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'limit_order',
          params: {
            ...targetParams(args),
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            side: args.side,
            price: args.price,
            quantity: args.quantity,
            expireAt: args.expireAt ?? 'good-til-cancelled',
          },
          ...(args.side === 'buy'
            ? {
                worstCaseSpend: spend(
                  'CRED',
                  args.quoteDeposit ??
                    (big(args.price) * big(args.quantity)).toString(),
                ),
              }
            : {
                worstCaseSpend: spend(args.assetId, args.quantity, 'item'),
              }),
        },
        () =>
          ctx.writeClient(args.sender, accountTarget(args)).orders.limit({
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            side: args.side,
            price: big(args.price),
            quantity: big(args.quantity),
            ...(args.expireAt ? { expireAt: big(args.expireAt) } : {}),
            ...(args.orderType !== undefined
              ? { orderType: args.orderType }
              : {}),
            ...(args.selfMatchingOption !== undefined
              ? { selfMatchingOption: args.selfMatchingOption }
              : {}),
            ...(args.quoteDeposit
              ? { quoteDeposit: big(args.quoteDeposit) }
              : {}),
          }),
      ),
  },
  {
    name: 'prepare_market_order',
    title: 'Prepare: market order',
    description:
      'Build a market order. Buys require quoteBudget — the worst-case CRED cost including fees; derive it from market_orderbook.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'orders.market',
    syntheticParams: TRADER_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...traderShape,
      ...hubAssetShape,
      side: orderSide,
      quantity: u64.describe('Receipt units.'),
      quoteBudget: u64
        .optional()
        .describe('Required for buys: worst-case CRED spend including fees.'),
      selfMatchingOption: z.number().int().min(0).max(2).optional(),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'market_order',
          params: {
            ...targetParams(args),
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            side: args.side,
            quantity: args.quantity,
          },
          ...(args.side === 'buy'
            ? args.quoteBudget
              ? { worstCaseSpend: spend('CRED', args.quoteBudget) }
              : {}
            : { worstCaseSpend: spend(args.assetId, args.quantity, 'item') }),
        },
        () =>
          ctx.writeClient(args.sender, accountTarget(args)).orders.market({
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            side: args.side,
            quantity: big(args.quantity),
            ...(args.quoteBudget ? { quoteBudget: big(args.quoteBudget) } : {}),
            ...(args.selfMatchingOption !== undefined
              ? { selfMatchingOption: args.selfMatchingOption }
              : {}),
          }),
      ),
  },
  {
    name: 'prepare_cancel_order',
    title: 'Prepare: cancel order',
    description: 'Build a cancellation of one resting order.' + PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'orders.cancel',
    syntheticParams: TRADER_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...traderShape,
      ...hubAssetShape,
      orderId: orderIdSchema,
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'cancel_order',
          params: { ...targetParams(args), orderId: args.orderId },
        },
        () =>
          ctx.writeClient(args.sender, accountTarget(args)).orders.cancel({
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            orderId: args.orderId,
          }),
      ),
  },
  {
    name: 'prepare_cancel_many_orders',
    title: 'Prepare: cancel several orders',
    description:
      'Build a cancellation of several resting orders on one item pool in one call. All or nothing: if any id is unknown or already gone, none cancel — re-read orders_open first. Cancelled bids refund their escrowed maker fee minus the pool’s cancel retention (see orders_fees).' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'orders.cancelMany',
    syntheticParams: TRADER_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...traderShape,
      ...hubAssetShape,
      orderIds: z
        .array(orderIdSchema)
        .min(1)
        .describe('Order ids (u128 decimal strings), all on this pool.'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'cancel_many_orders',
          params: {
            ...targetParams(args),
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            orderIds: args.orderIds,
          },
        },
        () =>
          ctx.writeClient(args.sender, accountTarget(args)).orders.cancelMany({
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            orderIds: args.orderIds,
          }),
      ),
  },
  {
    name: 'prepare_cancel_all_orders',
    title: 'Prepare: cancel all orders',
    description:
      'Build a cancellation of every resting order for one item at one hub.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'orders.cancelAll',
    syntheticParams: TRADER_SYNTHETIC,
    inputShape: { ...senderShape, ...traderShape, ...hubAssetShape },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'cancel_all_orders',
          params: {
            ...targetParams(args),
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
          },
        },
        () =>
          ctx.writeClient(args.sender, accountTarget(args)).orders.cancelAll({
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
          }),
      ),
  },
  {
    name: 'prepare_clean_expired_orders',
    title: 'Prepare: sweep expired orders',
    description:
      'Build a permissionless sweep of expired orders (anyone’s) off one item pool; owners are credited, the sender gets nothing. Unexpired or unknown ids are skipped. Max 100 ids.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'orders.cleanExpired',
    inputShape: {
      ...senderShape,
      poolId: objectId.optional(),
      storageUnitId: objectId.optional().describe('Or hub + assetId.'),
      assetId: z.string().optional(),
      orderIds: z
        .array(orderIdSchema)
        .min(1)
        .max(100)
        .describe('Order ids (u128 decimal strings).'),
    },
    handler: (ctx, args) => {
      // The SDK branches on `'poolId' in params`, so build the selector from
      // what was given rather than spreading undefined keys.
      const selector = args.poolId
        ? { poolId: args.poolId }
        : args.storageUnitId && args.assetId
          ? { storageUnitId: args.storageUnitId, assetId: args.assetId }
          : null
      if (!selector) {
        throw new TriexClientError(
          TriexError.ValidationFailed,
          'Identify the pool by poolId, or by storageUnitId together with assetId.',
        )
      }
      return prepared(
        ctx,
        args.sender,
        {
          action: 'clean_expired_orders',
          params: { ...selector, orderIds: args.orderIds },
        },
        () =>
          ctx.writeClient(args.sender).orders.cleanExpired({
            ...selector,
            orderIds: args.orderIds,
          }),
      )
    },
  },
  {
    name: 'prepare_modify_order',
    title: 'Prepare: resize order',
    description:
      'Build a resize of a resting order. The new quantity must be below the original and above the filled amount.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'orders.modify',
    syntheticParams: TRADER_SYNTHETIC,
    inputShape: {
      ...senderShape,
      ...traderShape,
      ...hubAssetShape,
      orderId: orderIdSchema,
      newQuantity: u64,
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'modify_order',
          params: {
            ...targetParams(args),
            orderId: args.orderId,
            newQuantity: args.newQuantity,
          },
        },
        () =>
          ctx.writeClient(args.sender, accountTarget(args)).orders.modify({
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
            orderId: args.orderId,
            newQuantity: big(args.newQuantity),
          }),
      ),
  },
  {
    name: 'prepare_create_pool',
    title: 'Prepare: open an item market',
    description:
      'Build the permissionless creation of a new item pool for assetId in the hub’s vault collection, quoted in CRED. Costs the 500 CRED creation fee (500000000 base units), paid from the sender’s wallet. Aborts on-chain when the market already exists — check market_items_at_hub or market_orderbook first.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'market.createPool',
    inputShape: { ...senderShape, ...hubAssetShape },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        {
          action: 'create_pool',
          params: { storageUnitId: args.storageUnitId, assetId: args.assetId },
          worstCaseSpend: spend('CRED', POOL_CREATION_FEE.toString()),
        },
        () =>
          ctx.writeClient(args.sender).market.createPool({
            storageUnitId: args.storageUnitId,
            assetId: args.assetId,
          }),
      ),
  },
  {
    name: 'prepare_claim_operator_share',
    title: 'Prepare: pay out hub operator fees',
    description:
      'Build a payout of accrued hub-operator fee shares for one or more item pools, one call per pool: the operator’s share goes to the collection’s registered beneficiary and the remainder to the treasury. Permissionless — the destinations come from on-chain configuration, so the sender pays only gas and receives nothing directly. Aborts when a share is owed but no beneficiary is registered.' +
      PREPARE_SUFFIX,
    kind: 'prepare',
    sdkPath: 'market.claimOperatorShare',
    inputShape: {
      ...senderShape,
      poolIds: z
        .array(objectId)
        .min(1)
        .describe('Item pool ids to settle, batched into one transaction.'),
    },
    handler: (ctx, args) =>
      prepared(
        ctx,
        args.sender,
        { action: 'claim_operator_share', params: { poolIds: args.poolIds } },
        () =>
          ctx
            .writeClient(args.sender)
            .market.claimOperatorShare({ poolIds: args.poolIds }),
      ),
  },
]
