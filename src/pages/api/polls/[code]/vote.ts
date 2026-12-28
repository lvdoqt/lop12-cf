import type { APIRoute } from 'astro';
import { pollStore } from '../../../../services/db';

export const prerender = false;

export const POST: APIRoute = async ({ params, request }) => {
  const code = params.code;
  if (!code) return new Response('Not found', { status: 404 });

  try {
    const body = await request.json();
    if (!body?.optionId) {
      return new Response(JSON.stringify({ error: 'Missing optionId' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const result = await pollStore.vote(code, String(body.optionId), body.voterName ?? null);
    if (result.ok) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: result.error || 'Khảo sát đã đóng hoặc lựa chọn không hợp lệ.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
