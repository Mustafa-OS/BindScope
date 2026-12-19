import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException

from .models import empty_brief, blockers


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Store:
    def __init__(self, path: str):
        self.path = path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, body TEXT NOT NULL, updated TEXT NOT NULL)")

    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    def create(self):
        state = {"id": str(uuid.uuid4()), "revision": 0, "created_at": now(),
                 "brief": empty_brief().model_dump(), "records": [], "prepared": None,
                 "messages": [{"role": "assistant", "text": "What do you want your biosensor to detect? Tell me where you plan to use it.", "created_at": now()}],
                 "brief_history": []}
        with self.connect() as db:
            db.execute("INSERT INTO conversations VALUES (?, ?, ?, ?)",
                       (state["id"], 0, json.dumps(state), now()))
        return self.decorate(state)

    @staticmethod
    def decorate(state):
        state["blockers"] = blockers(state)
        state["ready"] = not state["blockers"]
        # Do not offer a legacy handoff that fails the current readiness checks.
        if not state["ready"]:
            state["prepared"] = None
        return state

    def get(self, conversation_id):
        with self.connect() as db:
            row = db.execute("SELECT body FROM conversations WHERE id=?", (conversation_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Conversation not found.")
        return self.decorate(json.loads(row["body"]))

    def list(self):
        with self.connect() as db:
            rows = db.execute("SELECT body, updated FROM conversations ORDER BY updated DESC LIMIT 100").fetchall()
        return [{"id": (s := json.loads(r["body"]))["id"],
                 "title": s["brief"]["detection_goal"] or "New sensing brief",
                 "updated_at": r["updated"]} for r in rows]

    def save(self, state, revision, invalidate=True):
        if invalidate:
            state["prepared"] = None
        state["revision"] = revision + 1
        state.pop("blockers", None)
        state.pop("ready", None)
        with self.connect() as db:
            cursor = db.execute("UPDATE conversations SET revision=?, body=?, updated=? WHERE id=? AND revision=?",
                                (state["revision"], json.dumps(state), now(), state["id"], revision))
            if cursor.rowcount != 1:
                raise HTTPException(409, "This conversation changed. Reload it before you continue.")
        return self.decorate(state)

    def at_revision(self, conversation_id, revision):
        state = self.get(conversation_id)
        if state["revision"] != revision:
            raise HTTPException(409, "This conversation changed. Reload it before you continue.")
        return state
