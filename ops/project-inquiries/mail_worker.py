"""Deliver project-form alerts using credentials kept on the private mail worker."""
import argparse
import json
import os
import smtplib
import sqlite3
import ssl
import time
import urllib.request
from contextlib import closing
from email.message import EmailMessage
from email.utils import format_datetime
from datetime import datetime
from pathlib import Path

BUSINESS_MAIL = "chenjiaxin@wenshucha.com"
SUBJECTS = {
    "legal-data-integrators": "裁判資料本地部署",
    "legal-data-integration": "企業法律資料接入",
    "judgment-data-entry": "裁判文書自動錄入",
}
BUDGETS = {
    "pending": "待確認", "under-10k": "1 萬元以下",
    "10k-50k": "1 萬–5 萬元", "50k-plus": "5 萬元以上",
}
DEFAULT_CONFIG = Path.home() / ".config/wsc-project-mail/worker.json"


class FixedEndpoint(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = urllib.request.build_opener(FixedEndpoint())


def api(config, action, body):
    destination = config["url"].rstrip("/") + "/" + action
    request = urllib.request.Request(
        destination, data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + config["token"], "Content-Type": "application/json"},
    )
    with OPENER.open(request, timeout=12) as response:
        return json.load(response)


def compose(sender, job):
    project = SUBJECTS[job["project"]]
    tag = "【測試】" if job["qa"] else ""
    message = EmailMessage()
    message["From"] = sender
    message["To"] = BUSINESS_MAIL
    message["Subject"] = f"{tag}【文書查項目詢價】{project} · {job['id']}"
    message["Date"] = format_datetime(datetime.now().astimezone())
    message["Message-ID"] = "<" + job["id"].lower() + ".inquiry@wenshucha.com>"
    body = [
        f"項目：{project}", f"詢價編號：{job['id']}", f"收到時間：{job['created_at']}",
        f"企業：{job['company']}", f"聯絡郵箱：{job['email']}",
        f"預算：{BUDGETS[job['budget']]}", f"來源：{job['source']}",
        f"活動：{job['campaign'] or '—'}", "", "項目需求", job["need"], "",
        f"項目頁：https://www.wenshucha.com/solutions/{job['project']}/",
    ]
    if job["qa"]:
        body.insert(0, "這是文書查內部驗收測試，請忽略。")
    message.set_content("\n".join(body))
    return message


def smtp_send(config, message):
    with smtplib.SMTP_SSL(config["host"], config["port"], timeout=20, context=ssl.create_default_context()) as smtp:
        smtp.login(config["user"], config["password"])
        refused = smtp.send_message(message, from_addr=config["user"], to_addrs=[BUSINESS_MAIL])
        if refused:
            raise smtplib.SMTPRecipientsRefused(refused)


def deliver(config, ledger):
    job = api(config, "lease", {})["job"]
    if not job:
        return
    body = {"id": job["id"], "lease": job["lease"], "accepted": True}
    prior = ledger.execute("SELECT 1 FROM accepted WHERE id=?", (job["id"],)).fetchone()
    if not prior:
        try:
            smtp = json.loads(Path(config["smtp_config"]).expanduser().read_text())["smtp"]
            smtp_send(smtp, compose(smtp["user"], job))
        except (smtplib.SMTPException, OSError, ValueError, KeyError) as error:
            print("SMTP attempt failed", job["id"], type(error).__name__, flush=True)
            api(config, "finish", dict(body, accepted=False))
            return
        with ledger:
            ledger.execute("INSERT INTO accepted VALUES (?)", (job["id"],))
        print("SMTP accepted", job["id"], flush=True)
    api(config, "finish", body)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    if config["url"] != "https://www.wenshucha.com/api/project-inquiry/internal/mail/":
        raise ValueError("unexpected project mail endpoint")
    with closing(sqlite3.connect(args.config.parent / "accepted.sqlite3")) as ledger:
        ledger.execute("CREATE TABLE IF NOT EXISTS accepted (id TEXT PRIMARY KEY)")
        last_error = None
        while True:
            try:
                deliver(config, ledger)
                last_error = None
            except (OSError, ValueError, KeyError) as error:
                flag = (type(error).__name__, getattr(error, "code", None))
                if flag != last_error:
                    print("Project mail worker:", *flag, flush=True)
                    last_error = flag
                if args.once:
                    raise SystemExit(1)
            if args.once:
                return
            time.sleep(12)


if __name__ == "__main__":
    main()
