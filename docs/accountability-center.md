# Accountability Center

Open **Daily check-in → Open center** from Admin & Attendance or Driver Compliance. Each portal uses its existing account and its own private accountability history. Shift settings default to 18:00–03:00, Monday–Saturday, in the browser's time zone and can be changed under **Schedules**.

Recurring work is generated for the current shift while the dashboard is open. Opening the dashboard later catches up working days since enrollment. The app does not run reminders while closed. Linked reminders use existing attendance and compliance records. Employee actions, report dispatch and review reasons are recorded manually. A report export does not complete the report-send responsibility.

## Deployment

- Apply `supabase/migrations/20261229130000_responsibility_accounts.sql` only to Driver Supabase, where `public.driver_portal_is_admin()` must exist.
- Apply `admin-supabase/migrations/20261229130000_responsibility_accounts.sql` only to Admin Lovable Cloud, where the existing HR portal ACL migration must first be installed and the relevant accounts provisioned as active HR administrators. HR remains unavailable until these prerequisites are in place.
- The table is additive. Its policies grant access only to an active portal administrator's own row. Neither migration writes existing driver or attendance records. No service key is used in either client.
- The application build and database migrations deploy separately. Cloudflare Pages does not apply SQL by merging the frontend branch.
