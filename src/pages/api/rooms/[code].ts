import type { APIRoute } from 'astro';
import { roomStore } from '../../../services/db';
import { computeRoomRemainingSeconds } from '../../../lib/exam';

export const prerender = false;

// GET /api/rooms/[code] — Public: get room info by code (for student join page & polling)
export const GET: APIRoute = async ({ params }) => {
  const code = (params.code || '').toUpperCase();
  if (!code) {
    return new Response(JSON.stringify({ error: 'Code required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const room = await roomStore.getRoomByCode(code);
  if (!room) {
    return new Response(JSON.stringify({ error: 'Phong thi khong ton tai' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
  if (room.status === 'closed') {
    return new Response(JSON.stringify({
      error: 'Phòng thi đã kết thúc',
      room: {
        id: room.id,
        code: room.code,
        status: 'closed',
        closed_at: room.closed_at ?? null,
      },
    }), {
      status: 410,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  return new Response(JSON.stringify({
    room: {
      id: room.id,
      code: room.code,
      exam_title: room.exam_title,
      exam_duration: room.exam_duration,
      status: room.status,
      activated_at: room.activated_at ?? null,
      closed_at: room.closed_at ?? null,
      remaining_seconds: computeRoomRemainingSeconds(room, null, room.exam_duration),
    }
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    }
  });
};