# Connect Google Workspace and GitHub Issues

Use an account you control, a fresh Google Sheet, a destination folder in **My Drive** and a writable calendar. Keep test messages fictional. The shared demo and the manual n8n workflow work without this setup.

## 1. Configure n8n

Import [the Google intake workflow](../workflows/google-intake.json). In **Receive Google request**, create a **Header Auth** credential. Name the HTTP header `X-Intake-Key` and generate a long random value. Save the credential, publish the workflow, and copy its **Production URL**. The Google account must be able to reach this URL over HTTPS.

## 2. Configure the Google Sheet

1. From the Sheet, open **Extensions → Apps Script** and paste the contents of [Intake.gs](Intake.gs) into the script editor. Add a second script file named **ReviewIssue** and paste in [review-issue.js](../review-issue.js). The same issue policy powers the browser demo.
2. In Apps Script project settings, turn on the option to show the manifest. Replace its contents with [appsscript.json](appsscript.json), then save. Set the time zone in the manifest to the team's time zone if needed. The default is America/Los_Angeles.
3. The manifest enables the Gmail, Drive and Calendar advanced services. If the script uses a standard Google Cloud project, enable those three APIs in that project's Google Cloud console as well.
4. In **Project Settings → Script properties**, set the values below.

| Property | Value |
| --- | --- |
| `N8N_WEBHOOK_URL` | The n8n production webhook URL |
| `INTAKE_KEY` | The secret value stored in the n8n Header Auth credential |
| `DRIVE_FOLDER_ID` | The destination folder ID from its Google Drive URL |
| `CALENDAR_ID` | The calendar ID from Google Calendar settings |
| `GITHUB_REPO` and `GITHUB_TOKEN` (optional pair) | A target in `owner/repository` form and a fine-grained token restricted to that repository with **Issues: Read and write**. Enable Issues on the target. |
| `REVIEW_OWNER` (optional) | The name recorded on queue rows. The default is “Document reviewer.” |

5. In the script editor, run **setupQueue** and authorize the script. Reload the Sheet. The **Document intake** menu and **Intake queue** tab are now available. The same setup upgrades an original nine-column queue in place when columns J and K are empty. Share the bound script and Sheet only with the operators who should have access to this integration.

## 3. Exercise the whole flow

1. Send a fictional email to the connected mailbox. Attach a small text file and use the one-line body `Follow-up: 2027-03-12` (choose a future date when testing). Apply the Gmail label `n8n-intake` to the test email.
2. In the Sheet, choose **Document intake → Process labelled email**. Check for one queue row marked **Scheduled**, one copy of the attachment in Drive and one all-day reminder in Calendar.
3. Label another test email with an attachment and the body `Please review the attached draft sometime next week.` The file is stored and the queue shows **Needs review**. Choose a date, enter it in column G as `YYYY-MM-DD`, select that row, and choose **Approve or retry selected row**.
4. Run the same action again on that row. Check that the same file and calendar event IDs remain in the ledger. If an email arrived without its document, label a corrected email with the attachment as a new request.

For routine use, the account owner can add a time-driven Apps Script trigger for **processInbox**. The script only reads messages with the intake label or retries a message already in the queue. HTML-only mail and plain-text bodies longer than 12,000 characters require date confirmation. Each all-day event uses a popup at its start.

## Recover a paused request

- **Needs review.** Read the reason in column E. Enter the confirmed date in column G and approve the selected row. For a missing document, request a corrected email.
- **Retry.** Check the recorded error, correct the configuration or service issue, then retry the selected row. Previously reserved Drive IDs and the deterministic event ID allow the run to resume after a partial failure.
- **Changed or deleted event.** Inspect the existing event and the queue before retrying. A date conflict is surfaced for manual reconciliation.

Keep the shared secret in the credential and script properties. Exported workflow JSON and browser demo files contain no credentials.

## Follow a GitHub review ticket

When the GitHub pair is configured, a held request opens an issue. The ticket contains an opaque key, suggested desk and predefined next action. The email subject, body, names, attachments and date stay out of the issue. Choose a repository whose readership is appropriate for the queue. The authenticated n8n service receives the subject and plain-text body to make its suggestion.

In column J, the ledger stores the repository and issue number. The next run reads the existing issue, verifies its marker and closes it once the reminder is recorded. Column K records the suggested desk. An n8n desk suggestion never supplies a calendar date.

If a network interruption leaves a **#pending** entry, retry once. The script looks for the marker in up to 500 recent open or closed issues. If reconciliation still pauses, search the destination for the opaque key in the queue error. If the matching issue exists, replace the pending value with the same repository plus its issue number (for example, `owner/repository#12`). If you have verified that creation failed and the issue does not exist, clear the pending cell and retry. A manually changed or mismatched issue is sent back for inspection.

The hosted demo and its public example ticket use fictional data. To exercise your own configured connectors, send a fictional pitch deck to the configured mailbox, apply the intake label and complete both the hold and approval steps. The operating account controls GitHub token and Google access.
