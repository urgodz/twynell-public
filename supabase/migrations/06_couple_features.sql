-- ╔══ Романтические фичи пары: даты, записки, воспоминания, бакет-лист, вопрос дня ══╗
-- Запустите в Supabase → SQL Editor (после 05). Все таблицы — в рамках своей пары (RLS).

create table if not exists public.couple_dates (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  title text not null, the_date date not null, recurring boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.love_notes (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  text text not null, created_at timestamptz not null default now()
);
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  text text not null, created_at timestamptz not null default now()
);
create table if not exists public.bucket_list (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  text text not null, done boolean not null default false, created_at timestamptz not null default now()
);
create table if not exists public.daily_answers (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  qkey text not null, answer text not null, created_at timestamptz not null default now(),
  unique (couple_id, qkey, user_id)
);

alter table public.couple_dates  enable row level security;
alter table public.love_notes    enable row level security;
alter table public.memories      enable row level security;
alter table public.bucket_list   enable row level security;
alter table public.daily_answers enable row level security;

create policy cdates_all on public.couple_dates  for all using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());
create policy notes_all  on public.love_notes     for all using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());
create policy mem_all    on public.memories       for all using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());
create policy bucket_all on public.bucket_list    for all using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());
create policy daily_all  on public.daily_answers  for all using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());
