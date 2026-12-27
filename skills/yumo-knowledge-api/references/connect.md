# 连接浮光笔记

将整个 `yumo-knowledge-api` 目录复制到目标项目的 `.agents/skills/`（Codex）或 `.claude/skills/`（Claude Code）。若已有同名技能先核对再更新。Skill 只提供操作说明，仍需连接 MCP。

1. 在桌面浮光笔记「我的 → 通用 → 笔记 MCP」开启本地 HTTP 服务。
2. 在「客户端授权」添加专用客户端，选定知识库与操作权限。读取包含已保存草稿。追加需要「读写」，小记另行授权。点击「生成密钥」后当次复制专属地址或配置，关闭后需重置才能重新取得密钥。
3. 通过客户端私有设置合并以下对应片段，将占位符替换为完整专属地址。不要将实际密钥提交到仓库或粘贴到对话。HTTP 服务只监听本机，使用时保持浮光笔记运行。

## Codex

在用户级 `~/.codex/config.toml` 合并如下配置，已有同名表时更新对应项。

```toml
[mcp_servers.yuji-notes]
url = "<浮光笔记专属地址>"
```

## Claude Code

在 MCP 配置中合并以下 JSON。项目级 `.mcp.json` 可使用环境变量引用，确保变量仅在本机设置。

```json
{
  "mcpServers": {
    "yuji-notes": {
      "type": "http",
      "url": "${YUMO_MCP_URL}"
    }
  }
}
```

## 验证与排错

重新加载客户端，查看工具列表。可在用户授权后用 `search_libraries` 或仅小记授权时的 `list_memo_tags` 做只读检查。未列出的工具可能未获授权。HTTP 404 时核对端口和密钥是否已重置或撤销。不要回退到全库地址。

使用本地源码的 stdio 客户端需 Node.js 24 和已安装依赖的浮光笔记项目。在该项目根目录启动 `npm run --silent mcp:notes`，仅在对应客户端进程设置 `YUMO_MCP_KEY` 为复制的密钥。不要省略该变量，旧版无密钥入口拥有全库读取权限。

参考 [Codex MCP](https://developers.openai.com/codex/mcp/)、[Codex Skills](https://developers.openai.com/codex/skills/)、[Claude Code MCP](https://code.claude.com/docs/en/mcp) 和 [Claude Code Skills](https://code.claude.com/docs/en/skills)。
