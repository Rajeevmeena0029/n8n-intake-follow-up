#!/usr/bin/env bash
# Exercise the shipped n8n nodes, HTTP service, upload route and durable ticket queue.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
temp_dir=$(mktemp -d)
service_pid=""
n8n_pid=""
cleanup() {
  if [[ -n "$n8n_pid" ]]; then kill "$n8n_pid" 2>/dev/null || true; wait "$n8n_pid" 2>/dev/null || true; fi
  if [[ -n "$service_pid" ]]; then kill "$service_pid" 2>/dev/null || true; wait "$service_pid" 2>/dev/null || true; fi
  rm -rf "$temp_dir"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
export N8N_USER_FOLDER="$temp_dir/n8n-user"
export N8N_LISTEN_ADDRESS=127.0.0.1 N8N_HOST=127.0.0.1 N8N_PROTOCOL=http
export N8N_DIAGNOSTICS_ENABLED=false N8N_VERSION_NOTIFICATIONS_ENABLED=false
export N8N_TEMPLATES_ENABLED=false N8N_PERSONALIZATION_ENABLED=false N8N_SECURE_COOKIE=false
unset OPENAI_API_KEY

# Isolate addresses as well as the n8n database and ticket queue.
ports=$(python3 - <<'PY'
import socket
sockets = [socket.socket() for _ in range(3)]
for listener in sockets:
    listener.bind(("127.0.0.1", 0))
print(*(listener.getsockname()[1] for listener in sockets))
PY
)
read -r service_port N8N_PORT N8N_RUNNERS_BROKER_PORT <<< "$ports"
export N8N_PORT N8N_RUNNERS_BROKER_PORT
service_url="http://127.0.0.1:$service_port"
n8n_url="http://127.0.0.1:$N8N_PORT"
ready() {
  for _ in {1..90}; do
    if curl --silent --fail --max-time 2 "$1" >/dev/null; then return 0; fi
    if ! kill -0 "$2" 2>/dev/null; then echo "Service exited before $1 was ready" >&2; return 1; fi
    sleep 1
  done
  echo "Timed out waiting for $1" >&2
  return 1
}
python3 server.py --db "$temp_dir/tickets.sqlite" --port "$service_port" >"$temp_dir/api.log" 2>&1 &
service_pid=$!
ready "$service_url/api/config" "$service_pid"

python3 - "$temp_dir" "$service_url" <<'PY'
import copy, json, secrets, sys
from pathlib import Path
dest, base = Path(sys.argv[1]), sys.argv[2]
case = json.loads(Path("examples/sample.json").read_text())
workflow = json.loads(Path("workflows/deal-rewind.json").read_text())
combined = json.loads(Path("workflows/intake-with-deal-rewind.json").read_text())
credential_id = "DRwSmokeHeader01"
token = secrets.token_urlsafe(32)
credential = {"id": credential_id, "name": "Temporary smoke header", "type": "httpHeaderAuth",
              "data": {"name": "X-Deal-Rewind-Key", "value": token}}
(dest / "credentials.json").write_text(json.dumps([credential]))
(dest / "header.txt").write_text("X-Deal-Rewind-Key: " + token + "\n")
(dest / "amendment.txt").write_text(case["amendment"]["text"])
(dest / "amendment-id.txt").write_text(case["amendment"]["id"])
for file_name, graph in [("workflow.json", workflow), ("combined.json", combined)]:
    for node in graph["nodes"]:
        if node["name"] == "Read request":
            node["parameters"]["jsCode"] = node["parameters"]["jsCode"].replace("http://127.0.0.1:8765", base)
        if node["type"] == "n8n-nodes-base.webhook":
            node["credentials"] = {"httpHeaderAuth": {"id": credential_id, "name": credential["name"]}}
    (dest / file_name).write_text(json.dumps(graph))
(dest / "combined-id").write_text(combined["id"])
# n8n 2.25 CLI prioritizes a callable trigger over a manual trigger. Remove that single
# entry point in a temporary copy so the CLI specifically exercises Run sample.
manual = copy.deepcopy(workflow)
manual["id"] = "DRwSmokeManual01"
manual["nodes"] = [n for n in manual["nodes"] if n["type"] != "n8n-nodes-base.executeWorkflowTrigger"]
manual["connections"].pop("Called by another workflow")
(dest / "manual.json").write_text(json.dumps(manual))
PY
n8n import:credentials --input "$temp_dir/credentials.json" >"$temp_dir/import-credential.log"
n8n import:workflow --input "$temp_dir/manual.json" >"$temp_dir/import-manual.log"
if ! n8n execute --id DRwSmokeManual01 --rawOutput >"$temp_dir/manual.log" 2>&1; then
  tail -35 "$temp_dir/manual.log" >&2
  exit 1
fi
curl -fsS "$service_url/api/queue" >"$temp_dir/manual-queue.json"
n8n import:workflow --input "$temp_dir/workflow.json" >"$temp_dir/import.log"
n8n import:workflow --input "$temp_dir/combined.json" >"$temp_dir/import-combined.log"
n8n publish:workflow --id DRw7H4m2Ac9Jf1Qs >"$temp_dir/publish.log"
n8n publish:workflow --id "$(cat "$temp_dir/combined-id")" >"$temp_dir/publish-combined.log"
n8n start >"$temp_dir/n8n.log" 2>&1 &
n8n_pid=$!
ready "$n8n_url/healthz/readiness" "$n8n_pid"
webhook="$n8n_url/webhook/deal-rewind"
combined_webhook="$n8n_url/webhook/intake-follow-up-v1-deal-rewind"
# Database readiness can precede registration of published workflows. An
# authentication challenge confirms that each route exists and rejects unsigned calls.
for target in "$webhook" "$combined_webhook"; do
  registered=false
  for _ in {1..30}; do
    status=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$target")
    if [[ "$status" == 401 || "$status" == 403 ]]; then registered=true; break; fi
    sleep 1
  done
  if [[ "$registered" != true ]]; then
    echo "No authenticated webhook registered at $target (last HTTP status $status)." >&2
    exit 1
  fi
done
for attempt in first replay; do
  curl --silent --show-error --fail --max-time 100 -H "@$temp_dir/header.txt" \
    -F "case=<examples/sample.json" -F "amendment=@$temp_dir/amendment.txt;type=text/plain" \
    -F "amendment_id=<$temp_dir/amendment-id.txt" -F "mode=offline" "$webhook" >"$temp_dir/$attempt.json"
done
curl --silent --show-error --fail --max-time 100 -H "@$temp_dir/header.txt" \
  -H 'Content-Type: application/json' -d '{"request_type":"deal_rewind","demo":true}' \
  "$combined_webhook" >"$temp_dir/combined-case.json"
curl --silent --show-error --fail --max-time 100 -H "@$temp_dir/header.txt" \
  -H 'Content-Type: application/json' -d '{"id":"REQ-SMOKE","subject":"Review draft","attachments":[]}' \
  "$combined_webhook" >"$temp_dir/ordinary.json"
curl -fsS "$service_url/api/queue" >"$temp_dir/final-queue.json"
python3 - "$temp_dir" <<'PY'
import json, sys
from pathlib import Path
folder = Path(sys.argv[1])
def read(name):
    return json.loads((folder / (name + ".json")).read_text())
manual_queue = read("manual-queue")["tickets"]
assert [t["deal_id"] for t in manual_queue] == ["B"], manual_queue
expected_id = manual_queue[0]["id"]
for run in ("first", "replay", "combined-case"):
    report = read(run)
    assert {d["deal_id"]: d["status"] for d in report["decisions"]} == {"A": "clear", "B": "review", "C": "clear"}
    assert [ticket["id"] for ticket in report["tickets"]] == [expected_id]
ordinary = read("ordinary")
assert ordinary["id"] == "REQ-SMOKE" and ordinary["reasonCode"] == "missing_document", ordinary
queue = read("final-queue")["tickets"]
assert len(queue) == 1 and queue[0]["id"] == expected_id and len(queue[0]["history"]) == 1, queue
print("PASS: n8n manual sample, authenticated upload, replay and both combined intake branches; one B ticket and one creation event.")
PY
