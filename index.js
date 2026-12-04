// dsh-dianleida-1688 · 店雷达 1688 选品 MCP → DSH 工具桥接插件
//
// 设计要点：
// 1. 不写死工具名与参数。启动后从店雷达 MCP 的 tools/list 拉取真实工具清单，
//    用服务端自己的 inputSchema 注册成 dld_<tool> 形式的 DSH 原生工具，
//    因此 MCP 侧新增/改名工具时插件无需改代码。
// 2. 手写最小 Streamable HTTP 客户端（fetch + SSE 解析），不依赖 MCP SDK，
//    保证从 git 安装时无需任何构建脚本。
// 3. 首次同步失败不会让插件崩掉，仍会注册 dld_sync_tools 供模型重试。

export const name = 'dianleida-1688'
export const inject = ['tools']

const DEFAULT_ENDPOINT = 'https://www.dianleida.net/mcp'
const PROTOCOL_VERSION = '2025-06-18'
const CLIENT_INFO = { name: 'dsh-dianleida-1688', version: '1.1.0' }

class DldMcpClient {
  constructor({ endpoint, apiKey, timeout = 30000 }) {
    this.endpoint = endpoint
    this.apiKey = apiKey || null
    this.timeout = timeout
    this.sessionId = null
    this.nextId = 1
    this.ready = null
  }

  headers() {
    const h = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    }
    if (this.sessionId) h['mcp-session-id'] = this.sessionId
    if (this.apiKey) h.authorization = `Bearer ${this.apiKey}`
    return h
  }

  async post(body, { notify = false, expectId = null } = {}) {
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeout),
    })

    const sid = res.headers.get('mcp-session-id')
    if (sid) this.sessionId = sid

    if (notify) {
      if (!res.ok) throw new Error(`HTTP ${res.status}（通知发送失败）`)
      return null
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      const msg = `HTTP ${res.status}${detail ? '：' + detail.slice(0, 200) : ''}`
      if (res.status === 401 || res.status === 403) {
        throw new Error(`${msg}（密钥无效或未授权，请检查 DIANLEIDA_MCP_URL / DIANLEIDA_API_KEY）`)
      }
      throw new Error(msg)
    }

    const contentType = res.headers.get('content-type') || ''
    if (contentType.includes('text/event-stream')) {
      return this.readSse(res, expectId)
    }

    const text = await res.text()
    if (!text) return null
    try {
      return JSON.parse(text)
    } catch {
      throw new Error('服务端返回的不是合法 JSON')
    }
  }

  async readSse(res, expectId = null) {
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let data = []
    let fallback = null

    const flush = () => {
      if (!data.length) return null
      let parsed = null
      try {
        parsed = JSON.parse(data.join('\n'))
      } catch {
        parsed = null
      }
      data = []
      if (!parsed) return null
      if (expectId !== null && parsed.id === expectId) return parsed
      if (!fallback) fallback = parsed
      return null
    }

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line === '') {
          const hit = flush()
          if (hit) {
            await reader.cancel().catch(() => {})
            return hit
          }
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).trimStart())
        }
      }
    }

    const tail = flush()
    if (tail) return tail
    if (fallback) return fallback
    throw new Error('SSE 响应中没有可解析的 JSON-RPC 消息')
  }

  async initialize() {
    const id = this.nextId++
    const r = await this.post(
      {
        jsonrpc: '2.0',
        id,
        method: 'initialize',
        params: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: CLIENT_INFO,
        },
      },
      { expectId: id },
    )
    if (r?.error) throw new Error(r.error.message || '初始化被拒绝')
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { notify: true })
    if (!this.sessionId) {
      this.sessionId = r?.result?.sessionId || null
    }
    return r?.result
  }

  ensureReady() {
    if (!this.ready) {
      this.ready = this.initialize().catch((err) => {
        this.ready = null
        throw err
      })
    }
    return this.ready
  }

  async listTools() {
    await this.ensureReady()
    const id = this.nextId++
    const r = await this.post(
      { jsonrpc: '2.0', id, method: 'tools/list', params: {} },
      { expectId: id },
    )
    if (r?.error) throw new Error(r.error.message || 'tools/list 失败')
    return r?.result?.tools ?? []
  }

  async callTool(toolName, args) {
    await this.ensureReady()
    const id = this.nextId++
    const r = await this.post(
      {
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: toolName, arguments: args ?? {} },
      },
      { expectId: id },
    )
    if (r?.error) throw new Error(r.error.message || `调用 ${toolName} 失败`)
    return r?.result
  }
}

