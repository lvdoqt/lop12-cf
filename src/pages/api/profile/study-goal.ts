import type { APIRoute } from 'astro';
import { createAdminSupabase } from '../../../lib/supabase';
import { getStudyCombo, STUDY_GOAL_COOKIE } from '../../../lib/study';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const user = locals.user;
  if (!user) {
    return new Response(JSON.stringify({ error: 'Vui lòng đăng nhập để lưu mục tiêu học tập.' }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  const body = await request.json().catch(() => null);
  const comboCode = typeof body?.combo === 'string' ? body.combo.trim() : '';
  const combo = getStudyCombo(comboCode);
  if (!combo) {
    return new Response(JSON.stringify({ error: 'Tổ hợp xét tuyển không hợp lệ.' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const targetScore = Number(body?.targetScore);
  if (Number.isNaN(targetScore) || targetScore < 1 || targetScore > combo.maxTarget) {
    return new Response(
      JSON.stringify({ error: `Điểm mục tiêu phải từ 1 đến ${combo.maxTarget}.` }),
      { status: 400, headers: JSON_HEADERS }
    );
  }

  const goal = {
    combo: combo.code,
    targetScore: Math.round(targetScore * 100) / 100,
  };

  cookies.set(STUDY_GOAL_COOKIE, JSON.stringify(goal), {
    path: '/',
    httpOnly: false,
    secure: import.meta.env.PROD,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
  });

  // Best-effort sync to Supabase Auth user_metadata (skipped in mock/dev without service key)
  try {
    const admin = createAdminSupabase(locals.runtimeEnv);
    if (admin && !user.id.startsWith('mock-user-')) {
      const { data: existing } = await admin.auth.admin.getUserById(user.id);
      if (existing?.user) {
        await admin.auth.admin.updateUserById(user.id, {
          user_metadata: {
            ...(existing.user.user_metadata || {}),
            study_goal: goal,
          },
        });
      }
    }
  } catch (err) {
    console.warn('[study-goal] user_metadata sync skipped:', err);
  }

  return new Response(JSON.stringify({ success: true, goal }), {
    status: 200,
    headers: JSON_HEADERS,
  });
};
