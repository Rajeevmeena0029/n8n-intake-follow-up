# Connect Google Workspace

Use an account you control, a fresh Google Sheet, a destination folder in **My Drive** and a writable calendar. Keep test messages fictional. The shared demo and the manual n8n workflow work without this setup.

## 1. Configure n8n

Import [the Google intake workflow](../workflows/google-intake.json). In **Receive Google request**, create a **Header Auth** credential. Name the HTTP header `X-Intake-Key` and generate a long random value. Save the credential, publish the workflow, and copy its **Production URL**. The Google account must be able to reach this URL over HTTPS.

## 2. Configure the Google Sheet

1. From the Sheet, open **Extensions → Apps Script** and paste the contents of [Intake.gs](Intake.gs) into the script editor.
2. In Apps Script project settings, turn on the option to show the manifest. Replace its contents with [appsscript.json](appsscript.json), then save. Set the time zone in the manifest to the team's time zone if needed. The default is America/Los_Angeles.
3. The manifest enables the Gmail, Drive and Calendar advanced services. If the script uses a standard Google Cloud project, enable those three APIs in that project's Google Cloud console as well.
4. In **Project Settings → Script properties**, set the values below.

| Property | Value |
| --- | --- |
| `N8N_WEBHOOK_URL` | The n8n production webhook URL |
| `INTAKE_KEY` | The secret value stored in the n8n Header Auth credential |
| `DRIVE_FOLDER_ID` | The destination folder ID from its Google Drive URL |
| `CALENDAR_ID` | The calendar ID from Google Calendar settings |
| `REVIEW_OWNER` (optional) | The name recorded on queue rows. The default is “Document reviewer.” |

5. In the script editor, run **setupQueue** and authorize the script. Reload the Sheet. The **Document intake** menu and **Intake queue** tab are now available. Share the bound script and Sheet only with the operators who should have access to this integration.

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
