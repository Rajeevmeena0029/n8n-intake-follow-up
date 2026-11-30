const exampleRequests = [
  { id: 'REQ-101', subject: 'Draft review with a date', receivedDate: '2027-03-01',
    body: 'Please review the attached draft and follow up on March 12, 2027.', attachments: ['sample-draft.txt'] },
  { id: 'REQ-102', subject: 'Draft review with an unclear date', receivedDate: '2027-03-01',
    body: 'Please review the attached draft sometime next week.', attachments: ['sample-draft.txt'] },
  { id: 'REQ-103', subject: 'Draft missing from the email', receivedDate: '2027-03-01',
    body: 'Follow-up: 2027-03-12', attachments: [] },
  { id: 'REQ-104', subject: 'Founder pitch deck for a seed round', receivedDate: '2027-03-01',
    body: 'Can we discuss the attached deck sometime next week?', attachments: ['sample-draft.txt'] },
];
if (typeof module !== 'undefined' && module.exports) module.exports = exampleRequests;
