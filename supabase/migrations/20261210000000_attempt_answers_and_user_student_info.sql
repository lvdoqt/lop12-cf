-- 1. Add student SBD and class_name to public.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS sbd text,
  ADD COLUMN IF NOT EXISTS class_name text;

-- Update handle_new_user trigger to persist sbd and class_name from auth metadata
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.users (id, email, fullname, avatar_url, role, sbd, class_name)
  VALUES (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'fullname', new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'avatar_url', ''),
    'student',
    nullif(trim(coalesce(new.raw_user_meta_data->>'sbd', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data->>'class_name', '')), '')
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Create attempt_answers table to store per-question student selections
CREATE TABLE IF NOT EXISTS public.attempt_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid REFERENCES public.attempts(id) ON DELETE CASCADE NOT NULL,
  question_id uuid REFERENCES public.questions(id) ON DELETE CASCADE NOT NULL,
  question_index integer NOT NULL,
  question_type text NOT NULL,
  selected_answer jsonb,
  selected_label text,
  correct_label text,
  is_correct boolean DEFAULT false NOT NULL,
  earned_score numeric(6,2) DEFAULT 0 NOT NULL,
  max_score numeric(6,2) DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  UNIQUE(attempt_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_attempt_answers_attempt_id ON public.attempt_answers(attempt_id);
CREATE INDEX IF NOT EXISTS idx_attempt_answers_question_id ON public.attempt_answers(question_id);

ALTER TABLE public.attempt_answers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own attempt answers" ON public.attempt_answers;
CREATE POLICY "Users can view their own attempt answers"
  ON public.attempt_answers
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.attempts a
      WHERE a.id = attempt_answers.attempt_id
        AND (a.user_id = auth.uid() OR a.user_id IS NULL)
    )
  );

DROP POLICY IF EXISTS "Teachers and admins can view all attempt answers" ON public.attempt_answers;
CREATE POLICY "Teachers and admins can view all attempt answers"
  ON public.attempt_answers
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('teacher', 'admin')
    )
  );
