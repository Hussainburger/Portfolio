-- =====================================================================
--  PORTFOLIO DASHBOARD: database setup
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  It is safe to run again: it won't duplicate anything.
--
--  BEFORE RUNNING: check the admin email on the line marked  >>> ADMIN <<<
--  It must be the email you log in to the dashboard with.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Admins: only emails in this list can change anything
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;

insert into public.admins (email) values
  ('hussainburgerr@gmail.com')            -- >>> ADMIN <<<  change if you log in with a different email
on conflict do nothing;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

drop policy if exists "admins can read admins" on public.admins;
create policy "admins can read admins" on public.admins for select to authenticated using (public.is_admin());

-- keep updated_at fresh
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

-- ---------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------
create table if not exists public.projects (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 200),
  category      text not null default '',
  description   text not null default '',
  tools         text[] not null default '{}',
  cover_url     text not null default '',
  thumbnail_url text not null default '',
  images        jsonb not null default '[]'::jsonb,   -- list of image/video URLs
  link          text not null default '',
  size          text not null default 'md' check (size in ('lg','md','sm')),
  color         text not null default '#00e5ff',
  status        text not null default 'draft' check (status in ('draft','published')),
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects for each row execute function public.touch_updated_at();
alter table public.projects enable row level security;

drop policy if exists "public reads published projects" on public.projects;
create policy "public reads published projects" on public.projects
  for select to anon, authenticated using (status = 'published' or public.is_admin());
drop policy if exists "admin manages projects" on public.projects;
create policy "admin manages projects" on public.projects
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- Media library (files live in the "media" storage bucket)
-- ---------------------------------------------------------------------
create table if not exists public.media (
  id          uuid primary key default gen_random_uuid(),
  path        text not null unique,            -- path inside the bucket
  url         text not null,
  name        text not null,
  folder      text not null default 'General',
  kind        text not null default 'image' check (kind in ('image','video','other')),
  mime        text not null default '',
  size_bytes  bigint not null default 0,
  width       integer,
  height      integer,
  created_at  timestamptz not null default now()
);
alter table public.media enable row level security;
drop policy if exists "admin manages media" on public.media;
create policy "admin manages media" on public.media
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- Contact form messages
-- ---------------------------------------------------------------------
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  email       text not null check (char_length(email) between 3 and 200 and email like '%_@_%._%'),
  body        text not null check (char_length(body) between 1 and 5000),
  status      text not null default 'new' check (status in ('new','in_progress','completed')),
  is_read     boolean not null default false,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table public.messages enable row level security;
drop policy if exists "visitors can send messages" on public.messages;
create policy "visitors can send messages" on public.messages
  for insert to anon, authenticated
  with check (status = 'new' and is_read = false and archived = false);
drop policy if exists "admin manages messages" on public.messages;
create policy "admin manages messages" on public.messages
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- Visit stats (no cookies, no IP addresses stored)
-- ---------------------------------------------------------------------
create table if not exists public.events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  kind        text not null check (kind in ('pageview','project_view','session_end')),
  visitor_id  text not null check (char_length(visitor_id) <= 64),
  session_id  text not null check (char_length(session_id) <= 64),
  path        text not null default '' check (char_length(path) <= 300),
  project_id  uuid references public.projects(id) on delete set null,
  source      text not null default 'Direct' check (source in ('Direct','Search','Social','Referral')),
  referrer    text not null default '' check (char_length(referrer) <= 200),
  device      text not null default 'Desktop' check (device in ('Desktop','Mobile','Tablet')),
  timezone    text not null default '' check (char_length(timezone) <= 60),
  duration_s  integer check (duration_s between 0 and 86400)
);
create index if not exists events_created_idx on public.events (created_at);
alter table public.events enable row level security;
drop policy if exists "visitors record visits" on public.events;
create policy "visitors record visits" on public.events
  for insert to anon, authenticated with check (true);
drop policy if exists "admin reads visits" on public.events;
create policy "admin reads visits" on public.events
  for select to authenticated using (public.is_admin());
drop policy if exists "admin clears visits" on public.events;
create policy "admin clears visits" on public.events
  for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- Website settings (one row)
