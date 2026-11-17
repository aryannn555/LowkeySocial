-- Migration: Add push_token column to profiles table
-- Created: 2026-05-21

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS push_token text;
