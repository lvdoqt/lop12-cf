import type { APIRoute } from 'astro';
import { padletStore } from '../../../../../../../services/db';

// Chống spam tự động theo IP (vẫn đủ rộng cho cả lớp 40-50 HS dùng chung Wi-Fi trường)
const IP_WINDOW_MS = 10_000;
const IP_MAX_LIKES_PER_WINDOW = 60;
const ipHits = new Map<string, { count: number; resetAt: number }>();

function checkIpBurstLimit(ip: string): boolean {
  const now = Date.now();
  if (ipHits.size > 2000) {
    for (const [k, v] of ipHits) {
      if (v.resetAt <= now) ipHits.delete(k);
    }
  }
  const entry = ipHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipHits.set(ip, { count: 1, resetAt: now + IP_WINDOW_MS });
    return true;
  }
  if (entry.count >= IP_MAX_LIKES_PER_WINDOW) {
    return false;
  }
  entry.count += 1;
  return true;
}

export const POST: APIRoute = async ({ params, cookies, request }) => {
  const { code, noteId } = params;
  if (!code || !noteId) {
    return new Response(JSON.stringify({ error: 'Missing parameters' }), { status: 400 });
  }

  // 1. Chặn spam theo IP burst
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('cf-connecting-ip') ||
    'unknown';
  if (!checkIpBurstLimit(ip)) {
    return new Response(
      JSON.stringify({ error: 'Thao tác quá nhanh, vui lòng thử lại sau vài giây.' }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // 2. Mỗi trình duyệt chỉ thả tim 1 lần / ghi chú (lưu qua cookie)
  const cookieName = 'padlet_liked';
  const rawLiked = cookies.get(cookieName)?.value || '';
  const likedIds = rawLiked ? rawLiked.split(',').filter(Boolean) : [];
  if (likedIds.includes(noteId)) {
    return new Response(
      JSON.stringify({ error: 'Bạn đã thả tim ghi chú này rồi', alreadyLiked: true }),
      { status: 409, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const result = await padletStore.toggleLike(code, noteId);
    if (!result) {
      return new Response(JSON.stringify({ error: 'Không thể thả tim hoặc tính năng bị tắt' }), { status: 400 });
    }

    const updatedLiked = [...likedIds, noteId].slice(-50).join(',');
    cookies.set(cookieName, updatedLiked, {
      path: '/',
      maxAge: 60 * 60 * 24, // 24 giờ
      httpOnly: true,
      sameSite: 'lax',
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
