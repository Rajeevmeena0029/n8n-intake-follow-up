"""Record analyses and maintain the local review queue atomically in SQLite."""

import hashlib
import json
import sqlite3
import uuid
from contextlib import closing
from pathlib import Path


class Conflict(ValueError):
    pass


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


class ReviewStore:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(self.connect()) as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS analyses (
                    seq INTEGER PRIMARY KEY, id TEXT UNIQUE, report TEXT NOT NULL, applied TEXT
                );
                CREATE TABLE IF NOT EXISTS latest (
                    ticket_key TEXT PRIMARY KEY, seq INTEGER NOT NULL, result TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS tickets (
                    id TEXT PRIMARY KEY, payload TEXT NOT NULL, fingerprint TEXT NOT NULL,
                    state TEXT NOT NULL, version INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS events (
                    seq INTEGER PRIMARY KEY, ticket_id TEXT NOT NULL, state TEXT NOT NULL,
                    reviewer TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL
                    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
                );
            """)

    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    def save_analysis(self, report):
        analysis_id = uuid.uuid4().hex
        with closing(self.connect()) as db, db:
            db.execute("INSERT INTO analyses(id,report) VALUES (?,?)", (analysis_id, canonical(report)))
        return {**report, "analysis_id": analysis_id}

    @staticmethod
    def ticket_id(report, decision):
        fields = [report["provider_id"], report["dataset"], report["amendment"], decision["deal_id"]]
        return "DR-" + digest(fields)[:20].upper()

    @staticmethod
    def ticket_view(row):
        return {**json.loads(row["payload"]), "id": row["id"], "state": row["state"], "version": row["version"]}

    def apply(self, analysis_id):
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            run = db.execute("SELECT * FROM analyses WHERE id=?", (analysis_id,)).fetchone()
            if run is None:
                raise KeyError("Unknown analysis ID.")
            if run["applied"]:
                return json.loads(run["applied"])
            report = json.loads(run["report"])
            tickets = []
            for decision in report["decisions"]:
                key = self.ticket_id(report, decision)
                last = db.execute("SELECT * FROM latest WHERE ticket_key=?", (key,)).fetchone()
                if last and last["seq"] > run["seq"]:
                    raise Conflict("A newer review has already been applied. Run the current packet again.")
                db.execute("INSERT OR REPLACE INTO latest VALUES (?,?,?)", (key, run["seq"], decision["status"]))
                if decision["status"] == "clear":
                    continue
                payload = {k: report[k] for k in ("provider_id", "dataset", "previous_terms", "amendment", "effective_date")}
                payload.update({k: decision[k] for k in ("deal_id", "customer", "clause", "consent_checks", "reason", "next_step", "decision_code")})
                mark = digest(payload)
                previous = db.execute("SELECT * FROM tickets WHERE id=?", (key,)).fetchone()
                if previous is None:
                    db.execute("INSERT INTO tickets VALUES (?,?,?,'open',1)", (key, canonical(payload), mark))
                    db.execute("INSERT INTO events(ticket_id,state,reviewer,note) VALUES (?,'open','Deal Rewind','Review requested.')", (key,))
                elif previous["fingerprint"] != mark or (last and last["result"] == "clear"):
                    db.execute("UPDATE tickets SET payload=?,fingerprint=?,state='open',version=version+1 WHERE id=?",
                               (canonical(payload), mark, key))
                    db.execute("INSERT INTO events(ticket_id,state,reviewer,note) VALUES (?,'open','Deal Rewind','Evidence changed or a previously cleared promise was flagged again.')", (key,))
                row = db.execute("SELECT * FROM tickets WHERE id=?", (key,)).fetchone()
                tickets.append(self.ticket_view(row))
            result = {**report, "analysis_id": analysis_id, "tickets": tickets}
            db.execute("UPDATE analyses SET applied=? WHERE id=?", (canonical(result), analysis_id))
            return result

    def queue(self):
        with closing(self.connect()) as db:
            rows = db.execute("SELECT * FROM tickets ORDER BY state, rowid DESC").fetchall()
            events = {}
            for event in db.execute("SELECT * FROM events ORDER BY seq"):
                events.setdefault(event["ticket_id"], []).append(dict(event))
            return [{**self.ticket_view(row), "history": events[row["id"]]} for row in rows]

    def review(self, ticket_id, state, reviewer, note, version):
        if state not in ("open", "resolved") or type(version) is not int or version < 1:
            raise ValueError("Choose open or resolved and supply the displayed ticket version.")
        for label, value, size in (("Reviewer", reviewer, 100), ("Review note", note, 4000)):
            if not isinstance(value, str) or not 1 <= len(value.strip()) <= size:
                raise ValueError(f"{label} must contain 1 to {size} characters.")
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone()
            if row is None:
                raise KeyError("Unknown ticket ID.")
            if row["version"] != version or state == row["state"]:
                raise Conflict("The ticket has changed. Reload the queue before editing.")
            db.execute("UPDATE tickets SET state=?,version=version+1 WHERE id=?", (state, ticket_id))
            db.execute("INSERT INTO events(ticket_id,state,reviewer,note) VALUES (?,?,?,?)",
                       (ticket_id, state, reviewer.strip(), note.strip()))
            return self.ticket_view(db.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone())
