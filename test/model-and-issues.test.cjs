const test = require('node:test');
const assert = require('node:assert/strict');
const {classify,training} = require('../desk-model.js');
const evaluation = require('../evaluation/desk-holdout.json');
const issue = require('../review-issue.js');
const {route} = require('../intake.js');
const samples = require('../examples.js');
const {makeWorkspace,walkthrough} = require('../scripts/walkthrough.cjs');

test('holdout has no repeated training subjects and desk advice cannot schedule an event', () => {
  const seen = new Set(Object.values(training).flat().map(t => t.toLowerCase()));
  assert.equal(new Set(evaluation.map(r => r[1])).size, evaluation.length);
  assert.ok(evaluation.every(r => !seen.has(r[1].toLowerCase())));
  assert.equal(classify('Meeting', '').desk, null);
  assert.equal(route(samples[3]).desk,'Investment');
  assert.equal(route(samples[3]).dueDate,null);
  assert.equal(route({...samples[3],attachments:[],confirmedDate:'2027-03-15'}).status,'needs_review');
});
test('the issue payload contains fixed text, opaque key and desk only', () => {
  const key = 'sample-founder-104', decision = {...route(samples[3]), subject:'Private name',body:'Private email',id:'Private id', reason:'Private text'};
  const plan = issue.plan(key, decision);
  assert.equal(plan.operation,'create'); assert.ok(!JSON.stringify(plan).includes('Private'));
  const existing = {...plan.payload, number:1, state:'open'};
  assert.equal(issue.plan(key,decision,existing).operation,'none');
  assert.throws(() => issue.plan('different-key',decision,existing),/mismatch/);
  assert.throws(() => issue.plan(key,decision,{...existing,pull_request:{}}),/mismatch/);
});
test('end-to-end email, file, decision, issue and Calendar replay produces one of each', () => {
  const steps = walkthrough();
  assert.deepEqual(steps.map(s=>s.events),[0,0,1,1]);
  assert.deepEqual(steps.map(s=>s.issueState),['open','open','closed','closed']);
});
test('an accepted issue creation with a lost acknowledgement is recovered by marker', () => {
  const env = makeWorkspace(samples[3],{faults:{lostResponse:1}});
  assert.throws(()=>env.run(),/acknowledgement/);
  assert.match(env.sheet.rows[1][9],/#pending$/);
  assert.equal(env.run().issueState,'open');
  assert.equal(env.calls.filter(r=>r==='post /issues').length,1);
  assert.equal(env.run('2027-03-15').issueState,'closed');
});
test('definite GitHub rejection permits a retry while an unresolved pending entry never reposts', () => {
  const env=makeWorkspace(samples[3],{faults:{reject:1}});
  assert.throws(()=>env.run(),/403/); assert.equal(env.issues.size,0);
  assert.equal(env.sheet.rows[1][9],''); assert.equal(env.run().issueState,'open');
  env.sheet.rows[1][9]='fixture/intake#pending'; env.issues.clear();
  assert.throws(()=>env.run(),/Uncertain/); assert.equal(env.issues.size,0);
});
test('a failed Calendar write keeps the same review issue open until the reminder is recorded', () => {
  const env=makeWorkspace(samples[3],{faults:{calendar:1}});
  env.run(); assert.throws(()=>env.run('2027-03-15'),/calendar/);
  assert.equal(env.issues.get(1).state,'open'); assert.equal(env.events.size,0);
  assert.equal(env.run().issueState,'closed');
  assert.deepEqual([env.files.size,env.events.size,env.issues.size],[1,1,1]);
});
test('a clear request needs no GitHub issue and a missing document cannot release an existing issue', () => {
  const clear=makeWorkspace(samples[0]); assert.equal(clear.run().issues,0); assert.equal(clear.calls.length,0);
  const missing=makeWorkspace(samples[2]); missing.run();
  assert.equal(missing.run('2027-03-15').issueState,'open');
  assert.deepEqual([missing.files.size,missing.events.size],[0,0]);
});
test('the event ID survives a failed issue closure and a changed date cannot silently reopen the case', () => {
  const env=makeWorkspace(samples[3],{faults:{patch:1}});
  env.run(); assert.throws(()=>env.run('2027-03-15'),/503/);
  assert.ok(env.sheet.rows[1][8]); assert.equal(env.events.size,1);
  env.sheet.rows[1][6]='';
  assert.throws(()=>env.run(),/already exists/);
  assert.equal(env.run('2027-03-15').issueState,'closed');
  assert.deepEqual([env.files.size,env.events.size,env.issues.size],[1,1,1]);
});
