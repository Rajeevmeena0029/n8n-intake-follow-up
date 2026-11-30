const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { route } = require('../intake.js');
const samples = require('../examples.js');
const adapter = fs.readFileSync(path.join(__dirname, '..', 'google', 'Intake.gs'), 'utf8');
function workspace(bindings = {}) {
  const context = vm.createContext(bindings);
  new vm.Script(adapter).runInContext(context);
  return context;
}
function mockServices() {
  const files = new Map(), events = new Map();
  const get = (map, id) => { if (!map.has(id)) throw Error('404 Not Found'); return map.get(id); };
  const ctx = workspace({
    Drive: { Files: { get: id => get(files, id), create: file => { assert.ok(!files.has(file.id)); files.set(file.id, file); } } },
    Calendar: { Events: { get: (_, id) => get(events, id), insert: event => { assert.ok(!events.has(event.id)); events.set(event.id, event); } } },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, value) => [...createHash(algorithm).update(value).digest()] },
  });
  const config = { QUEUE_BOOK_ID: 'fictional-queue', CALENDAR_ID: 'sample-calendar' };
  const cfg = { files, events, ctx };
  cfg.run = (request, options = {}) => {
    const attachments = request.attachments.map(name => ({ name, blob: () => 'sample document' }));
    const message = { ...request, attachments };
    const ids = attachments.map((_, i) => 'reserved-' + request.id + '-' + i);
    ctx.applyDecision_(message, options.result || route(request), {
      reserve: () => options.reserved || ids,
      file: (file, id) => ctx.ensureFile_(file, id, 'sample-folder', request.id),
      remind: day => {
        if (options.failCalendar) throw Error('simulated calendar failure');
        return ctx.event_(message, day, config);
      },
      label: () => { if (options.failLabel) throw Error('simulated label failure'); },
      finish: (decision, eventId) => { cfg.last = { status: decision.status, eventId }; },
    });
  };
  return cfg;
}
test('ambiguous intake files attachments, schedules nothing, then accepts explicit approval', () => {
  const mock = mockServices();
  mock.run(samples[1]);
  assert.equal(mock.files.size, 1);
  assert.equal(mock.events.size, 0);
  assert.equal(mock.last.status, 'needs_review');
  const updated = { ...samples[1], confirmedDate: '2027-03-15' };
  mock.run(updated); mock.run(updated);
  assert.equal(mock.files.size, 1);
  assert.equal(mock.events.size, 1);
  const event = [...mock.events.values()][0];
  assert.equal(event.start.date, '2027-03-15');
  assert.equal(event.end.date, '2027-03-16');
});
test('calendar and label failures are recoverable without duplicate files or reminders', () => {
  const mock = mockServices();
  const request = { ...samples[0], attachments: ['one.txt', 'two.txt'] };
  assert.throws(() => mock.run(request, {failCalendar: true}), /simulated/);
  assert.equal(mock.files.size, 2);
  assert.equal(mock.events.size, 0);
  assert.throws(() => mock.run(request, {failLabel: true}), /simulated/);
  assert.equal(mock.events.size, 1);
  mock.run(request); mock.run(request);
  assert.equal(mock.files.size, 2);
  assert.equal(mock.events.size, 1);
  assert.equal(mock.last.status, 'ready');
});
test('incorrect response, missing document and mismatched reserved ID count cannot schedule', () => {
  const mock = mockServices();
  assert.throws(() => mock.run(samples[0], {result: {...route(samples[0]), id: 'other'}}));
  assert.throws(() => mock.run(samples[0], {reserved: ['one','two']}));
  assert.throws(() => mock.run(samples[2], {result: {...route(samples[2]), status: 'ready', dueDate: '2027-03-12'}}));
  mock.run(samples[2]);
  assert.equal(mock.events.size, 0); assert.equal(mock.files.size, 0);
});
test('user edits to a previously created reminder are preserved for manual review', () => {
  const mock = mockServices();
  mock.run(samples[0]);
  [...mock.events.values()][0].start.date = '2027-03-20';
  assert.throws(() => mock.run(samples[0]), /existing calendar event changed/);
  assert.equal(mock.events.size, 1);
});
test('transient access failures are not interpreted as absent files', () => {
  const ctx = workspace();
  assert.throws(() => ctx.existing_(() => { throw Error('HTTP 503'); }), /503/);
  assert.equal(ctx.existing_(() => { throw Error('File not found: abc'); }), null);
  assert.equal(ctx.safeCell_('=1+1'), "'=1+1");
});
