import { currentUser } from '@/lib/auth';
import { route } from '@/lib/server';

export const dynamic = 'force-dynamic';

export const GET = route('me', async () => {
  const user = await currentUser();
  return Response.json({ user: user && { email: user.email } });
});
