# Deal Rewind

When a provider changes its data terms, which existing customer promise needs attention before the change takes effect?

**[Open the interactive demo](https://rajeevmeena0029.github.io/n8n-intake-follow-up/deal-rewind/) · [Hinglish operator playbook](docs/PLAYBOOK-HI.md) · [90-second presentation](docs/DEMO.md)**

Northline Data previously allowed raw CSV exports. Its amendment requires written consent from July 1, 2027. Three fictional agreements mention CSV. Only Beacon Retail needs a ticket in the initial review.

| Customer | Evidence | Result |
| --- | --- | --- |
| A · Arbor Studio | ARB-SOW §3 limits delivery to dashboard charts and expressly excludes raw CSV. | Clear for this amendment. |
| B · Beacon Retail | BCN-MSA §6.1 promises a weekly CSV of the underlying records. The submitted register contains no matching grant. | Review before July 1. The ticket contains the promise, restriction and suggested action. |
| C · Cedar Labs | CDR-SOW §2 grants raw downloads. NLD-CONSENT-07 §1 is a signed provider grant for Cedar and this dataset. | Clear on the amendment’s effective date. |

Select **Remove C’s consent** in the public demo. Compare the two executed, recorded runs and inspect the source behind Cedar’s changed decision. You can also download this directory’s `index.html` and open it offline.

## Review a case on your computer

From a checkout of this repository, run the following with Python 3.9 or newer. The local app uses the Python standard library.

```sh
cd deal-rewind
python3 server.py
```

Open [the review screen](http://127.0.0.1:8765). Choose **Run impact review**. Under **Case files**, upload a UTF-8 amendment excerpt and apply its document reference, or import a complete case based on [sample.json](examples/sample.json). Each case covers one provider, dataset and amendment, with a supplied register of customer promises and grants. Include the operative clauses and any limitations in the excerpts.

**Offline replay** recognizes the documented sample clause patterns and checks the exception evidence. Unfamiliar language goes to a reviewer. **AI extraction** processes new wording using a server-side OpenAI key. Set `OPENAI_API_KEY` before starting the server and select **AI extraction**. `OPENAI_MODEL` defaults to `gpt-4.1-mini`. AI mode sends the supplied excerpts to OpenAI and accepts up to 24,000 bytes in the serialized source packet. The public demo uses fictional, recorded offline reviews.

Open the [local review queue](http://127.0.0.1:8765/queue) to record a name, disposition and evidence reference. Repeat deliveries reuse the same ticket for a customer and amendment version. A later clear result leaves the earlier ticket available for human closure. Changed review evidence or a new flag after a clear result reopens it. The queue keeps a decision history in `~/.deal-rewind/review.sqlite3`. Use a different `--db` path to isolate demo and client work. This is a single-user, localhost service. The reviewer records document verification from the original executed records.

For a terminal-only run, including on a computer without n8n, use:

```sh
python3 server.py --run examples/sample.json
```

## Automate the intake

Import [the n8n workflow](workflows/deal-rewind.json). Its manual trigger loads the sample. Its authenticated upload webhook and callable subworkflow support recurring intake. To use both intake routes together, import the [combined Google intake + Deal Rewind workflow](workflows/intake-with-deal-rewind.json). The extension script can also apply the same branch to your own export. [n8n setup and integration instructions](docs/n8n.md)

| Stage | Implementation |
| --- | --- |
| Register and extract | Validate source IDs, compare previous and amended restrictions, identify customer entitlements and scope signed grants. AI output must match its supplied evidence excerpts. |
| Decide | Evaluate whether a raw export grant is in scope for the provider, customer, dataset and effective date. Ambiguous records go to review. |
| Issue a ticket | n8n calls `POST /api/analyze` with `{case,mode}`, then `POST /api/tickets` with the returned `analysis_id`. The browser can invoke both stages with `POST /api/run`. |
| Follow up | Check the source agreements, obtain a scoped grant or agree on a change, attach its source reference to the resolution, and rerun when the evidence changes. |

The supported change is raw-export permission becoming conditional on written consent. Findings cover the documents supplied for the effective date. The app does not authenticate signatures, discover missing agreements or modify customer exports.

## Reproduce the results

```sh
python3 -m unittest discover -s tests -v
bash tests/n8n-smoke.sh
python3 tools/build_preview.py examples/sample.json results/example-run.json --without-consent results/without-consent.json --output index.html
```

The n8n smoke test needs n8n 2.25.7, Node 24 and available local ports. The Python suite includes source evidence, uncertain wording, consent expiry and revocation, concurrent/repeated delivery, stale analyses, human resolution and the AI adapter with mocked responses. The [verification runs](https://github.com/Rajeevmeena0029/n8n-intake-follow-up/actions/workflows/deal-rewind.yml) include the browser interaction and authenticated n8n upload. Compare the recorded [baseline](results/example-run.json) and [consent-removed run](results/without-consent.json). The application is an independent portfolio project using fictional documents, built with AI assistance.
