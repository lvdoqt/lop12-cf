import type { APIRoute } from 'astro';
import { db } from '../../../services/db';
import { requireClassOwner } from '../../../lib/class-auth';

export const prerender = false;

/** PATCH /api/classes/[id] — update class */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    await db.updateClass(auth.cls.id, { name: body.name, grade: body.grade, subject: body.subject, color: body.color });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};

/** DELETE /api/classes/[id] — delete class */
export const DELETE: APIRoute = async ({ params, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    await db.deleteClass(auth.cls.id);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};
