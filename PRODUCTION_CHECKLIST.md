# Production Deployment Checklist for CampusConnect

Please ensure each of the following checks is verified before making the application production-ready:

## Backend & Database Configuration
- [ ] **Enable `pg_net` extension**: 
  - Navigate to **Supabase Dashboard → Database → Extensions**.
  - Search for `pg_net` and toggle it to **Enabled**.
  - *Must be completed before executing the `20260523000200_wire_push_notifications.sql` migration.*
- [ ] **Run database migrations**:
  - Run the migrations in order via the Supabase SQL editor or CLI tool to add tables, RLS policies, trigger constraints, and push notification triggers.

## Push Notification Setup & Validation
- [ ] **Verify profile push tokens storage**:
  - Open the **Supabase Table Editor** and view the `public.profiles` table.
  - Verify that the `push_token` column is being populated upon user sign-in/sign-up.
- [ ] **Physical Device Testing**:
  - Always test push notification flows on a **physical device** (iOS or Android).
  - *Note: Emulators/simulators or Expo Go on virtual platforms cannot receive push notification payloads.*
- [ ] **EAS Configuration**:
  - Verify that `projectId` is properly configured inside your EAS configuration / `app.json` manifest to allow Expo to resolve push credentials correctly.
