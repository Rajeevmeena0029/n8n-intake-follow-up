"""Bundle a case and its recorded results into a standalone, offline HTML review."""
import argparse
import json
from pathlib import Path


def load(path):
    with path.open(encoding="utf-8") as stream:
        return json.load(stream)


def check_report(case, report):
    if not isinstance(report, dict):
        raise ValueError("Provide the JSON response from a completed review.")
    for field in ("provider_id", "dataset", "previous_terms", "amendment"):
        if report.get(field) != case[field]:
            raise ValueError("Case and report differ at " + field)
    if report.get("mode") != "offline":
        raise ValueError("Use a recorded offline replay for the public sample.")
    deals = {deal["id"]: deal for deal in case["deals"]}
    rows = report["decisions"]
    if sorted(row["deal_id"] for row in rows) != sorted(deals):
        raise ValueError("Report does not include every customer deal exactly once.")
    for row in rows:
        deal = deals[row["deal_id"]]
        if row["clause"] != deal["clause"] or row["customer"] != deal["customer"]:
            raise ValueError("Report differs from the case for " + row["deal_id"])
    review_ids = sorted(row["deal_id"] for row in rows if row["status"] == "review")
    if sorted(t["deal_id"] for t in report["tickets"]) != review_ids:
        raise ValueError("Ticket list differs from the reviewed promises.")


def safe_json(data):
    # Escaping the tag opener prevents case text from ending its JSON script element.
    return json.dumps(data, ensure_ascii=True, separators=(",", ":")).replace("<", "\\u003c")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", type=Path)
    parser.add_argument("result", type=Path)
    parser.add_argument("--without-consent", type=Path, help="Recorded run of the same sample without C’s consent")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    web = Path(__file__).resolve().parents[1] / "web"
    case = load(args.case)
    report = load(args.result)
    check_report(case, report)
    payload = {"case": case, "result": report}
    if args.without_consent:
        alternate = load(args.without_consent)
        check_report(case, alternate)
        if not case["consents"] or {c["customer_id"] for c in case["consents"]} != {"C"}:
            parser.error("The consent toggle requires a sample where only C has consent.")
        flags = lambda run: {row["deal_id"] for row in run["decisions"] if row["status"] == "review"}
        if flags(alternate) != flags(report) | {"C"} or "C" in flags(report):
            parser.error("The alternate run must add C to the review queue.")
        payload["withoutConsent"] = alternate
    html = (web / "index.html").read_text(encoding="utf-8")
    css = (web / "styles.css").read_text(encoding="utf-8")
    js = (web / "app.js").read_text(encoding="utf-8")
    html = html.replace('<link rel="stylesheet" href="./styles.css">', "<style>\n" + css + "\n</style>")
    html = html.replace("<!-- DEAL_REWIND_SNAPSHOT -->", '<script id="review-snapshot" type="application/json">' + safe_json(payload) + "</script>")
    html = html.replace('<script src="./app.js" defer></script>', "<script>\n" + js + "\n</script>")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(html, encoding="utf-8")
    print(args.output)


if __name__ == "__main__":
    main()
