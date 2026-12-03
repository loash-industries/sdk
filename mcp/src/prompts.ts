import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

/**
 * Workflows an agent can pull in by name. Each is a short, ordered plan that
 * names the tools to use, so the agent does not have to rediscover the order
 * (and the traps) from 200 tool descriptions.
 *
 * Every tool a prompt names must exist; the test suite checks this.
 */
export interface PromptDef {
  name: string
  title: string
  description: string
  argsShape: z.ZodRawShape
  /** Tool names the steps mention, checked against the registry in tests. */
  tools: readonly string[]
  render: (args: Record<string, string | undefined>) => string
}

const VERIFY = `Before signing any prepared transaction: decode txKindBytes, check its Move call targets equal intent.targets, bound the spend by intent.worstCaseSpend, and dry-run it. Sign promptly.`

export const PROMPTS: readonly PromptDef[] = [
  {
    name: 'trade-an-item',
    title: 'Trade an item',
    description:
      'Find a market for an item, price it against the live book and your fee tier, and prepare the order.',
    argsShape: {
      item: z.string().describe('Item name or asset id.'),
      side: z.enum(['buy', 'sell']).describe('buy or sell.'),
      sender: z.string().optional().describe('Your address, if known.'),
    },
    tools: [
      'market_search_items',
      'market_discover',
      'market_orderbook',
      'orders_fees',
      'account_resolve',
      'account_balances_at_hub',
      'prepare_limit_order',
      'prepare_market_order',
      'orders_open',
      'orders_fills',
      'account_sweepable',
      'prepare_claim_settled',
    ],
    render: (
      a,
    ) => `Goal: ${a.side} ${a.item}${a.sender ? ` as ${a.sender}` : ''}.

1. Resolve the item: market_search_items (by name) gives its assetId.
2. Find where it trades: market_discover with that assetId and side lists hubs (storageUnitId) with liquidity.
3. Read the book at the chosen hub: market_orderbook. Prices are CRED base units per item.
4. Read your fee rate: orders_fees with storageUnitId, assetId and your address. Use the account's own rate, not the entry rate.
5. Check what you have: account_resolve (your trading account), then account_balances_at_hub. A buy is funded from the trading account first, then your wallet; a sell needs the items at that hub.
6. Prepare: prepare_limit_order for a resting order, or prepare_market_order with a quoteBudget sized from the book plus the taker fee for a market buy.
7. ${VERIFY}
8. After it executes: orders_open and orders_fills (pass minCheckpoint from your transaction). Proceeds sit settled in the pool until claimed: account_sweepable, then prepare_claim_settled.

Display prices carry no fee; never size a trade from them alone.`,
  },
  {
    name: 'act-for-an-organization',
    title: 'Act for an organization',
    description:
      'Work out which board you act through, whether an action will execute now or become a proposal, and see it through.',
    argsShape: {
      orgId: z.string().describe('Any unit id in the organization.'),
      sender: z.string().describe('Your address.'),
      action: z
        .string()
        .optional()
        .describe('What you want to do, in plain words.'),
    },
    tools: [
      'org_get',
      'org_seats',
      'org_governance',
      'find_tools',
      'org_proposal',
      'prepare_org_vote',
      'prepare_org_execute_proposal',
    ],
    render: (
      a,
    ) => `Organization ${a.orgId}, acting as ${a.sender}${a.action ? `. Goal: ${a.action}` : ''}.

1. Map the tree: org_get. Every answer that follows is per unit, not per organization.
2. Find your boards: org_seats with your address. The first seat is your highest authority, and it is the default "seat" for writes.
3. Predict the outcome: org_governance on the seat shows each proposal type's config. Your vote alone passes an action only when boardSize × quorum ≤ 10000 and executionDelayMs is 0.
4. Find the tool for the action: find_tools with toolset orgs:write, orgs:treasury, orgs:storage, orgs:admin or orgs:agents.
5. Prepare it with seat (the unit you act through) and, if different, unitId (the unit you act on).
6. Read intent.outcome:
   - "executed": signing does the action.
   - "proposed": signing only CREATES a proposal. Share its id; board members vote with prepare_org_vote; once it passes, anyone executes it with prepare_org_execute_proposal. Check progress with org_proposal.
   - prepared:false: no path exists for you; reason says why.
7. ${VERIFY}`,
  },
  {
    name: 'haul-cargo',
    title: 'Post or take a hauling job',
    description:
      'Post an escrowed hauling job as a lister, or find, accept and deliver one as a hauler.',
    argsShape: {
      role: z.enum(['lister', 'hauler']).describe('lister or hauler.'),
      sender: z.string().describe('Your address.'),
    },
    tools: [
      'prepare_hauling_post',
      'hauling_player_agreements',
      'hauling_actions',
      'prepare_hauling_collect',
      'prepare_hauling_cancel',
      'hauling_claimable',
      'hauling_agreement',
      'hauling_reputation',
      'prepare_hauling_accept',
      'prepare_hauling_deliver',
      'routing_route',
    ],
    render: (a) =>
      a.role === 'lister'
        ? `Posting a hauling job as ${a.sender}.

1. Decide cargo, pickup and destination hubs, reward and collateral. Amounts are raw base units.
2. prepare_hauling_post. Cargo comes from your wallet's warehouse receipts first, then your hangar at the pickup hub. ${VERIFY}
3. Track it: hauling_player_agreements and hauling_actions (your to-do list).
4. When delivered, prepare_hauling_collect. If nobody accepts before the deadline, prepare_hauling_cancel returns the escrow.`
        : `Taking a hauling job as ${a.sender}.

1. hauling_claimable lists jobs you can accept, each with a claim plan for its gates.
2. Check one: hauling_agreement (reward, collateral, deadlines) and the lister's hauling_reputation. routing_route estimates the trip.
3. prepare_hauling_accept locks your collateral and starts the delivery clock. ${VERIFY}
4. Move the cargo in game, then prepare_hauling_deliver at the destination before the deadline.
5. hauling_actions is your to-do list throughout. Missing the deadline forfeits the collateral.`,
  },
]

export function registerPrompts(server: McpServer): void {
  for (const p of PROMPTS) {
    server.registerPrompt(
      p.name,
      { title: p.title, description: p.description, argsSchema: p.argsShape },
      (args: any) => ({
        messages: [
          {
            role: 'user',
            content: { type: 'text', text: p.render(args) },
          },
        ],
      }),
    )
  }
}