function toToolId(rawName) {
  const cleaned = String(rawName)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
  return `dld_${cleaned || 'tool'}`
}

function renderResult(result) {
  if (!result) return '（服务端没有返回内容）'
  if (typeof result === 'string') return result

  const parts = []
  const content = Array.isArray(result.content) ? result.content : []
  for (const item of content) {
    if (!item || typeof item !== 'object') continue
    if (item.type === 'text' && typeof item.text === 'string') {
      parts.push(item.text)
    } else if (item.type === 'image') {
      parts.push(`[图片 ${item.mimeType || 'image'}：base64 已省略]`)
    } else if (item.type === 'resource') {
      parts.push(item.resource?.text || item.resource?.uri || '[resource]')
    } else {
      parts.push(JSON.stringify(item))
    }
  }

  if (!parts.length && result.structuredContent) {
    parts.push(JSON.stringify(result.structuredContent, null, 2))
  }

  const text = parts.join('\n\n') || '（服务端没有返回内容）'
  return result.isError ? `店雷达 MCP 返回错误：${text}` : text
}

export function apply(ctx, config = {}) {
  const endpoint =
    (config && (config.endpoint || config.url)) ||
    process.env.DIANLEIDA_MCP_URL ||
    DEFAULT_ENDPOINT
  const apiKey = (config && config.apiKey) || process.env.DIANLEIDA_API_KEY || null

  const client = new DldMcpClient({ endpoint, apiKey })
  const registered = new Set()

  async function syncTools() {
    const tools = await client.listTools()
    let added = 0
    for (const tool of tools) {
      if (!tool || typeof tool.name !== 'string' || !tool.name) continue
      const toolId = toToolId(tool.name)
      if (registered.has(toolId)) continue

      const parameters =
        tool.inputSchema && typeof tool.inputSchema === 'object'
          ? tool.inputSchema
          : { type: 'object', properties: {}, additionalProperties: true }

      const description =
        [tool.title, tool.description].filter(Boolean).join(' —— ') ||
        `店雷达 MCP 工具 ${tool.name}`

      ctx.tools.register({
        name: toolId,
        description,
        parameters,
        execute: async (args) => {
          try {
            return renderResult(await client.callTool(tool.name, args ?? {}))
          } catch (err) {
            return `店雷达 MCP 调用失败：${err.message}`
          }
        },
      })

      registered.add(toolId)
      added += 1
    }
    return { added, total: tools.length, endpoint }
  }

  ctx.tools.register({
    name: 'dld_sync_tools',
    description:
      '重新从店雷达 MCP 同步工具清单。当 dld_ 前缀的工具缺失、或调用报错时，先运行本工具重试。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    execute: async () => {
      try {
        const r = await syncTools()
        return `同步完成：新增 ${r.added} 个工具，服务端共 ${r.total} 个（endpoint: ${r.endpoint}）`
      } catch (err) {
        return `同步失败：${err.message}`
      }
    },
  })

  syncTools().catch((err) => {
    try {
      ctx.logger?.warn?.(`店雷达工具首次同步失败：${err.message}；可调用 dld_sync_tools 重试`)
    } catch {
      // 日志不可用时静默降级，工具层会通过 dld_sync_tools 暴露错误
    }
  })
}
