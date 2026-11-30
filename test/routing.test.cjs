const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { route, isoDate, calendarFile } = require('../intake.js');
const samples = require('../examples.js');
const base = samples[0];

test('explicit date, ambiguous date, and missing attachment', () => {
  assert.deepEqual(samples.map(sample => [route(sample).status, route(sample).dueDate]),
    [['ready', '2027-03-12'], ['needs_review', null], ['needs_review', null], ['needs_review', null]]);
});
test('supported instructions include the two case-study date formats', () => {
  for (const body of ['Follow-up: 2027-03-12', 'Please follow up on March 12, 2027.',
    'Please review the attached draft. Set a follow-up reminder for March 12, 2027.']) {
    assert.equal(route({ ...base, body }).dueDate, '2027-03-12');
  }
});
test('incidental, conditional, quoted or competing dates go to review', () => {
  for (const body of ['The draft was signed on March 12, 2027.', 'Do not follow up on March 12, 2027.',
    'Follow-up: 2027-03-12\nActually, wait until I confirm.', 'Follow up on March 12, 2027 or March 15, 2027.',
    '> Follow-up: 2027-03-12', 'Follow up on 03/04/27.', '']) {
    assert.equal(route({ ...base, body }).status, 'needs_review', body);
  }
});
test('invalid, past, and valid leap dates are distinguished', () => {
  assert.equal(isoDate('2028-02-29'), '2028-02-29');
  for (const date of ['2027-02-29', '2027-04-31', '2027-02-28', '2027-13-12', '2027-3-12']) {
    assert.equal(route({ ...base, body: 'Follow-up: ' + date }).dueDate, null);
  }
});
test('human confirmation fixes timing only', () => {
  assert.equal(route({ ...samples[1], confirmedDate: '2027-03-14' }).dueDate, '2027-03-14');
  assert.equal(route({ ...samples[2], confirmedDate: '2027-03-14' }).status, 'needs_review');
  assert.equal(route({ ...base, confirmedDate: 'bad' }).dueDate, null);
  assert.throws(() => route({ ...base, id: 'bad\nid' }));
});
test('ICS download is all-day, has a stable UID, and handles month boundaries', () => {
  const decision = route({ ...base, confirmedDate: '2028-02-29' });
  const file = calendarFile(decision, new Date('2027-03-02T12:00:00Z'));
  for (const line of ['UID:REQ-101@intake.example', 'DTSTAMP:20270302T120000Z',
    'DTSTART;VALUE=DATE:20280229', 'DTEND;VALUE=DATE:20280301', 'BEGIN:VALARM']) {
    assert.ok(file.includes(line + '\r\n'));
  }
  assert.throws(() => calendarFile(route(samples[1])));
});
function readWorkflow(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'workflows', name), 'utf8'));
}
function runCode(node, items) {
  const script = '(function(){' + node.parameters.jsCode + '\n})()';
  return JSON.parse(JSON.stringify(vm.runInNewContext(script, {
    $input: { all: () => items, first: () => items[0] }
  }, { timeout: 1000 })));
}
test('generated n8n sample code routes the same four requests as the browser', () => {
  const workflow = readWorkflow('demo.json');
  const cases = runCode(workflow.nodes[1], []);
  assert.deepEqual(cases.map(item => item.json), samples);
  const outcomes = runCode(workflow.nodes[2], cases);
  assert.deepEqual(outcomes.map(item => item.json), samples.map(sample => route(sample)));
  assert.deepEqual(outcomes.map(item => item.pairedItem.item), [0, 1, 2, 3]);
});
test('live webhook uses header auth and returns one matching decision', () => {
  const workflow = readWorkflow('google-intake.json');
  assert.equal(workflow.nodes[0].parameters.authentication, 'headerAuth');
  assert.equal(workflow.nodes[0].parameters.responseData, 'firstEntryJson');
  const request = { ...samples[1], confirmedDate: '2027-03-14' };
  assert.deepEqual(runCode(workflow.nodes[1], [{ json: { body: request } }]), [{ json: route(request) }]);
});
