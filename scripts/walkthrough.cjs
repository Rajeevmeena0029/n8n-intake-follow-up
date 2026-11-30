/* Exercise processMessage_ unchanged with an in-memory Google account and GitHub repository. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const Intake = require('../intake.js');
const cases = require('../examples.js');
const root = path.join(__dirname, '..');

function sheetDouble() {
  const rows = [['Gmail ID']];
  return { rows, getLastRow: () => rows.length, appendRow: r => rows.push([...r]),
    getRange(row, col, height = 1, width = 1) {
      const get = () => rows[row - 1]?.[col - 1] || '';
      const set = v => { rows[row - 1][col - 1] = v; };
      return { getDisplayValue: get, setValue: set,
        setValues(values) {
          for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows[row - 1 + y][col - 1 + x] = values[y][x];
        },
        createTextFinder(key) {
          return { matchEntireCell() { return this; }, findNext() {
            const i = rows.findIndex((r, n) => n >= row - 1 && r[col - 1] === key);
            return i < 0 ? null : { getRow: () => i + 1 };
          } };
        } };
    } };
}
function makeWorkspace(sample = cases[3], options = {}) {
  const id = 'f1c7104', repo = options.repo || 'fixture/intake', sheet = sheetDouble();
  const files = new Map(), events = new Map(), issues = new Map(), labels = new Set(['input']);
  const calls = [], faults = { ...options.faults };
  const cfg = { QUEUE_BOOK_ID: 'fictional-book', DRIVE_FOLDER_ID: 'folder', CALENDAR_ID: 'calendar',
    N8N_WEBHOOK_URL: 'https://router.invalid/intake', INTAKE_KEY: 'fixture', GITHUB_REPO: repo, GITHUB_TOKEN: 'fixture' };
  const get = (map, key) => { if (!map.has(key)) throw Error('404 Not Found'); return map.get(key); };
  const response = (code, value) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(value) });
  const encode = text => Buffer.from(text).toString('base64url');
  const gmail = { internalDate: String(Date.parse(sample.receivedDate + 'T12:00:00Z')),
    payload: { mimeType: 'multipart/mixed', headers: [{name:'Subject', value:sample.subject}], parts: [
      { mimeType: 'text/plain', body: { data: encode(sample.body) } },
      ...sample.attachments.map((name, i) => ({ filename: name, mimeType: 'text/plain',
        headers: [{name:'Content-Disposition', value:'attachment'}], body: { attachmentId: 'a'+i, size: 15 } })),
    ] } };
  const ctx = vm.createContext({
    Gmail: { Users: { Messages: { get: () => gmail, Attachments: { get: () => ({data:encode('Fictional draft')}) },
      modify(change) { change.addLabelIds.forEach(x => labels.add(x)); change.removeLabelIds.forEach(x => labels.delete(x)); } } } },
    Drive: { Files: { get: key => get(files, key), generateIds: ({count}) => ({ids:Array.from({length:count}, (_, i) => 'reserved-'+i)}),
      create(file, blob) { assert.ok(!files.has(file.id)); files.set(file.id, {...file, text:blob.getDataAsString()}); } } },
    Calendar: { Events: { get: (_, key) => get(events, key), insert(event) {
      if (faults.calendar) { faults.calendar--; throw Error('Temporary calendar failure'); }
      assert.ok(!events.has(event.id)); events.set(event.id, event);
    } } },
    SpreadsheetApp: { flush() {} }, Session: { getScriptTimeZone: () => 'America/Los_Angeles' },
    Utilities: { base64DecodeWebSafe: s => [...Buffer.from(s, 'base64url')],
      newBlob: bytes => ({getDataAsString: () => Buffer.from(bytes).toString('utf8')}),
      formatDate: date => date.toISOString().slice(0, 10), DigestAlgorithm: {SHA_256:'sha256'}, Charset: {UTF_8:'utf8'},
      computeDigest: (alg, str) => [...crypto.createHash(alg).update(str).digest()] },
    UrlFetchApp: { fetch(url, req) {
      const data = req.payload && JSON.parse(req.payload);
      if (url === cfg.N8N_WEBHOOK_URL) {
        assert.equal(req.headers['X-Intake-Key'], cfg.INTAKE_KEY);
        assert.deepEqual(data.attachments, sample.attachments.map((_, i) => 'document-'+(i+1)));
        return response(200, (options.decide || Intake.route)(data));
      }
      const prefix = 'https://api.github.com/repos/'+repo;
      assert.ok(url.startsWith(prefix+'/issues')); assert.equal(req.headers.Authorization, 'Bearer fixture');
      const endpoint = url.slice(prefix.length), number = Number(endpoint.split('/')[2]);
      calls.push(req.method + ' ' + endpoint.split('?')[0]);
      if (options.github) {
        const result = options.github(req.method, endpoint, data);
        if (result.value?.number) issues.set(result.value.number, result.value);
        return response(result.code, result.value);
      }
      if (req.method === 'get' && endpoint.startsWith('/issues?')) return response(200, [...issues.values()]);
      if (req.method === 'get') return response(issues.has(number) ? 200 : 404, issues.get(number) || {});
      if (req.method === 'post') {
        if (faults.reject) { faults.reject--; return response(403, {}); }
        const n = issues.size + 1, issue = {number:n, state:'open', ...data}; issues.set(n,issue);
        if (faults.lostResponse) { faults.lostResponse--; throw Error('Simulated lost acknowledgement'); }
        return response(201, issue);
      }
      assert.equal(req.method,'patch');
      if (faults.patch) { faults.patch--; return response(503, {}); }
      Object.assign(get(issues, number), data); return response(200, get(issues, number));
    } },
  });
  for (const file of ['review-issue.js','google/Intake.gs']) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);
  function run(confirmedDate) {
    if (confirmedDate) sheet.getRange(2,7).setValue(confirmedDate);
    ctx.processMessage_(sheet,cfg,{input:'input',review:'review',done:'complete'},id);
    const row = sheet.rows[1];
    return {queue:row[3], desk:row[10], driveFiles:files.size, events:events.size, issues:issues.size,
      issueState:[...issues.values()][0]?.state || null, date:row[5] || null};
  }
  return {run, sheet, files, events, issues, labels, calls};
}
function walkthrough(options = {}) {
  const env = makeWorkspace(cases[3],options);
  const steps = [
    {step:'Receive founder email',...env.run()},
    {step:'Replay held request',...env.run()},
    {step:'Approve March 15',...env.run('2027-03-15')},
    {step:'Replay approval',...env.run()},
  ];
  assert.equal(steps[0].issueState,'open'); assert.equal(steps[0].events,0);
  assert.deepEqual([env.files.size,env.events.size,env.issues.size],[1,1,1]);
  assert.equal(steps[3].issueState,'closed'); assert.equal(steps[3].date,'2027-03-15');
  assert.equal([...env.files.values()][0].text,'Fictional draft');
  return steps;
}
module.exports = {makeWorkspace, walkthrough};
if (require.main === module) console.table(walkthrough());
