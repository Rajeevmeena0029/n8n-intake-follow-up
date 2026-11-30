const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const checking = process.argv[2] === '--check';
const destination = process.argv[checking ? 3 : 2];
if (!destination) throw new Error('Pass an output filename for the standalone HTML demo.');

const scripts = ['desk-model.js', 'intake.js', 'review-issue.js', 'examples.js', 'app.js']
  .map(file => '<script>\n' + read(file).replace(/<\/script/gi, '<\\/script') + '\n</script>')
  .join('\n');
const page = read('index.html')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + read('style.css') + '\n</style>')
  .replace(/\s*<script defer src="[^"]+"><\/script>/g, '')
  .replace('</body>', () => scripts + '\n</body>');
if (checking) {
  if (fs.readFileSync(path.resolve(destination), 'utf8') !== page) {
    throw new Error('Regenerate the single-file demo with npm run build.');
  }
} else {
  fs.writeFileSync(path.resolve(destination), page);
}
