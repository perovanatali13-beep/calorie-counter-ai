import { endSession } from '@/lib/auth';
import { route } from '@/lib/server';

export const POST = route('logout', async () => {
  await endSession();
  return Response.json({ ok: true });
});
