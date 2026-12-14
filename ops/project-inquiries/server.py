"""First-party project inquiries and operator-reconciled receipts."""
import argparse
import hashlib
import json
import os
import re
import secrets
import sqlite3
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from time import monotonic

import mail_queue

PROJECTS = {"legal-data-integrators", "legal-data-integration", "judgment-data-entry"}
BUDGETS = {"pending", "under-10k", "10k-50k", "50k-plus"}
STAGES = ("new", "qualified", "quoted", "contracted", "delivered", "closed")
SOURCES = set("direct internal unknown referral wechat baidu bing google zhihu baijiahao deepseek kimi doubao yuanbao qwen chatgpt workbuddy so sogou 360 quark xiaohongshu".split())
ORIGIN = "https://www.wenshucha.com"
PATH = "/api/project-inquiry"
MAIL_PATH = PATH + "/internal/mail/"
LOCAL_TZ = timezone(timedelta(hours=8))

SCHEMA = """
CREATE TABLE IF NOT EXISTS inquiries (
    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, digest TEXT NOT NULL,
    created_at TEXT NOT NULL, project TEXT NOT NULL, company TEXT NOT NULL,
    email TEXT NOT NULL, need TEXT NOT NULL, budget TEXT NOT NULL,
    source TEXT NOT NULL, campaign TEXT NOT NULL, qa INTEGER NOT NULL,
    stage TEXT NOT NULL DEFAULT 'new', contract TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS payments (
    reference TEXT PRIMARY KEY, inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
    fen INTEGER NOT NULL CHECK(fen != 0), paid_on TEXT NOT NULL,
    evidence_sha256 TEXT NOT NULL, evidence BLOB NOT NULL, recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stage_events (
    inquiry_id TEXT NOT NULL REFERENCES inquiries(id), changed_at TEXT NOT NULL,
    stage TEXT NOT NULL, contract TEXT
);
CREATE INDEX IF NOT EXISTS payments_inquiry ON payments(inquiry_id);
CREATE INDEX IF NOT EXISTS stages_inquiry ON stage_events(inquiry_id,stage);
"""


def now():
    return datetime.now(LOCAL_TZ).isoformat(timespec="seconds")


