import { clientKey, credentialsSchema, hashPassword, startSession } from '@/lib/auth';
import { getEnv, rateLimit, readBody, route, UserError } from '@/lib/server';

export const POST = route('register', async (req) => {
  const { email, password } = await readBody(req, credentialsSchema);
  if (password.length < 8) throw new UserError('Пароль — минимум 8 символов.', 400);
  await rateLimit(
    `register:${await clientKey(req)}`,
    10,
    3600,
    'Слишком много регистраций. Попробуйте через час.'
  );

  const id = crypto.randomUUID();
  const { meta } = await getEnv()
    .DB.prepare(
      `INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (email) DO NOTHING`
    )
    .bind(id, email, await hashPassword(password), Date.now())
    .run();
  if (meta.changes === 0) {
    throw new UserError('Эта почта уже зарегистрирована. Войдите в аккаунт.', 409);
  }
  await startSession(id);
  return Response.json({ user: { email } });
});
