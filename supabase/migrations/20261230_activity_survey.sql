-- ═══════════ 게더링 활동 구분 · 반기 조사 — 2026-12-30 ═══════════
-- 실행: Supabase SQL Editor 에 통째로 붙여 실행(여러 번 실행해도 안전).
-- 표 두 개 모두 정책 없음(RLS on) = service role(서버 함수 /gatheo-api)만 읽고 쓴다.
--   activity_terms   : 반기 조사 한 건(예: '2027-1' = 2027 상반기)
--   activity_members : 그 반기의 멤버 한 줄 — answer(멤버가 적은 희망) 와 category/session/sub(운영진이 정한 확정 배치)를 따로 둔다.

create table if not exists public.activity_terms (
    id           text primary key check (id ~ '^[0-9]{4}-[12]$'),
    title        text not null,
    closes_on    date,
    status       text not null default 'open' check (status in ('open', 'closed', 'confirmed')),
    teams        jsonb not null default '{"regular":4,"beginner":2}'::jsonb,
    confirmed_at timestamptz,
    created_at   timestamptz not null default now()
);

create table if not exists public.activity_members (
    term_id     text not null references public.activity_terms(id) on delete cascade,
    profile_id  text not null,
    answer      jsonb,
    answered_at timestamptz,
    category    text check (category in ('regular', 'free', 'beginner')),
    session     text,
    sub         text check (sub in ('free', 'rest')),
    placed_at   timestamptz,
    primary key (term_id, profile_id)
);

alter table public.activity_terms   enable row level security;
alter table public.activity_members enable row level security;
revoke all on public.activity_terms, public.activity_members from anon, authenticated;

notify pgrst, 'reload schema';
