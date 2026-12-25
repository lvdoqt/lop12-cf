import { defineMiddleware } from 'astro:middleware';
import { getSecret } from 'astro:env/server';
import { isMockModeForEnv, createServerSupabase } from './lib/supabase';
import { db, setRuntimeEnv } from './services/db';
import { withBase } from './lib/base';
import { getCachedAuthUser, setCachedAuthUser } from './lib/auth-cache';

function createRuntimeEnv(): Record<string, string | undefined> {
  const procEnv: Record<string, string | undefined> =
    typeof process !== 'undefined' && process.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  return new Proxy(procEnv, {
    get(target, prop) {
      if (typeof prop !== 'string') return Reflect.get(target, prop);
      const secret = getSecret(prop);
      if (secret !== undefined) return secret;
      return target[prop];
    },
  });
}

// Thêm base path (ví dụ '/lms') vào header Location của các redirect
// (Astro.redirect / redirect không tự thêm base).
function fixRedirectLocation(response: Response): Response {
  const loc = response.headers.get('location');
  if (!loc) return response;
  const fixed = withBase(loc);
  if (fixed === loc) return response;
  const headers = new Headers(response.headers);
  headers.set('location', fixed);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Thêm base path vào các attribute href/src/action trong HTML trả về.
// Bỏ qua các URL đã có base, asset nội bộ của Astro/Vite (@, _) và protocol-relative (//).
function rewriteHtmlBase(html: string, rawBase: string): string {
  if (!rawBase) return html;
  const base = rawBase.replace(/\/+$/, '');
  if (!base) return html;
  const noSlash = base.replace(/^\/+/, '');
  const escaped = noSlash.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  const regex = new RegExp(
    `(href|src|action)="/(?!${escaped}(?:/|"|'|\\?|#))(?!@)(?!_)(?!/)`,
    'g'
  );
  return html.replace(regex, `$1="${base}/`);
}


export const onRequest = defineMiddleware(async (context, next) => {
  const url = new URL(context.url);

  // Chuẩn hóa nếu URL có nhiều dấu gạch chéo liền nhau (ví dụ /lms//admin -> /lms/admin)
  if (url.pathname.includes('//')) {
    const cleanPath = url.pathname.replace(/\/+/g, '/');
    return context.redirect(cleanPath + url.search, 301);
  }

  // Tách base path (ví dụ '/lms') khỏi pathname để các luật truy cập (auth,
  // cache...) hoạt động với route gốc thay vì đường dẫn có chứa base.
  const rawBase = import.meta.env.BASE_URL; // e.g. '/lms/'
  const base = (rawBase || '').replace(/\/+$/, ''); // '/lms'
  let path = url.pathname;
  if (base && (path === base || path.startsWith(base + '/'))) {
    path = path.slice(base.length);
    if (path === '' || !path.startsWith('/')) path = '/' + path;
  }

  // Extract runtime env (works on Cloudflare Workers via astro:env/server and Vercel/Node via process.env)
  const runtimeEnv = createRuntimeEnv();

  // Store runtimeEnv in locals so pages/db service can use it
  context.locals.runtimeEnv = runtimeEnv;

  // Inject runtime env into db service (must be called before any db.* calls)
  setRuntimeEnv(runtimeEnv);

  // Determine mock mode using runtime env (correct on Cloudflare Pages)
  const mockMode = isMockModeForEnv(runtimeEnv);
  const allowMock = import.meta.env.DEV || mockMode;

  // Initialize locals
  context.locals.user = null;

  const method = context.request.method;
  const isPublicNoAuthApi =
    (method === 'GET' && (
      path === '/api/exams-by-subject' ||
      /^\/api\/forum\/threads\/[^/]+\/activity$/.test(path) ||
      /^\/api\/rooms\/[^/]+$/.test(path) ||
      /^\/api\/giao-vien\/padlet\/[^/]+$/.test(path) ||
      /^\/api\/giao-vien\/polls\/[^/]+$/.test(path)
    )) ||
    (method === 'POST' && (
      /^\/api\/forum\/threads\/[^/]+\/view$/.test(path) ||
      /^\/api\/polls\/[^/]+\/vote$/.test(path)
    ));

  const mockUserId = !isPublicNoAuthApi && allowMock ? context.cookies.get('mock-user-id')?.value : undefined;
  if (mockUserId) {
    // Nếu ID là mock (không phải UUID hợp lệ), tìm trực tiếp trong mock users
    // thay vì gửi lên Supabase để tránh lỗi "invalid input syntax for type uuid"
    const user = mockUserId.startsWith('mock-user-')
      ? await db.getMockUserById(mockUserId)
      : await db.getUserById(mockUserId);
    if (user) {
      context.locals.user = user;
    }
  }

  if (!isPublicNoAuthApi && !context.locals.user) {
    // In production, verify session cookies with Supabase (with 30s in-memory cache)
    const accessToken = context.cookies.get('sb-access-token')?.value;
    const refreshToken = context.cookies.get('sb-refresh-token')?.value;

    if (accessToken) {
      const cachedUser = getCachedAuthUser(accessToken);
      if (cachedUser) {
        context.locals.user = cachedUser;
      } else {
        const supabaseServer = createServerSupabase(runtimeEnv);
        try {
          // Set session from cookies - this also handles token refresh automatically
          const { data: { session }, error: sessionError } = await supabaseServer.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken || ''
          });

          if (!sessionError && session?.user) {
            const { data: profile, error: profileError } = await supabaseServer
              .from('users')
              .select('*')
              .eq('id', session.user.id)
              .single();

            const resolvedUser = (profile && !profileError)
              ? profile
              : {
                  id: session.user.id,
                  email: session.user.email || '',
                  fullname: session.user.user_metadata?.fullname || session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'Học Sinh',
                  avatar_url: session.user.user_metadata?.avatar_url || 'https://api.dicebear.com/7.x/adventurer/svg?seed=default',
                  role: 'student' as const,
                  created_at: new Date().toISOString(),
                };
            context.locals.user = resolvedUser;

            const newAccessToken = session.access_token || accessToken;
            const newRefreshToken = session.refresh_token || refreshToken || '';
            if (session.access_token && (session.access_token !== accessToken || (session.refresh_token && session.refresh_token !== refreshToken))) {
              const cookieOpts = {
                path: '/',
                httpOnly: true,
                secure: import.meta.env.PROD,
                sameSite: 'lax' as const,
                maxAge: 60 * 60 * 24 * 7,
              };
              context.cookies.set('sb-access-token', newAccessToken, cookieOpts);
              if (newRefreshToken) {
                context.cookies.set('sb-refresh-token', newRefreshToken, cookieOpts);
              }
            }

            setCachedAuthUser(newAccessToken, resolvedUser);
          }
        } catch (e) {
          console.error('Middleware auth check failed:', e);
        }
      }
    }
  }

  const user = context.locals.user;

  // ============================================================
  // ACCESS CONTROL RULES
  // ============================================================

  // Auth pages (redirect to dashboard if already logged in)
  const isAuthPage = path === '/login' || path === '/register' || path === '/forgot-password' || path === '/reset-password';

  // PUBLIC pages - no login needed:
  //   /ly-thuyet, /ly-thuyet/[slug] — Subject list & detail
  //   /[subject]/[slug]          — Lesson content
  //   /exams/[id]                — Exam info page (shows title, time, question count, lock icon if has password)


  // Exam info page is public (e.g. /exams/exam-1 but NOT /exams/exam-1/take or /exams/exam-1/result/...)
  // Check: starts with /exams/ and only has ONE segment after it (no further slashes)
  const examPathSegments = path.split('/').filter(s => s.length > 0); // ['exams', 'exam-1'] or ['exams','exam-1','take']
  const isExamInfoPage = examPathSegments.length === 2 && examPathSegments[0] === 'exams';


  // LOGIN-REQUIRED pages:
  //   /exams/[id]/take           — Taking an exam (need account to save score)
  //   /exams/[id]/result/[id]    — View exam results
  //   /dashboard, /profile, /ai-chat
  const isProtectedRoute =
    path.startsWith('/dashboard') ||
    path === '/hoc-sinh' ||
    path.startsWith('/hoc-sinh/') ||
    path.startsWith('/profile') ||
    path.startsWith('/so-tay-loi-sai') ||
    path.startsWith('/forum/dang-bai') ||       // diễn đàn: đọc public, đăng bài cần login
    path.startsWith('/forum/thong-bao') ||
    path.startsWith('/forum/da-luu');

  const isAdminRoute = path.startsWith('/admin');
  const isPublicPadletBoard = /^\/giao-vien\/padlet\/[A-Za-z0-9_-]+$/.test(path);
  const isPublicTeacherTool =
    path === '/giao-vien' ||
    path === '/giao-vien/' ||
    path.startsWith('/giao-vien/dong-ho') ||
    path.startsWith('/giao-vien/boc-tham') ||
    path.startsWith('/giao-vien/trinh-chieu') ||
    isPublicPadletBoard;
  const isTeacherRoute = path.startsWith('/giao-vien') && !isPublicTeacherTool;
  const isApiRoute = path.startsWith('/api');

  // ============================================================
  // REDIRECTIONS
  // ============================================================
  if (user) {
    // Logged-in user trying to access login/register → send to dashboard
    if (isAuthPage) {
      return context.redirect(withBase('/dashboard'));
    }
    // Admin-only / Teacher-only route check
    if ((isAdminRoute || isTeacherRoute) && user.role !== 'admin' && user.role !== 'teacher') {
      return context.redirect(withBase('/dashboard'));
    }
  } else {
    // Guest user trying to access protected route → send to login
    if (isProtectedRoute || isAdminRoute || isTeacherRoute) {
      return context.redirect(withBase('/login'));
    }
  }

  // ============================================================
  // EXECUTE REQUEST
  // ============================================================
  const response = await next();

  // ============================================================
  // XỬ LÝ BASE PATH
  // Astro không tự thêm base vào HTML/redirect, nên ta tự thêm:
  //  - rewrite href/src/action trong HTML
  //  - thêm base vào header Location của các redirect
  // ============================================================
  let finalResponse = response;
  const contentType = response.headers.get('content-type') || '';
  if (base && response.status < 400 && contentType.includes('text/html')) {
    try {
      const html = await response.text();
      const newHtml = rewriteHtmlBase(html, base);
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      finalResponse = new Response(newHtml, { status: response.status, headers });
    } catch (e) {
      console.warn('Không thể rewrite base trong HTML:', e);
    }
  }
  finalResponse = fixRedirectLocation(finalResponse);

  // ============================================================
  // CACHE HEADERS (chỉ áp dụng cho GET requests thành công)
  // ============================================================
  if (context.request.method === 'GET' && finalResponse.status < 400) {

    // API routes — giữ nguyên Cache-Control nếu route public đã tự đặt, mặc định private, no-store
    if (isApiRoute) {
      if (!finalResponse.headers.has('Cache-Control')) {
        finalResponse.headers.set('Cache-Control', 'private, no-store');
      }
      return finalResponse;
    }

    // Admin & protected routes — không cache
    if (isAdminRoute || isProtectedRoute || isTeacherRoute) {
      finalResponse.headers.set('Cache-Control', 'private, no-store');
      return finalResponse;
    }

    // Auth pages (login, register...) — không cache
    if (isAuthPage) {
      finalResponse.headers.set('Cache-Control', 'private, no-store');
      return finalResponse;
    }

    // Nếu user đã đăng nhập → không cache (response cá nhân hoá)
    if (user) {
      finalResponse.headers.set('Cache-Control', 'private, no-store');
      return finalResponse;
    }

    // ── Public static-ish pages ─────────────────────────────────────────────

    // Trang chủ: 1h browser, 2h CDN, stale 24h
    if (path === '/') {
      finalResponse.headers.set('Cache-Control', 'public, max-age=3600, s-maxage=7200, stale-while-revalidate=86400');
    }
    // Môn học & Bài học: 1h browser, 24h CDN
    else if (path === '/ly-thuyet' || path.startsWith('/ly-thuyet/') || /^\/[a-z0-9-]+-12\/[a-z0-9-]+$/.test(path)) {
      finalResponse.headers.set('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');
    }
    // Khóa học & danh sách khóa học (public cho khách): 2m browser, 5m CDN
    else if (/^\/khoa-hoc(?:\/[^/]+)?$/.test(path)) {
      finalResponse.headers.set('Cache-Control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600');
    }
    // Danh sách đề thi & V-SAT (public cho khách): 5m browser, 10m CDN
    else if (path === '/de-thi' || path === '/v-sat') {
      finalResponse.headers.set('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600');
    }
    // Trang bình chọn khảo sát nhanh (public cho học sinh quét QR): 5s browser, 10s CDN
    else if (/^\/thi-online\/poll\/[^/]+$/.test(path)) {
      finalResponse.headers.set('Cache-Control', 'public, max-age=5, s-maxage=10, stale-while-revalidate=20');
    }
    // Trang vào phòng thi / phòng thi trực tuyến: không cache CDN để luôn điền đúng tên học sinh đang đăng nhập
    else if (path === '/thi-online' || path.startsWith('/thi-online/')) {
      finalResponse.headers.set('Cache-Control', 'private, no-store');
    }
    // Trang đề thi info (public): 30m browser, 1h CDN
    else if (isExamInfoPage) {
      finalResponse.headers.set('Cache-Control', 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400');
    }
    // Diễn đàn Học sinh (public): cache ngắn để thread mới nhanh xuất hiện.
    // Trang /forum/dang-bai đã bị chặn ở isProtectedRoute ở trên.
    else if (path.startsWith('/forum')) {
      finalResponse.headers.set('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400');
    }
    // Trang tĩnh: about, guide, privacy, contact, sitemap — 24h browser, 7 ngày CDN
    else if (['/about', '/guide', '/privacy', '/contact', '/sitemap'].includes(path)) {
      finalResponse.headers.set('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000');
    }
    // Sitemap.xml & robots.txt được serve từ public/ nên handled bởi static server
    // Mặc định không set cache cho các path khác
  }

  return finalResponse;
});
