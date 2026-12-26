import { requireUser } from '@/lib/auth';
import { getEnv, route } from '@/lib/server';

type Context = { params: Promise<{ id: string }> };

export const DELETE = route('meals delete', async (_req, { params }: Context) => {
  const user = await requireUser();
  await getEnv()
    .DB.prepare('DELETE FROM meals WHERE user_id = ? AND id = ?')
    .bind(user.id, (await params).id)
    .run();
  return Response.json({ ok: true });
});
