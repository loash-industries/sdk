import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { MOVE_ABORT_CATALOG } from '@trinaryex/sdk'
import { z } from 'zod'
import { preparedOutputShape } from './prepare.js'
import { toJsonText } from './result.js'
import { TOOLSETS } from './toolsets.js'

/**
 * Static reference data, read on demand rather than paid for in every
 * `tools/list`. None of it needs the caller's key or the network.
 */
export const RESOURCES = [
  {
    name: 'prepared-transaction-schema',
    uri: 'triex://schemas/prepared-transaction',
    title: 'Prepared transaction schema',
    description:
      'The full JSON Schema of what every prepare_* tool returns. tools/list advertises a compact form of it.',
    read: () => z.toJSONSchema(z.object(preparedOutputShape)),
  },
  {
    name: 'toolsets',
    uri: 'triex://toolsets',
    title: 'Toolsets',
    description:
      'Every toolset you can name in ?toolsets=, with what it covers.',
    read: () => ({ toolsets: TOOLSETS }),
  },
  {
    name: 'move-abort-catalog',
    uri: 'triex://reference/move-aborts',
    title: 'Move abort catalog',
    description:
      'Every abort code the Trinary Exchange and Armature contracts declare, by module and code, with a readable label and source line. explain_abort looks one up for you.',
    read: () => MOVE_ABORT_CATALOG,
  },
] as const

export function registerResources(server: McpServer): void {
  for (const r of RESOURCES) {
    server.registerResource(
      r.name,
      r.uri,
      {
        title: r.title,
        description: r.description,
        mimeType: 'application/json',
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: toJsonText(r.read()),
          },
        ],
      }),
    )
  }
}
