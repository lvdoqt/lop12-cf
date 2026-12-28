import type { APIRoute } from 'astro';
import { pollStore } from '../../../../services/db';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const code = params.code;
  if (!code) return new Response('Not found', { status: 404 });

  const poll = await pollStore.getPollByCode(code);
  if (!poll) {
    return new Response(JSON.stringify({ error: 'Poll not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  return new Response(JSON.stringify(poll), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
};

export const POST: APIRoute = async ({ params, request, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const code = params.code;
  if (!code) return new Response('Not found', { status: 404 });

  try {
    const body = await request.json();
    if (body.action === 'close') {
      const success = await pollStore.closePoll(code, user.id, user.role === 'admin');
      if (success) {
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'Unauthorized or not found' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Invalid action' }), {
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

export const DELETE: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const code = params.code;
  if (!code) return new Response('Not found', { status: 404 });

  try {
    const success = await pollStore.deletePoll(code, user.id, user.role === 'admin');
    if (success) {
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Unauthorized or not found' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
