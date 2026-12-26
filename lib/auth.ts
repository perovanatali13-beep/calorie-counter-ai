import { cookies } from 'next/headers';
import { z } from 'zod/v4';
import { getEnv, UserError } from './server';

const COOKIE = '__Host-session';
const SESSION_DAYS = 90;
const ITERATIONS = 100_000; // максимум PBKDF2 в Cloudflare Workers

export type User = { id: string; email: string };

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(200)),
  password: z.string().min(1).max(200),
});

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

export async function sha256(text: string): Promise<string> {
  return toHex(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  );
}

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256
  );
  return new Uint8Array(bits);
}

// Формат: итерации$соль$хеш.
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${ITERATIONS}$${toHex(salt)}$${toHex(await pbkdf2(password, salt, ITERATIONS))}`;
}

// Без stored (почта не найдена) тратит столько же времени и возвращает false.
export async function verifyPassword(password: string, stored?: string): Promise<boolean> {
  const [iterations, salt, hash] = (
    stored ?? `${ITERATIONS}$${'0'.repeat(32)}$${'0'.repeat(64)}`
  ).split('$');
  const expected = fromHex(hash);
  const actual = await pbkdf2(password, fromHex(salt), Number(iterations));
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0 && stored !== undefined;
}

export async function startSession(userId: string): Promise<void> {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const { DB } = getEnv();
  await DB.batch([
    DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    DB.prepare('DELETE FROM rate_limits WHERE expires_at <= ?').bind(now),
    DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(
      await sha256(token),
      userId,
      now + SESSION_DAYS * 86_400_000
    ),
  ]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await getEnv()
      .DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await sha256(token))
      .run();
  }
  jar.set(COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 });
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return getEnv()
    .DB.prepare(
      `SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ?`
    )
    .bind(await sha256(token), Date.now())
    .first<User>();
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new UserError('Войдите в аккаунт.', 401);
  return user;
}

// Адрес храним только в виде хеша и только на время действия лимита.
export async function clientKey(req: Request): Promise<string> {
  return (await sha256(req.headers.get('cf-connecting-ip') ?? 'unknown')).slice(0, 32);
}
