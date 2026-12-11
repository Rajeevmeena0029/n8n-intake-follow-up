"""Assess one provider amendment against the supplied, linked customer excerpts."""

import calendar
import re
from datetime import date

from ai_extract import extract


def _record(value, label, required, optional=()):
    if not isinstance(value, dict):
        raise ValueError(f"{label} must be an object.")
    missing = set(required) - value.keys()
    if missing:
        raise ValueError(f"{label} is missing {', '.join(sorted(missing))}.")
    if value.keys() - set(required) - set(optional):
        raise ValueError(f"{label} includes unsupported fields. Use the sample packet format.")


def _string(value, label, limit=200):
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(f"{label} must be nonempty text up to {limit} characters.")
    if any(ord(char) < 32 and char not in "\n\r\t" for char in value):
        raise ValueError(f"{label} contains an unsupported control character.")


def _list(value, label, minimum=0):
    if not isinstance(value, list) or not minimum <= len(value) <= 200:
        raise ValueError(f"{label} must be a list with {minimum} to 200 entries.")


def validate(case):
    """Reject malformed or ambiguous document registers before evaluation or ticket writes."""
    _record(case, "Packet", ("provider_id", "dataset", "previous_terms", "amendment", "deals", "consents"))
    for key in ("provider_id", "dataset"):
        _string(case[key], key)
    doc_ids = set()

    def source(doc, label):
        for key, limit in (("id", 200), ("text", 24000)):
            _string(doc[key], f"{label}.{key}", limit)
        if doc["id"] in doc_ids:
            raise ValueError("Source IDs must be unique across terms, clauses and consents.")
        doc_ids.add(doc["id"])

    for key in ("previous_terms", "amendment"):
        _record(case[key], key, ("id", "text"))
        source(case[key], key)
    _list(case["deals"], "deals", 1)
    _list(case["consents"], "consents")
    deal_ids = set()
    for deal in case["deals"]:
        _record(deal, "Deal", ("id", "customer", "clause"))
        for key in ("id", "customer"):
            _string(deal[key], f"deal.{key}")
        if deal["id"] in deal_ids:
            raise ValueError("Deal IDs must be unique.")
        deal_ids.add(deal["id"])
        _record(deal["clause"], "Customer clause", ("id", "text"))
        source(deal["clause"], "Customer clause")
    for consent in case["consents"]:
        _record(consent, "Consent", ("id", "provider_id", "dataset", "customer_id", "text"),
                ("status", "signed_on", "expires_on"))
        source(consent, "Consent")
        for key in ("provider_id", "dataset", "customer_id"):
            _string(consent[key], f"consent.{key}")
        for key in ("status", "signed_on", "expires_on"):
            if consent.get(key) is not None and not isinstance(consent[key], str):
                raise ValueError(f"consent.{key} must be text or null.")


