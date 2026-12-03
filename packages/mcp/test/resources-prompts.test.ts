import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createContext } from '../src/context.js'
import { META_TOOL_NAMES } from '../src/discovery.js'
import { loadConfig } from '../src/env.js'
import { PROMPTS } from '../src/prompts.js'
import { ALL_TOOLS } from '../src/registry.js'
import { RESOURCES } from '../src/resources.js'
import { createServer } from '../src/server.js'

const config = loadConfig({ TRIEX_MCP_MODE: 'prepare' } as NodeJS.ProcessEnv)

async function connect() {
  const server = createServer(createContext('k', config, {} as any))
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}

const ABORT = `MoveAbort(MoveLocation { module: ModuleId { address: dbf259ed, name: Identifier("order_info") }, function: 3, instruction: 45, function_name: Some("place_order") }, 5) in command 0`

describe('resources', () => {
  it('lists and reads every resource as JSON, without a network', async () => {
    const client = await connect()
    const { resources } = await client.listResources()
    expect(resources.map((r) => r.uri).sort()).toEqual(
      RESOURCES.map((r) => r.uri).sort(),
    )
    for (const r of RESOURCES) {
      const res = await client.readResource({ uri: r.uri })
      const text = (res.contents[0] as { text: string }).text
      expect(() => JSON.parse(text)).not.toThrow()
    }
  })

  it('publishes the full prepared-transaction schema', async () => {
    const client = await connect()
    const res = await client.readResource({
      uri: 'triex://schemas/prepared-transaction',
    })
    const schema = JSON.parse((res.contents[0] as { text: string }).text)
    expect(schema.properties.intent.properties).toHaveProperty('worstCaseSpend')
  })
})

describe('prompts', () => {
  const known = new Set([...ALL_TOOLS.map((t) => t.name), ...META_TOOL_NAMES])

  it.each(PROMPTS.map((p) => [p.name, p] as const))(
    '%s names only tools that exist, and mentions each',
    (_name, p) => {
      const args = Object.fromEntries(
        Object.keys(p.argsShape).map((k) => [k, 'x']),
      )
      const text = [
        p.render(args),
        p.render({ ...args, role: 'lister' }),
        p.render({ ...args, role: 'hauler' }),
      ].join('\n')
      for (const tool of p.tools) {
        expect([tool, known.has(tool)]).toEqual([tool, true])
        expect([tool, text.includes(tool)]).toEqual([tool, true])
      }
    },
  )

  it('renders through the server with arguments', async () => {
    const client = await connect()
    const { prompts } = await client.listPrompts()
    expect(prompts.map((p) => p.name)).toEqual(PROMPTS.map((p) => p.name))
    const res = await client.getPrompt({
      name: 'trade-an-item',
      arguments: { item: 'Feldspar', side: 'buy' },
    })
    const text = (res.messages[0]!.content as { text: string }).text
    expect(text).toContain('buy Feldspar')
    expect(text).toContain('prepare_limit_order')
  })
})

describe('explain_abort', () => {
  it('translates a Move abort', async () => {
    const client = await connect()
    const res: any = await client.callTool({
      name: 'explain_abort',
      arguments: { error: ABORT },
    })
    expect(res.structuredContent).toMatchObject({
      explained: true,
      module: 'order_info',
      code: 5,
      constant: 'EPOSTOrderCrossesOrderbook',
    })
  })

  it('says so when the text holds no abort', async () => {
    const client = await connect()
    const res: any = await client.callTool({
      name: 'explain_abort',
      arguments: { error: 'InsufficientGas' },
    })
    expect(res.structuredContent).toEqual({ explained: false })
  })
})
