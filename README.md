# Document intake and follow-up in n8n

An email asks someone to review a draft “sometime next week.” The attachment can be filed immediately. The reminder has to wait until someone confirms the date. This project gives a reviewer one queue for both steps and records why a request paused.

## Try the demo

Open the [single-file browser demo](docs/Intake_Follow_Up_Demo.html) on GitHub, click **Download raw file** (↓) and open the downloaded HTML in your browser. The demo runs offline with fictional requests. If you already downloaded the whole repository, open **index.html**.

Select **Unclear follow-up date**, enter a date under **Reviewer-confirmed date**, then choose **Confirm date**. Download the calendar reminder to inspect the approved date.

![Browser demo showing a fictional request held for a reviewer to confirm a date.](docs/demo.png)

| Sample email | Routing decision |
| --- | --- |
| “Please review the attached draft and follow up on March 12, 2027.” | Make a reminder for March 12. |
| “Please review the attached draft sometime next week.” | Assign the request to a reviewer and leave the date open. |
| “Follow-up: 2027-03-12” with no attachment | Ask for the document. A date alone cannot release the request. |

## Run it in n8n

1. Open a new workflow in n8n. In the workflow menu, choose **Import from File** and select [workflows/demo.json](workflows/demo.json).
2. Choose **Execute workflow**, then open the output of **Evaluate follow-up**. The three rows show the decision, owner, reason and confirmed date for each sample. The manual workflow runs without credentials.
3. To change the examples in n8n, edit **Load fictional requests** and execute again. The browser uses the same routing code.

The sample workflow was executed in n8n 2.49.8. The protected webhook was also exercised over HTTP with fictional inputs, including a reviewer-approved date. [View the three sample decisions returned by n8n](docs/sample-output.json)

## Use a Google Workspace account

The optional integration reads Gmail messages labelled `n8n-intake`, files their attachments in a designated Drive folder and records the decision in a Google Sheet. For an approved date, it creates one all-day Calendar reminder. For an unclear date, a reviewer enters the confirmed date in the queue and approves that row. A missing attachment keeps the request open.

The Google Apps Script handles account access. Its authenticated n8n webhook evaluates the request and returns a decision. The webhook receives the message ID, plain-text body, received date, attachment placeholders and any reviewer-confirmed date. Attachment contents stay in Google Workspace. [Google Workspace setup](google/SETUP.md)

## Design decisions

- **Date handling.** The router accepts a few explicit instructions with a full date. It sends relative dates, quoted threads, competing dates and instructions outside those patterns to a person. A date earlier than receipt also needs review. The decision is rule-based and uses no paid model.
- **Retry handling.** The Google integration reserves a Drive ID for each attachment before filing it and derives one Calendar event ID per request. If filing succeeds and Calendar fails, a retry can finish the reminder using the existing file.
- **Ownership.** The queue records a reason and an owner. A team can set a named reviewer in the configuration. Each request is keyed to the original Gmail message.

## Verify or adapt it

With Node.js 20 or newer, run the following commands from the repository root. The tests use the built-in Node test runner. Google service calls in the tests use in-memory doubles.

```sh
npm test
npm run demo
```

The source of the routing decisions is [intake.js](intake.js). After editing it or the sample requests, run `npm run build` to regenerate both n8n workflows. To make a single offline HTML file, run `node scripts/standalone.cjs intake-demo.html`.

## What I would measure next

In a pilot, I would measure elapsed time from receipt to a confirmed follow-up and count requests still waiting for a person at day's end. I would review a sample of held emails before expanding the accepted wording. That would show whether a broader rule actually reduces work without scheduling the wrong date.

This portfolio version was built with AI assistance from Rajeev Meena’s documented intake prototype. All sample messages and requests are fictional.
