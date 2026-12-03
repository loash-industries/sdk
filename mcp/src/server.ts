import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { TriexClientError, TriexError } from '@trinaryex/sdk'
import type { RequestContext } from './context.js'
import { preparedOutputListedShape } from './prepare.js'
import { fail } from './result.js'
import { metaTools } from './discovery.js'
import { SERVER_INSTRUCTIONS } from './instructions.js'
import { registerPrompts } from './prompts.js'
import { registerResources } from './resources.js'
import { toolsForMode } from './registry.js'
import { selectTools } from './toolsets.js'
import type { ToolDef } from './tools/types.js'
import { packageVersion } from './version.js'

/**
 * Refuse a call naming a world other than the one the request is scoped to:
 * whoever wrote the URL chose the world, and a tool argument can't leave it.
 */
function assertTenant(ctx: RequestContext, args: { tenant?: unknown }): void {
  if (ctx.tenant === undefined || args?.tenant === undefined) return
  if (String(args.tenant).trim().toLowerCase() === ctx.tenant) return
  throw new TriexClientError(
    TriexError.ValidationFailed,
    `This server is called for tenant "${ctx.tenant}"; "${String(args.tenant)}" is not available. Leave tenant out.`,
  )
}

/**
 * Build an MCP server bound to one request's context.
 *
 * In stateless HTTP mode a server instance is created per request, so the
 * caller's credentials live in this closure and nowhere else — there is no
 * shared registry a second tenant could read them out of.
 */
export function createServer(ctx: RequestContext): McpServer {
  const server = new McpServer(
    { name: '@trinaryex/mcp', version: packageVersion() },
    { instructions: SERVER_INSTRUCTIONS },
  )

  // Everything this request may run (prepare tools only off a read-only
  // server), and the part of it the request's toolsets list.
  const reachable = toolsForMode(ctx.config.mode)
  const listed = selectTools(reachable, ctx.toolsets, ctx.config.mode)
  const listedNames = new Set(listed.map((t) => t.name))

  const run = async (tool: ToolDef, args: any) => {
    try {
      assertTenant(ctx, args)
      return await tool.handler(ctx, args)
    } catch (e) {
      return fail(e)
    }
  }

  for (const tool of listed) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputShape,
        // Prepare tools share one envelope, so they declare it; read tools
        // return structuredContent without a declared schema.
        ...(tool.kind === 'prepare'
          ? { outputSchema: preparedOutputListedShape }
          : {}),
        // No annotations.title: it would repeat the top-level title on
        // every tool.
        annotations: {
          // Both kinds are read-only with respect to the world: prepare tools
          // build bytes and submit nothing. The act boundary lives in the
          // caller, at signing time.
          readOnlyHint: true,
          openWorldHint: true,
        },
      },
      (args: any) => run(tool, args) as any,
    )
  }

  // Always listed, whatever the toolsets: they are how an agent reaches the
  // tools its toolsets left out.
  for (const meta of metaTools(reachable, listedNames, run)) {
    server.registerTool(
      meta.name,
      {
        title: meta.title,
        description: meta.description,
        inputSchema: meta.inputShape,
        annotations: {
          readOnlyHint: true,
          openWorldHint: meta.name === 'call_tool',
        },
      },
      (args: any) => meta.handler(args) as any,
    )
  }

  registerResources(server)
  registerPrompts(server)

  return server
}
