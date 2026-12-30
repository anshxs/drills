-- ═══════════════════════════════════════════════════════════════════════════
-- GLENN DRILLS — Supabase Schema (New Project Setup / Safe Re-run Upgrade)
-- Paste this entire file into Supabase Dashboard → SQL Editor → Run once.
-- Safe to re-run on an existing project (uses IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- 1. Team Configuration (singleton row id = 1)
create table if not exists public.team_settings (
  id integer primary key check (id = 1),
  team_name text not null default 'Glenn Esports',
  tagline text not null default 'Official Daily Drill Tracker & Verification Hub',
  game_title text not null default 'Free Fire',
  daily_image_limit integer not null default 5 check (daily_image_limit between 1 and 5),
  monthly_target_days integer not null default 25 check (monthly_target_days between 1 and 31),
  updated_at timestamptz not null default now()
);

insert into public.team_settings (id, team_name, tagline, game_title, daily_image_limit, monthly_target_days)
values (1, 'Glenn Esports', 'Official Daily Drill Tracker & Verification Hub', 'Free Fire', 5, 25)
on conflict (id) do nothing;

-- 2. Players Table (contains PRIVATE contact details & PIN hash — RLS locked!)
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  slot_number integer unique not null check (slot_number between 1 and 10),
  slug text unique not null,
  name text not null,
  ign text not null,
  role text not null default 'Player',
  uid text,
  phone text,
  email text,
  address text,
  avatar_url text,
  bio text,
  pin_hash text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Public non-PII view (safe for publishable key reads on the public website)
drop view if exists public.players_public;
create view public.players_public as
select
  id,
  slot_number,
  slug,
  name,
  ign,
  role,
  uid,
  avatar_url,
  bio,
  is_active,
  created_at,
  updated_at
from public.players
where is_active = true
order by slot_number asc;

grant select on public.players_public to anon, authenticated;

-- Seeded starter PINs (unique per slot, auto-upgraded to scrypt on first login):
-- Slot 1 = 1111, Slot 2 = 2222, Slot 3 = 3333, Slot 4 = 4444, Slot 5 = 5555
-- Change immediately after logging in with your ADMIN_PIN!
insert into public.players (slot_number, slug, name, ign, role, uid, bio, pin_hash)
values
  (1, 'slot-1', 'Glenn Player 1', 'GLENN・IGL', 'IGL', '100000001', 'In-game leader & shot caller for Glenn Esports.', 'sha256$glenn-slot-1$' || encode(digest('glenn-slot-1:1111', 'sha256'), 'hex')),
  (2, 'slot-2', 'Glenn Player 2', 'GLENN・ENTRY', 'Entry Fragger', '100000002', 'Primary entry fragger opening engagements.', 'sha256$glenn-slot-2$' || encode(digest('glenn-slot-2:2222', 'sha256'), 'hex')),
  (3, 'slot-3', 'Glenn Player 3', 'GLENN・RUSH', 'Rusher', '100000003', 'Close-range specialist & flank pressure.', 'sha256$glenn-slot-3$' || encode(digest('glenn-slot-3:3333', 'sha256'), 'hex')),
  (4, 'slot-4', 'Glenn Player 4', 'GLENN・SNIPE', 'Sniper', '100000004', 'Long-range pick & zone control sniper.', 'sha256$glenn-slot-4$' || encode(digest('glenn-slot-4:4444', 'sha256'), 'hex')),
  (5, 'slot-5', 'Glenn Player 5', 'GLENN・SUP', 'Support', '100000005', 'Utility, revive anchor & late-zone support.', 'sha256$glenn-slot-5$' || encode(digest('glenn-slot-5:5555', 'sha256'), 'hex'))
on conflict (slot_number) do nothing;

-- 3. Drill Tasks (scheduled daily or by specific weekdays, assigned to all or selected players)
create table if not exists public.drill_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  max_images integer not null default 1 check (max_images between 1 and 10),
  schedule_type text not null default 'daily' check (schedule_type in ('daily', 'days')),
  days_of_week integer[] not null default array[]::integer[],
  assigned_player_ids uuid[] not null default array[]::uuid[],
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_drill_tasks_active on public.drill_tasks (is_active, sort_order asc, created_at asc);

-- 4. Drill Uploads (images only, up to task.max_images per task or 5/day legacy + compact EXIF)
create table if not exists public.drill_uploads (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  task_id uuid references public.drill_tasks(id) on delete set null,
  drill_date date not null default current_date,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  storage_path text not null unique,
  public_url text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
  original_filename text,
  original_size_bytes bigint not null default 0,
  optimized_size_bytes bigint not null default 0,
  original_width integer,
  original_height integer,
  optimized_width integer,
  optimized_height integer,
  exif_created_at timestamptz,
  exif_modified_at timestamptz,
  exif_device text,
  exif_software text,
  exif_camera_settings text,
  exif_gps_present boolean not null default false,
  exif_details jsonb not null default '{}'::jsonb,
  sha256_hash text not null,
  date_match_status text not null default 'missing' check (date_match_status in ('matched', 'mismatch', 'missing')),
  caption text,
  is_approved boolean not null default false,
  approved_at timestamptz,
  approved_by text,
  created_at timestamptz not null default now()
);

-- Safe migrations if table already existed before retention/task fields
alter table public.drill_uploads add column if not exists task_id uuid references public.drill_tasks(id) on delete set null;
alter table public.drill_uploads add column if not exists is_approved boolean not null default false;
alter table public.drill_uploads add column if not exists approved_at timestamptz;
alter table public.drill_uploads add column if not exists approved_by text;

create index if not exists idx_drill_uploads_month on public.drill_uploads (month_key, drill_date desc);
create index if not exists idx_drill_uploads_player_date on public.drill_uploads (player_id, drill_date desc);
create index if not exists idx_drill_uploads_task_date on public.drill_uploads (task_id, player_id, drill_date);
create index if not exists idx_drill_uploads_sha256 on public.drill_uploads (sha256_hash);
create index if not exists idx_drill_uploads_cleanup on public.drill_uploads (is_approved, created_at);

-- 4. Lightweight daily rollup archive so monthly stats stay accurate
-- even AFTER images are deleted (when BOTH approved AND >= 24h old).
create table if not exists public.drill_daily_archive (
  player_id uuid not null references public.players(id) on delete cascade,
  drill_date date not null,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  images_count integer not null default 0,
  exif_matched_count integer not null default 0,
  exif_mismatch_count integer not null default 0,
  exif_missing_count integer not null default 0,
  duplicate_count integer not null default 0,
  original_bytes bigint not null default 0,
  optimized_bytes bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (player_id, drill_date)
);

create index if not exists idx_drill_daily_archive_month on public.drill_daily_archive (month_key, drill_date desc);

-- DB-level enforcement: per-task max_images when task_id is set; otherwise max 5/day legacy limit
create or replace function public.enforce_daily_drill_limit()
returns trigger
language plpgsql
as $$
declare
  active_count integer;
  archived_count integer;
  task_max integer;
begin
  if new.task_id is not null then
    select max_images
      into task_max
      from public.drill_tasks
     where id = new.task_id;

    if task_max is not null then
      select count(*)
        into active_count
        from public.drill_uploads
       where player_id = new.player_id
         and drill_date = new.drill_date
         and task_id = new.task_id;

      if active_count >= task_max then
        raise exception 'TASK_LIMIT_REACHED: Maximum % drill image(s) allowed for this task today', task_max;
      end if;

      return new;
    end if;
  end if;

  select count(*)
    into active_count
    from public.drill_uploads
   where player_id = new.player_id
     and drill_date = new.drill_date;

  select coalesce(images_count, 0)
    into archived_count
    from public.drill_daily_archive
   where player_id = new.player_id
     and drill_date = new.drill_date;

  if (active_count + archived_count) >= 5 then
    raise exception 'DAILY_LIMIT_REACHED: Maximum 5 drill images allowed per player per day';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_daily_drill_limit on public.drill_uploads;
create trigger trg_enforce_daily_drill_limit
before insert on public.drill_uploads
for each row execute function public.enforce_daily_drill_limit();

-- 5. Monthly Overviews (approved JSON snapshots)
create table if not exists public.monthly_overviews (
  id uuid primary key default gen_random_uuid(),
  month_key text unique not null check (month_key ~ '^\d{4}-\d{2}$'),
  target_days integer not null default 25 check (target_days between 1 and 31),
  approved boolean not null default false,
  approved_by text,
  approved_at timestamptz,
  notes text,
  summary_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_monthly_overviews_key on public.monthly_overviews (month_key desc);

-- 6. Team Transactions Ledger (Scrims profit/expense & player payouts)
create table if not exists public.team_transactions (
  id uuid primary key default gen_random_uuid(),
  txn_type text not null check (txn_type in ('profit', 'expense')),
  category text not null check (category in ('scrims', 'distributed')),
  amount numeric(12, 2) not null check (amount > 0),
  title text not null,
  txn_date date not null default current_date,
  notes text,
  player_id uuid references public.players(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_team_transactions_date on public.team_transactions (txn_date desc, created_at desc);

-- 6. Updated-at triggers
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_players_updated_at on public.players;
create trigger trg_players_updated_at before update on public.players
for each row execute function public.touch_updated_at();

drop trigger if exists trg_team_settings_updated_at on public.team_settings;
create trigger trg_team_settings_updated_at before update on public.team_settings
for each row execute function public.touch_updated_at();

drop trigger if exists trg_monthly_overviews_updated_at on public.monthly_overviews;
create trigger trg_monthly_overviews_updated_at before update on public.monthly_overviews
for each row execute function public.touch_updated_at();

drop trigger if exists trg_drill_daily_archive_updated_at on public.drill_daily_archive;
create trigger trg_drill_daily_archive_updated_at before update on public.drill_daily_archive
for each row execute function public.touch_updated_at();

drop trigger if exists trg_drill_tasks_updated_at on public.drill_tasks;
create trigger trg_drill_tasks_updated_at before update on public.drill_tasks
for each row execute function public.touch_updated_at();

-- 7. Row-Level Security (RLS)
alter table public.team_settings enable row level security;
alter table public.players enable row level security;
alter table public.drill_tasks enable row level security;
alter table public.drill_uploads enable row level security;
alter table public.drill_daily_archive enable row level security;
alter table public.monthly_overviews enable row level security;
alter table public.team_transactions enable row level security;

-- Public READ-ONLY policies (for publishable key)
drop policy if exists "Public read team settings" on public.team_settings;
create policy "Public read team settings" on public.team_settings
  for select to anon, authenticated using (true);

drop policy if exists "Public read drill tasks" on public.drill_tasks;
create policy "Public read drill tasks" on public.drill_tasks
  for select to anon, authenticated using (true);

drop policy if exists "Public read drill uploads" on public.drill_uploads;
create policy "Public read drill uploads" on public.drill_uploads
  for select to anon, authenticated using (true);

drop policy if exists "Public read drill daily archive" on public.drill_daily_archive;
create policy "Public read drill daily archive" on public.drill_daily_archive
  for select to anon, authenticated using (true);

drop policy if exists "Public read monthly overviews" on public.monthly_overviews;
create policy "Public read monthly overviews" on public.monthly_overviews
  for select to anon, authenticated using (true);

drop policy if exists "Public read team transactions" on public.team_transactions;
-- NOTE: public.team_transactions intentionally has NO public policy!
-- Individual transactions stay private to admin; only aggregate totals are computed server-side.

-- NOTE: public.players intentionally has NO public policy!
-- Phone, email, address, and pin_hash stay strictly private.

-- 8. Supabase Storage Bucket for Optimized Drill Images (public read, server writes)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'drill-images',
  'drill-images',
  true,
  5242880,
  array['image/webp', 'image/jpeg', 'image/png', 'image/gif']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'image/gif'];

drop policy if exists "Public view drill images" on storage.objects;
create policy "Public view drill images" on storage.objects
  for select to anon, authenticated using (bucket_id = 'drill-images');