def database():
    state = Path(os.environ.get("STATE_DIRECTORY", "/var/lib/wsc-project-inquiries"))
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(state / "inquiries.sqlite3", timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript(SCHEMA)
    db.executescript(mail_queue.SCHEMA)
    return db


def parse(data):
    if not isinstance(data, dict) or data.get("consent") is not True or data.get("website"):
        raise ValueError("consent")
    fields = {}
    for key, low, high in (
        ("request_id", 36, 36), ("project", 1, 40), ("company", 2, 100),
        ("email", 5, 160), ("need", 10, 800), ("budget", 1, 20),
    ):
        value = data.get(key)
        if not isinstance(value, str) or not low <= len(value.strip()) <= high or "\x00" in value:
            raise ValueError(key)
        fields[key] = value.strip()
    if not re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", fields["request_id"]):
        raise ValueError("request_id")
    if fields["project"] not in PROJECTS or fields["budget"] not in BUDGETS:
        raise ValueError("project or budget")
    if not re.fullmatch(r"[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+", fields["email"]):
        raise ValueError("email")
    source = data.get("source")
    campaign = data.get("campaign")
    fields["source"] = source if isinstance(source, str) and source in SOURCES else "unknown"
    fields["campaign"] = campaign if isinstance(campaign, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,48}", campaign) else ""
    fields["qa"] = int(data.get("qa") is True)
    return fields


class RequestConflict(Exception):
    pass


def save_inquiry(db, fields):
    digest = hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()
    with db:
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute(
            "SELECT id,digest FROM inquiries WHERE request_id=?", (fields["request_id"],)
        ).fetchone()
        if existing:
            if existing["digest"] != digest:
                raise RequestConflict()
            return existing["id"]
        record = dict(fields, id="WSC-" + secrets.token_hex(8).upper(), digest=digest, created_at=now())
        db.execute(
            """INSERT INTO inquiries
               (id,request_id,digest,created_at,project,company,email,need,budget,source,campaign,qa)
               VALUES (:id,:request_id,:digest,:created_at,:project,:company,:email,:need,
                       :budget,:source,:campaign,:qa)""", record
        )
        if not record["qa"]:
            mail_queue.enqueue(db, record["id"])
        return record["id"]


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    windows = {}

    def setup(self):
        self.request.settimeout(7)
        super().setup()

    def log_message(self, *_args):
        pass

    def reply(self, status, **body):
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        self.reply(405, error="method") if self.path == PATH else self.reply(404, error="path")

    def do_POST(self):
        if self.path in (MAIL_PATH + "lease", MAIL_PATH + "finish"):
            return self.do_mail()
        if self.path != PATH:
            return self.reply(404, error="path")
        if self.headers.get("Origin") != ORIGIN:
            return self.reply(403, error="origin")
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, error="content_type")
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 12288:
                return self.reply(413, error="size")
            fields = parse(json.loads(self.rfile.read(length)))
        except (ValueError, UnicodeError, TimeoutError):
            return self.reply(400, error="invalid")
        client = self.headers.get("X-Project-Client", self.client_address[0])
        instant = monotonic()
        self.windows = {key: entry for key, entry in self.windows.items() if entry[0] > instant}
        end, count = self.windows.get(client, (instant + 3600, 0))
        if count >= 24 or (len(self.windows) >= 10000 and client not in self.windows):
            return self.reply(429, error="rate")
        self.windows[client] = end, count + 1
        try:
            with closing(database()) as db:
                inquiry_id = save_inquiry(db, fields)
        except RequestConflict:
            return self.reply(409, error="conflict")
        except sqlite3.Error as error:
            print(type(error).__name__, getattr(error, "sqlite_errorname", ""), flush=True)
            return self.reply(503, error="storage")
        return self.reply(200, inquiry_id=inquiry_id)

    def do_mail(self):
        token = os.environ.get("WSC_PROJECT_MAIL_TOKEN", "")
        key = self.headers.get("Authorization", "").encode()
        if not token or not secrets.compare_digest(key, ("Bearer " + token).encode()):
            return self.reply(401, error="auth")
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, error="content_type")
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 1024:
                return self.reply(413, error="size")
            data = json.loads(self.rfile.read(length))
            with closing(database()) as db:
                if self.path.endswith("/lease"):
                    return self.reply(200, job=mail_queue.lease(db))
                accepted = mail_queue.finish(db, data)
                return self.reply(200 if accepted else 409, acknowledged=accepted)
        except (ValueError, UnicodeError, TimeoutError):
            return self.reply(400, error="invalid")
        except sqlite3.Error as error:
            print(type(error).__name__, getattr(error, "sqlite_errorname", ""), flush=True)
            return self.reply(503, error="storage")


def payment(db, args):
    if not re.fullmatch(r"-?[0-9]{1,10}(?:\.[0-9]{1,2})?", args.amount):
        raise ValueError("amount must be in CNY with at most two decimal places")
    fen = int(Decimal(args.amount) * 100)
    paid_on = date.fromisoformat(args.date).isoformat()
    if not fen or paid_on > now()[:10] or not re.fullmatch(r"[A-Za-z0-9_.:-]{3,96}", args.reference):
        raise ValueError("invalid reference, zero amount, or future settlement date")
    with Path(args.evidence).open("rb") as stream:
        evidence = stream.read(8 * 1024 * 1024 + 1)
    if not 0 < len(evidence) <= 8 * 1024 * 1024:
        raise ValueError("evidence size must be between 1 byte and 8 MiB")
    digest = hashlib.sha256(evidence).hexdigest()
    with db:
        db.execute("BEGIN IMMEDIATE")
        lead = db.execute("SELECT qa FROM inquiries WHERE id=?", (args.id,)).fetchone()
        if not lead or bool(lead["qa"]) != args.qa:
            raise ValueError("inquiry missing or QA flag does not match")
        values = (args.id, fen, paid_on, digest)
        previous = db.execute(
            "SELECT inquiry_id,fen,paid_on,evidence_sha256 FROM payments WHERE reference=?", (args.reference,)
        ).fetchone()
        if previous:
            if tuple(previous) != values:
                raise ValueError("payment reference already records a different transaction")
            return {"recorded": True, "duplicate": True, "qa": args.qa}
        db.execute("INSERT INTO payments VALUES (?,?,?,?,?,?,?)", (args.reference, *values, evidence, now()))
    return {"recorded": True, "duplicate": False, "qa": args.qa}


