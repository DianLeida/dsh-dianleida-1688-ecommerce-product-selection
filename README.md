# dsh-dianleida-1688-product-selection

把 [店雷达 DianLeiDa](https://www.dianleida.net) 的 1688 选品能力挂进 DSH（DeepSeek Harness）的**桥接插件**。

装好后模型可以直接调 `dld_product_search_list`、`dld_product_billboard_list`、`dld_image_search` 这类原生工具，参数结构由服务端 `inputSchema` 决定，不会因为文档过期拼错字段。

> 想要「怎么选品、怎么问、结果怎么展示」的说明，装插件之外也建议配上配套技能包：**[dianleida-skill](https://github.com/DianLeida/dianleida-skill)**。插件负责把工具挂上来，技能负责让模型用对工具，两者互补。

## 它做什么

DSH 启动时读取店雷达 MCP 的 `tools/list`，按服务端自己的 `inputSchema` 把每个工具注册成 `dld_<工具名>` 形式的 DSH 原生工具。

- 不写死工具名和参数，服务端新增或改名工具时插件不用改代码
- 首次同步失败不会让插件崩掉，会保留一个 `dld_sync_tools` 工具供模型重试
- 不依赖 `@modelcontextprotocol/sdk`，纯 ESM，无构建步骤

## 前置条件

1. Node.js `^22.19 || >=24`
2. 本机有可用的 `git`（`git --version` 能跑）
3. 一个已开通的店雷达 MCP 服务地址

## 安装

### 从 GitHub

```bash
git clone https://github.com/DianLeida/dsh-dianleida-1688-ecommerce-product-selection
```

然后在 DSH 客户端的插件管理入口添加该本地目录，或：

```bash
dsh plugin add "$PWD/dsh-dianleida-1688-ecommerce-product-selection"
```

`dsh plugin add` 内部用 pnpm 解析并落盘，需要两个系统条件：`git` 在 PATH 里、且进程有权限创建符号链接（Windows 需开启「开发者模式」或以管理员运行，macOS/Linux 一般无需处理）。任一条不满足会分别报 `ERR_PNPM_GIT_RESOLVE_FAILED`（找不到 git）或 `EBADF ... symlink`（建不了符号链接）。

### 手动安装（pnpm 走不通时）

不需要 pnpm。DSH 加载插件只看两件事：文件在 `node_modules` 里，包名登记在 profile 的 bundles 列表里。

1. 把 `package.json`、`index.js`、`cordis.patch.yml` 复制到
   `<profile 目录>/node_modules/dsh-dianleida-1688-product-selection/`
2. 打开 `<profile 目录>/package.json`，在 `dsh.profile.bundles` 数组里加一项
   `"dsh-dianleida-1688-product-selection"`
3. 重启客户端

profile 目录：Windows 为 `%USERPROFILE%\.dsh\profiles\<profile>`，macOS/Linux 为 `~/.dsh/profiles/<profile>`。profile 名以客户端实际创建的那个为准（桌面客户端通常是 `desktop`，CLI 通常是 `web`）。

注意：桌面客户端的 profile 由 Electron 进程独占管理，`dsh --profile <名字> --dump-config` 会被拒绝，只能看客户端界面里插件是否出现在列表里。

## 配置

插件不强制配置项，靠环境变量：

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `DIANLEIDA_MCP_URL` | 店雷达 MCP 的接入地址（每个账号独立，形如 `https://.../mcp/<你的key>`） | `https://www.dianleida.net/mcp` |
| `DIANLEIDA_API_KEY` | 需要 Bearer 鉴权时填的密钥 | 无 |

密钥本身就是凭证，不要写进 `cordis.patch.yml`、日志或共享文件。

## 工具命名

服务端 `product_search_list` → DSH 里叫 `dld_product_search_list`。

DSH 工具名要求 `^[a-z][a-z0-9_-]*$`，而 MCP 侧名称的大小写与字符不受约束（有 `Product Billboard List` 这种写法），统一归一化后再注册，避免注册被拒。

## 已知限制

- MCP 返回的图片（`type: image`）只保留占位说明，不把 base64 塞进上下文。需要图请让上游工具返回图片 URL。
- 工具清单在插件启动时快照一次；服务端热更新工具后，调 `dld_sync_tools` 重新同步。
- 仅适用于 DSH。其他客户端请直接用技能包或 MCP 服务。
- 未发布到 npm，只能从 git 或本地目录安装。

## 许可

MIT，见 [LICENSE](./LICENSE)。

## 链接

- 官网：<https://www.dianleida.net>
- MCP 文档：<https://www.dianleida.net/mcp/docs/>
- 开通 / 充值：<https://www.dianleida.net/mcp/buy/>
- 配套技能包：[dianleida-skill](https://github.com/DianLeida/dianleida-skill)
