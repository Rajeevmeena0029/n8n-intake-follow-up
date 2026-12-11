"""Build an importable copy of the Google intake workflow with a Deal Rewind branch."""

import argparse
import json
import uuid
from pathlib import Path


def connection(name):
    return {"node": name, "type": "main", "index": 0}


def extend(intake, extension):
    by_name = {node["name"]: node for node in intake["nodes"]}
    receiver = by_name.get("Receive Google request", {})
    links = intake["connections"]
    old_targets = links.get("Receive Google request", {}).get("main", [])
    if (receiver.get("type") != "n8n-nodes-base.webhook"
            or receiver["parameters"].get("authentication") != "headerAuth"
            or len(old_targets) != 1
            or not any(link["node"] == "Evaluate Google request" for link in old_targets[0])):
        raise ValueError("Expected the authenticated Google intake workflow and its original evaluation branch.")

    route_name = "Is this a provider amendment?"
    nodes = [node for node in extension["nodes"] if node["type"] not in {
        "n8n-nodes-base.manualTrigger", "n8n-nodes-base.webhook", "n8n-nodes-base.executeWorkflowTrigger"}]
    names = {node["name"] for node in nodes}
    if {route_name, *names}.intersection(by_name):
        raise ValueError("The input already has Deal Rewind nodes or a conflicting node name.")

    x, y = receiver["position"]
    for node in nodes:
        node["position"] = [x + node["position"][0] + 300, y + node["position"][1] - 350]

    route = {
        "id": str(uuid.uuid4()), "name": route_name, "type": "n8n-nodes-base.if",
        "typeVersion": 2.2, "position": [x + 240, y - 140],
        "parameters": {"conditions": {
            "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "strict", "version": 2},
            "combinator": "and", "conditions": [{
                "id": str(uuid.uuid4()), "leftValue": "={{ $json.body.request_type === 'deal_rewind' }}",
                "rightValue": "", "operator": {"type": "boolean", "operation": "true", "singleValue": True},
            }],
        }, "options": {}},
    }
    intake["nodes"].extend([route] + nodes)
    links["Receive Google request"]["main"] = [[connection(route_name)]]
    links[route_name] = {"main": [[connection("Read request")], old_targets[0]]}
    links.update({name: edges for name, edges in extension["connections"].items() if name in names})
    # A new ID and path let both workflows coexist during testing. Never copy real pinned payloads.
    receiver["parameters"]["path"] += "-deal-rewind"
    receiver["webhookId"] = str(uuid.uuid4())
    for key in ["versionId", "activeVersionId", "activeVersion", "pinData", "staticData", "shared", "meta"]:
        intake.pop(key, None)
    intake["id"] = uuid.uuid4().hex[:16]
    intake["active"] = False
    intake["name"] += " + Deal Rewind"
    return intake


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="A single exported Google intake workflow JSON")
    parser.add_argument("output", type=Path, help="New filename for the combined workflow")
    args = parser.parse_args()
    standalone = Path(__file__).with_name("deal-rewind.json")
    original = json.loads(args.source.read_text(encoding="utf-8"))
    if isinstance(original, list) and len(original) == 1:
        original = original[0]
    output = extend(original, json.loads(standalone.read_text(encoding="utf-8")))
    with args.output.open("x", encoding="utf-8") as destination:
        json.dump(output, destination, ensure_ascii=False, indent=2)
        destination.write("\n")
