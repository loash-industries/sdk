/**
 * Live check of "give your agent a trade cap, keep the withdraw cap" against
 * testnet + the published gateway. Costs gas on BOTH keys and moves a little
 * CRED from the owner into a new shared trading account (withdrawn back at the
 * end). Run with:
 *
 *   npm run build && node --env-file=.env scripts/agent-delegation.mjs
 *
 * Env: TRINARY_API_KEY (or TRIEX_API_KEY), OWNER_PRIVATE_KEY,
 * AGENT_PRIVATE_KEY, optional DELEGATION_DEPOSIT (CRED base units, default
 * 1 CRED). Both addresses need SUI for gas; the owner needs the deposit in
 * CRED. GATEWAY defaults to `triex`.
 *
 * Steps:
 *   1. owner: account.createShared — new shared account, TradeCap → agent,
 *      registered, funded with DELEGATION_DEPOSIT.
 *   2. agent (trader mode): place a far-from-market bid, then cancel it.
 *   3. agent: the SDK refuses withdrawCurrency (TraderNotPermitted) before
 *      building anything.
 *   4. agent: a hand-built `trading_account::withdraw_all` signed by the
 *      agent — the CONTRACT must abort it (`EInvalidOwner`).
 *   5. owner: revokeCap; the agent's next trade must abort (`EInvalidTrader`).
 *   6. owner: withdraw what is left of the deposit.
 */
import { SuiGrpcClient } from '@mysten/sui/grpc'
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519'
import { Transaction } from '@mysten/sui/transactions'
import {
  TriexClient,
  TriexClientError,
  TriexError,
  executeAndNormalize,
  transactions,
} from '../packages/sdk/dist/index.js'

const apiKey = process.env.TRINARY_API_KEY ?? process.env.TRIEX_API_KEY
const ownerSecret = process.env.OWNER_PRIVATE_KEY
const agentSecret = process.env.AGENT_PRIVATE_KEY
if (!apiKey || !ownerSecret || !agentSecret) {
  console.error(
    'TRINARY_API_KEY, OWNER_PRIVATE_KEY and AGENT_PRIVATE_KEY are required (see .env)',
  )
  process.exit(1)
}
const deposit = BigInt(process.env.DELEGATION_DEPOSIT ?? '1000000')
const gateway = process.env.GATEWAY ?? 'triex'

const sui = new SuiGrpcClient({
  network: 'testnet',
  baseUrl: 'https://fullnode.testnet.sui.io:443',
})
const ownerKey = Ed25519Keypair.fromSecretKey(ownerSecret)
const agentKey = Ed25519Keypair.fromSecretKey(agentSecret)
const OWNER = ownerKey.toSuiAddress()
const AGENT = agentKey.toSuiAddress()
console.log(`owner: ${OWNER}\nagent: ${AGENT}`)

const executorFor = (signer) => (tx) =>
  sui.signAndExecuteTransaction({
    transaction: tx,
    signer,
    include: { effects: true, objectTypes: true },
  })

const makeClient = (address, signer, extra = {}) =>
  TriexClient.connect({
    gateway,
    suiClient: sui,
    apiKey,
    address,
    executor: executorFor(signer),
    ...extra,
  })

let failures = 0
async function step(name, fn) {
  try {
    const out = await fn()
    console.log(`✅ ${name}${out !== undefined ? ` — ${out}` : ''}`)
    return true
  } catch (e) {
    failures++
    console.error(`❌ ${name} — ${e?.code ?? ''} ${e?.message ?? e}`)
    return false
  }
}
/** Pass when `fn` throws `code` (and, optionally, a message matching `re`). */
const expectFailure = (code, re, fn) => async () => {
  try {
    await fn()
  } catch (e) {
    if (e instanceof TriexClientError && e.code === code) {
      if (re && !re.test(e.message)) {
        throw new Error(`threw ${code} but not ${re}: ${e.message}`)
      }
      return `threw ${code} as expected: ${e.message.slice(0, 140)}`
    }
    throw e
  }
  throw new Error(`expected ${code} but the call succeeded`)
}

const owner = await makeClient(OWNER, ownerKey)

// ── 1. owner creates the shared account and hands the agent a TradeCap ──────
let shared
const created = await step('owner: account.createShared', async () => {
  shared = await owner.account.createShared({
    trader: AGENT,
    initialDeposit: deposit,
  })
  if (!shared.tradingAccountId || !shared.tradeCapId) {
    throw new Error('the executor result carried no created-object info')
  }
  return `account=${shared.tradingAccountId} tradeCap=${shared.tradeCapId} digest=${shared.digest}`
})
if (!created) process.exit(1)

const ownerOfShared = await makeClient(OWNER, ownerKey, {
  tradingAccountId: shared.tradingAccountId,
})
const agent = await makeClient(AGENT, agentKey, {
  trader: {
    tradingAccountId: shared.tradingAccountId,
    tradeCapId: shared.tradeCapId,
  },
})

// ── 2. agent trades: a bid nobody will fill, then cancel ────────────────────
let market
await step('agent: limit bid in trader mode', async () => {
  const feed = await agent.market.discover({ limit: 20 })
  const order = feed.orders.find((o) => o.hubId)
  if (!order) throw new Error('no discoverable market to trade')
  market = { storageUnitId: order.hubId, assetId: order.assetId }
  const r = await agent.orders.limit({
    ...market,
    side: 'buy',
    price: 1n,
    quantity: 1n,
  })
  return `digest=${r.digest} (${market.assetId} @ ${market.storageUnitId})`
})
if (market) {
  await step('agent: cancelAll in trader mode', async () => {
    const r = await agent.orders.cancelAll(market)
    return `digest=${r.digest}`
  })
}

// ── 3. the SDK refuses an agent withdrawal before building ──────────────────
await step(
  'agent: SDK refuses withdrawCurrency',
  expectFailure(TriexError.TraderNotPermitted, null, () =>
    agent.account.withdrawCurrency(),
  ),
)

// ── 4. the CONTRACT refuses an agent withdrawal ─────────────────────────────
await step(
  'agent: hand-built withdraw_all aborts on-chain (EInvalidOwner)',
  expectFailure(TriexError.TransactionFailed, /EInvalidOwner/, async () => {
    const tx = new Transaction()
    const coin = transactions.withdrawAllCoin(
      tx,
      agent.ids,
      tx.object(shared.tradingAccountId),
    )
    tx.transferObjects([coin], AGENT)
    // The SDK's own failure path: TransactionFailed with the abort explained.
    return executeAndNormalize(executorFor(agentKey), tx)
  }),
)

// ── 5. owner revokes; the agent's cap stops working ─────────────────────────
await step('owner: revokeCap', async () => {
  const r = await ownerOfShared.account.revokeCap({ capId: shared.tradeCapId })
  return `digest=${r.digest}`
})
if (market) {
  await step(
    'agent: trading after revocation aborts (EInvalidTrader)',
    expectFailure(TriexError.TransactionFailed, /EInvalidTrader/, () =>
      agent.orders.cancelAll(market),
    ),
  )
}

// ── 6. owner takes the rest back ────────────────────────────────────────────
await step('owner: withdrawCurrency from the shared account', async () => {
  const r = await ownerOfShared.account.withdrawCurrency()
  return `digest=${r.digest}`
})

console.log(failures ? `\n${failures} step(s) failed` : '\nall steps passed')
process.exit(failures ? 1 : 0)
