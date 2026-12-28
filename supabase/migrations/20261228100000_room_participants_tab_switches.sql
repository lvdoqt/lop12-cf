-- Migration: Add tab_switches counter to room_participants for live anti-cheat reporting
ALTER TABLE public.room_participants
  ADD COLUMN IF NOT EXISTS tab_switches INTEGER NOT NULL DEFAULT 0;
