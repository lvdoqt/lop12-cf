-- ============================================================================
-- Security Hardening Migration: Row-Level Security & Column-Level Privileges
-- Created: 2026-12-18
-- Purpose:
--   1. Prevent privilege escalation on public.users (role column & PII reads)
--   2. Prevent direct REST reads of question answers/explanations & exam passwords
--   3. Prevent client-side score/attempt tampering on attempts & attempt_answers
--   4. Enforce class ownership on class_members, class_assignments, class_assignment_views
--   5. Restrict direct client writes on video_quiz_responses, room_participants, poll_votes
--
-- Note: Server-side Astro routes use createAdminSupabase() (service_role),
-- which bypasses RLS. Ensure SUPABASE_SERVICE_ROLE_KEY is configured in production.
-- ============================================================================

-- ── 1. PUBLIC.USERS — Protect role escalation & PII ──────────────────────────
CREATE OR REPLACE FUNCTION public.protect_user_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF auth.role() = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin')
       OR public.is_admin() THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Forbidden: cannot modify user role' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_role_change ON public.users;
CREATE TRIGGER trg_protect_user_role_change
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_user_role_change();

REVOKE ALL ON public.users FROM anon;
REVOKE UPDATE ON public.users FROM authenticated;
GRANT SELECT ON public.users TO authenticated;
GRANT UPDATE (fullname, avatar_url, sbd, class_name) ON public.users TO authenticated;
GRANT ALL ON public.users TO service_role;

DROP POLICY IF EXISTS "Allow public read access to profiles" ON public.users;
DROP POLICY IF EXISTS "Users view own profile or staff view all" ON public.users;
CREATE POLICY "Users view own profile or staff view all"
  ON public.users FOR SELECT
  TO authenticated
  USING (auth.uid() = id OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "Allow users to update their own profile" ON public.users;
CREATE POLICY "Allow users to update their own profile"
  ON public.users FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ── 2. PUBLIC.QUESTIONS, EXAM_QUESTIONS & LEGACY ANSWERS ─────────────────────
REVOKE ALL ON public.questions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.questions TO authenticated;
GRANT ALL ON public.questions TO service_role;

DROP POLICY IF EXISTS "Allow authenticated users to read questions" ON public.questions;
DROP POLICY IF EXISTS "Only teachers and admins read questions directly" ON public.questions;
CREATE POLICY "Only teachers and admins read questions directly"
  ON public.questions FOR SELECT
  TO authenticated
  USING (public.is_teacher_or_admin());

REVOKE ALL ON public.exam_questions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.exam_questions TO authenticated;
GRANT ALL ON public.exam_questions TO service_role;

DROP POLICY IF EXISTS "Authenticated users read exam_questions" ON public.exam_questions;
DROP POLICY IF EXISTS "Allow authenticated users to read exam questions" ON public.exam_questions;

-- Protect legacy public.answers table if it still exists in older environments
DO $$
BEGIN
  IF to_regclass('public.answers') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.answers FROM anon';
    EXECUTE 'GRANT ALL ON public.answers TO service_role';
    EXECUTE 'DROP POLICY IF EXISTS "Allow authenticated users to read answers" ON public.answers';
    EXECUTE 'DROP POLICY IF EXISTS "Only teachers and admins read answers directly" ON public.answers';
    EXECUTE 'CREATE POLICY "Only teachers and admins read answers directly" ON public.answers FOR SELECT TO authenticated USING (public.is_teacher_or_admin())';
  END IF;
END $$;

-- ── 3. PUBLIC.EXAMS — Hide password column from browser roles ────────────────
REVOKE SELECT ON public.exams FROM anon, authenticated;
GRANT SELECT (
  id, slug, title, duration, subject_id, category_id,
  exam_type, created_by, created_at, settings
) ON public.exams TO authenticated;
GRANT ALL ON public.exams TO service_role;

-- ── 4. PUBLIC.ATTEMPTS & PUBLIC.ATTEMPT_ANSWERS ──────────────────────────────
DROP POLICY IF EXISTS "Allow users to insert their own attempts" ON public.attempts;
DROP POLICY IF EXISTS "Allow users to update their own attempts" ON public.attempts;
DROP POLICY IF EXISTS "Allow admins and teachers to manage attempts" ON public.attempts;
DROP POLICY IF EXISTS "Allow users to view their own attempts" ON public.attempts;

REVOKE ALL ON public.attempts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.attempts FROM authenticated;
GRANT SELECT ON public.attempts TO authenticated;
GRANT ALL ON public.attempts TO service_role;

CREATE POLICY "Allow users to view their own attempts"
  ON public.attempts FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.exams e
      WHERE e.id = attempts.exam_id AND e.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can view their own attempt answers" ON public.attempt_answers;
DROP POLICY IF EXISTS "Teachers and admins can view all attempt answers" ON public.attempt_answers;
DROP POLICY IF EXISTS "Exam owner teachers and admins view attempt answers" ON public.attempt_answers;

REVOKE ALL ON public.attempt_answers FROM anon, authenticated;
GRANT SELECT ON public.attempt_answers TO authenticated;
GRANT ALL ON public.attempt_answers TO service_role;

-- Students read detailed answers through SSR result/[attemptId].astro (which enforces show_answers_mode)
CREATE POLICY "Exam owner teachers and admins view attempt answers"
  ON public.attempt_answers FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.attempts a
      JOIN public.exams e ON e.id = a.exam_id
      WHERE a.id = attempt_answers.attempt_id
        AND e.created_by = auth.uid()
    )
  );

