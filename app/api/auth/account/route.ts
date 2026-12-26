import { z } from 'zod/v4';
import { endSession, requireUser, verifyPassword } from '@/lib/auth';
import { getEnv, rateLimit, readBody, route, UserError } from '@/lib/server';

const schema = z.object({ password: z.string().min(1).max(200) });

// Удаляет аккаунт. Записи и сессии удаляются каскадом (см. migrations).
export const DELETE = route('account delete', async (req) => {
  const user = await requireUser();
  const { password } = await readBody(req, schema);
  await rateLimit(
    `delete:${user.id}`,
    10,
    900,
    'Слишком много попыток. Попробуйте через 15 минут.'
  );

  const { DB } = getEnv();
  const row = await DB.prepare('SELECT password_hash FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ password_hash: string }>();
  // 403, а не 401: сессия действует, неверен только пароль.
  if (!(await verifyPassword(password, row?.password_hash))) {
    throw new UserError('Неверный пароль.', 403);
  }
  await DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  await endSession();
  return Response.json({ ok: true });
});
