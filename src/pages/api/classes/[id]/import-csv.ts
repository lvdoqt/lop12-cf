import type { APIRoute } from 'astro';
import { db } from '../../../../services/db';
import { requireClassOwner } from '../../../../lib/class-auth';
import { parseStudentCsv } from '../../../../lib/student-csv';

export const prerender = false;

const MAX_ROWS = 500;

/**
 * POST /api/classes/[id]/import-csv
 * Body: multipart/form-data, field "file" (CSV)
 * Cột: STT, Họ tên, Lớp, Mail, Mật khẩu
 * - Email đã có tài khoản (tự đăng ký / Google): chỉ thêm vào lớp.
 * - Email chưa có: tạo tài khoản học sinh với mật khẩu trong file rồi thêm vào lớp.
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const auth = await requireClassOwner(locals, params.id);
  if (auth.error) return auth.error;

  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    if (!file) return json({ error: 'Không có file CSV.' }, 400);

    const rows = parseStudentCsv(await file.text());
    if (rows.length === 0) return json({ error: 'File CSV không có dữ liệu hợp lệ (cần cột Mail).' }, 400);
    if (rows.length > MAX_ROWS) return json({ error: `Tối đa ${MAX_ROWS} học sinh mỗi lần import.` }, 400);

    let created = 0;
    let existing = 0;
    const errors: { line: number; email: string; error: string }[] = [];

    for (const r of rows) {
      try {
        const res = await db.createStudentInClass(auth.cls.id, {
          email: r.email,
          fullname: r.fullname,
          password: r.password,
          className: r.className,
        });
        if (res.status === 'created') created++; else existing++;
      } catch (e: any) {
        errors.push({ line: r.line, email: r.email, error: e?.message || 'Lỗi' });
      }
    }

    return json({ created, existing, added: created + existing, errors, total: rows.length }, 200);
  } catch (err: any) {
    return json({ error: err.message }, 500);
  }
};

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
