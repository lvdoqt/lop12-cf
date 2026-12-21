import type { APIRoute } from 'astro';
import { db } from '../../../../services/db';
import { requireClassOwner } from '../../../../lib/class-auth';

export const prerender = false;

/** GET /api/classes/[id]/assignments — list assignments for a class */
export const GET: APIRoute = async ({ params, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  const assignments = await db.getClassAssignments(auth.cls.id);
  return new Response(JSON.stringify(assignments), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

/** POST /api/classes/[id]/assignments — create an assignment */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const { type, ref_title, deadline, note, attachment_url, attachment_type, youtube_url } = body;
    let ref_id: string = typeof body.ref_id === 'string' ? body.ref_id.trim() : '';

    const allowedTypes = ['exam', 'course', 'material', 'lesson'];
    if (!type || !allowedTypes.includes(type)) {
      return new Response(JSON.stringify({ error: 'Loại bài tập (type) không hợp lệ.' }), { status: 400 });
    }

    if (type === 'material') {
      if (!ref_title) {
        return new Response(JSON.stringify({ error: 'Tiêu đề tài liệu/video là bắt buộc.' }), { status: 400 });
      }
      if (!attachment_url && !youtube_url) {
        return new Response(JSON.stringify({ error: 'Vui lòng cung cấp link tài liệu hoặc link YouTube.' }), { status: 400 });
      }
    } else if (type === 'lesson') {
      ref_id = ref_id.replace(/^\/+/, '');
      if (!ref_id || ref_id.includes('..')) {
        return new Response(JSON.stringify({ error: 'Đường dẫn bài học không hợp lệ.' }), { status: 400 });
      }
    } else if (!ref_id) {
      return new Response(JSON.stringify({ error: 'type và ref_id là bắt buộc.' }), { status: 400 });
    }

    const assignment = await db.createAssignment({
      class_id: auth.cls.id,
      type,
      ref_id: ref_id || `mat-${Date.now()}`,
      ref_title: ref_title || '',
      assigned_by: auth.user.id,
      deadline: deadline || null,
      note: note || '',
      attachment_url: attachment_url || null,
      attachment_type: attachment_type || null,
      youtube_url: youtube_url || null,
    });
    return new Response(JSON.stringify(assignment), { status: 201, headers: { 'Content-Type': 'application/json' } });
  } catch (err: any) {
    if (err?.code === '23514') {
      return new Response(
        JSON.stringify({
          error: 'Cơ sở dữ liệu chưa hỗ trợ loại bài học này. Vui lòng chạy migration supabase/migrations/20261221000000_class_assignment_lessons_and_completion.sql.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};

/** DELETE /api/classes/[id]/assignments — delete an assignment (body: { assignmentId }) */
export const DELETE: APIRoute = async ({ params, request, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    const { assignmentId } = await request.json();
    if (!assignmentId) return new Response(JSON.stringify({ error: 'assignmentId required' }), { status: 400 });

    const existing = await db.getAssignmentById(assignmentId);
    if (!existing) {
      return new Response(JSON.stringify({ error: 'Không tìm thấy bài giao.' }), { status: 404 });
    }
    if (existing.class_id !== auth.cls.id) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    }

    await db.deleteAssignment(assignmentId);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};
