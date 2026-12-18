import { db } from '../services/db';
import type { Class, User } from '../types';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), { status, headers: JSON_HEADERS });
}

export type ClassOwnerResult =
  | { user: User; cls: Class; error: null }
  | { user: null; cls: null; error: Response };

/**
 * Verifies the caller is an authenticated teacher/admin who owns the target class
 * (or is an admin). Returns a ready-to-return Response when unauthorized or forbidden.
 */
export async function requireClassOwner(
  locals: App.Locals,
  classId: string | undefined
): Promise<ClassOwnerResult> {
  const user = locals.user;
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    return { user: null, cls: null, error: jsonError('Unauthorized', 401) };
  }
  if (!classId) {
    return { user: null, cls: null, error: jsonError('Thiếu mã lớp học.', 400) };
  }

  const cls = await db.getClassById(classId);
  if (!cls) {
    return { user: null, cls: null, error: jsonError('Không tìm thấy lớp.', 404) };
  }
  if (user.role !== 'admin' && cls.teacher_id !== user.id) {
    return { user: null, cls: null, error: jsonError('Forbidden', 403) };
  }

  return { user, cls, error: null };
}
