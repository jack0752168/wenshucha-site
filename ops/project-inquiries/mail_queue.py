"""Durable notification mailbox for a dedicated remote delivery worker."""
import re
import secrets
import time

SCHEMA = """
CREATE TABLE IF NOT EXISTS inquiry_mail (
    inquiry_id TEXT PRIMARY KEY REFERENCES inquiries(id),
    available_at INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    lease TEXT NOT NULL DEFAULT '',
    accepted_at INTEGER
);
CREATE INDEX IF NOT EXISTS inquiry_mail_ready ON inquiry_mail(accepted_at, available_at);
"""


def backfill(db):
    with db:
        db.execute("INSERT OR IGNORE INTO inquiry_mail (inquiry_id) SELECT id FROM inquiries WHERE qa=0")


def enqueue(db, inquiry_id):
    db.execute("INSERT OR IGNORE INTO inquiry_mail (inquiry_id) VALUES (?)", (inquiry_id,))


def queue_qa(db, inquiry_id):
    with db:
        row = db.execute("SELECT qa FROM inquiries WHERE id=?", (inquiry_id,)).fetchone()
        if not row or not row["qa"]:
            raise ValueError("only an existing QA inquiry can be queued manually")
        enqueue(db, inquiry_id)


def lease(db):
    now = int(time.time())
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            """SELECT i.id,i.created_at,i.project,i.company,i.email,i.need,i.budget,i.source,i.campaign,i.qa
               FROM inquiry_mail m JOIN inquiries i ON i.id=m.inquiry_id
               WHERE m.accepted_at IS NULL AND m.available_at <= ?
               ORDER BY m.available_at,i.created_at,i.id LIMIT 1""", (now,)
        ).fetchone()
        if not row:
            return None
        token = secrets.token_hex(16)
        db.execute(
            """UPDATE inquiry_mail SET lease=?,available_at=?,attempts=attempts+1
               WHERE inquiry_id=?""", (token, now + 180, row["id"])
        )
        return dict(row, lease=token)


def finish(db, data):
    if not isinstance(data, dict) or type(data.get("accepted")) is not bool:
        raise ValueError("invalid acknowledgement")
    inquiry_id = data.get("id")
    token = data.get("lease")
    if not isinstance(inquiry_id, str) or not re.fullmatch(r"WSC-[A-F0-9]{16}", inquiry_id):
        raise ValueError("invalid inquiry")
    if not isinstance(token, str) or not re.fullmatch(r"[0-9a-f]{32}", token):
        raise ValueError("invalid lease")
    now = int(time.time())
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            "SELECT attempts,lease,accepted_at FROM inquiry_mail WHERE inquiry_id=?", (inquiry_id,)
        ).fetchone()
        if not row or not secrets.compare_digest(row["lease"], token):
            return False
        if row["accepted_at"] is not None:
            return data["accepted"]
        if data["accepted"]:
            db.execute("UPDATE inquiry_mail SET accepted_at=? WHERE inquiry_id=?", (now, inquiry_id))
        else:
            delay = min(1800, 30 * 2 ** min(row["attempts"] - 1, 6))
            db.execute(
                "UPDATE inquiry_mail SET available_at=?,lease='' WHERE inquiry_id=?",
                (now + delay, inquiry_id),
            )
    return True


def status(db):
    return [
        dict(row) for row in db.execute(
            """SELECT i.id,i.project,i.qa,m.attempts,m.available_at,m.accepted_at
               FROM inquiry_mail m JOIN inquiries i ON m.inquiry_id=i.id
               ORDER BY i.created_at DESC,i.id LIMIT 50"""
        )
    ]
