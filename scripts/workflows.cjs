const fs = require('node:fs');
const path = require('node:path');
const examples = require('../examples.js');
const root = path.resolve(__dirname, '..');
const core = ['desk-model.js', 'intake.js'].map(file =>
  fs.readFileSync(path.join(root, file), 'utf8').split('\nif (typeof module')[0]).join('\n');
const settings = { executionOrder: 'v1', saveDataErrorExecution: 'none',
  saveDataSuccessExecution: 'none', saveManualExecutions: false };
const manual = { id: 'c121f3a9-a370-4e5c-9b28-74ea4b727901', name: 'Run samples',
  type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} };
const webhook = { id: '7711ab6b-07e1-4ec5-a277-44462bb06099', name: 'Receive Google request',
  type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0],
  webhookId: 'f5074ee0-1697-4146-a3ea-bbfb6c8ff0e5',
  parameters: { httpMethod: 'POST', path: 'intake-follow-up-v1', authentication: 'headerAuth',
    responseMode: 'lastNode', responseData: 'firstEntryJson', options: {} } };

function codeNode(id, name, x, jsCode) {
  return { id, name, type: 'n8n-nodes-base.code', typeVersion: 2, position: [x, 0],
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode } };
}
function connect(to) { return { main: [[{ node: to, type: 'main', index: 0 }]] }; }
const fixture = codeNode('12426cc3-f150-43b0-99ed-8ded76bbd3ca', 'Load fictional requests', 240,
  'const requests = ' + JSON.stringify(examples, null, 2) + ';\nreturn requests.map(json => ({ json }));');
const routeSamples = codeNode('15fa1f8c-6fb0-4e52-b97c-a2e21cb091ef', 'Evaluate follow-up', 480,
  core + '\nreturn $input.all().map((item, index) => ({ json: Intake.route(item.json), pairedItem: { item: index } }));');
const routeLive = codeNode('a020f52c-eb93-40cd-b55e-0337fa169483', 'Evaluate Google request', 240,
  core + '\nreturn [{ json: Intake.route($input.first().json.body) }];');
const workflows = {
  'demo.json': { name: 'Intake follow-up - sample requests', active: false, settings,
    nodes: [manual, fixture, routeSamples],
    connections: { [manual.name]: connect(fixture.name), [fixture.name]: connect(routeSamples.name) } },
  'google-intake.json': { name: 'Intake follow-up - Google Workspace', active: false, settings,
    nodes: [webhook, routeLive], connections: { [webhook.name]: connect(routeLive.name) } },
};
for (const [filename, workflow] of Object.entries(workflows)) {
  const target = path.join(root, 'workflows', filename);
  const serialized = JSON.stringify(workflow, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(target, 'utf8') !== serialized) throw new Error('Rebuild ' + filename + ' with node scripts/workflows.cjs');
  } else {
    fs.writeFileSync(target, serialized);
  }
}

// Embed the download so it also works when index.html is opened directly from disk.
const indexFile = path.join(root, 'index.html');
const current = fs.readFileSync(indexFile, 'utf8');
const sample = fs.readFileSync(path.join(root, 'workflows', 'demo.json'));
const downloadPattern = /href="[^"]+" download="demo\.json"/;
if (!downloadPattern.test(current)) throw new Error('Missing workflow download link in index.html.');
const index = current.replace(downloadPattern, () =>
  'href="data:application/json;base64,' + sample.toString('base64') + '" download="demo.json"');
if (process.argv.includes('--check')) {
  if (current !== index) throw new Error('Rebuild the browser workflow download with npm run build.');
} else {
  fs.writeFileSync(indexFile, index);
}
