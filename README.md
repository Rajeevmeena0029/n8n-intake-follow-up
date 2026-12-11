# Document intake and follow-up in n8n

A founder sends a pitch deck and asks to meet “sometime next week.” The file is ready to review, but the calendar date is still open. This workflow files the deck, suggests the investment desk, opens one review ticket and waits for a person to confirm the date.

**[Try the live founder-deck demo](https://rajeevmeena0029.github.io/n8n-intake-follow-up/#founder)** · **[Read the technical paper](docs/Intake_Follow_Up_Technical_Paper.pdf)** · **[Inspect the completed example ticket](https://github.com/Rajeevmeena0029/n8n-intake-follow-up/issues/1)**

## Try it in a minute

1. Open the live demo. The founder's request starts on **Needs human review**. Inspect the suggested desk and the words behind that suggestion.
2. Enter **March 15, 2027** and choose **Confirm date**. The ticket preview closes and you can download an all-day calendar reminder.
3. Select **Missing attachment**. The workflow asks for the document before releasing a reminder.

The public browser demo runs on fictional data. Its ticket and file operations are illustrated locally. [The connected test record](docs/integration-evidence.json) shows what ran against n8n and GitHub. For offline use, download the [single-file HTML](docs/Intake_Follow_Up_Demo.html) using GitHub's **Download raw file** button and open it in your browser.

![The founder-deck example waiting for a reviewer to confirm the follow-up date.](docs/demo.png)

## What the team gets

| Component | What it produces |
| --- | --- |
| Gmail and Drive | One queue entry per labelled email and a stored copy of each supporting document. |
| Desk model | A suggested Investment, Legal or Operations desk with up to three supporting words. Weak evidence leaves assignment to a reviewer. |
| Google Sheets | A shared queue with the owner, reason, reviewer date, reserved file IDs, event ID, linked issue number and suggested desk. |
| GitHub Issues | One trackable exception for a held request. The ticket closes after a successful reminder write. A clear request needs no ticket. |
| Google Calendar | An all-day reminder for a valid explicit or reviewer-confirmed date. The browser can export the same date as an ICS file. |

## Deal Rewind

A provider changes its data terms. Compare the amendment with three existing customer promises, inspect the signed exception and open the one review ticket that needs a deal owner. [Interactive demo](https://rajeevmeena0029.github.io/n8n-intake-follow-up/deal-rewind/) · [Code and setup](deal-rewind/) · [Hinglish playbook](deal-rewind/docs/PLAYBOOK-HI.md)

## Run or reproduce

Import [workflows/demo.json](workflows/demo.json) in n8n and choose **Execute workflow**. Open **Evaluate follow-up** to inspect all four fictional cases. The Google-connected workflow uses a separate [authenticated webhook](workflows/google-intake.json). [Google Workspace and GitHub setup](google/SETUP.md)

With Node.js 20 or later, run these commands from the repository root. There are no package dependencies.

```sh
npm test
npm run walkthrough
npm run evaluate
```

The walkthrough runs the queue handler from the Apps Script source against in-memory Gmail, Drive, Calendar, Sheets and GitHub services. It receives the founder email, replays it, confirms March 15 and replays the approval. It ends with one file, one event and one closed ticket. The tests also simulate a lost GitHub acknowledgement and a Calendar failure. If a ticket creation may have succeeded, the integration reconciles by a stable marker before attempting another write. [Connected run record](docs/integration-evidence.json)

## What the model learned

A multinomial naïve Bayes classifier uses 36 fictional subjects, 12 per desk. It suggests a desk only when the leading score clears a minimum margin and at least two distinct words support that desk alone in the training set. A separate rule handles calendar dates and attachments.

On 24 separately written fictional subjects, the model made 16 suggestions and deferred eight. Fifteen suggestions matched the expected desk. Across all 24, including requests intended for manual review, it matched 20 expected outcomes. One mixed legal and vendor invoice request was misrouted. These figures describe this fixture set. A deployment would need a blinded evaluation on representative mail and a measurement of staff follow-up time. [Full predictions and mistakes](evaluation/results.json)

After changing the training phrases, edit [desk-model.js](desk-model.js), inspect the evaluation changes and run `node scripts/evaluate.cjs --write`. Run `npm run build` after editing model, routing, UI or example sources, then run `npm test`. The project grew from Rajeev Meena's documented intake prototype and was developed with AI assistance. The public examples contain fictional data.
