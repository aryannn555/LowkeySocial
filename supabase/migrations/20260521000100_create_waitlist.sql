-- Migration to create the waitlist table
-- Created: 2026-05-21

CREATE TABLE IF NOT EXISTS public.waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  domain text NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- Enable Row Level Security (RLS) on the waitlist table
ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;

-- Note: Edge functions using the Service Role Key bypass RLS.
-- We do not add public SELECT/INSERT policies to the waitlist to keep email list information private.
