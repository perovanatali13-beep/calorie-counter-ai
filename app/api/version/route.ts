import { route } from '@/lib/server';

export const dynamic = 'force-dynamic';

export const GET = route('version', async () => Response.json({ build: process.env.APP_BUILD }));
