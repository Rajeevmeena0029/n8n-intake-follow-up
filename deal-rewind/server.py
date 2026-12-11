"""Run Deal Rewind on localhost or process a single JSON case from the command line."""

import argparse
import json
import os
import re
import sqlite3
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from engine import analyze
from review_store import Conflict, ReviewStore

ROOT = Path(__file__).resolve().parent
SAMPLE = ROOT / "examples/sample.json"
MAX_BYTES = 1024 * 1024
STATIC = {"/": ("index.html", "text/html"), "/styles.css": ("styles.css", "text/css"),
          "/app.js": ("app.js", "text/javascript"), "/queue": ("queue.html", "text/html"),
          "/queue.js": ("queue.js", "text/javascript")}


def parse_json(raw):
    def unique(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                raise ValueError("The JSON includes a duplicate field.")
            obj[key] = value
        return obj
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique)


class Application:
    def __init__(self, database):
        self.store = ReviewStore(database)

    def post(self, path, data):
        if not isinstance(data, dict):
            raise ValueError("Supply a JSON object.")
        if path in ("/api/analyze", "/api/run"):
            if "case" not in data or set(data) - {"case", "mode"}:
                raise ValueError("Supply case and an optional mode.")
            report = self.store.save_analysis(analyze(data["case"], data.get("mode", "offline")))
            return self.store.apply(report["analysis_id"]) if path == "/api/run" else report
        if path == "/api/tickets":
            if set(data) != {"analysis_id"} or not isinstance(data["analysis_id"], str):
                raise ValueError("Supply the analysis_id returned by /api/analyze.")
            return self.store.apply(data["analysis_id"])
        match = re.fullmatch(r"/api/queue/(DR-[A-F0-9]{20})", path)
        if match:
            if set(data) != {"state", "reviewer", "note", "version"}:
                raise ValueError("Supply state, reviewer, note and version.")
            return self.store.review(match[1], **data)
        raise KeyError("Unknown endpoint.")


class Handler(BaseHTTPRequestHandler):
    server_version = "DealRewind"
    sys_version = ""

    def log_message(self, *args):
        pass

    def respond(self, status, body, mime="application/json"):
        if mime == "application/json":
            body = json.dumps(body, sort_keys=True, ensure_ascii=True, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(body)

    def local_request(self):
        host = self.headers.get("Host", "")
        if not re.fullmatch(r"(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?", host, re.I):
            self.respond(403, {"error": "Use the local server address."})
            return False
        origin = self.headers.get("Origin")
        if origin and origin.lower() != "http://" + host.lower():
            self.respond(403, {"error": "Cross-origin requests are disabled."})
            return False
        return True

    def do_GET(self):
        if not self.local_request():
            return
        path = urlsplit(self.path).path
        if path == "/api/sample":
            self.respond(200, json.loads(SAMPLE.read_text(encoding="utf-8")))
        elif path == "/api/config":
            self.respond(200, {"ai_available": bool(os.environ.get("OPENAI_API_KEY", "").strip())})
        elif path == "/api/queue":
            self.respond(200, {"tickets": self.server.app.store.queue()})
        elif path in STATIC:
            name, mime = STATIC[path]
            self.respond(200, (ROOT / "web" / name).read_bytes(), mime)
        else:
            self.respond(404, {"error": "Unknown path."})

    def do_POST(self):
        if not self.local_request():
            return
        if self.headers.get_content_type() != "application/json":
            return self.respond(415, {"error": "Send application/json."})
        try:
            length = int(self.headers.get("Content-Length", "-1"))
            if not 0 < length <= MAX_BYTES:
                return self.respond(413, {"error": "Send a nonempty packet of up to 1 MiB."})
            data = parse_json(self.rfile.read(length))
            result = self.server.app.post(urlsplit(self.path).path, data)
        except Conflict as exc:
            return self.respond(409, {"error": str(exc)})
        except KeyError as exc:
            return self.respond(404, {"error": exc.args[0]})
        except (ValueError, RecursionError) as exc:
            return self.respond(400, {"error": str(exc)})
        except sqlite3.Error:
            return self.respond(503, {"error": "The review database could not complete this write. Retry after checking local storage."})
        self.respond(200, result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", type=Path, default=Path.home() / ".deal-rewind" / "review.sqlite3")
    parser.add_argument("--run", type=Path, metavar="CASE", help="Process one JSON packet and print its report")
    parser.add_argument("--mode", choices=("offline", "ai"), default="offline", help="Mode for --run")
    args = parser.parse_args()
    os.umask(0o077)
    app = Application(args.db)
    if args.run:
        raw = args.run.read_bytes()
        if len(raw) > MAX_BYTES:
            parser.error("Supply a packet of up to 1 MiB.")
        try:
            result = app.post("/api/run", {"case": parse_json(raw), "mode": args.mode})
        except (ValueError, RecursionError) as exc:
            parser.exit(2, str(exc) + "\n")
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as http:
        http.app = app
        print(f"Deal Rewind is ready at http://127.0.0.1:{http.server_port}", flush=True)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
