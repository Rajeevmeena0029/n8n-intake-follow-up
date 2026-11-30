const { route } = require('../intake.js');
const examples = require('../examples.js');
console.table(examples.map(example => {
  const { id, status, dueDate, reason } = route(example);
  return { id, status, dueDate: dueDate || '', reason };
}));
