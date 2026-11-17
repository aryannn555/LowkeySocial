-- Migration: 20260521000700_block_personal_emails.sql
-- Description: Add database trigger to block signups or updates in auth.users with personal/common email domains.

-- 1. Create function to check email domain
CREATE OR REPLACE FUNCTION public.check_user_email_domain()
RETURNS trigger
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  email_domain text;
  blacklisted_domains text[] := ARRAY[
    'gmail.com', 'gmail.co.in', 'gmail.in', 'googlemail.com',
    'yahoo.com', 'yahoo.co.in', 'yahoo.in',
    'hotmail.com', 'hotmail.co.in', 'hotmail.in',
    'outlook.com', 'outlook.in', 'live.com', 'live.in', 'msn.com',
    'rediffmail.com', 'rediff.com',
    'icloud.com', 'me.com', 'mac.com',
    'zoho.com', 'zoho.in',
    'protonmail.com', 'protonmail.ch', 'proton.me',
    'mail.com', 'gmx.com', 'gmx.net',
    'yandex.com', 'yandex.ru',
    'aol.com', 'fastmail.com', 'hushmail.com', 'tutanota.com'
  ];
BEGIN
  -- Extract domain from email (everything after @)
  email_domain := lower(substring(NEW.email from '@(.*)$'));

  -- Raise error if domain is in blacklist
  IF email_domain = ANY(blacklisted_domains) THEN
    RAISE EXCEPTION 'Logins from personal or common email domains are not allowed. Please use your college email domain.';
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Bind the trigger to auth.users (runs BEFORE INSERT or BEFORE UPDATE of email)
CREATE OR REPLACE TRIGGER trigger_check_auth_email_domain
BEFORE INSERT OR UPDATE OF email ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.check_user_email_domain();
