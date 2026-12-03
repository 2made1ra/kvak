import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 };
const branch = execFileSync('git', ['branch', '--show-current'], options).trim()
  || 'detached HEAD ' + execFileSync('git', ['rev-parse', '--short', 'HEAD'], options).trim();
const backlog = fileURLToPath(new URL('./backlog', import.meta.url));
let summary;
try {
  const output = execFileSync(backlog, ['task', 'list', '--status', 'В работе', '--json'], {
    ...options, env: { ...process.env, npm_config_offline: 'true' },
  });
  const { tasks } = JSON.parse(output);
  const visible = tasks.slice(0, 5).map(task => task.id + ' — ' + task.title);
  if (tasks.length > visible.length) visible.push('ещё ' + (tasks.length - visible.length));
  summary = visible.length ? visible.join(' · ') : 'активных карточек нет';
} catch {
  summary = 'очередь недоступна. Проверить вручную: ./scripts/backlog task list --plain';
}
console.log(JSON.stringify({ systemMessage: 'Квак · ветка ' + branch + ' · В работе: ' + summary }));
