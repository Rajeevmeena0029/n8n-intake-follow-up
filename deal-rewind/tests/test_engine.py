import json
import pathlib
import unittest
from unittest.mock import patch

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import engine


SAMPLE = pathlib.Path(__file__).resolve().parents[1] / "examples" / "sample.json"


class ReviewEngineTests(unittest.TestCase):
    def setUp(self):
        self.packet = json.loads(SAMPLE.read_text())

    def results(self, mode="offline"):
        result = engine.analyze(self.packet, mode)
        return {decision["deal_id"]: decision for decision in result["decisions"]}

    def test_baseline_links_each_outcome_to_its_own_evidence(self):
        run = engine.analyze(self.packet)
        self.assertEqual(run["effective_date"], "2027-07-01")
        self.assertEqual(run["previous_terms"], self.packet["previous_terms"])
        self.assertEqual(run["amendment"], self.packet["amendment"])
        a, b, c = run["decisions"]
        self.assertEqual([(d["deal_id"], d["status"]) for d in (a, b, c)],
                         [("A", "clear"), ("B", "review"), ("C", "clear")])
        self.assertIn("No raw records or CSV", a["promise_quote"])
        self.assertEqual(b["decision_code"], "missing_consent")
        self.assertEqual(b["clause"]["id"], "BCN-MSA §6.1")
        self.assertIn("before the effective date", b["next_step"])
        self.assertEqual(c["consent_quote"], self.packet["consents"][0]["text"])

    def test_changes_follow_actual_clauses_not_the_customer_label_or_order(self):
        a, b, c = self.packet["deals"]
        a["clause"], b["clause"] = b["clause"], a["clause"]
        self.packet["deals"] = [c, b, a]
        decisions = self.results()
        self.assertEqual([key for key in decisions if decisions[key]["status"] == "review"], ["A"])

    def test_negating_clause_and_appending_an_exception_are_not_silently_classified(self):
        self.packet["deals"][0]["clause"]["text"] += " An accompanying side letter also requires raw exports."
        self.packet["deals"][1]["clause"]["text"] = "We will not deliver raw exports."
        result = self.results()
        for key in ("A", "B"):
            self.assertEqual(result[key]["decision_code"], "unverified_promise")

    def test_missing_year_ambiguous_prior_or_qualified_rule_cannot_clear(self):
        for section, text in [
            ("amendment", "From July 1, raw exports require written consent."),
            ("amendment", self.packet["amendment"]["text"] + " This amendment is presently suspended."),
            ("previous_terms", "Raw data exports were never permitted."),
        ]:
            with self.subTest(section=section, text=text):
                with patch.dict(self.packet[section], text=text):
                    self.assertEqual({d["decision_code"] for d in self.results().values()}, {"unverified_change"})

    def test_absent_or_wrongly_linked_consent_cannot_clear(self):
        consent = self.packet["consents"][0]
        for field, value in [("dataset", "Other Data"), ("provider_id", "Another Provider"), ("customer_id", "B")]:
            with self.subTest(field=field), patch.dict(consent, {field: value}):
                result = self.results()
                self.assertEqual(result["C"]["decision_code"], "missing_consent")
                self.assertEqual(result["B"]["status"], "review")
        self.packet["consents"] = []
        self.assertEqual(self.results()["C"]["status"], "review")

    def test_draft_revoked_conditional_and_expired_consents_require_review(self):
        consent = self.packet["consents"][0]
        cases = [{"status": "draft"}, {"status": "revoked"}, {"signed_on": "2027-07-02"},
                 {"signed_on": "2027-02-29"}, {"expires_on": "2027-06-30"},
                 {"text": consent["text"].replace("Cedar Labs", "Beacon Retail")},
                 {"text": consent["text"] + " For internal audits only."}]
        for overrides in cases:
            with self.subTest(overrides=overrides), patch.dict(consent, overrides):
                self.assertEqual(self.results()["C"]["decision_code"], "unverified_consent")

    def test_coverage_is_evaluated_on_the_effective_date(self):
        consent = self.packet["consents"][0]
        consent["expires_on"] = "2027-07-01"
        consent["text"] = consent["text"].replace("has no expiration.", "expires on 2027-07-01.")
        self.assertEqual(self.results()["C"]["status"], "clear")
        self.packet["amendment"]["text"] = self.packet["amendment"]["text"].replace("July 1", "July 2")
        self.assertEqual(self.results()["C"]["status"], "review")

    def test_multiple_consents_expose_each_source_for_reconciliation(self):
        consent = self.packet["consents"][0]
        self.packet["consents"].append(dict(consent, id="Amending consent", status="revoked"))
        decision = self.results()["C"]
        self.assertEqual(decision["decision_code"], "multiple_consents")
        self.assertEqual(len(decision["consent_checks"]), 2)

    def test_omitted_expiry_is_an_unknown_term(self):
        del self.packet["consents"][0]["expires_on"]
        self.assertEqual(self.results()["C"]["decision_code"], "unverified_consent")

    def test_reject_unusable_packet_instead_of_partial_findings(self):
        broken = [{}, dict(self.packet, consents="file.pdf"), dict(self.packet, deals=[]),
                  dict(self.packet, amendment=self.packet["previous_terms"]),
                  dict(self.packet, deals=[self.packet["deals"][0]] * 2)]
        for packet in broken:
            with self.subTest(packet=packet), self.assertRaises(ValueError):
                engine.analyze(packet)

    def test_model_findings_use_same_gate_on_identity_metadata_signature_and_date(self):
        facts = engine._offline(self.packet)
        with patch.object(engine, "extract", return_value=facts) as extractor:
            self.assertEqual(self.results("ai")["C"]["status"], "clear")
            extractor.assert_called_once_with(self.packet)
            with patch.dict(self.packet["consents"][0], signed_on="2027-06-10"):
                self.assertEqual(self.results("ai")["C"]["status"], "review")

    def test_incomplete_model_response_never_falls_back_to_sample(self):
        with patch.object(engine, "extract", side_effect=ValueError("incomplete response")):
            with self.assertRaisesRegex(ValueError, "incomplete response"):
                self.results("ai")


if __name__ == "__main__":
    unittest.main()
