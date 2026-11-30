/* This file is also embedded in the two n8n Code nodes by scripts/workflows.cjs. */
const Intake = (() => {
  const model = typeof DeskModel !== 'undefined' ? DeskModel : require('./desk-model.js');
  const months = 'January February March April May June July August September October November December'.split(' ');
  const owner = 'Document reviewer';

  function isoDate(value) {
    if (typeof value !== 'string' || !/^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + 'T12:00:00Z');
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
    return value;
  }

  function parseDate(text) {
    const iso = isoDate(text);
    if (iso) return iso;
    const result = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(text);
    if (!result) return null;
    const month = months.findIndex(name => name.toLowerCase() === result[1].toLowerCase());
    if (month < 0) return null;
    return isoDate(result[3] + '-' + String(month + 1).padStart(2, '0') + '-' + result[2].padStart(2, '0'));
  }

  function requestedDate(body) {
    const instruction = body.trim().replace(/\s+/g, ' ');
    // Match the entire instruction so quoted, negated and conflicting requests go to review.
    const formats = [
      /^follow-up:\s*(\d{4}-\d{2}-\d{2})\.?$/i,
      /^(?:please )?follow up on (.+?)\.?$/i,
      /^please review the attached (?:draft|document) and follow up on (.+?)\.?$/i,
      /^please review the attached (?:draft|document)\. set a follow-up reminder for (.+?)\.?$/i,
    ];
    for (const format of formats) {
      const match = format.exec(instruction);
      if (match) return parseDate(match[1]);
    }
    return null;
  }

  function route(request) {
    if (!request || typeof request.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(request.id)) {
      throw new Error('A stable request ID is required.');
    }
    const base = { id: request.id, owner, dueDate: null, ...model.classify(request.subject, request.body) };
    const hold = (reasonCode, reason) => ({ ...base, status: 'needs_review', reasonCode, reason });
    if (!Array.isArray(request.attachments) || !request.attachments.length) return hold('missing_document', 'Add the review document.');
    if (typeof request.body !== 'string') return hold('confirm_date', 'Confirm a follow-up date.');
    if (!isoDate(request.receivedDate)) return hold('invalid_received_date', 'Check the received date.');
    const approved = request.confirmedDate != null && request.confirmedDate !== '';
    const dueDate = approved ? isoDate(request.confirmedDate) : requestedDate(request.body);
    if (!dueDate) return hold('confirm_date', approved ? 'Enter a valid confirmed date in YYYY-MM-DD format.' : 'Confirm a single, explicit follow-up date.');
    if (dueDate < request.receivedDate) return hold('past_date', 'The follow-up precedes the request. Confirm a later date.');
    return { ...base, status: 'ready', dueDate, reasonCode: approved ? 'approved' : 'explicit_date',
      reason: approved ? 'Date confirmed by a reviewer.' : 'Explicit date in the request.' };
  }

  function nextDate(value) {
    const date = new Date(value + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  }

  function calendarFile(decision, now = new Date()) {
    if (decision.status !== 'ready' || !isoDate(decision.dueDate) || !/^[A-Za-z0-9_-]{1,100}$/.test(decision.id)) {
      throw new Error('A confirmed request is required to export a reminder.');
    }
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const day = decision.dueDate.replace(/-/g, '');
    const end = nextDate(decision.dueDate).replace(/-/g, '');
    // Fold long content lines at 75 octets. Every generated line is ASCII.
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Intake Follow-up//EN', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT', 'UID:' + decision.id + '@intake.example', 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + day,
      'DTEND;VALUE=DATE:' + end, 'SUMMARY:Document review follow-up', 'BEGIN:VALARM', 'ACTION:DISPLAY',
      'DESCRIPTION:Document review follow-up', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
    return lines.map(line => line.length <= 75 ? line : line.slice(0, 75) + '\r\n ' + line.slice(75)).join('\r\n') + '\r\n';
  }

  return { isoDate, route, calendarFile };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Intake;
