import { mealFieldsSchema } from '@/lib/analysis';
import { requireUser } from '@/lib/auth';
import { getEnv, rateLimit, readBody, route, UserError } from '@/lib/server';

type Context = { params: Promise<{ id: string }> };

// Меняет запись целиком, кроме фото.
export const PUT = route('meals edit', async (req, { params }: Context) => {
  const user = await requireUser();
  const meal = await readBody(req, mealFieldsSchema, 50_000);
  await rateLimit(`edit:${user.id}`, 500, 86_400, 'Слишком много изменений за день.');
  const { meta } = await getEnv()
    .DB.prepare(
      'UPDATE meals SET time = ?, description = ?, analysis = ? WHERE user_id = ? AND id = ?'
    )
    .bind(
      new Date(meal.time).toISOString(),
      meal.description,
      JSON.stringify(meal.analysis),
      user.id,
      (await params).id
    )
    .run();
  if (meta.changes === 0) throw new UserError('Запись не найдена.', 404);
  return Response.json({ ok: true });
});

export const DELETE = route('meals delete', async (_req, { params }: Context) => {
  const user = await requireUser();
  await getEnv()
    .DB.prepare('DELETE FROM meals WHERE user_id = ? AND id = ?')
    .bind(user.id, (await params).id)
    .run();
  return Response.json({ ok: true });
});
