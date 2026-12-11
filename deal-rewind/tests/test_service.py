import http.client
import json
import socket
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Application, Handler, SAMPLE
from review_store import Conflict


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = Path(self.tmp.name) / "review.sqlite3"
        self.app = Application(self.db)
        self.case = json.loads(SAMPLE.read_text(encoding="utf-8"))

    def run_case(self):
        return self.app.post("/api/run", {"case": self.case})

    def request(self, method, path, data=None, origin=None, host="127.0.0.1"):
        # Exercise the HTTP handler over a connected socket pair without reserving a TCP port.
        client, server_end = socket.socketpair()
        server = SimpleNamespace(app=self.app)
        def serve():
            with server_end:
                Handler(server_end, ("127.0.0.1", 1), server)
        thread = threading.Thread(target=serve)
        thread.start()
        try:
            connection = http.client.HTTPConnection(host)
            connection.sock = client
            headers = {"Host": host, "Content-Type": "application/json"}
            if origin:
                headers["Origin"] = origin
            connection.request(method, path, data, headers)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            client.close()
            thread.join(timeout=5)

    def test_real_http_upload_and_persistence(self):
        code, body = self.request("GET", "/api/sample")
        self.assertEqual((code, json.loads(body)), (200, self.case))
        code, body = self.request("POST", "/api/analyze", json.dumps({"case": self.case}))
        self.assertEqual(code, 200)
        self.assertEqual(self.app.store.queue(), [])
        ref = json.dumps({"analysis_id": json.loads(body)["analysis_id"]})
        results = [self.request("POST", "/api/tickets", ref) for _ in range(2)]
        self.assertEqual(results[0], results[1])
        report = json.loads(results[0][1])
        self.assertEqual([t["deal_id"] for t in report["tickets"]], ["B"])
        second = Application(self.db)
        self.assertEqual(len(second.store.queue()), 1)
        self.assertEqual(self.run_case()["tickets"][0]["id"], report["tickets"][0]["id"])

    def test_local_access_controls_and_invalid_input(self):
        for path, host, origin in [("/api/sample", "example.com", None), ("/api/config", "localhost", "https://other.invalid")]:
            self.assertEqual(self.request("GET", path, host=host, origin=origin)[0], 403)
        self.assertEqual(self.request("POST", "/api/run", '{"case":{}}')[0], 400)
        self.assertEqual(self.request("POST", "/api/run", '{"case":{},"case":{}}')[0], 400)
        self.assertEqual(self.request("POST", "/api/tickets", '{"analysis_id":"missing"}')[0], 404)
        self.assertEqual(self.app.store.queue(), [])

    def test_concurrent_delivery_only_one_ticket(self):
        ref = self.app.post("/api/analyze", {"case": self.case})["analysis_id"]
        with ThreadPoolExecutor(max_workers=6) as pool:
            ids = list(pool.map(lambda _: self.app.store.apply(ref)["tickets"][0]["id"], range(12)))
        self.assertEqual(len(set(ids)), 1)
        self.assertEqual(len(self.app.store.queue()[0]["history"]), 1)

    def test_signed_grant_and_full_human_resolution(self):
        ticket = self.run_case()["tickets"][0]
        grant = deepcopy(self.case["consents"][0])
        grant.update(id="NLD-B-09",customer_id="B",text=grant["text"].replace("Cedar Labs","Beacon Retail"))
        self.case["consents"].append(grant)
        self.assertEqual(self.run_case()["tickets"], [])
        self.assertEqual(self.app.store.queue()[0]["state"], "open")
        action = {"state":"resolved", "reviewer":"Case owner", "note":"Verified NLD-B-09.", "version":1}
        path = "/api/queue/" + ticket["id"]
        self.assertEqual(self.request("POST",path,json.dumps(action))[0], 200)
        self.assertEqual(self.request("POST",path,json.dumps(action))[0], 409)
        self.assertEqual(self.app.store.queue()[0]["state"], "resolved")
        self.case["consents"].pop()
        reopened = self.run_case()["tickets"][0]
        self.assertEqual((reopened["state"], reopened["id"]), ("open",ticket["id"]))
        self.assertEqual(len(self.app.store.queue()[0]["history"]), 3)

    def test_resolved_decision_survives_identical_replay(self):
        ticket = self.run_case()["tickets"][0]
        self.app.store.review(ticket["id"],"resolved","Reviewer","Disposition R-1",1)
        self.assertEqual(self.run_case()["tickets"][0]["state"], "resolved")

    def test_older_unapplied_run_cannot_override_newer_findings(self):
        old = self.app.post("/api/analyze", {"case": self.case})["analysis_id"]
        self.case["consents"] = []
        self.assertEqual(len(self.run_case()["tickets"]), 2)
        with self.assertRaises(Conflict):
            self.app.store.apply(old)
        self.assertEqual(len(self.app.store.queue()), 2)


if __name__ == "__main__":
    unittest.main()
