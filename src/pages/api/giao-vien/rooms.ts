import type { APIRoute } from 'astro';
import { db, roomStore } from '../../../services/db';

export const prerender = false;

// POST /api/giao-vien/rooms — Create a new exam room (teacher/admin only)
export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  try {
    const body = await request.json();
    const { examId, classId, notifyStudents = true } = body || {};
    if (!examId) {
      return new Response(JSON.stringify({ error: 'examId is required' }), { status: 400 });
    }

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

    return new Response(JSON.stringify({ room, notifiedCount }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};

// DELETE /api/giao-vien/rooms?id=... — Close a room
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

  const closed = await roomStore.closeRoom(roomId);
  return new Response(JSON.stringify({ room: closed }), { status: 200 });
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
