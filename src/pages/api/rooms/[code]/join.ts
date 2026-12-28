import type { APIRoute } from 'astro';
import { roomStore, db } from '../../../../services/db';
import { calculateEffectiveQuestionCount, computeRoomRemainingSeconds } from '../../../../lib/exam';

export const prerender = false;

// POST /api/rooms/[code]/join — Student joins a room
export const POST: APIRoute = async ({ params, request, cookies, locals }) => {
  const code = (params.code || '').toUpperCase();
  const room = await roomStore.getRoomByCode(code);

  if (!room) return new Response(JSON.stringify({ error: 'Phòng thi không tồn tại' }), { status: 404 });
  if (room.status === 'closed') return new Response(JSON.stringify({ error: 'Phòng thi đã kết thúc' }), { status: 410 });

  try {
    const { displayName } = await request.json();
    if (!displayName || !displayName.trim()) {
      return new Response(JSON.stringify({ error: 'Tên học sinh là bắt buộc' }), { status: 400 });
    }

    // Compute accurate leaf question count for this exam
    let totalQuestions = 0;
    try {
      const [exam, questions] = await Promise.all([
        db.getExamById(room.exam_id),
        db.getQuestionsByExamId(room.exam_id),
      ]);
      totalQuestions = calculateEffectiveQuestionCount(questions, exam?.settings);
    } catch (_) {}

    const userId = locals.user?.id || null;
    const existingParticipantId = cookies.get(`room_participant_${code}`)?.value || null;
    const participant = await roomStore.joinRoom(room.id, displayName.trim(), totalQuestions, {
      userId,
      existingParticipantId,
    });

    cookies.set(`room_participant_${code}`, participant.id, {
      path: '/',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24,
      httpOnly: true,
    });

    return new Response(JSON.stringify({
      participant,
      room: {
        id: room.id,
        code: room.code,
        exam_id: room.exam_id,
        exam_title: room.exam_title,
        exam_duration: room.exam_duration,
        class_id: room.class_id ?? null,
        class_name: room.class_name ?? null,
        status: room.status,
        activated_at: room.activated_at ?? null,
        remaining_seconds: computeRoomRemainingSeconds(room, participant.joined_at, room.exam_duration),
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (err: any) {
    if (err?.code === 'NAME_CONFLICT') {
      return new Response(JSON.stringify({ error: err.message, code: 'NAME_CONFLICT' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
