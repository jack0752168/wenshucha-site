# 文书查 MCP OAuth gateway

新增资源入口：`https://mcp.wenshucha.com/chatgpt/mcp`。
原 `https://mcp.wenshucha.com/mcp` 的 API Key 接入不变。

OAuth authorization code + S256 PKCE、DCR、刷新轮换和撤销。
生产默认不宣告 CIMD：.235 实测拉取 ChatGPT 元数据超时。ChatGPT/Claude 均可使用 DCR；不把未通过的 CIMD 当成已支持。CIMD 代码须在外网与平台身份验证通过后才可显式启用。
所有调用仍在原 MCP 服务鉴权、计额、退款；授权不创建新套餐或延长到期日。
授权表单仅在本站输入原 Key，密钥加密保存，不放在 URL、客户端元数据或日志中。

## 部署

- `.235`: `/opt/wsc-oauth/gateway.mjs`, systemd `wsc-oauth.service`, loopback `18320`。
- 状态与加密密钥：`/var/lib/wsc-oauth/`，专用系统用户，目录0700，文件0600。备份需同时保存 `state.json` 和 `encryption.key`，仅备份其中一个无法恢复授权。
- 代理原有上游 `127.0.0.1:18304/mcp`，无需重启 mini MCP/ES。
- nginx 路由：`/etc/wsc-wechat-kf-verify/oauth.nginx.inc`，由现有 optional include 加载；不改两份会被自愈刷回的主配置。
- 安装脚本 `deploy.sh`，运行前将本目录四个部署文件上传至 `/tmp/wsc-oauth-release/`。
- 升级只重启 OAuth 服务；客户端注册、access、refresh 持久化，未完成授权代码需重新连接。

回退：删除 OAuth include，`nginx -t` 后平滑 reload，停止 `wsc-oauth.service`。旧 `/mcp` 始终保留。

## 验收

`node oauth/test.mjs` 使用隔离假上游验证 PKCE、CSRF、客户端/回调/资源绑定、重启、刷新轮换、重用撤销、撤销、SSRF与原账号转发。
`node oauth/live-check.mjs` 可验证公网 OAuth、真实检索与正文。仅通过环境变量传测试 Key，输出不含密钥或 token。QA User-Agent 明确标记，不能混作客户使用量。

服务协议通过不等于每个聊天 App 已在用户账号内验收；客户账号的最终授权结果需分开记录。
