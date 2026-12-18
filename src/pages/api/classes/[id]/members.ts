import type { APIRoute } from 'astro';
import { db } from '../../../../services/db';
import { requireClassOwner } from '../../../../lib/class-auth';

export const prerender = false;

/** GET /api/classes/[id]/members — get class members */
export const GET: APIRoute = async ({ params, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  const members = await db.getClassMembers(auth.cls.id);
  return new Response(JSON.stringify(members), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

/** POST /api/classes/[id]/members — add a member by userId */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    const { userId } = await request.json();
    if (!userId) return new Response(JSON.stringify({ error: 'userId required' }), { status: 400 });
    await db.addClassMember(auth.cls.id, userId);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};

/** DELETE /api/classes/[id]/members — remove a member by userId */
export const DELETE: APIRoute = async ({ params, request, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    const { userId } = await request.json();
    if (!userId) return new Response(JSON.stringify({ error: 'userId required' }), { status: 400 });
    await db.removeClassMember(auth.cls.id, userId);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};
