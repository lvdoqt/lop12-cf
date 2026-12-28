import type { APIRoute } from 'astro';
import { db, roomStore } from '../../../../services/db';
import type { RoomClassMember } from '../../../../types';

export const prerender = false;

// GET /api/rooms/[code]/participants — Teacher polls participant list + progress + class attendance
export const GET: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const code = (params.code || '').toUpperCase();
  const room = await roomStore.getRoomByCode(code);
  if (!room) return new Response(JSON.stringify({ error: 'Room not found' }), { status: 404 });
  if (room.teacher_id !== user.id && user.role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
  }

  const [participants, rawMembers] = await Promise.all([
    roomStore.getParticipants(room.id),
    room.class_id ? db.getClassMembers(room.class_id) : Promise.resolve([]),
  ]);

  const classMembers: RoomClassMember[] = rawMembers
    .filter(m => m.user && (!m.user.role || m.user.role === 'student'))
    .map(m => ({
      user_id: m.user_id,
      fullname: m.user?.fullname?.trim() || m.user?.email?.split('@')[0] || 'Học sinh',
      email: m.user?.email,
      sbd: m.user?.sbd,
      class_name: m.user?.class_name,
    }));

  return new Response(JSON.stringify({ participants, room, classMembers }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};