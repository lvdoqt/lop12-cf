-- Migration: Add activated_at to exam_rooms for server-authoritative exam countdown
ALTER TABLE public.exam_rooms
  ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
