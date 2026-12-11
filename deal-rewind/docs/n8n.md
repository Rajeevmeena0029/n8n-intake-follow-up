# Run Deal Rewind from n8n

Use the manual trigger for a portfolio demonstration. Use the authenticated webhook to upload a new amendment, or add the same review branch to the existing Google intake workflow. Each entry point returns the customer decisions, source clauses and saved review tickets.

## Run the fictional case

1. From the repository’s `deal-rewind` directory, run `python3 server.py`. Leave the process running.
2. Run n8n on the **same host**, in its normal Node.js installation. The supplied workflow and the local-only review service communicate at `http://127.0.0.1:8765`. In an n8n Cloud workspace or a separate container, loopback addresses point to that environment. For this demo, use a same-host n8n instance. If you changed the Python service’s port, edit `serviceUrl` once in **Read request**.
3. In a new n8n workflow, open the canvas menu, choose **Import from File** and select [deal-rewind.json](../workflows/deal-rewind.json). Choose **Run sample** as the starting trigger and execute the workflow.
4. Inspect **Compare terms and promises** for the analysis record. Inspect **Create review tickets** for the saved ticket. Open [the local queue](http://127.0.0.1:8765/queue). A is clear on the dashboard clause, C is clear on its signed consent and B has one open ticket. Execute the same sample again and compare ticket IDs.

The examples use n8n 2.25.7. The CLI smoke test below creates an isolated instance. [n8n import guide](https://docs.n8n.io/workflows/export-import/)

## Upload a file from the command line

1. Open **Receive amendment**. Under **Header Auth**, create a credential with header name `X-Deal-Rewind-Key` and a long random value. Save it and publish the workflow.
2. Set `DEAL_REWIND_KEY` in your shell to that credential’s value. Use the Production URL displayed by the webhook. To use the Test URL instead, first choose **Listen for Test Event**. [n8n webhook guide](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/)
3. From `deal-rewind`, create an amendment file from the exact sample and post it with the contract register. The `case` form field is a JSON string, and the `amendment` form field is a UTF-8 text file. Preserve the clause ID when you intend to replay the same source.

```sh
python3 -c 'import json; print(json.load(open("examples/sample.json"))["amendment"]["text"])' > /tmp/deal-rewind-amendment.txt
curl --fail --show-error http://127.0.0.1:5678/webhook/deal-rewind \
  -H "X-Deal-Rewind-Key: $DEAL_REWIND_KEY" \
  -F 'case=<examples/sample.json' \
  -F 'amendment=@/tmp/deal-rewind-amendment.txt;type=text/plain' \
  -F 'amendment_id=NLD-AM1 §2' -F 'mode=offline'
```

To review your own records, substitute your case JSON, clause excerpt and amendment ID. For a file-only demonstration, replace the `case` field with `demo=true` to explicitly use the fictional customer register. For complete JSON uploads, POST `{"case": {...}, "mode": "offline"}` with `Content-Type: application/json`. The supported optional AI mode is `ai`; configure the review service as described in the [operator playbook](PLAYBOOK-HI.md) before requesting it. The amendment upload limit is 64 KiB and the review engine accepts at most 24,000 characters per excerpt.

## Add the branch to the original intake

The existing Google intake receives a Header Auth request and evaluates the email’s follow-up date. The extension adds a branch immediately after **Receive Google request**. A request with `request_type` equal to `deal_rewind` takes the new branch. Other requests continue to **Evaluate Google request**.

Download the [ready-to-import combined workflow](../workflows/intake-with-deal-rewind.json) to use the original public Google intake plus the new amendment branch. To carry over changes from your own intake export, generate a combined copy. From the repository’s `deal-rewind` directory, substitute your export path in this command.

```sh
python3 workflows/extend_intake.py ../workflows/google-intake.json /tmp/google-intake-deal-rewind.json
```

1. Import the combined file into a new workflow. Assign or verify its original **Header Auth** credential. The output uses a new workflow ID and the original webhook path plus `-deal-rewind`, so you can test both routes while the original intake is running.
2. Publish the combined copy. On the original stock template, its new URL ends with `/webhook/intake-follow-up-v1-deal-rewind`. Send your usual intake request to it and check the ordinary follow-up decision.
3. Send `{"request_type":"deal_rewind","demo":true,"mode":"offline"}` to the same URL with the original intake header, normally `X-Intake-Key`. It returns the three customer decisions and B’s ticket. For a file upload, add the multipart field `request_type=deal_rewind` to the preceding example and use this workflow’s header.
4. To route existing Google intake through the tested copy, point the Apps Script property `N8N_WEBHOOK_URL` at its Production URL. Keep the original URL available if you need to switch back. The original Apps Script sends ordinary email intake payloads. Send typed amendment requests from your uploader to the same URL.

For another n8n workflow, add an **Execute Sub-workflow** node targeting the standalone Deal Rewind workflow. Pass one item shaped as `{case, mode}` and wait for completion. An explicit `{demo:true}` runs the fictional example. A blank callable input also runs the sample.

## What the workflow writes

**Compare terms and promises** sends the case to `POST /api/analyze` and receives an `analysis_id`. **Create review tickets** submits only that ID to `POST /api/tickets`. The service writes review tickets to its SQLite queue and returns the complete report. Repeating the two steps with the same evidence reuses B’s ticket. Use the local queue to record the reviewer’s follow-up. Contract excerpts remain in the local queue in offline mode. AI mode sends the selected excerpts to the configured model provider.

## Check your installation

```sh
node --test tests/n8n-adapters.cjs
bash tests/n8n-smoke.sh
```

The first command exercises the workflow’s actual JavaScript adapters with JSON and binary input. The second uses a temporary n8n database, a fresh local review service, a temporary webhook credential and random loopback ports. It imports the nodes, executes the manual sample, publishes the workflow, uploads the fictional amendment twice and checks the queue for one B ticket and one creation event. Run it on a host with Node 24, n8n 2.25.7, Python 3.9 or later, curl and permission to bind local TCP ports. The test cleans up its temporary instance on exit.
