// Деплой на Cloudflare: сборка, миграции базы D1, публикация.
// Не одной командой, потому что `opennextjs-cloudflare deploy` падает на Windows.
// Дополнительные аргументы передаются в wrangler, напр. `npm run deploy -- --dry-run`.
import { spawnSync } from 'node:child_process';

function run(command, env = {}) {
  const { status } = spawnSync(command, {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...env },
  });
  if (status !== 0) process.exit(status ?? 1);
}

run('npx opennextjs-cloudflare build');
if (!process.argv.includes('--dry-run')) {
  run('npx wrangler d1 migrations apply DB --remote', { CI: 'true' });
}
// OPEN_NEXT_DEPLOY отключает делегирование wrangler обратно в OpenNext.
run(['npx wrangler deploy', ...process.argv.slice(2)].join(' '), {
  OPEN_NEXT_DEPLOY: 'true',
});