def result(db, args):
    if args.command == "mail-status":
        return mail_queue.status(db)
    if args.command == "queue-qa-mail":
        mail_queue.queue_qa(db, args.id)
        return {"queued": True}
    if args.command == "summary":
        created_day = args.date.isoformat() if args.date else None
        rows = db.execute(
            """SELECT i.project,i.source,i.campaign,COUNT(*) AS inquiries,
                      SUM(i.contract!='' OR EXISTS (
                          SELECT 1 FROM stage_events e WHERE e.inquiry_id=i.id AND e.stage='quoted'
                      )) AS quoted_or_contract,
                      SUM(i.contract!='') AS contracted,
                      SUM(COALESCE(p.receipts_fen,0)>0) AS paying_inquiries,
                      SUM(COALESCE(p.receipts_fen,0)) AS receipts_fen,
                      SUM(COALESCE(p.net_fen,0)) AS net_receipts_fen
               FROM inquiries i LEFT JOIN (
                   SELECT inquiry_id,SUM(CASE WHEN fen>0 THEN fen ELSE 0 END) AS receipts_fen,
                          SUM(fen) AS net_fen FROM payments GROUP BY inquiry_id
               ) p ON i.id=p.inquiry_id WHERE i.qa=?
                 AND (? IS NULL OR date(i.created_at,'+8 hours')=?)
               GROUP BY i.project,i.source,i.campaign ORDER BY i.project,i.source,i.campaign""",
            (args.qa, created_day, created_day),
        )
        return [dict(row) for row in rows]
    if args.command == "list":
        rows = db.execute(
            """SELECT i.id,i.created_at,i.project,i.company,i.email,i.need,i.budget,i.source,i.campaign,
                      i.stage,i.contract,COALESCE(SUM(p.fen),0) AS net_receipts_fen
               FROM inquiries i LEFT JOIN payments p ON p.inquiry_id=i.id WHERE i.qa=?
               GROUP BY i.id ORDER BY i.created_at DESC LIMIT ?""", (args.qa, args.limit)
        )
        return [dict(row) for row in rows]
    if args.command == "receipts":
        rows = db.execute(
            """SELECT reference,inquiry_id,fen,paid_on,evidence_sha256,recorded_at
               FROM payments JOIN inquiries ON inquiries.id=payments.inquiry_id
               WHERE inquiry_id=? AND qa=? ORDER BY paid_on,reference""", (args.id, args.qa)
        )
        return [dict(row) for row in rows]
    if args.command == "stage":
        if args.stage == "contracted" and not args.contract:
            raise ValueError("--contract is required for contracted")
        with db:
            cur = db.execute(
                """UPDATE inquiries SET stage=?,contract=COALESCE(?,contract) WHERE id=? AND qa=?""",
                (args.stage, args.contract, args.id, args.qa)
            )
            if cur.rowcount != 1:
                raise ValueError("inquiry missing or QA flag does not match")
            db.execute("INSERT INTO stage_events VALUES (?,?,?,?)", (args.id, now(), args.stage, args.contract))
        return {"updated": True}
    return payment(db, args)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, default=8794)
    commands.add_parser("mail-status")
    qa_mail = commands.add_parser("queue-qa-mail")
    qa_mail.add_argument("id")
    for command in ("summary", "list", "stage", "payment", "receipts"):
        sub = commands.add_parser(command)
        sub.add_argument("--qa", action="store_true")
        if command == "summary":
            sub.add_argument("--date", type=date.fromisoformat, help="Only inquiries created on this Singapore date")
        if command == "list":
            sub.add_argument("--limit", type=int, choices=range(1, 501), default=50, metavar="1..500")
        if command in {"stage", "payment", "receipts"}:
            sub.add_argument("id")
        if command == "stage":
            sub.add_argument("stage", choices=STAGES)
            sub.add_argument("--contract")
        if command == "payment":
            for option in ("reference", "amount", "date", "evidence"):
                sub.add_argument("--" + option, required=True)
    args = parser.parse_args()
    if args.command == "serve":
        with closing(database()) as db:
            mail_queue.backfill(db)
        with HTTPServer(("127.0.0.1", args.port), Handler) as server:
            server.serve_forever()
    else:
        try:
            with closing(database()) as db:
                print(json.dumps(result(db, args), ensure_ascii=False, indent=2))
        except (ValueError, OSError, sqlite3.Error) as error:
            parser.error(str(error))


if __name__ == "__main__":
    main()
