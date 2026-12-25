-- Migration: Add class assignment fields to exam_rooms and user_id to room_participants
-- Created: 2026-12-25

ALTER TABLE public.exam_rooms
  ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS class_name TEXT;

CREATE INDEX IF NOT EXISTS idx_exam_rooms_class ON public.exam_rooms(class_id);

ALTER TABLE public.room_participants
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_room_participants_user ON public.room_participants(user_id);
