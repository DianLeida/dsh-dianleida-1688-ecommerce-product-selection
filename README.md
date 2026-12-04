# dsh-dianleida-1688-product-selection

把店雷达 DianLeiDa MCP 的选品能力挂进 DSH（DeepSeek Harness）的桥接插件。

## 它做什么

DSH 启动时读取店雷达 MCP 的 `tools/list`，按服务端自己的 `inputSchema` 把每个工具注册成 `dld_<工具名>` 形式的原生工具。模型因此可以直接调用选品库、榜单、商品分析、类目、以图搜同款等能力，参数结构永远与服务端一致，不会因为文档过期而拼错字段。

首次同步失败不会让插件崩掉，会保留一个 `dld_sync_tools` 工具供模型重试。

## 安装

### 从 GitHub（本地克隆最稳）

```sh
git clone https://github.com/DianLeida/dsh-dianleida-1688-ecommerce-product-selection
dsh plugin --profile web add "$PWD/dsh-dianleida-1688-ecommerce-product-selection"
```

`github:` 直装会走 git 与 pnpm，在 22 端口被封的网络里会失败；本地克隆用 `link:` 方式安装，改代码下次启动即生效。

### 从 npm

```sh
dsh plugin --profile web add dsh-dianleida-1688-product-selection
```

### 验证装没装上

```sh
dsh --profile web --dump-config
```

配置树里应出现 `id: dianleida-1688` 这一行。看不到就是安装层的问题，不是插件代码的问题。

## 配置

插件不强制配置项，靠环境变量：

| 变量 | 说明 | 默认 |
|---|---|---|
| `DIANLEIDA_MCP_URL` | 店雷达 MCP 的密钥 URL（每个账号独立，形如 `https://.../mcp/<你的key>`） | `https://www.dianleida.net/mcp` |
| `DIANLEIDA_API_KEY` | 需要 Bearer 鉴权时填的密钥 | 无 |

密钥 URL 本身就是凭证，不要写进 `cordis.patch.yml`、日志或共享文件。

启动 DSH 前导出即可：

```sh
export DIANLEIDA_MCP_URL='https://www.dianleida.net/mcp/你的密钥'
npx @deepseek-ai/dsh web
```

## 技能包（Skill 方式）

仓库里附带 `dianleida-skill-v1.1.0.zip`，给只想要「技能说明 + 调用纪律」、不装插件的场景：

1. 解压，得到 `dianleida-skill/` 目录；
2. 整个目录放进 `~/.agents/skills/`；
3. 重启 DSH，在 `/` 命令面板的 Skills 分组里确认出现 `dianleida-skill`。

DSH 只发现 skill 根目录的**直接子目录**，`~/.agents/skills/dianleida-skill/SKILL.md` 能被找到，多套一层就静默失效。

## 工具命名

服务端 `product_search_list` → DSH 里叫 `dld_product_search_list`。这样做的原因：DSH 工具名要求 `^[a-z][a-z0-9_-]*$`，而 MCP 侧的名称大小写与字符不受约束（实测有 `Product Billboard List` 这种写法），统一归一化后再注册，避免注册被拒。

## 实现说明

- 手写最小 Streamable HTTP 客户端：JSON-RPC over POST，同时兼容 `application/json` 与 `text/event-stream` 两种响应，自动携带 `Mcp-Session-Id`。
- 不依赖 `@modelcontextprotocol/sdk`，也不依赖 `@deepseek-ai/dsh-tools`，纯 JS 无构建步骤——从 git 安装时用户不需要开 `allowBuilds`。
- 注册走 `ctx.tools.register`，插件卸载时 DSH 自动回收，无需手动注销。

## 已知限制

- MCP 返回的图片（`type: image`）只保留占位说明，不把 base64 塞进上下文，避免一次选品把 token 打爆。需要图请让上游工具返回图片 URL。
- 工具清单在插件启动时快照一次；服务端热更新工具后，调 `dld_sync_tools` 重新同步。

## 许可

MIT
