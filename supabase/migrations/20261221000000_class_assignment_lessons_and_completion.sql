-- Migration: Cho phép giao bài học (lesson) và theo dõi hoàn thành đề thi (cả thực hành & chấm điểm)
-- Created: 2026-12-21

-- 1. Cập nhật check constraint type trên class_assignments để thêm 'lesson'
ALTER TABLE public.class_assignments
  DROP CONSTRAINT IF EXISTS class_assignments_type_check;

ALTER TABLE public.class_assignments
  ADD CONSTRAINT class_assignments_type_check
  CHECK (type IN ('course', 'exam', 'material', 'lesson'));

-- 2. Bổ sung cột theo dõi hoàn thành bài thi (gồm cả chế độ thực hành / luyện tập)
ALTER TABLE public.class_assignment_views
  ADD COLUMN IF NOT EXISTS completed_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS best_score NUMERIC(6,2) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS last_score NUMERIC(6,2) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ DEFAULT NULL;