def _iso(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _english_date(value):
    match = re.fullmatch(r"([A-Z][a-z]+) (\d{1,2}), (\d{4})", value)
    if not match or match[1] not in calendar.month_name[1:]:
        return None
    try:
        return date(int(match[3]), list(calendar.month_name).index(match[1]), int(match[2]))
    except ValueError:
        return None


def _known_consent(consent, customer):
    provider, dataset = consent["provider_id"], consent["dataset"]
    expiration = consent.get("expires_on")
    term = f"This consent expires on {expiration}." if expiration else "This consent has no expiration."
    return (f"{provider} grants written consent for {customer} to receive raw CSV exports of {dataset}. "
            f"Signed by {provider} on {consent.get('signed_on')}. {term}")


def _offline(case):
    # Only complete, documented clause templates are classified during the key-free replay.
    provider, dataset = case["provider_id"], case["dataset"]
    prior = case["previous_terms"]["text"]
    old_known = prior.strip() == f"Licensee may provide its customers with raw {dataset} records as CSV exports."
    new = case["amendment"]["text"]
    pattern = (r"From ([A-Z][a-z]+ \d{1,2}, \d{4}), raw exports of "
               + re.escape(dataset) + r" require prior written consent from " + re.escape(provider) + r"\.")
    match = re.fullmatch(pattern, new.strip())
    effective = _english_date(match[1]) if match else None
    supported = {
        "Customer receives dashboard charts only. No raw records or CSV files are included.": "dashboard_only",
        f"We will deliver a weekly CSV export of the underlying {dataset} records to Customer.": "raw_export",
        f"Customer is entitled to download the raw {dataset} dataset in CSV format.": "raw_export",
    }
    deals = {}
    customers = {}
    for deal in case["deals"]:
        customers[deal["id"]] = deal["customer"]
        text = deal["clause"]["text"]
        promise = supported.get(text.strip(), "unknown")
        deals[deal["id"]] = {"promise": promise, "quote": text if promise != "unknown" else ""}
    permissions = {}
    for consent in case["consents"]:
        name = customers.get(consent["customer_id"])
        known = name is not None and consent["text"].strip() == _known_consent(consent, name)
        permissions[consent["id"]] = {"scope": "signed_raw_export" if known else "unknown",
                                      "quote": consent["text"] if known else ""}
    return {
        "previous": {"rule": "raw_allowed" if old_known else "unknown", "quote": prior if old_known else ""},
        "amendment": {"rule": "consent_required" if effective else "unknown",
                      "effective_date": effective.isoformat() if effective else "", "quote": new if effective else ""},
        "deals": deals, "consents": permissions,
    }


def _date_in_text(iso, text):
    value = _iso(iso)
    if not value:
        return False
    if re.search(r"(?<!\w)" + re.escape(iso) + r"(?!\w)", text):
        return True
    month = rf"(?:{calendar.month_name[value.month]}|{calendar.month_abbr[value.month]}\.?)"
    day = rf"0?{value.day}(?:st|nd|rd|th)?"
    words = rf"\b(?:{month}\s+{day},?\s+{value.year}|{day}\s+{month}\s+{value.year})\b"
    return bool(re.search(words, text, re.IGNORECASE))


def _named(name, text):
    return bool(re.search(r"(?<!\w)" + re.escape(name) + r"(?!\w)", text, re.IGNORECASE))


def _consent_check(consent, fact, customer, effective):
    """Give a specific reason when the linked register cannot establish the exception."""
    if consent.get("status") != "signed":
        return "The register does not mark this consent as signed and current."
    signed = _iso(consent.get("signed_on"))
    if not signed or signed > effective:
        return "A valid signature date on or before the amendment's effective date is required."
    if "expires_on" not in consent:
        return "The register does not specify the consent term."
    expires = consent["expires_on"]
    if expires is not None:
        end = _iso(expires)
        if not end or end < effective:
            return "The registered consent term is invalid or expires before the amendment takes effect."
    if fact["scope"] != "signed_raw_export":
        return "The consent excerpt does not establish a signed grant covering this raw export promise."
    text = fact["quote"]
    if not all(_named(value, text) for value in (consent["provider_id"], customer, consent["dataset"])):
        return "The quoted grant does not identify this provider, customer and dataset."
    if not _date_in_text(consent["signed_on"], text) or (expires and not _date_in_text(expires, text)):
        return "The dates in the register cannot be matched to the consent excerpt."
    if expires is None and not re.search(r"\b(no expir(?:ation|y)|does not expire|without expi(?:ration|ry)|"
                                         r"perpetual(?:ly)?|indefinite(?:ly)?)\b", text, re.IGNORECASE):
        return "The register lists no expiry and the supplied excerpt does not confirm an open-ended term."
    return None


def analyze(case, mode="offline"):
    """Return a point-in-time review result for a single linked provider/dataset packet."""
    validate(case)
    if mode not in ("offline", "ai"):
        raise ValueError("mode must be offline or ai.")
    facts = _offline(case) if mode == "offline" else extract(case)
    effective = _iso(facts["amendment"]["effective_date"])
    change_known = bool(effective and facts["previous"]["rule"] == "raw_allowed"
                        and facts["amendment"]["rule"] == "consent_required")
    decisions = []
    for deal in case["deals"]:
        fact = facts["deals"][deal["id"]]
        decision = {"deal_id": deal["id"], "customer": deal["customer"], "status": "review",
                    "clause": dict(deal["clause"]), "promise_quote": fact["quote"],
                    "consent": None, "consent_quote": "", "consent_checks": []}
        if not change_known:
            code, reason, step = ("unverified_change",
                                  "The supplied sources do not establish the supported change from permitted raw exports to written consent with an explicit effective date.",
                                  "Verify the prior right, amendment scope and effective date against the source documents.")
        elif fact["promise"] == "dashboard_only":
            decision["status"] = "clear"
            code, reason, step = ("dashboard_only",
                                  "The customer receives dashboard or aggregate access only. The amendment applies to raw exports.",
                                  "Keep the dashboard-only clause with this amendment review.")
        elif fact["promise"] != "raw_export":
            code, reason, step = ("unverified_promise", "The customer clause does not establish a supported export entitlement or a dashboard-only limitation.",
                                  "Review the full customer agreement and confirm the actual export obligation.")
        else:
            matching = [c for c in case["consents"] if c["provider_id"] == case["provider_id"]
                        and c["dataset"] == case["dataset"] and c["customer_id"] == deal["id"]]
            failures = {}
            for consent in matching:
                permission = facts["consents"][consent["id"]]
                failure = _consent_check(consent, permission, deal["customer"], effective)
                failures[consent["id"]] = failure
                decision["consent_checks"].append({"id": consent["id"], "text": consent["text"],
                                                   "finding": failure or "The signed grant covers the effective date."})
            if not matching:
                code, reason, step = ("missing_consent",
                                      "The customer is promised raw exports. The supplied register contains no written consent linked to this provider, customer and dataset.",
                                      "Ask the provider for written consent before the effective date. If unavailable, ask Legal and the account owner to revisit the customer promise.")
            elif len(matching) > 1:
                code, reason, step = ("multiple_consents", "Multiple linked consent records require reconciliation before relying on an exception.",
                                      "Verify which signed instrument controls, including any superseding or revoked consent.")
            else:
                consent = matching[0]
                decision["consent"] = dict(consent)
                permission = facts["consents"][consent["id"]]
                decision["consent_quote"] = permission["quote"]
                failure = failures[consent["id"]]
                if failure:
                    code, reason, step = ("unverified_consent", failure,
                                          "Verify the executed grant, beneficiary, dataset and dates, or obtain new written consent.")
                else:
                    decision["status"] = "clear"
                    code, reason, step = ("covered_by_consent",
                                          "The raw export promise is covered by the provider's signed written grant on the amendment's effective date.",
                                          "Retain the signed grant with the customer clause and recheck when terms or consent change.")
        decision.update(decision_code=code, reason=reason, next_step=step)
        decisions.append(decision)
    summary = ("The prior terms permitted raw exports. The amendment requires the provider's written consent."
               if change_known else "The provider change requires human verification.")
    return {"mode": mode, "provider_id": case["provider_id"], "dataset": case["dataset"],
            "effective_date": effective.isoformat() if effective else None,
            "previous_terms": dict(case["previous_terms"]), "amendment": dict(case["amendment"]),
            "change_summary": summary, "decisions": decisions}
