import { z } from 'zod/v4';
import { storedAnalysisSchema } from '@/lib/analysis';
import { requireUser } from '@/lib/auth';
import { getEnv, rateLimit, readBody, route, UserError } from '@/lib/server';

const isoTime = z.iso.datetime();

const mealSchema = z.object({
  id: z.uuid(),
  time: isoTime,
  description: z.string().max(2000),
  analysis: storedAnalysisSchema,
  image: z.string().max(150_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/).optional(),
});

// Записи за период [from, to). Фото отдаются отдельно: /api/meals/:id/image.
export const GET = route('meals list', async (req) => {
  const user = await requireUser();
  const params = new URL(req.url).searchParams;
  const range = z
    .object({ from: isoTime, to: isoTime })
    .safeParse({ from: params.get('from'), to: params.get('to') });
  if (!range.success) throw new UserError('Неверный период.', 400);

  const { results } = await getEnv()
    .DB.prepare(
      `SELECT id, time, description, analysis, image IS NOT NULL AS hasImage FROM meals
       WHERE user_id = ? AND time >= ? AND time < ? ORDER BY time`
    )
    .bind(user.id, range.data.from, range.data.to)
    .all<{ id: string; time: string; description: string; analysis: string; hasImage: number }>();
  return Response.json({
    meals: results.map((m) => ({
      ...m,
      analysis: JSON.parse(m.analysis),
      hasImage: Boolean(m.hasImage),
    })),
  });
});

export const POST = route('meals add', async (req) => {
  const user = await requireUser();
  const meal = await readBody(req, mealSchema, 200_000);
  await rateLimit(`meals:${user.id}`, 500, 86_400, 'Слишком много записей за день.');
  // Повторная отправка той же записи (перенос из браузера) ничего не меняет.
  await getEnv()
    .DB.prepare(
      `INSERT INTO meals (user_id, id, time, description, analysis, image)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
    )
    .bind(
      user.id,
      meal.id,
      new Date(meal.time).toISOString(),
      meal.description,
      JSON.stringify(meal.analysis),
      meal.image ?? null
    )
    .run();
  return Response.json({ ok: true });
});
