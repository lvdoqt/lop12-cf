import type { APIRoute } from 'astro';
import { roomStore, db } from '../../../../services/db';
import { uuidToSeed, mulberry32 } from '../../../../lib/random';
import { buildShuffledExam, gradeExamAnswers } from '../../../../lib/exam';

export const prerender = false;

// PATCH /api/rooms/[code]/progress — Student updates answered count (live progress)
export const PATCH: APIRoute = async ({ params, request }) => {
  const code = (params.code || '').toUpperCase();
  const room = await roomStore.getRoomByCode(code);
  if (!room) return new Response(JSON.stringify({ error: 'Phòng thi không tồn tại' }), { status: 404 });

  try {
    const { participantId, answeredCount } = await request.json();
    if (!participantId) return new Response(JSON.stringify({ error: 'participantId required' }), { status: 400 });

    const participant = await roomStore.getParticipant(participantId);
    if (!participant) return new Response(JSON.stringify({ error: 'Participant not found' }), { status: 404 });
    if (participant.room_id !== room.id) {
      return new Response(JSON.stringify({ error: 'Học sinh không thuộc phòng thi này' }), { status: 400 });
    }

    const updated = await roomStore.updateProgress(participantId, answeredCount ?? 0);
    return new Response(JSON.stringify({ participant: updated }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};

// POST /api/rooms/[code]/progress — Student submits final answers + server-side grading
export const POST: APIRoute = async ({ params, request, locals }) => {
  const code = (params.code || '').toUpperCase();
  const room = await roomStore.getRoomByCode(code);
  if (!room) return new Response(JSON.stringify({ error: 'Phòng thi không tồn tại' }), { status: 404 });

  try {
    const { participantId, answers } = await request.json();
    if (!participantId || typeof answers !== 'object' || answers === null || Array.isArray(answers)) {
      return new Response(JSON.stringify({ error: 'participantId and valid answers object are required' }), { status: 400 });
    }

    const participant = await roomStore.getParticipant(participantId);
    if (!participant) return new Response(JSON.stringify({ error: 'Participant not found' }), { status: 404 });
    if (participant.room_id !== room.id) {
      return new Response(JSON.stringify({ error: 'Mã thí sinh không khớp với phòng thi hiện tại' }), { status: 400 });
    }

    // Fetch exam & questions in parallel
    const [exam, examQuestions] = await Promise.all([
      db.getExamById(room.exam_id),
      db.getQuestionsByExamId(room.exam_id),
    ]);

    if (!examQuestions || examQuestions.length === 0) {
      return new Response(JSON.stringify({ error: 'Đề thi chưa có câu hỏi.' }), { status: 400 });
    }

    // Reproduce exact deterministic shuffle & dynamic question values used for this participant
    const prng = mulberry32(uuidToSeed(participantId));
    const shuffled = buildShuffledExam(examQuestions, prng, exam?.settings);

    const graded = gradeExamAnswers(
      exam || { exam_type: 'mock_thpt', settings: null },
      shuffled,
      answers
    );

    const updated = await roomStore.submitParticipant(participantId, graded.score, graded.answeredCount);
    if (!updated) {
      return new Response(
        JSON.stringify({ error: 'Không thể lưu điểm bài thi. Vui lòng thử nộp lại.' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Sync score to class assignment completion if student is linked to a user account
    const studentUserId = participant.user_id || locals.user?.id || null;
    if (studentUserId) {
      await db.recordExamAssignmentCompletion(studentUserId, room.exam_id, graded.score, { examSlug: exam?.slug })
        .catch(err => console.warn('[api/rooms/progress] recordExamAssignmentCompletion error:', err));
    }

    return new Response(JSON.stringify({
      participant: updated,
      score: graded.score,
      maxScore: graded.maxScore,
      correctCount: graded.correctCount,
      totalCount: graded.totalCount,
      answeredCount: graded.answeredCount,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};
