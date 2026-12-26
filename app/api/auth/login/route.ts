import { clientKey, credentialsSchema, sha256, startSession, verifyPassword } from '@/lib/auth';
import { getEnv, rateLimit, readBody, route, UserError } from '@/lib/server';

const TOO_MANY = 'Слишком много попыток входа. Попробуйте через 15 минут.';

export const POST = route('login', async (req) => {
  const { email, password } = await readBody(req, credentialsSchema);
  const client = await clientKey(req);
  await rateLimit(`login:${client}`, 50, 900, TOO_MANY);
  await rateLimit(`login:${client}:${await sha256(email)}`, 10, 900, TOO_MANY);

  const user = await getEnv()
    .DB.prepare('SELECT id, password_hash FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string; password_hash: string }>();
  if (!(await verifyPassword(password, user?.password_hash)) || !user) {
    throw new UserError('Неверная почта или пароль.', 401);
  }
  await startSession(user.id);
  return Response.json({ user: { email } });
});
