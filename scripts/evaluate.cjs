const fs = require('node:fs');
const path = require('node:path');
const { classify, training } = require('../desk-model.js');
const held = require('../evaluation/desk-holdout.json');
const rows = held.map(([expected, subject]) => {
  const result = classify(subject, '');
  return { subject, expected, predicted: result.desk || 'Manual', evidence: result.evidence };
});
const assigned = rows.filter(r => r.predicted !== 'Manual');
const correct = rows.filter(r => r.predicted === r.expected);
const summary = {
  training: Object.values(training).flat().length, holdout: rows.length,
  correct: correct.length, assignments: assigned.length,
  correctAssignments: assigned.filter(r => r.predicted === r.expected).length,
  abstentions: rows.length - assigned.length,
  incorrectAssignments: assigned.filter(r => r.predicted !== r.expected).length,
  expertCasesDeferred: rows.filter(r => r.predicted === 'Manual' && r.expected !== 'Manual').length,
  manualCasesCorrectlyDeferred: rows.filter(r => r.predicted === 'Manual' && r.expected === 'Manual').length,
  alwaysInvestmentCorrect: rows.filter(r => r.expected === 'Investment').length,
};
const report = JSON.stringify({ summary, rows }, null, 2) + '\n';
const target = path.join(__dirname, '..', 'evaluation', 'results.json');
if (process.argv.includes('--write')) fs.writeFileSync(target, report);
if (process.argv.includes('--check') && fs.readFileSync(target, 'utf8') !== report) {
  throw new Error('Evaluation output changed. Inspect and regenerate evaluation/results.json.');
}
console.log(JSON.stringify(summary, null, 2));
