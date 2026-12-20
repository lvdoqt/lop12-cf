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
    const body = await request.json();
    // Tạo học sinh mới (hoặc thêm theo email nếu đã có tài khoản)
    if (!body.userId && body.email) {
      const res = await db.createStudentInClass(auth.cls.id, {
        email: body.email,
        fullname: body.fullname,
        password: body.password,
        className: body.class_name,
      });
      return new Response(JSON.stringify({ ok: true, ...res }), { status: 200 });
    }
    const { userId } = body;
    if (!userId) return new Response(JSON.stringify({ error: 'userId hoặc email required' }), { status: 400 });
    await db.addClassMember(auth.cls.id, userId);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};

/** PATCH /api/classes/[id]/members — sửa thông tin học sinh trong lớp */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const { userId } = body;
    if (!userId) return new Response(JSON.stringify({ error: 'userId required' }), { status: 400 });
    const members = await db.getClassMembers(auth.cls.id);
    if (!members.some(m => m.user_id === userId)) {
      return new Response(JSON.stringify({ error: 'Học sinh không thuộc lớp này.' }), { status: 403 });
    }
    await db.updateStudentInfo(userId, {
      fullname: body.fullname,
      class_name: body.class_name,
      sbd: body.sbd,
      email: body.email,
      password: body.password || undefined,
    });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 400 });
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
