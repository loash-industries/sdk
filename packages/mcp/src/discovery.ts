import {
  explainMoveAbortDetailed,
  TriexClientError,
  TriexError,
} from '@trinaryex/sdk'
import { z } from 'zod'
import { fail, ok, type ToolResponse } from './result.js'
import { TOOLSETS, toolsetOf } from './toolsets.js'
import type { ToolDef } from './tools/types.js'

/**
 * Tools listed with every toolset: the three that reach the whole surface,
 * plus explain_abort, which every agent with a failed transaction needs.
 *
 * A request lists only the toolsets it named, so an agent that discovers it
 * needs something else has two ways to get it: reconnect with that toolset in
 * the URL, or find it here and run it through `call_tool`. The second works in
 * every client, including ones that never re-read `tools/list`.
 *
 * These are not SDK methods, so they live outside `ALL_TOOLS` and the parity
 * gate: they add no capability, only reach.
 */
export interface MetaTool {
  name: string
  title: string
  description: string
  inputShape: z.ZodRawShape
  handler: (args: any) => Promise<ToolResponse>
}

const TOOLSET_NAMES = TOOLSETS.map((t) => t.name).filter(
  (n) => n !== 'starter' && n !== 'all',
) as [string, ...string[]]

/** First sentence of a description: enough to choose, short enough to list. */
function summarize(description: string): string {
  const flat = description.replace(/\s+/g, ' ').trim()
  const end = flat.search(/(?<=[.!?])\s/)
  const first = end === -1 ? flat : flat.slice(0, end)
  return first.length > 240 ? `${first.slice(0, 237)}…` : first
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1)
}

/** Rank tools against a free-text query. Names weigh most, then titles. */
function score(tool: ToolDef, terms: string[]): number {
  const name = words(tool.name.replace(/_/g, ' '))
  const title = words(tool.title)
  const body = words(tool.description)
  let total = 0
  for (const term of terms) {
    if (name.some((w) => w.startsWith(term))) total += 5
    if (title.some((w) => w.startsWith(term))) total += 3
    if (body.some((w) => w.startsWith(term))) total += 1
  }
  return total
}

/**
 * Validate `args` against a tool's input schema exactly as a direct call
 * would, so `call_tool` is never a way around it.
 */
function validate(tool: ToolDef, args: unknown): unknown {
  const parsed = z.object(tool.inputShape).safeParse(args ?? {})
  if (parsed.success) return parsed.data
  const issues = parsed.error.issues
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ')
  throw new TriexClientError(
    TriexError.ValidationFailed,
    `Invalid arguments for ${tool.name}: ${issues}. describe_tool shows its input schema.`,
  )
}

/**
 * Build the discovery tools over `reachable`: every tool this request may run,
 * which is the whole surface less prepare tools on a read-only server.
 * `run` executes a tool the same way a direct call does (tenant check, error
 * wrapping).
 */
export function metaTools(
  reachable: readonly ToolDef[],
  listed: ReadonlySet<string>,
  run: (tool: ToolDef, args: unknown) => Promise<ToolResponse>,
): MetaTool[] {
  const byName = new Map(reachable.map((t) => [t.name, t]))
  const lookup = (name: string): ToolDef => {
    const tool = byName.get(name)
    if (tool) return tool
    throw new TriexClientError(
      TriexError.ValidationFailed,
      `No tool named "${name}" is available here. Use find_tools to search.`,
    )
  }

  return [
    {
      name: 'find_tools',
      title: 'Find tools',
      description:
        'Search every tool this server offers, including ones not loaded in this session. Returns names, toolsets and one-line summaries. Then use describe_tool for a tool\'s inputs and call_tool to run it, or reconnect with ?toolsets=<toolset> to load that toolset directly. Filter by toolset (e.g. "hauling", "orgs:treasury") or kind ("read" looks, "prepare" builds an unsigned transaction).',
      inputShape: {
        query: z
          .string()
          .optional()
          .describe(
            'Free text, e.g. "cancel order", "who owns this address", "vault withdraw". Omit to list.',
          ),
        toolset: z.enum(TOOLSET_NAMES).optional(),
        kind: z.enum(['read', 'prepare']).optional(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Default 20.'),
      },
      handler: async (args) => {
        const terms = words(String(args.query ?? ''))
        const candidates = reachable.filter(
          (t) =>
            (!args.toolset || toolsetOf(t) === args.toolset) &&
            (!args.kind || t.kind === args.kind),
        )
        const ranked = terms.length
          ? candidates
              .map((t) => ({ t, s: score(t, terms) }))
              .filter((r) => r.s > 0)
              .sort((a, b) => b.s - a.s)
              .map((r) => r.t)
          : candidates
        const limit = args.limit ?? 20
        return ok({
          total: ranked.length,
          tools: ranked.slice(0, limit).map((t) => ({
            name: t.name,
            title: t.title,
            toolset: toolsetOf(t),
            kind: t.kind,
            loaded: listed.has(t.name),
            summary: summarize(t.description),
          })),
          ...(ranked.length > limit
            ? {
                more: `${ranked.length - limit} more; raise limit or narrow the query.`,
              }
            : {}),
        })
      },
    },
    {
      name: 'describe_tool',
      title: 'Describe a tool',
      description:
        'The full description and JSON input schema of any tool find_tools returns, so you can call it with call_tool.',
      inputShape: { name: z.string().describe('A tool name from find_tools.') },
      handler: async (args) => {
        const tool = lookup(String(args.name))
        return ok({
          name: tool.name,
          title: tool.title,
          toolset: toolsetOf(tool),
          kind: tool.kind,
          loaded: listed.has(tool.name),
          description: tool.description,
          inputSchema: z.toJSONSchema(z.object(tool.inputShape), {
            unrepresentable: 'any',
          }),
        })
      },
    },
    {
      name: 'explain_abort',
      title: 'Explain a Move abort',
      description:
        'Turn a failed transaction\'s error (e.g. effects.status.error, "MoveAbort(... ) in command 2") into the abort\'s module, constant name, a readable explanation and its source line. Returns explained:false when the text holds no Move abort.',
      inputShape: {
        error: z
          .string()
          .min(1)
          .describe('The error text from the failed transaction.'),
      },
      handler: async (args) => {
        const detail = explainMoveAbortDetailed(String(args.error))
        return ok(
          detail ? { explained: true, ...detail } : { explained: false },
        )
      },
    },
    {
      name: 'call_tool',
      title: 'Call a tool',
      description:
        'Run any tool by name, including ones not loaded in this session, with the same validation and result as calling it directly. Prepare tools still only build unsigned transactions.',
      inputShape: {
        name: z.string().describe('A tool name from find_tools.'),
        arguments: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("The tool's arguments, per describe_tool."),
      },
      handler: async (args) => {
        try {
          const tool = lookup(String(args.name))
          return await run(tool, validate(tool, args.arguments))
        } catch (e) {
          return fail(e)
        }
      },
    },
  ]
}

/** Used by tests and the token-budget check. */
export const META_TOOL_NAMES = [
  'find_tools',
  'describe_tool',
  'explain_abort',
  'call_tool',
]
