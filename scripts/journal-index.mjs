import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const journal = resolve(import.meta.dirname, '../docs/journal');
const indexPath = resolve(journal, 'README.md');
const marker = '<!-- journal-index -->';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--check')) {
  console.error('Использование: node scripts/journal-index.mjs [--check]');
  process.exit(2);
}

const previous = readFileSync(indexPath, 'utf8');
const parts = previous.split(marker);
if (parts.length !== 2) throw new Error('В README.md нужна одна метка ' + marker);

const notes = readdirSync(journal)
  .filter(name => name.endsWith('.md') && name !== 'README.md')
  .sort().reverse();

const links = notes.map(name => {
  if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(name)) {
    throw new Error('Проверьте дату и тему в имени записи: ' + name);
  }
  const heading = readFileSync(resolve(journal, name), 'utf8').split(/\r?\n/, 1)[0];
  if (!/^# \S/.test(heading)) throw new Error('В начале записи нужен заголовок: ' + name);
  const title = heading.slice(2).trim().replace(/[\\[\]]/g, '\\$&');
  return `- ${name.slice(0, 10)} · [${title}](${name})`;
});

const next = parts[0] + marker + '\n\n' + links.join('\n') + '\n';
if (next !== previous) {
  if (args[0] === '--check') {
    console.error('Указатель устарел. Обновите его командой node scripts/journal-index.mjs');
    process.exitCode = 1;
  } else {
    const draft = resolve(journal, '.journal-index-' + randomUUID());
    try {
      writeFileSync(draft, next, { flag: 'wx' });
      renameSync(draft, indexPath);
    } finally {
      rmSync(draft, { force: true });
    }
  }
}
