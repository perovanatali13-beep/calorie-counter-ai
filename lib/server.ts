import { getCloudflareContext } from '@opennextjs/cloudflare';
import { z } from 'zod/v4';

// Минимальные типы привязок Cloudflare (см. wrangler.jsonc).
type Statement = {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
};
type Env = {
  AI: { run(model: string, input: unknown): Promise<unknown> };
  DB: { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> };
};

// Ошибка с текстом, который можно показать пользователю.
export class UserError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export function getEnv(): Env {
  try {
    const env = getCloudflareContext().env as unknown as Partial<Env>;
    if (env.AI && env.DB) return env as Env;
  } catch {
    // вне Cloudflare (next dev) контекста нет
  }
  throw new UserError('Сервис работает только на Cloudflare.', 503);
}

// Читает JSON с ограничением размера и проверяет его схемой.
export async function readBody<T>(
  req: Request,
  schema: z.ZodType<T>,
  maxLength = 10_000
): Promise<T> {
  if (Number(req.headers.get('content-length') ?? 0) > maxLength * 4) {
    throw new UserError('Слишком большой запрос.', 413);
  }
  const text = await req.text();
  if (text.length > maxLength) throw new UserError('Слишком большой запрос.', 413);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new UserError('Неверный запрос.', 400);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new UserError('Неверный запрос.', 400);
  return parsed.data;
}

// Общая обёртка маршрутов: защита от чужих сайтов и единый формат ошибок.
export function route<A extends unknown[]>(
  name: string,
  handler: (req: Request, ...args: A) => Promise<Response>
) {
  return async (req: Request, ...args: A): Promise<Response> => {
    try {
      const origin = req.headers.get('origin');
      if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.get('host')) {
        throw new UserError('Запрос отклонён.', 403);
      }
      const res = await handler(req, ...args);
      if (!res.headers.has('Cache-Control')) res.headers.set('Cache-Control', 'no-store');
      return res;
    } catch (err) {
      if (err instanceof UserError) {
        return Response.json({ error: err.message }, { status: err.status });
      }
      // Только тип: сама ошибка может содержать личные данные.
      console.error(`${name} error`, err instanceof Error ? err.name : 'unknown');
      return Response.json({ error: 'Что-то пошло не так. Попробуйте ещё раз.' }, { status: 500 });
    }
  };
}

// Считает обращения по ключу и отказывает, если за окно их больше limit.
export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  message: string
): Promise<void> {
  const now = Date.now();
  const row = await getEnv()
    .DB.prepare(
      `INSERT INTO rate_limits (key, count, expires_at) VALUES (?1, 1, ?2)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN expires_at <= ?3 THEN 1 ELSE count + 1 END,
         expires_at = CASE WHEN expires_at <= ?3 THEN ?2 ELSE expires_at END
       RETURNING count`
    )
    .bind(key, now + windowSeconds * 1000, now)
    .first<{ count: number }>();
  if (row && row.count > limit) throw new UserError(message, 429);
}