-- ---------------------------------------------------------------------
create table if not exists public.site_settings (
  id          integer primary key default 1 check (id = 1),
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
drop trigger if exists settings_touch on public.site_settings;
create trigger settings_touch before update on public.site_settings for each row execute function public.touch_updated_at();
alter table public.site_settings enable row level security;
drop policy if exists "public reads settings" on public.site_settings;
create policy "public reads settings" on public.site_settings for select to anon, authenticated using (true);
drop policy if exists "admin manages settings" on public.site_settings;
create policy "admin manages settings" on public.site_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- Make sure the website (anon) and dashboard (authenticated) can reach
-- the tables. Row level security above still decides what is allowed.
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.projects, public.site_settings to anon;
grant insert on public.messages, public.events to anon;
grant select, insert, update, delete on public.projects, public.media, public.messages, public.site_settings to authenticated;
grant select, insert, delete on public.events to authenticated;
grant select on public.admins to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------
-- Analytics summary for the dashboard (admins only)
-- ---------------------------------------------------------------------
create or replace function public.analytics_summary(days integer default 30)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  since timestamptz := now() - make_interval(days => greatest(days, 1));
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;

  with e as (select * from public.events where created_at >= since),
  pv as (select * from e where kind = 'pageview'),
  sess as (select session_id, max(duration_s) as d from e where kind = 'session_end' group by session_id)
  select jsonb_build_object(
    'visits',          (select count(distinct session_id) from pv),
    'unique_visitors', (select count(distinct visitor_id) from pv),
    'page_views',      (select count(*) from pv),
    'project_views',   (select count(*) from e where kind = 'project_view'),
    'avg_duration_s',  (select coalesce(round(avg(d)), 0) from sess where d is not null),
    'top_projects', coalesce((
        select jsonb_agg(t order by t.views desc) from (
          select p.id, p.title, count(*) as views
          from e join public.projects p on p.id = e.project_id
          where e.kind = 'project_view'
          group by p.id, p.title order by views desc limit 10) t), '[]'::jsonb),
    'sources', coalesce((
        select jsonb_agg(t order by t.visits desc) from (
          select source, count(distinct session_id) as visits from pv group by source) t), '[]'::jsonb),
    'referrers', coalesce((
        select jsonb_agg(t order by t.visits desc) from (
          select referrer, count(distinct session_id) as visits from pv where referrer <> ''
          group by referrer order by visits desc limit 10) t), '[]'::jsonb),
    'devices', coalesce((
        select jsonb_agg(t order by t.visits desc) from (
          select device, count(distinct session_id) as visits from pv group by device) t), '[]'::jsonb),
    'timezones', coalesce((
        select jsonb_agg(t order by t.visits desc) from (
          select timezone, count(distinct session_id) as visits from pv where timezone <> ''
          group by timezone order by visits desc limit 50) t), '[]'::jsonb),
    'daily', coalesce((
        select jsonb_agg(t order by t.day) from (
          select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day,
                 count(*) as views, count(distinct session_id) as visits
          from pv group by 1) t), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;
revoke all on function public.analytics_summary(integer) from public, anon;
grant execute on function public.analytics_summary(integer) to authenticated;

-- ---------------------------------------------------------------------
-- Storage bucket for images and videos (public to view, admin to change)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 52428800)   -- 50 MB per file
on conflict (id) do update set public = true;

drop policy if exists "admin uploads media" on storage.objects;
create policy "admin uploads media" on storage.objects
  for insert to authenticated with check (bucket_id = 'media' and public.is_admin());
drop policy if exists "admin updates media" on storage.objects;
create policy "admin updates media" on storage.objects
  for update to authenticated using (bucket_id = 'media' and public.is_admin());
drop policy if exists "admin deletes media" on storage.objects;
create policy "admin deletes media" on storage.objects
  for delete to authenticated using (bucket_id = 'media' and public.is_admin());
drop policy if exists "admin lists media" on storage.objects;
create policy "admin lists media" on storage.objects
  for select to authenticated using (bucket_id = 'media' and public.is_admin());

-- ---------------------------------------------------------------------
-- Starting content: your current site text and the 9 sample projects.
-- Only added if the tables are empty.
-- ---------------------------------------------------------------------
insert into public.site_settings (id, data)
select 1, jsonb_build_object(
  'site_title',       'Hussain Rizaan • Graphic Designer, 3D Artist & Marketer',
  'site_description', 'Hussain Rizaan (Hussainburger), a graphic designer, 3D artist and marketer from the Maldives.',
  'seo_title',        'Hussain Rizaan • Portfolio',
  'seo_description',  'Graphic designer, 3D artist & marketer from the Maldives.',
  'seo_keywords',     'graphic design, 3D art, marketing, Maldives, portfolio',
  'seo_image',        '',
  'hero_intro_lead',  'Hi, I''m Rizaan.',
  'hero_intro',       'A freelance designer from the Maldives. I make visuals, renders and campaigns for brands, creators and anyone with a story worth telling.',
  'about_text',       E'I''m 21 and a **3rd year marketing student** from the Maldives, with 5 years of **“unofficial”** experience in design and 3D.\n\nI love **movies** and **storytelling**. When I''m not designing, I''m doing a bit of photography and videography, or sketching now and then.',
  'profile_image_url','',
  'tools',            jsonb_build_array('Photoshop','Illustrator','Blender','After Effects','Premiere Pro','DaVinci Resolve'),
  'email',            'hussainburgerr@gmail.com',
  'phone',            '+960 916 6103',
  'socials',          jsonb_build_array(
                        jsonb_build_object('label','Instagram','url','https://www.instagram.com/hussainburger'),
                        jsonb_build_object('label','X','url','https://x.com/Hussainburger'))
)
where not exists (select 1 from public.site_settings);

insert into public.projects (title, category, description, size, color, status, sort_order)
select * from (values
  ('Island Café',   'Brand Identity',  'Logo, colour system and packaging for a local café.',      'lg', '#ff6b3d', 'published', 1),
  ('Atoll Study',   '3D Illustration', 'Personal 3D illustration.',                                 'sm', '#2f8cff', 'published', 2),
  ('Reef Resort',   'Social Campaign', 'Launch campaign across Instagram and TikTok.',              'md', '#8b5cf6', 'published', 3),
  ('Music Night',   'Poster Series',   'Poster series for a live music event.',                     'md', '#f5c46b', 'published', 4),
  ('Capsule 01',    'Product Render',  'Product visualisation, modeled and lit in Blender.',        'sm', '#14b8a6', 'published', 5),
  ('Atoll Tech',    'Logo Design',     'Wordmark and icon for a tech startup.',                     'sm', '#00e5ff', 'published', 6),
  ('Local Brand',   'Ad Creatives',    'Paid social ad set.',                                       'sm', '#f43f5e', 'published', 7),
  ('Sunset Loop',   'Motion / Video',  'Short edited piece in After Effects and Premiere Pro.',     'md', '#f97316', 'published', 8),
  ('Hussainburger', 'Self Branding',   'My own identity, still being written.',                     'md', '#e11d48', 'published', 9)
) as v(title, category, description, size, color, status, sort_order)
where not exists (select 1 from public.projects);
