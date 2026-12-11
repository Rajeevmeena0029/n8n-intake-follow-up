# Show Deal Rewind in 90 seconds

**To send a link**, share the [interactive demo](https://rajeevmeena0029.github.io/n8n-intake-follow-up/deal-rewind/). Select **Explore decisions**, open Beacon’s evidence, then choose **Remove C’s consent** to compare the two recorded runs.

**To give a live demonstration**, start the local app with `python3 server.py` in the repo’s `deal-rewind` directory. Open [the review screen](http://127.0.0.1:8765) and select offline mode. Keep a second copy of [the sample case](../examples/sample.json) with `"consents": []` ready to import.

| Time | On screen | Say |
| --- | --- | --- |
| 0–15 s | Show the old provider clause and the amendment. | “Northline used to allow us to export raw Atlas Signals records. From July 1, 2027, we need its written consent. Which existing customer promise do we need to revisit before then?” |
| 15–35 s | Select **Run impact review**. Open Beacon Retail’s evidence and ticket. | “Beacon’s MSA promises a weekly CSV of the underlying records. The supplied register has no Beacon grant. Here are the actual customer clause, provider restriction, effective date and next step in one ticket.” |
| 35–52 s | Open the other two decisions. | “Arbor’s agreement mentions CSV because it excludes CSV. Cedar is entitled to raw CSV, and we have a signed grant for this customer and dataset. Both findings point back to the language that supports them.” |
| 52–75 s | Under **Case files**, choose **Import case (.json)**, open your copy with the empty consent list and rerun. | “I’ve removed one piece of evidence. Cedar now needs review alongside Beacon. The customer promise never changed.” |
| 75–90 s | Show the ticket handoff or the n8n workflow. | “Legal ops can take the ticket to the deal owner before the next export. n8n runs the same review from intake. For new wording there’s an optional AI extraction path, with source evidence available for review.” |

### A short note for a hiring team

> I built Deal Rewind to answer one question: when a provider changes its terms, which customer promise do we need to revisit before the change takes effect? In the sample, two customers have raw CSV rights. Only one needs a review ticket. Open the other customer’s evidence to see the signed exception, then remove that exception and rerun the case.

For an Alexandria conversation, ask how the team currently connects a change in provider rights to promises already made in customer deals. The demo is a standalone implementation with fictional agreements. [Operator playbook in Hinglish](PLAYBOOK-HI.md) · [n8n setup](n8n.md)
