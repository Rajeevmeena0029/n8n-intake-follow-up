/* Each training row is an invented subject line. This file also runs inside n8n. */
const DeskModel = (() => {
  const training = {
    Investment: [
      'Founder pitch deck for seed round', 'Investor update with traction metrics',
      'Diligence memo on founder and market', 'Seed financing pitch and cap table',
      'Portfolio company quarterly investor update', 'Market sizing and competitor diligence',
      'Startup fundraising round and runway', 'Founder introduction and product deck',
      'Investment memo on revenue traction', 'Pitch deck for portfolio discussion',
      'Cap table and seed ownership', 'Fundraising pipeline and investment thesis',
    ],
    Legal: [
      'Counsel review of contract redline', 'NDA signature and confidentiality terms',
      'Indemnity clause in service agreement', 'Legal review of amendment language',
      'Counsel comments on liability clause', 'Contract signature on updated NDA',
      'Discovery request and litigation deadline', 'Court filing and opposing counsel',
      'Redline of confidentiality agreement', 'Contract amendment and liability carveout',
      'Counsel review of litigation filing', 'Legal memo about indemnity terms',
    ],
    Operations: [
      'Vendor invoice and purchase order', 'Employee onboarding checklist and training',
      'Reimbursement receipt for travel expense', 'Supplier invoice for payment processing',
      'Facilities maintenance and equipment inventory', 'Team scheduling and onboarding calendar',
      'Vendor renewal and procurement budget', 'Travel receipt and reimbursement approval',
      'Payroll reconciliation and timesheet correction', 'Purchase order for office equipment',
      'Supplier onboarding and vendor checklist', 'Inventory count and facilities maintenance',
    ],
  };
  const stop = new Set('a an and are as at attached by check document draft for from in is it of on our please request review the this to up with your follow'.split(' '));
  const tokenize = text => (String(text || '').toLowerCase().match(/[a-z]+/g) || []).filter(word => !stop.has(word));
  const labels = Object.keys(training);
  const counts = {}, totals = {}, vocabulary = new Set();
  for (const label of labels) {
    counts[label] = new Map();
    totals[label] = 0;
    for (const phrase of training[label]) {
      for (const token of tokenize(phrase)) {
        vocabulary.add(token);
        counts[label].set(token, (counts[label].get(token) || 0) + 1);
        totals[label]++;
      }
    }
  }
  function classify(subject, body) {
    const tokens = tokenize(String(subject || '') + ' ' + String(body || '')).filter(t => vocabulary.has(t));
    const unknown = { desk: null, evidence: [] };
    if (!tokens.length) return unknown;
    const scores = labels.map(label => {
      const denominator = totals[label] + vocabulary.size;
      const score = tokens.reduce((sum, word) => sum + Math.log(((counts[label].get(word) || 0) + 1) / denominator), 0);
      return { label, score };
    }).sort((a, b) => b.score - a.score);
    const winner = scores[0].label;
    const evidence = [...new Set(tokens)].filter(word => counts[winner].has(word) &&
      labels.every(label => label === winner || !counts[label].has(word)));
    if (evidence.length < 2 || scores[0].score - scores[1].score < Math.log(3)) return unknown;
    return { desk: winner, evidence: evidence.slice(0, 3) };
  }
  return { classify, training };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = DeskModel;
