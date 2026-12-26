import { requireUser } from '@/lib/auth';
import { getEnv, route, UserError } from '@/lib/server';

type Context = { params: Promise<{ id: string }> };

export const GET = route('meals image', async (_req, { params }: Context) => {
  const user = await requireUser();
  const row = await getEnv()
    .DB.prepare('SELECT image FROM meals WHERE user_id = ? AND id = ?')
    .bind(user.id, (await params).id)
    .first<{ image: string | null }>();
  if (!row?.image) throw new UserError('Фото не найдено.', 404);
  const bytes = Uint8Array.from(atob(row.image.split(',')[1]), (c) => c.charCodeAt(0));
  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
});
