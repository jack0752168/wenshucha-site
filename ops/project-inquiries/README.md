# 企业项目询价与回款

公开入口为 `/api/project-inquiry`。服务仅监听 127.0.0.1:8794，独立于检索、类案研究和 MCP。网站发布使用项目原有的脚本。发布新入口前先在服务器安装本目录下的 `server.py` 与 systemd unit。

- `server.py` 安装至 `/opt/wsc-project-inquiries/server.py`
- `mail_queue.py` 安装至同一目录。邮件接口使用独立令牌，通过权限 0600 的 `/etc/wsc-project-inquiries.env` 提供 `WSC_PROJECT_MAIL_TOKEN`。
- `wsc-project-inquiries.service` 安装至 `/etc/systemd/system/`
- 执行 `systemctl daemon-reload` 和 `systemctl enable --now wsc-project-inquiries.service`
- SQLite 位于系统服务的 StateDirectory。询价联系方式和回单仅供授权人员读取。正式环境备份请使用 SQLite 在线备份，避免在写入时直接复制数据库文件。

以下命令只在有后台授权的服务器会话执行。

```bash
python3 /opt/wsc-project-inquiries/server.py summary
python3 /opt/wsc-project-inquiries/server.py summary --date YYYY-MM-DD
python3 /opt/wsc-project-inquiries/server.py list
python3 /opt/wsc-project-inquiries/server.py stage WSC-ID quoted
python3 /opt/wsc-project-inquiries/server.py stage WSC-ID contracted --contract CONTRACT-ID
python3 /opt/wsc-project-inquiries/server.py payment WSC-ID --reference SETTLEMENT-ID --amount 12000.00 --date YYYY-MM-DD --evidence /root/private/receipt.pdf
python3 /opt/wsc-project-inquiries/server.py receipts WSC-ID
```

- `summary` 按项目、来源和活动汇总询价、报价或签约、累计已收金额和扣除退款后净额。`--date` 只统计新加坡时区当天新建的询价，付款列是这些询价的累计回款。金额单位为人民币分。只将已取得银行或支付渠道已入账凭证的款项登记为回款，报价、签约、开票均不自动增加回款。
- 以独立项目 ID `legal-data-integrators`、`legal-data-integration` 和 `judgment-data-entry` 区分本地部署、法律数据接入和裁判文书录入。微信、电话及邮箱直达咨询应以独立的可核回执对账。
- `payment` 保存凭证、校验值和唯一的入账流水号，重复登记相同流水不叠加。退款用不同的退款流水号和负金额。此流程由业务人员核实银行、微信或其他渠道后操作，没有自动查账或收款。
- 营销链接指向具体落地页，可加 `utm_source` 和 `utm_campaign`，来源仅按可取得的链接标签、引荐和会话来源归因。
- 验收使用 `wsc_qa=1`，再在 CLI 命令中加 `--qa`。QA 对账使用虚构凭证，业务报表默认排除 QA。汇总可以交接给 SEO 对话，联系方式和回单不随汇总发布。

## 邮件提醒

表单与待发送通知在同一笔事务中保存。私有 Mac mini 上的
`com.wenshucha.project-mail` 读取通知，只向商用邮箱
`chenjiaxin@wenshucha.com` 发信。它复用已配置的企业邮箱 SMTP，
SMTP 凭据留在私有主机。队列在服务或网络中断时保留，失败尝试延迟重试。
工作端保留 SMTP 受理的编号，以便回执暂时失败时只重传回执。

- `mail-status` 查看近 50 笔通知的队列、尝试及 SMTP 受理时间。
- 公网 QA 不发信。邮箱验收时，可在服务器运行 `queue-qa-mail WSC-ID`
  为明确选中的测试询价排发一封带「測試」标记的邮件。
- 邮件受理与实际收件分开验收。正式线索与回款仍以询价台账核对。
