import type { APIRoute } from 'astro';
import { db, roomStore } from '../../../services/db';
import { parseExamJsonToBatchItems } from '../../../lib/exam-json-import';

export const prerender = false;

// POST /api/giao-vien/rooms — Create a new exam room from existing exam OR pasted JSON (teacher/admin only)
export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  try {
    const body = await request.json();
    const {
      examId: rawExamId,
      jsonRaw,
      examTitle,
      duration: rawDuration,
      subjectId: rawSubjectId,
      classId,
      notifyStudents = true,
    } = body || {};

    let examId = rawExamId ? String(rawExamId).trim() : '';
    let createdExam: { id: string; title: string; duration: number } | null = null;

    // Validate class ownership before creating exam/questions
    let cls: Awaited<ReturnType<typeof db.getClassById>> = null;
    if (classId) {
      cls = await db.getClassById(String(classId));
      if (!cls) {
        return new Response(JSON.stringify({ error: 'Không tìm thấy lớp học.' }), { status: 404 });
      }
      if (user.role !== 'admin' && cls.teacher_id !== user.id) {
        return new Response(JSON.stringify({ error: 'Bạn không có quyền giao phòng thi cho lớp này.' }), { status: 403 });
      }
    }

    // Mode 2: Create exam on the fly from pasted JSON
    if (!examId && typeof jsonRaw === 'string' && jsonRaw.trim().length > 0) {
      const subjects = await db.getSubjects();
      const resolvedSubjectId =
        (rawSubjectId && String(rawSubjectId).trim()) ||
        subjects[0]?.id ||
        '';
      if (!resolvedSubjectId) {
        return new Response(
          JSON.stringify({ error: 'Chưa có môn học nào trong hệ thống để tạo đề từ JSON.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      let parsed: ReturnType<typeof parseExamJsonToBatchItems>;
      try {
        parsed = parseExamJsonToBatchItems(jsonRaw, {
          subjectId: resolvedSubjectId,
          createdBy: user.id,
        });
      } catch (parseErr: any) {
        return new Response(
          JSON.stringify({ error: parseErr?.message || 'JSON không hợp lệ.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (parsed.batchItems.length === 0) {
        return new Response(
          JSON.stringify({ error: 'JSON không chứa câu hỏi nào.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const finalTitle =
        (typeof examTitle === 'string' && examTitle.trim()) ||
        parsed.title?.trim() ||
        `Đề thi trực tuyến (${new Date().toLocaleDateString('vi-VN')})`;
      const parsedDuration = Number(rawDuration);
      const finalDuration =
        Number.isFinite(parsedDuration) && parsedDuration > 0
          ? Math.min(300, Math.round(parsedDuration))
          : 45;

      const createdQs = await db.createQuestionsBatch(parsed.batchItems as any);
      const questionIds = Array.from(new Set(createdQs.map((q: any) => q.id)));

      const newExam = await db.createExam(
        {
          title: finalTitle,
          duration: finalDuration,
          subject_id: resolvedSubjectId,
          category_id: null,
          exam_type: 'mock_thpt',
          created_by: user.id,
          settings: { is_graded: true, room_only: true },
        },
        questionIds
      );

      examId = newExam.id;
      createdExam = {
        id: newExam.id,
        title: newExam.title,
        duration: newExam.duration,
      };
    }

    if (!examId) {
      return new Response(
        JSON.stringify({ error: 'Vui lòng chọn đề thi hoặc dán JSON câu hỏi.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const room = await roomStore.createRoom(examId, user.id, {
      classId: cls?.id ?? null,
      className: cls?.name ?? null,
    });

    let notifiedCount = 0;
    if (cls && notifyStudents !== false) {
      try {
        const [exam, existingAssignments, members] = await Promise.all([
          db.getExamById(examId),
          db.getClassAssignments(cls.id),
          db.getClassMembers(cls.id),
        ]);
        const marker = `[ROOM:${room.code}]`;
        const alreadyExists = existingAssignments.some(a => String(a.note || '').includes(marker));
        if (!alreadyExists) {
          await db.createAssignment({
            class_id: cls.id,
            type: 'exam',
            ref_id: examId,
            ref_title: exam?.title || room.exam_title || 'Đề thi trực tuyến',
            assigned_by: user.id,
            deadline: null,
            note: `${marker} Phòng thi trực tuyến — Mã phòng: ${room.code}`,
          });
        }
        notifiedCount = members.length || cls.memberCount || 0;
      } catch (assignErr) {
        console.warn('[api/giao-vien/rooms] Failed to create class assignment notification:', assignErr);
      }
    }

    return new Response(JSON.stringify({ room, notifiedCount, createdExam }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

// DELETE /api/giao-vien/rooms?id=... [&action=delete] — Close or permanently delete a room
export const DELETE: APIRoute = async ({ url, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const roomId = url.searchParams.get('id');
  if (!roomId) {
    return new Response(JSON.stringify({ error: 'id is required' }), { status: 400 });
  }

  const room = await roomStore.getRoomById(roomId);
  if (!room) {
    return new Response(JSON.stringify({ error: 'Room not found' }), { status: 404 });
  }
  if (room.teacher_id !== user.id && user.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
  }

  const permanent =
    url.searchParams.get('action') === 'delete' ||
    url.searchParams.get('permanent') === '1';

  if (permanent) {
    try {
      await roomStore.deleteRoom(roomId);
      return new Response(JSON.stringify({ deleted: true, roomId }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err?.message || 'Không thể xóa phòng thi.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const closed = await roomStore.closeRoom(roomId);
  return new Response(JSON.stringify({ room: closed }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

// PATCH /api/giao-vien/rooms — Activate a room
export const PATCH: APIRoute = async ({ request, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  try {
    const { roomId } = await request.json();
    if (!roomId) {
      return new Response(JSON.stringify({ error: 'roomId is required' }), { status: 400 });
    }

    const room = await roomStore.getRoomById(roomId);
    if (!room) return new Response(JSON.stringify({ error: 'Room not found' }), { status: 404 });
    if (room.teacher_id !== user.id && user.role !== 'admin') {
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    }

    const activated = await roomStore.activateRoom(roomId);
    return new Response(JSON.stringify({ room: activated }), { status: 200 });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};
