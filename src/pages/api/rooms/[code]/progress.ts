import type { APIRoute } from 'astro';
import { roomStore, db } from '../../../../services/db';
import { uuidToSeed, mulberry32 } from '../../../../lib/random';
import {
  buildShuffledExam,
  gradeExamAnswers,
  ROOM_SUBMIT_TIME_GRACE_MS,
  ROOM_CLOSE_COLLECT_GRACE_MS,
} from '../../../../lib/exam';

export const prerender = false;

function isAuthorizedParticipant(
  participant: { id: string; user_id?: string | null },
  cookiePid: string | null,
  userId: string | null
): boolean {
  if (participant.user_id) {
    if (userId) return userId === participant.user_id;
    return Boolean(cookiePid) && cookiePid === participant.id;
  }
  return Boolean(cookiePid) && cookiePid === participant.id;
}

// PATCH /api/rooms/[code]/progress — Student updates answered count (live progress)
export const PATCH: APIRoute = async ({ params, request, cookies, locals }) => {
  const code = (params.code || '').toUpperCase();
  const room = await roomStore.getRoomByCode(code);
  if (!room) return new Response(JSON.stringify({ error: 'Phòng thi không tồn tại' }), { status: 404 });

  try {
    const { participantId, answeredCount, tabSwitches } = await request.json();
    if (!participantId) return new Response(JSON.stringify({ error: 'participantId required' }), { status: 400 });

    const participant = await roomStore.getParticipant(participantId);
    if (!participant) return new Response(JSON.stringify({ error: 'Participant not found' }), { status: 404 });
    if (participant.room_id !== room.id) {
      return new Response(JSON.stringify({ error: 'Học sinh không thuộc phòng thi này' }), { status: 400 });
    }

    const cookiePid = cookies.get(`room_participant_${code}`)?.value || null;
    const userId = locals.user?.id || null;
    if (!isAuthorizedParticipant(participant, cookiePid, userId)) {
      return new Response(JSON.stringify({ error: 'Phiên làm bài không hợp lệ.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (room.status === 'closed') {
      return new Response(JSON.stringify({ error: 'Phòng thi đã đóng.', roomClosed: true }), {
        status: 410,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (room.status !== 'active') {
      return new Response(JSON.stringify({ error: 'Phòng thi chưa bắt đầu.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (participant.submitted_at !== null) {
      return new Response(JSON.stringify({ error: 'Bài thi đã được nộp.', alreadySubmitted: true }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const nextAnswered = answeredCount !== undefined ? answeredCount : participant.answered_count;
    const safeTabs =
      typeof tabSwitches === 'number' && Number.isFinite(tabSwitches)
        ? Math.max(participant.tab_switches ?? 0, Math.floor(tabSwitches))
        : undefined;

    const updated = await roomStore.updateProgress(participantId, nextAnswered, safeTabs);
    return new Response(JSON.stringify({ participant: updated }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};

// POST /api/rooms/[code]/progress — Student submits final answers + server-side grading
export const POST: APIRoute = async ({ params, request, cookies, locals }) => {
  const code = (params.code || '').toUpperCase();
  const room = await roomStore.getRoomByCode(code);
  if (!room) return new Response(JSON.stringify({ error: 'Phòng thi không tồn tại' }), { status: 404 });

  try {
    const { participantId, answers, tabSwitches } = await request.json();
    if (!participantId || typeof answers !== 'object' || answers === null || Array.isArray(answers)) {
      return new Response(JSON.stringify({ error: 'participantId and valid answers object are required' }), { status: 400 });
    }

    const participant = await roomStore.getParticipant(participantId);
    if (!participant) return new Response(JSON.stringify({ error: 'Participant not found' }), { status: 404 });
    if (participant.room_id !== room.id) {
      return new Response(JSON.stringify({ error: 'Mã thí sinh không khớp với phòng thi hiện tại' }), { status: 400 });
    }

    const cookiePid = cookies.get(`room_participant_${code}`)?.value || null;
    const userId = locals.user?.id || null;
    if (!isAuthorizedParticipant(participant, cookiePid, userId)) {
      return new Response(JSON.stringify({ error: 'Phiên làm bài không hợp lệ hoặc không thuộc về bạn.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Prevent overwriting an already submitted exam
    if (participant.submitted_at !== null) {
      return new Response(JSON.stringify({
        error: 'Bài thi này đã được nộp trước đó.',
        alreadySubmitted: true,
        participant,
        score: participant.score,
        answeredCount: participant.answered_count,
        totalCount: participant.total_questions,
      }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (room.status === 'waiting') {
      return new Response(JSON.stringify({ error: 'Phòng thi chưa bắt đầu, không thể nộp bài.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (room.status === 'closed') {
      const closedMs = room.closed_at ? new Date(room.closed_at).getTime() : NaN;
      if (Number.isNaN(closedMs) || Date.now() > closedMs + ROOM_CLOSE_COLLECT_GRACE_MS) {
        return new Response(JSON.stringify({ error: 'Phòng thi đã đóng, không thể nộp bài.', roomClosed: true }), {
          status: 410,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // Fetch exam & questions in parallel
    const [exam, examQuestions] = await Promise.all([
      db.getExamById(room.exam_id),
      db.getQuestionsByExamId(room.exam_id),
    ]);

    if (!examQuestions || examQuestions.length === 0) {
      return new Response(JSON.stringify({ error: 'Đề thi chưa có câu hỏi.' }), { status: 400 });
    }

    // Enforce exam duration expiry (+ grace period) based on server activated_at
    const durationMin = exam?.duration ?? room.exam_duration ?? 0;
    const startIso = room.activated_at || null;
    if (startIso && durationMin > 0) {
      const deadlineMs = new Date(startIso).getTime() + durationMin * 60_000 + ROOM_SUBMIT_TIME_GRACE_MS;
      if (!Number.isNaN(deadlineMs) && Date.now() > deadlineMs) {
        return new Response(JSON.stringify({ error: 'Đã quá thời gian làm bài cho phép của phòng thi.', expired: true }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // Reproduce exact deterministic shuffle & dynamic question values used for this participant
    const prng = mulberry32(uuidToSeed(participantId));
    const shuffled = buildShuffledExam(examQuestions, prng, exam?.settings);

    const graded = gradeExamAnswers(
      exam || { exam_type: 'mock_thpt', settings: null },
      shuffled,
      answers
    );

    const finalTabs =
      typeof tabSwitches === 'number' && Number.isFinite(tabSwitches)
        ? Math.max(participant.tab_switches ?? 0, Math.floor(tabSwitches))
        : participant.tab_switches;

    const submitRes = await roomStore.submitParticipant(participantId, graded.score, graded.answeredCount, finalTabs);
    if (!submitRes) {
      return new Response(
        JSON.stringify({ error: 'Không thể lưu điểm bài thi. Vui lòng thử nộp lại.' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (submitRes.alreadySubmitted) {
      return new Response(JSON.stringify({
        error: 'Bài thi này đã được nộp trước đó.',
        alreadySubmitted: true,
        participant: submitRes.participant,
        score: submitRes.participant.score,
        maxScore: graded.maxScore,
        answeredCount: submitRes.participant.answered_count,
        totalCount: submitRes.participant.total_questions,
      }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Sync score to class assignment completion if student is linked to a user account
    const studentUserId = participant.user_id || locals.user?.id || null;
    if (studentUserId) {
      await db.recordExamAssignmentCompletion(studentUserId, room.exam_id, graded.score, { examSlug: exam?.slug })
        .catch(err => console.warn('[api/rooms/progress] recordExamAssignmentCompletion error:', err));
    }

    return new Response(JSON.stringify({
      participant: submitRes.participant,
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