-- ── 5. CLASSES: MEMBERS, ASSIGNMENTS & VIEWS (Anti-IDOR at DB layer) ─────────
DROP POLICY IF EXISTS "Authenticated view class members" ON public.class_members;
DROP POLICY IF EXISTS "Teachers insert class members" ON public.class_members;
DROP POLICY IF EXISTS "Members or class owner view class members" ON public.class_members;
DROP POLICY IF EXISTS "Class owner or admin insert class members" ON public.class_members;

CREATE POLICY "Members or class owner view class members"
  ON public.class_members FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = class_members.class_id AND c.teacher_id = auth.uid()
    )
  );

CREATE POLICY "Class owner or admin insert class members"
  ON public.class_members FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = class_members.class_id AND c.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Authenticated view class assignments" ON public.class_assignments;
DROP POLICY IF EXISTS "Teachers insert assignments" ON public.class_assignments;
DROP POLICY IF EXISTS "Members or class owner view class assignments" ON public.class_assignments;
DROP POLICY IF EXISTS "Class owner or admin insert assignments" ON public.class_assignments;
DROP POLICY IF EXISTS "Class owner or admin update assignments" ON public.class_assignments;

CREATE POLICY "Members or class owner view class assignments"
  ON public.class_assignments FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = class_assignments.class_id AND c.teacher_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.class_members cm
      WHERE cm.class_id = class_assignments.class_id AND cm.user_id = auth.uid()
    )
  );

CREATE POLICY "Class owner or admin insert assignments"
  ON public.class_assignments FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = class_assignments.class_id AND c.teacher_id = auth.uid()
    )
  );

CREATE POLICY "Class owner or admin update assignments"
  ON public.class_assignments FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = class_assignments.class_id AND c.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = class_assignments.class_id AND c.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Authenticated view assignment views" ON public.class_assignment_views;
DROP POLICY IF EXISTS "Users insert/update own assignment views" ON public.class_assignment_views;
DROP POLICY IF EXISTS "Members or class owner view assignment views" ON public.class_assignment_views;
DROP POLICY IF EXISTS "Members insert own assignment views" ON public.class_assignment_views;
DROP POLICY IF EXISTS "Members update own assignment views" ON public.class_assignment_views;

CREATE POLICY "Members or class owner view assignment views"
  ON public.class_assignment_views FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.class_assignments ca
      JOIN public.classes c ON c.id = ca.class_id
      WHERE ca.id = class_assignment_views.assignment_id
        AND c.teacher_id = auth.uid()
    )
  );

CREATE POLICY "Members insert own assignment views"
  ON public.class_assignment_views FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      auth.uid() = user_id
      AND EXISTS (
        SELECT 1
        FROM public.class_assignments ca
        JOIN public.class_members cm ON cm.class_id = ca.class_id
        WHERE ca.id = class_assignment_views.assignment_id
          AND cm.user_id = auth.uid()
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.class_assignments ca
      JOIN public.classes c ON c.id = ca.class_id
      WHERE ca.id = class_assignment_views.assignment_id
        AND c.teacher_id = auth.uid()
    )
  );

CREATE POLICY "Members update own assignment views"
  ON public.class_assignment_views FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.class_assignments ca
      JOIN public.classes c ON c.id = ca.class_id
      WHERE ca.id = class_assignment_views.assignment_id
        AND c.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.class_assignments ca
      JOIN public.classes c ON c.id = ca.class_id
      WHERE ca.id = class_assignment_views.assignment_id
        AND c.teacher_id = auth.uid()
    )
  );

-- ── 6. INTERACTIVE TABLES (Server-only writes via service_role) ──────────────
DROP POLICY IF EXISTS "anyone_insert_response" ON public.video_quiz_responses;
REVOKE INSERT, UPDATE, DELETE ON public.video_quiz_responses FROM anon, authenticated;
GRANT SELECT ON public.video_quiz_responses TO authenticated;
GRANT ALL ON public.video_quiz_responses TO service_role;

DROP POLICY IF EXISTS "Public can join and view room participants" ON public.room_participants;
DROP POLICY IF EXISTS "Room owners and admins view room participants" ON public.room_participants;
REVOKE ALL ON public.room_participants FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.room_participants FROM authenticated;
GRANT SELECT ON public.room_participants TO authenticated;
GRANT ALL ON public.room_participants TO service_role;

CREATE POLICY "Room owners and admins view room participants"
  ON public.room_participants FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.exam_rooms r
      WHERE r.id = room_participants.room_id AND r.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Public can vote in polls" ON public.poll_votes;
DROP POLICY IF EXISTS "Public read poll votes" ON public.poll_votes;
REVOKE INSERT, UPDATE, DELETE ON public.poll_votes FROM anon, authenticated;
GRANT SELECT ON public.poll_votes TO anon, authenticated;
GRANT ALL ON public.poll_votes TO service_role;

CREATE POLICY "Public read poll votes"
  ON public.poll_votes FOR SELECT
  USING (true);
