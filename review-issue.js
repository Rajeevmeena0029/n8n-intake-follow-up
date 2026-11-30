/* The browser demo, Google Apps Script, and the evaluation use this same policy. */
const ReviewIssue = (() => {
  const reasons = {
    missing_document: 'Request the missing document.',
    invalid_received_date: 'Verify the date of receipt.',
    confirm_date: 'Confirm one follow-up date with the sender.',
    past_date: 'Verify the requested date against the date of receipt.',
  };
  function marker(key) {
    if (typeof key !== 'string' || !/^[a-z0-9_-]{4,64}$/.test(key)) throw new Error('Invalid review key.');
    return '<!-- intake-review:' + key + ' -->';
  }
  function matches(issue, key) {
    return Boolean(issue && !issue.pull_request && String(issue.body || '').split('\n').includes(marker(key)));
  }
  function plan(key, decision, existing) {
    const tag = marker(key);
    if (!decision || !['ready', 'needs_review'].includes(decision.status)) throw new Error('Invalid review decision.');
    if (existing && (!matches(existing, key) || !Number.isSafeInteger(existing.number) || existing.number <= 0 ||
        !['open', 'closed'].includes(existing.state))) throw new Error('Issue identity mismatch. Inspect the queue.');
    if (decision.status === 'ready') {
      return existing && existing.state === 'open'
        ? { operation: 'update', number: existing.number, payload: { state: 'closed', state_reason: 'completed' } }
        : { operation: 'none' };
    }
    if (existing) return existing.state === 'closed'
      ? { operation: 'update', number: existing.number, payload: { state: 'open', state_reason: 'reopened' } }
      : { operation: 'none' };
    const desk = ['Investment', 'Legal', 'Operations'].includes(decision.desk) ? decision.desk : 'General review';
    const reason = reasons[decision.reasonCode] || 'Review the original request.';
    return { operation: 'create', payload: {
      title: 'Intake review · ' + key,
      body: [tag, 'Review desk: ' + desk, 'Next action: ' + reason, '',
        'The intake queue holds the original request and approval record.'].join('\n'),
    } };
  }
  return { marker, matches, plan };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ReviewIssue;
