// Run the exact Code-node bodies with n8n-shaped envelopes and binary helpers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const project = path.resolve(__dirname, '..');
const workflow = JSON.parse(fs.readFileSync(path.join(project, 'workflows/deal-rewind.json')));
const sample = JSON.parse(fs.readFileSync(path.join(project, 'examples/sample.json')));
const AsyncFunction = (async function () {}).constructor;
const code = name => workflow.nodes.find(n => n.name === name).parameters.jsCode;
const reader = new AsyncFunction('$input', code('Read request'));
const assembler = new AsyncFunction('$input', '$', code('Prepare dossier'));
async function read(envelope, bytes) {
  const result = await reader.call({
    helpers: { getBinaryDataBuffer: async (index, field) => {
      assert.equal(index, 0);
      assert.equal(field, 'amendment');
      return bytes;
    } },
  }, { all: () => [envelope] });
  return result[0].json;
}
async function assemble(request, value) {
  const result = await assembler({ first: () => ({ json: value }) }, name => {
    assert.equal(name, 'Read request');
    return { first: () => ({ json: request }) };
  });
  return result[0].json;
}
test('manual start loads a fictional case; custom JSON preserves the submitted case', async () => {
  const manual = await read({ json: {} });
  assert.equal(manual.needsSample, true);
  assert.deepEqual(await assemble(manual, sample), { case: sample, mode: 'offline' });
  const custom = { ...sample, dataset: 'Custom data' };
  const input = await read({ json: { body: { case: custom, mode: 'ai' } } });
  assert.equal(input.needsSample, false);
  assert.deepEqual(await assemble(input, {}), { case: custom, mode: 'ai' });
});
test('a UTF-8 multipart upload replaces the amendment and retains the supplied source ID', async () => {
  const input = await read({
    json: { body: { case: JSON.stringify(sample), amendment_id: 'Addendum §4' } },
    binary: { amendment: { fileName: 'new.txt' } },
  }, Buffer.from('   Désormais, des conditions écrites s’appliquent.   '));
  const result = await assemble(input, {});
  assert.deepEqual(result.case.amendment, { id: 'Addendum §4', text: 'Désormais, des conditions écrites s’appliquent.' });
  assert.deepEqual(result.case.deals, sample.deals);
});
test('incomplete or malformed uploads fail before analysis', async () => {
  await assert.rejects(read({ json: { body: {} } }), /Supply case/);
  await assert.rejects(read({ json: { body: { case: null } } }), /complete case/);
  await assert.rejects(read({ json: { body: { demo: true, mode: 'bad' } } }), /Select offline/);
  const item = { json: { body: { demo: true } }, binary: { amendment: { fileName: 'bad.txt' } } };
  await assert.rejects(read(item, Buffer.from([0xff])), /encoded data/);
  await assert.rejects(read(item, Buffer.from([0x00])), /nonempty/);
  await assert.rejects(read(item, Buffer.alloc(65537)), /64 KiB/);
  await assert.rejects(read({ ...item, binary: { other: {} } }), /amendment field/);
});
