import type { APIRoute } from 'astro';
import { createServerSupabase } from '../../../lib/supabase';

export const prerender = false;

function getCookieOptions(maxAge: number) {
  const isProd = import.meta.env.PROD;
  return {
    path: '/',
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax' as const,
    maxAge,
  };
}

/**
 * OAuth Callback Handler (server-side fallback)
 *
 * Keeps compatibility when Supabase redirect URL points to /api/auth/callback.
 */
export const GET: APIRoute = async (context) => {
  const { url, cookies, redirect, locals } = context;
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  const errorDescription = url.searchParams.get('error_description');
  const rawNext = (url.searchParams.get('next') || '').trim();
  const nextPath = rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.includes('\\')
    ? rawNext
    : '/dashboard';

  // Handle OAuth error from provider
  if (error) {
    const params = new URLSearchParams({ error, error_description: errorDescription || '' });
    return redirect(`/login?${params.toString()}`);
  }

  if (!code) {
    return redirect('/login?error=missing_code&error_description=Thiếu mã xác thực từ Google.');
  }

  const runtimeEnv = (locals as any).runtimeEnv as Record<string, string | undefined> | undefined;

  try {
    const supabase = createServerSupabase(runtimeEnv);

    // Exchange authorization code for session
    const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

    if (exchangeError || !data?.session) {
      const msg = exchangeError?.message || 'Không thể xác thực với Google.';
      return redirect(`/login?error=auth_error&error_description=${encodeURIComponent(msg)}`);
    }

    // Set session cookies on the redirect response
    const cookieOpts = getCookieOptions(60 * 60 * 24 * 7);

    cookies.set('sb-access-token', data.session.access_token, cookieOpts);
    if (data.session.refresh_token) {
      cookies.set('sb-refresh-token', data.session.refresh_token, cookieOpts);
    }

    return redirect(nextPath);
  } catch (err: any) {
    const msg = err?.message || 'Đã xảy ra lỗi không mong muốn.';
    return redirect(`/login?error=server_error&error_description=${encodeURIComponent(msg)}`);
  }
};
