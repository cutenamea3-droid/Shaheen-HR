# Accountability Center

Open **Daily Accountability** from the Admin & Attendance or Driver Compliance sidebar. The floating **Daily check-in → Open center** opens that same page. Each portal uses its existing account and its own private accountability history. Shift settings default to 18:00–03:00, Monday–Saturday, in the browser's time zone and can be changed under **Schedules**.

Recurring work is generated for the current shift while the dashboard is open. Opening the dashboard later catches up working days since enrollment. The app does not run reminders while closed. Linked reminders use existing attendance and compliance records. Employee actions, report dispatch and review reasons are recorded manually. A report export does not complete the report-send responsibility. Finalizing a shift requires a separate reason for each unfinished critical or high-priority task. Each reason is retained in that shift’s review history.

## Deployment

- Apply `supabase/migrations/20261229130000_responsibility_accounts.sql` only to Driver Supabase, where `public.driver_portal_is_admin()` must exist.
- Apply `admin-supabase/migrations/20261229130000_responsibility_accounts.sql` only to Admin Lovable Cloud, where the existing HR portal ACL migration must first be installed and the relevant accounts provisioned as active HR administrators. Existing dedicated HR accounts keep using that table. Where the table has not been installed, HR uses its existing per-user Lovable Cloud `app_state` row. Any account that has saved there continues to use that location.
- The table is additive. Its policies grant access only to an active portal administrator's own row. Neither migration writes existing driver or attendance records. The HR fallback saves a dedicated accountability field and checks the cloud revision on every write so attendance saves preserve it. No service key is used in either client.
- The application build and database migrations deploy separately. Cloudflare Pages does not apply SQL by merging the frontend branch.
