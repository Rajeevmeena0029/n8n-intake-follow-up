'use strict';
const field = id => document.getElementById(id);
let currentDecision;
function requestFromForm(confirmedDate) {
  return { ...exampleRequests[Number(field('example').value)], body: field('message').value,
    attachments: field('attached').checked ? ['sample-draft.txt'] : [], confirmedDate };
}
function show(confirmedDate) {
  const input = requestFromForm(confirmedDate);
  currentDecision = Intake.route(input);
  const ready = currentDecision.status === 'ready';
  field('status').textContent = ready ? 'Ready for calendar' : 'Needs human review';
  field('status').classList.toggle('hold', !ready);
  field('reason').textContent = currentDecision.reason;
  field('request-id').textContent = input.id;
  field('owner').textContent = currentDecision.owner;
  field('due').textContent = currentDecision.dueDate || 'Awaiting confirmation';
  field('download').hidden = !ready;
  field('review').hidden = ready || !input.attachments.length;
  field('confirmed').min = input.receivedDate;
  field('approve').disabled = !field('confirmed').value;
}
function choose() {
  const input = exampleRequests[Number(field('example').value)];
  field('subject').textContent = input.subject;
  field('received').textContent = 'Received ' + input.receivedDate;
  field('message').value = input.body;
  field('attached').checked = Boolean(input.attachments.length);
  field('confirmed').value = '';
  show();
}
function invalidate() {
  currentDecision = null;
  field('status').textContent = 'Ready to evaluate';
  field('status').classList.remove('hold');
  field('reason').textContent = 'Run the edited request to update the decision.';
  field('due').textContent = 'Pending';
  field('review').hidden = field('download').hidden = true;
  field('confirmed').value = '';
}
field('example').addEventListener('change', choose);
field('message').addEventListener('input', invalidate);
field('attached').addEventListener('change', invalidate);
field('confirmed').addEventListener('input', () => { field('approve').disabled = !field('confirmed').value; });
field('run').addEventListener('click', () => { field('confirmed').value = ''; show(); });
field('approve').addEventListener('click', () => {
  if (field('confirmed').reportValidity()) show(field('confirmed').value);
});
field('download').addEventListener('click', () => {
  if (!currentDecision || currentDecision.status !== 'ready') return;
  const url = URL.createObjectURL(new Blob([Intake.calendarFile(currentDecision)], { type: 'text/calendar;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = currentDecision.id + '-follow-up.ics';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
choose();
