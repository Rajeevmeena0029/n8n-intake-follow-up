// Bound Google Sheets script. The n8n webhook makes the routing decision.
const QUEUE_NAME = 'Intake queue';
const HEADERS = ['Gmail ID', 'Subject', 'Owner', 'State', 'Reason', 'Follow-up', 'Reviewer date', 'Reserved Drive IDs', 'Calendar event ID', 'GitHub issue ledger', 'Suggested desk'];
const COL = { id: 1, state: 4, reason: 5, confirmation: 7, files: 8, event: 9, issue: 10, desk: 11 };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Document intake')
    .addItem('Set up queue', 'setupQueue').addItem('Process labelled email', 'processInbox')
    .addItem('Approve or retry selected row', 'processSelected').addToUi();
}
function setupQueue() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book.getSheetByName(QUEUE_NAME) || book.insertSheet(QUEUE_NAME);
  if (sheet.getLastRow()) {
    const actual = sheet.getRange(1, 1, 1, HEADERS.length).getDisplayValues()[0];
    const current = actual.every((heading, i) => heading === HEADERS[i]);
    const previous = actual.slice(0, 9).every((heading, i) => heading === HEADERS[i]) &&
      sheet.getRange(1, 10, sheet.getLastRow(), 2).isBlank();
    if (!current && !previous) throw new Error('Choose an empty spreadsheet or inspect the Intake queue headings.');
  }
  sheet.getRange('A:K').setNumberFormat('@');
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  sheet.setFrozenRows(1);
  PropertiesService.getScriptProperties().setProperty('QUEUE_BOOK_ID', book.getId());
  labelIds_();
}
function config_() {
  const cfg = PropertiesService.getScriptProperties().getProperties();
  for (const key of ['QUEUE_BOOK_ID', 'DRIVE_FOLDER_ID', 'CALENDAR_ID', 'N8N_WEBHOOK_URL', 'INTAKE_KEY']) {
    if (!cfg[key]) throw new Error('Set the script property ' + key + ' or run Set up queue.');
  }
  if (!/^https:\/\//i.test(cfg.N8N_WEBHOOK_URL)) throw new Error('Configure an HTTPS production webhook URL.');
  if (Boolean(cfg.GITHUB_REPO) !== Boolean(cfg.GITHUB_TOKEN)) throw new Error('Set both GitHub script properties.');
  if (cfg.GITHUB_REPO && !/^[\w-]+\/[\w.-]+$/.test(cfg.GITHUB_REPO)) throw new Error('Use owner/repository for GITHUB_REPO.');
  return cfg;
}
function labelIds_() {
  const ids = {};
  for (const item of (Gmail.Users.Labels.list('me').labels || [])) ids[item.name] = item.id;
  for (const name of ['n8n-intake', 'n8n-review', 'n8n-complete']) {
    if (!ids[name]) ids[name] = Gmail.Users.Labels.create({ name }, 'me').id;
  }
  return { input: ids['n8n-intake'], review: ids['n8n-review'], done: ids['n8n-complete'] };
}
function withLock_(work) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('An intake run is already active. Try again shortly.');
  try { return work(); } finally { lock.releaseLock(); }
}
function processInbox() {
  return withLock_(() => {
    const cfg = config_();
    const sheet = SpreadsheetApp.openById(cfg.QUEUE_BOOK_ID).getSheetByName(QUEUE_NAME);
    const labels = labelIds_();
    const list = Gmail.Users.Messages.list('me', { labelIds: [labels.input], maxResults: 10 });
    const retries = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, COL.state).getDisplayValues()
      .filter(row => ['Processing', 'Retry'].includes(row[COL.state - 1]) && /^gmail:[a-f0-9]+$/i.test(row[0])) : [];
    const properties = PropertiesService.getScriptProperties();
    const offset = retries.length ? Number(properties.getProperty('RETRY_CURSOR') || 0) % retries.length : 0;
    const picks = retries.slice(offset).concat(retries.slice(0, offset)).slice(0, 3);
    if (retries.length) properties.setProperty('RETRY_CURSOR', String((offset + picks.length) % retries.length));
    const ids = new Set(picks.map(row => row[0].slice(6)).concat((list.messages || []).map(item => item.id)));
    const started = Date.now();
    for (const id of ids) {
      if (Date.now() - started > 240000) break;
      try { processMessage_(sheet, cfg, labels, id); }
      catch (error) { console.warn('Intake paused for Gmail message ' + id + '. Check the queue and execution log.'); console.warn(error.message); }
    }
  });
}
function processSelected() {
  return withLock_(() => {
    const cfg = config_(), book = SpreadsheetApp.getActiveSpreadsheet(), sheet = book.getActiveSheet();
    const row = sheet.getActiveCell().getRow();
    if (book.getId() !== cfg.QUEUE_BOOK_ID || sheet.getName() !== QUEUE_NAME || row < 2) {
      throw new Error('Select a request row in the configured Intake queue.');
    }
    const key = sheet.getRange(row, COL.id).getDisplayValue();
    if (!/^gmail:[a-f0-9]+$/i.test(key)) throw new Error('Select a request with a Gmail message ID.');
    return processMessage_(sheet, cfg, labelIds_(), key.slice(6));
  });
}
function safeCell_(value) {
  const text = String(value || '');
  return /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
}
function messageRow_(sheet, id) {
  const key = 'gmail:' + id;
  const last = sheet.getLastRow();
  const match = last > 1 && sheet.getRange(2, COL.id, last - 1, 1).createTextFinder(key).matchEntireCell(true).findNext();
  if (match) return match.getRow();
  sheet.appendRow([key, '', '', 'Processing']);
  return sheet.getLastRow();
}
function getMessage_(id) {
  const gmail = Gmail.Users.Messages.get('me', id, { format: 'full' });
  const attachments = [], texts = [];
  const headers = gmail.payload.headers || [];
  const header = (items, name) => (items.find(h => h.name.toLowerCase() === name) || {}).value || '';
  function bytes(part) {
    const body = part.body || {};
    const data = body.attachmentId ? Gmail.Users.Messages.Attachments.get('me', id, body.attachmentId).data : body.data;
    if (!data && body.size) throw new Error('Could not read Gmail content. Retry before filing.');
    return data ? Utilities.base64DecodeWebSafe(data) : [];
  }
  function visit(part) {
    const h = part.headers || [], disposition = header(h, 'content-disposition');
    if (part.filename) {
      if (!/^inline\b/i.test(disposition) && (!header(h, 'content-id') || /^attachment\b/i.test(disposition))) {
        attachments.push({ name: part.filename, blob: () => Utilities.newBlob(bytes(part), part.mimeType, part.filename) });
      }
      return;
    }
    if (part.mimeType === 'text/plain') texts.push(Utilities.newBlob(bytes(part)).getDataAsString());
    else if (part.mimeType !== 'message/rfc822') (part.parts || []).forEach(visit);
  }
  visit(gmail.payload);
  const text = texts.join('\n').trim();
  return { id, subject: header(headers, 'subject') || '(No subject)', body: text.length <= 12000 ? text : '',
    receivedDate: Utilities.formatDate(new Date(Number(gmail.internalDate)), Session.getScriptTimeZone(), 'yyyy-MM-dd'),
    attachments };
}
function decision_(message, confirmation, cfg) {
  const payload = { id: message.id, subject: message.subject, body: message.body, receivedDate: message.receivedDate,
    attachments: message.attachments.map((_, i) => 'document-' + (i + 1)), confirmedDate: confirmation || null };
  const response = UrlFetchApp.fetch(cfg.N8N_WEBHOOK_URL, { method: 'post', contentType: 'application/json',
    headers: { 'X-Intake-Key': cfg.INTAKE_KEY }, payload: JSON.stringify(payload), followRedirects: false, muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error('n8n returned HTTP ' + response.getResponseCode() + '.');
  return JSON.parse(response.getContentText());
}
function existing_(lookup) {
  try { return lookup(); }
  catch (error) {
    if (/\b404\b|not[\s_-]*found/i.test(String(error.message))) return null;
    throw error;
  }
}
function ensureFile_(file, id, folderId, sourceId) {
  const prior = existing_(() => Drive.Files.get(id, {fields: 'id,trashed,appProperties'}));
  if (prior) {
    if (prior.trashed || !prior.appProperties || prior.appProperties.intakeSource !== sourceId) {
      throw new Error('Reserved file changed. Inspect its Drive record before retrying.');
    }
    return;
  }
  Drive.Files.create({ id, name: file.name, parents: [folderId], appProperties: {intakeSource: sourceId} },
    file.blob(), { fields: 'id' });
}
function dateText_(value) {
  if (typeof value !== 'string' || !/^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function event_(message, dueDate, cfg) {
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, cfg.QUEUE_BOOK_ID + '/' + message.id, Utilities.Charset.UTF_8);
  const id = 'a' + hash.map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
  const previous = existing_(() => Calendar.Events.get(cfg.CALENDAR_ID, id));
  if (previous) {
    const meta = (previous.extendedProperties || {}).private || {};
    if (previous.status === 'cancelled' || !previous.start || previous.start.date !== dueDate || meta.intakeSource !== message.id) {
      throw new Error('The existing calendar event changed. Review it before retrying.');
    }
    return id;
  }
  const end = new Date(dueDate + 'T12:00:00Z');
  end.setUTCDate(end.getUTCDate() + 1);
  Calendar.Events.insert({ id, summary: 'Document review: ' + message.subject, start: { date: dueDate },
    end: { date: end.toISOString().slice(0, 10) }, reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
    extendedProperties: { private: { intakeSource: message.id } } }, cfg.CALENDAR_ID, { sendUpdates: 'none' });
  return id;
}
// Isolated side-effect order is shared with the integration tests.
function applyDecision_(message, result, io) {
  if (!result || result.id !== message.id || !['ready', 'needs_review'].includes(result.status)) throw new Error('Unexpected routing response.');
  if (result.status === 'ready' && (!message.attachments.length || !dateText_(result.dueDate) || result.dueDate < message.receivedDate)) {
    throw new Error('Routing response does not contain a valid follow-up.');
  }
  if (result.status === 'needs_review' && result.dueDate !== null) throw new Error('Review decisions must leave the date open.');
  const ids = io.reserve(message.attachments.length);
  if (ids.length !== message.attachments.length) throw new Error('Attachment count changed. Review the queue record.');
  message.attachments.forEach((file, i) => io.file(file, ids[i]));
  const eventId = result.status === 'ready' ? io.remind(result.dueDate) : '';
  if (io.syncIssue) io.syncIssue(result);
  io.label(result.status);
  io.finish(result, eventId);
}
function processMessage_(sheet, cfg, labels, id) {
  const row = messageRow_(sheet, id);
  try {
    const message = getMessage_(id);
    sheet.getRange(row, 2).setValue(safeCell_(message.subject));
    const confirmed = sheet.getRange(row, COL.confirmation).getDisplayValue().trim();
    const result = decision_(message, confirmed, cfg);
    if (sheet.getRange(row, COL.event).getDisplayValue() && result.status !== 'ready') {
      throw new Error('A reminder already exists. Inspect the event before reopening this request.');
    }
    applyDecision_(message, result, {
      reserve(count) {
        const cell = sheet.getRange(row, COL.files);
        const saved = cell.getDisplayValue();
        if (saved) return JSON.parse(saved);
        const ids = count ? Drive.Files.generateIds({ count, space: 'drive' }).ids : [];
        cell.setValue(JSON.stringify(ids));
        SpreadsheetApp.flush();
        return ids;
      },
      file(file, fileId) { ensureFile_(file, fileId, cfg.DRIVE_FOLDER_ID, id); },
      remind(date) {
        const eventId = event_(message, date, cfg);
        // A later issue or label write can fail after Calendar has accepted the event.
        sheet.getRange(row, COL.event).setValue(eventId);
        SpreadsheetApp.flush();
        return eventId;
      },
      syncIssue(verdict) {
        const cell = sheet.getRange(row, COL.issue);
        if (!cfg.GITHUB_REPO) {
          if (cell.getDisplayValue()) throw new Error('Restore the configured GitHub repository to finish this tracked request.');
          return;
        }
        const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, cfg.QUEUE_BOOK_ID + '/' + id, Utilities.Charset.UTF_8);
        const key = digest.slice(0, 12).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
        syncGitHubReview_(key, verdict, cfg, cell);
      },
      label(status) {
        const done = status === 'ready';
        Gmail.Users.Messages.modify({ addLabelIds: [done ? labels.done : labels.review],
          removeLabelIds: [labels.input, done ? labels.review : labels.done] }, 'me', id);
      },
      finish(verdict, eventId) {
        sheet.getRange(row, 3, 1, 4).setValues([[safeCell_(cfg.REVIEW_OWNER || verdict.owner), verdict.status === 'ready' ? 'Scheduled' : 'Needs review',
          safeCell_(verdict.reason), verdict.dueDate || '']]);
        sheet.getRange(row, COL.event).setValue(eventId);
        sheet.getRange(row, COL.desk).setValue(safeCell_(verdict.desk || 'Choose manually'));
        SpreadsheetApp.flush();
      }
    });
  } catch (error) {
    sheet.getRange(row, COL.state, 1, 2).setValues([['Retry', safeCell_(error.message)]]);
    throw error;
  }
}

function githubApi_(cfg, method, endpoint, payload) {
  const options = { method, headers: { Authorization: 'Bearer ' + cfg.GITHUB_TOKEN,
    Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    muteHttpExceptions: true, followRedirects: false };
  if (payload) { options.contentType = 'application/json'; options.payload = JSON.stringify(payload); }
  const response = UrlFetchApp.fetch('https://api.github.com/repos/' + cfg.GITHUB_REPO + endpoint, options);
  const code = response.getResponseCode();
  if (code < 200 || code > 299) {
    const error = new Error('GitHub returned HTTP ' + code + '. Inspect the review issue ledger.');
    error.httpStatus = code;
    throw error;
  }
  return JSON.parse(response.getContentText());
}

function syncGitHubReview_(key, verdict, cfg, cell) {
  const repo = cfg.GITHUB_REPO;
  const mark = value => { cell.setValue(value); SpreadsheetApp.flush(); };
  const ledger = cell.getDisplayValue();
  let existing;
  if (ledger) {
    const [recordedRepo, record, extra] = ledger.split('#');
    if (extra || recordedRepo !== repo) throw new Error('The recorded GitHub repository differs from the configured target.');
    if (record === 'pending') {
      // An earlier POST may have succeeded even when its response was lost.
      for (let page = 1; page <= 5 && !existing; page++) {
        const items = githubApi_(cfg, 'get', '/issues?state=all&sort=created&direction=desc&per_page=100&page=' + page);
        existing = items.find(issue => ReviewIssue.matches(issue, key));
        if (items.length < 100) break;
      }
      if (!existing) throw new Error('Uncertain GitHub create for ' + key + '. Inspect the repository before clearing the pending ledger.');
      mark(repo + '#' + existing.number);
    } else {
      if (!/^[1-9]\d*$/.test(record)) throw new Error('Invalid issue number in the ledger.');
      existing = githubApi_(cfg, 'get', '/issues/' + record);
    }
  }
  const plan = ReviewIssue.plan(key, verdict, existing);
  if (plan.operation === 'none') return existing || null;
  if (plan.operation === 'update') return githubApi_(cfg, 'patch', '/issues/' + plan.number, plan.payload);
  mark(repo + '#pending');
  let created;
  try { created = githubApi_(cfg, 'post', '/issues', plan.payload); }
  catch (error) {
    if ([400, 401, 403, 404, 410, 422].includes(error.httpStatus)) mark('');
    throw error;
  }
  if (!ReviewIssue.matches(created, key) || !Number.isSafeInteger(created.number) || created.number <= 0) {
    throw new Error('Unexpected GitHub create response. Inspect the pending ledger.');
  }
  mark(repo + '#' + created.number);
  return created;
}
