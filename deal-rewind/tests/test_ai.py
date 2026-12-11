import io
import json
import unittest
import urllib.error
from unittest.mock import patch

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ai_extract import ExtractionError, extract


class AIExtractionTests(unittest.TestCase):
    def setUp(self):
        self.case = {
            "provider_id": "North", "dataset": "Observations",
            "previous_terms": {"id": "P", "text": "Raw observations may be exported."},
            "amendment": {"id": "N", "text": "From July 1, 2027, raw exports require written consent."},
            "deals": [{"id": "C", "customer": "Cedar", "clause": {
                "id": "C-1", "text": "Cedar may download each observation."}}],
            "consents": [{"id": "X", "provider_id": "North", "customer_id": "C",
                          "dataset": "Observations", "status": "signed", "signed_on": "2027-06-01",
                          "expires_on": None, "text": "Signed by North. Cedar may export raw Observations."}],
        }
        self.findings = {
            "previous": {"rule": "raw_allowed", "quote": self.case["previous_terms"]["text"]},
            "amendment": {"rule": "consent_required", "effective_date": "2027-07-01",
                          "quote": self.case["amendment"]["text"]},
            "deals": [{"id": "C", "promise": "raw_export", "quote": self.case["deals"][0]["clause"]["text"]}],
            "consents": [{"id": "X", "scope": "signed_raw_export", "quote": self.case["consents"][0]["text"]}],
        }
        self.addCleanup(patch.stopall)
        self.environment = patch.dict("os.environ", {"OPENAI_API_KEY": "test-only", "OPENAI_MODEL": "fixture"}).start()
        self.post = patch("ai_extract.urllib.request.urlopen").start()

    def reply(self, stop="stop", refusal=None, content=None):
        if content is None:
            content = json.dumps(self.findings)
        self.post.return_value = io.BytesIO(json.dumps({"choices": [{
            "finish_reason": stop, "message": {"content": content, "refusal": refusal}}]}).encode())

    def test_verified_evidence_is_returned_by_document_id(self):
        self.reply()
        self.case["private_notes"] = "unrelated notes outside the evidence schema"
        parsed = extract(self.case)
        self.assertEqual(parsed["deals"]["C"]["promise"], "raw_export")
        self.assertEqual(parsed["consents"]["X"]["quote"], self.case["consents"][0]["text"])
        request = self.post.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.openai.com/v1/chat/completions")
        posted = json.loads(request.data)
        self.assertNotIn(self.case["private_notes"], posted["messages"][1]["content"])
        self.assertFalse(posted["store"])
        self.assertTrue(posted["response_format"]["json_schema"]["strict"])
        self.assertEqual(posted["model"], "fixture")

    def test_can_extract_unknown_with_no_qualifying_source(self):
        self.findings["amendment"] = {"rule": "unknown", "effective_date": "", "quote": ""}
        self.findings["consents"][0].update(scope="unknown", quote="")
        self.reply()
        self.assertEqual(extract(self.case)["amendment"]["rule"], "unknown")

    def test_claim_cannot_cherry_pick_text_before_a_limitation(self):
        self.case["deals"][0]["clause"]["text"] += " Only aggregate counts may be released."
        self.reply()
        with self.assertRaisesRegex(ExtractionError, "shortened"):
            extract(self.case)

    def test_invented_date_fails(self):
        self.findings["amendment"]["effective_date"] = "2028-07-01"
        self.reply()
        with self.assertRaisesRegex(ExtractionError, "date"):
            extract(self.case)

    def test_signature_date_cannot_be_used_as_effective_date(self):
        source = "Signed June 1, 2027. From July 1, 2027, raw exports require written consent."
        self.case["amendment"]["text"] = source
        self.findings["amendment"].update(quote=source, effective_date="2027-06-01")
        self.reply()
        with self.assertRaisesRegex(ExtractionError, "date"):
            extract(self.case)

    def test_omitted_extra_or_mismatched_document_is_rejected(self):
        old = self.findings["consents"][0]
        for records in ([], [old, old], [dict(old, id="wrong")], [dict(old, scope="clear")]):
            with self.subTest(records=records):
                self.findings["consents"] = records
                self.reply()
                with self.assertRaises(ExtractionError):
                    extract(self.case)

    def test_refusal_incomplete_or_corrupt_response_fails(self):
        for stop, refusal, content in [("stop", "declined", None), ("length", None, None),
                                       ("stop", None, "{"), ("stop", None, '{"a":1,"a":2}')]:
            with self.subTest(stop=stop, refusal=refusal, content=content):
                self.reply(stop, refusal, content)
                with self.assertRaises(ExtractionError):
                    extract(self.case)

    def test_no_network_call_without_key_or_for_large_inputs(self):
        with patch.dict("os.environ", {"OPENAI_API_KEY": ""}):
            with self.assertRaisesRegex(ExtractionError, "OPENAI_API_KEY"):
                extract(self.case)
        self.case["amendment"]["text"] = "x" * 24000
        with self.assertRaisesRegex(ExtractionError, "24,000"):
            extract(self.case)
        self.post.assert_not_called()

    def test_api_error_contains_status_only(self):
        self.post.side_effect = urllib.error.HTTPError("https://api.openai.com", 429,
                                                      "sensitive transport detail", None, None)
        with self.assertRaisesRegex(ExtractionError, "HTTP 429") as error:
            extract(self.case)
        self.assertNotIn("sensitive", str(error.exception))


if __name__ == "__main__":
    unittest.main()
