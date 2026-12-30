-- ═══════════ 게더링 운영 도구 3종 — 2026-12-30 ═══════════
--   ① 멤버 전용 행사 신청(MT·연말 파티·뒤풀이)  ② 팀 배정 도우미(보컬 카드 → 1~3지망 → 배정)  ③ 공연·행사 당일 시간표(+ 지각 알림)
-- 실행: Supabase SQL Editor 에 통째로 붙여 실행(여러 번 실행해도 안전).
-- 모든 표는 정책 없음(RLS on) = service role(서버 함수 /gatheo-api)만 읽고 쓴다.

-- ① 행사 신청
create table if not exists public.member_events (
    id          uuid primary key default gen_random_uuid(),
    title       text not null,
    event_date  date,
    time_text   text,
    place       text,
    fee         integer not null default 0,
    deadline    date,
    capacity    integer,
    descr       text,
    form_fields jsonb not null default '[]'::jsonb,
    status      text not null default 'open' check (status in ('open', 'closed')),
    created_at  timestamptz not null default now()
);
create table if not exists public.member_event_apps (
    event_id   uuid not null references public.member_events(id) on delete cascade,
    profile_id text not null,
    form_data  jsonb not null default '{}'::jsonb,
    paid_at    timestamptz,
    created_at timestamptz not null default now(),
    primary key (event_id, profile_id)
);

-- ② 팀 배정 도우미
create table if not exists public.team_drafts (
    id         uuid primary key default gen_random_uuid(),
    title      text not null,
    deadline   date,
    status     text not null default 'leads' check (status in ('leads', 'picks', 'assign', 'done')),
    hide_vocal boolean not null default true,
    leaders    jsonb not null default '{}'::jsonb,  -- {팀 번호: 팀장 profile_id} 운영진이 직접 정한 팀만(없으면 세션장)
    created_at timestamptz not null default now()
);
alter table public.team_drafts add column if not exists leaders jsonb not null default '{}'::jsonb;
create table if not exists public.team_draft_members (
    draft_id   uuid not null references public.team_drafts(id) on delete cascade,
    profile_id text not null,
    session    text not null,
    is_lead    boolean not null default false,
    no         integer,
    genre      text,
    artists    text,
    picks      jsonb not null default '[]'::jsonb,
    team_no    integer,
    primary key (draft_id, profile_id)
);

-- ③ 당일 시간표
create table if not exists public.run_sheets (
    id         uuid primary key default gen_random_uuid(),
    title      text not null,
    event_date date not null,
    place      text,
    note       text,
    rows       jsonb not null default '[]'::jsonb,
    status     text not null default 'draft' check (status in ('draft', 'published')),
    updated_at timestamptz not null default now(),
    created_at timestamptz not null default now()
);
create table if not exists public.run_sheet_lates (
    sheet_id   uuid not null references public.run_sheets(id) on delete cascade,
    profile_id text not null,
    eta        text,
    note       text,
    created_at timestamptz not null default now(),
    primary key (sheet_id, profile_id)
);

alter table public.member_events      enable row level security;
alter table public.member_event_apps  enable row level security;
alter table public.team_drafts        enable row level security;
alter table public.team_draft_members enable row level security;
alter table public.run_sheets         enable row level security;
alter table public.run_sheet_lates    enable row level security;
revoke all on public.member_events, public.member_event_apps, public.team_drafts, public.team_draft_members, public.run_sheets, public.run_sheet_lates from anon, authenticated;

notify pgrst, 'reload schema';
