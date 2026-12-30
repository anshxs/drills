# Glenn Drills — Esports Team Drill Tracker

Android-first light-theme Next.js app for **Glenn Esports** daily drill tracking, EXIF verification, player profiles, and approved monthly JSON overviews — backed by a **new Supabase project** using the **publishable key** (`sb_publishable_...`).

## Setup (New Supabase Project)

1. **Create a new Supabase project** in the Supabase Dashboard.
2. Open **SQL Editor → New query**, paste the contents of [`supabase/schema.sql`](./supabase/schema.sql), and click **Run**.
   - Creates `team_settings`, `players` (RLS-locked private table), `players_public` (safe public view), `drill_uploads` (with DB trigger enforcing max 5 images/player/day), `monthly_overviews`, and the public `drill-images` Storage bucket.
   - Seeds 5 Glenn Esports slots with starter PINs: **`1111`, `2222`, `3333`, `4444`, `5555`**. Change these immediately inside `/admin`.
3. Copy `.env.example` to `.env.local` and fill in your new project keys:
   ```bash
   cp .env.example .env.local
   ```
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`)
   - `SUPABASE_SECRET_KEY` (`sb_secret_...`, server-only for uploads, PIN login, private profiles & approvals)
   - `ADMIN_PIN` (coach PIN for `/admin`)
   - `DRILLS_SESSION_SECRET` (`openssl rand -hex 32`)
4. Run locally:
   ```bash
   npm run dev
   ```

## Pages & Features

- **`/` (Home)** — Team overview, monthly stats (total images, `Did Drills`, EXIF match rate, optimization savings), 5-player daily dot tracker, recent uploads, and live/approved **Monthly Overview JSON** (view, copy, download `.json`).
- **`/gallery`** — Public image feed filterable by month, player, and EXIF status (`Date Matched`, `Date Mismatch`, `No EXIF Date`) with full bottom-sheet EXIF inspector.
- **`/portal`** — PIN-locked Player Portal:
  - Upload up to **5 images/day** (JPEG/PNG/WebP/HEIC/GIF only, magic-byte verified on server).
  - Extracts EXIF creation date, device, software, camera settings, and SHA-256 hash **before** compressing to max 1600px WebP.
  - Edit your own profile (`role`, `ign`, `name`, `uid`, `bio`, `avatar_url` public; `phone`, `email`, `address` private) and change your PIN.
- **`/team`** — Glenn Esports public roster showcase (no private phone/email/address exposed publicly).
- **`/admin`** — Coach/Manager portal to view private contact details, edit roster slots & reset player PINs, audit/delete flagged uploads, mark who did drills, and **approve & save Monthly Overview JSON** (also served at `/api/overviews?month=YYYY-MM`).
