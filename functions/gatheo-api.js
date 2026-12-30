// Cloudflare Pages Function: /gatheo-api
// 게더링(멤버·관리자)·합주팀·공간 대관 화면의 **쓰기 전부 + 개인정보가 든 읽기**를 대신 수행한다 (service role).
//
// 배경(2026-11-10): 카카오 로그인 멤버는 Supabase 입장에서 전부 anon 이라, 관리자 권한(승인·차단·공지)과
// 본인 확인을 DB 가 가릴 수 없었다. 브라우저의 supabaseClient.from(...) 호출을 그대로 받아(index.html 의 gw 래퍼가
// 메서드 호출 목록을 보낸다) **누가 보냈는지 확인하고 표·동작별 규칙을 검사한 뒤** PostgREST 로 실행한다.
// 이 함수가 배포된 뒤 supabase/migrations/20261110_gatheo_lockdown.sql 을 실행하면 anon 키로는 직접 쓸 수 없게 된다.
//
// 신원 (본문에 하나)
//   session     : login 액션이 발급한 30일 토큰 (HMAC, 서버 저장 없음 — 요청마다 프로필을 다시 읽어 승인·역할을 판정)
//   kakao_token : 카카오 access token → kapi.kakao.com 검증
//   sb_token    : Supabase 세션 토큰 → /auth/v1/user (합주팀 계정·이메일 가입 멤버)
//   없음        : 익명 — 공간 대관 신청·조회 같은 공개 동작만
//
// 액션
//   ping                                   → { ok }
//   login {kakao_token}                    → { session, exp, kakao_id, profile }
//   db {table, calls:[[메서드, ...인자]]}  → { data, error, count }   (supabase-js 응답 모양)
//   kakao_link {name, phone}               → 카카오 미연동 계정을 이름+연락처로 찾아 내 카카오 ID 연결
//   find_id {name, phone}                  → { masked } (가려진 이메일)
//   perf_lookup {code, phone}              → { booking } (연락처까지 맞아야)
//   perf_cancel {id, phone}                → { ok } 고객 취소
//
// 에러 규약: HTTP 는 400/401/403/500, db 액션의 규칙 위반·DB 오류는 200 + { data:null, error:{message, code} }
//   (화면의 기존 오류 처리 — error.message / error.code — 가 그대로 동작하도록)
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import '../shared/rules.js';
import { perfCheckoutSync, loadPerfBooking, loadSpaceSettings, buildGuideText, buildCheckoutText, GUIDE_SUBJECT, CHECKOUT_SUBJECT, solapiSendNow, solapiSchedule, solapiUnschedule, smsOn as perfSmsOn, kstIso } from '../shared/perf-sms.js';

const ADMIN_KAKAO_ID = '4883868250'; // index.html ADMIN_ID 와 동일
export const TIMES = globalThis.GAA_RULES.TIMES;
const SESSION_DAYS = 30;
const PERF_EXPIRE_MS = globalThis.GAA_RULES.PERF_EXPIRE_MS;
const PERF_SAFE_COLS = ['id', 'date', 'start_time', 'end_time', 'status', 'created_at']; // 달력용 — anon 도 직접 읽는다
const BAND_PUBLIC_COLS = ['id', 'band_name_kr', 'band_name_en', 'leader_name', 'leader_phone', 'timeslots', 'band_ended_at', 'band_end_date'];
const SELF_COLS = ['phone', 'instruments', 'music_taste', 'avatar_url', 'push_subscription'];
const BAND_SELF_COLS = ['band_name_kr', 'band_name_en', 'leader_name', 'leader_phone', 'name', 'phone', 'push_subscription', 'avatar_url'];
const MGR_PROFILE_COLS = ['name', 'phone', 'email', 'instruments', 'status', 'avatar_url', 'music_taste', 'hidden'];
const SIGNUP_COLS = ['id', 'kakao_id', 'name', 'email', 'phone', 'instruments', 'music_taste', 'avatar_url', 'status', 'role'];
const BAND_SIGNUP_COLS = ['id', 'name', 'phone', 'leader_name', 'leader_phone', 'band_name_kr', 'band_name_en', 'timeslots', 'member_type', 'instruments',
    'status', 'role', 'band_cabinet', 'band_start_date', 'band_expected_months', 'band_fee', 'band_deposit'];
const PERF_INSERT_COLS = ['name', 'phone', 'purpose', 'how_found', 'date', 'start_time', 'end_time', 'headcount', 'booking_code'];

// 백업 내려받기 대상(운영 총괄 전용) — 로그인 세션·시도 기록·오류 기록처럼 복구에 쓸모없는 표는 뺀다. 사진 파일(Storage)은 포함되지 않는다.
export const BACKUP_TABLES = ['profiles', 'reservations', 'time_blocks', 'performance_bookings', 'comments', 'notices', 'documents', 'teams',
    'schedules', 'schedule_attendees', 'schedule_guests', 'polls', 'poll_votes', 'app_settings', 'activity_terms', 'activity_members', 'member_events', 'member_event_apps', 'team_drafts', 'team_draft_members', 'run_sheets', 'run_sheet_lates',
    'community_meetings', 'community_applications', 'community_visits',
    'band_members', 'band_comments', 'band_notices', 'band_payments', 'band_rent_reminders', 'band_slot_defs', 'band_slot_claims', 'band_skips', 'band_tickets', 'band_pins', 'band_sms_log',
    'events', 'event_hosts', 'event_host_profiles', 'event_host_members', 'event_host_invites', 'event_co_teams', 'event_co_invites', 'event_tickets', 'event_ticket_seats', 'event_ticket_transfers',
    'wappen_users', 'wappen_projects', 'wappen_works', 'wappen_items', 'wappen_reactions', 'wappen_item_requests', 'wappen_reports'];
const BACKUP_PAGE = 1000;

function hostOf(u) { try { return new URL(u).hostname; } catch { return ''; } }
const isOurHost = (h) => h === 'gatherallaround.com' || h === 'localhost' || h === '127.0.0.1' || /\.(gatherallaround\.com|pages\.dev)$/.test(h);
function corsFor(origin) {
    const host = hostOf(origin);
    const allowed = origin && (origin === 'https://gatherallaround.com' || origin === 'https://www.gatherallaround.com' || /\.(pages\.dev|gatherallaround\.com)$/.test(host));
    return {
        'Access-Control-Allow-Origin': allowed ? origin : 'https://gatherallaround.com',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Vary': 'Origin',
    };
}
function fromOurSite(request) {
    const sfs = request.headers.get('Sec-Fetch-Site');
    if (sfs === 'same-origin' || sfs === 'same-site') return true;
    return isOurHost(hostOf(request.headers.get('Origin') || '')) || isOurHost(hostOf(request.headers.get('Referer') || ''));
}
function sbFetch(env, pathQuery, opts = {}) {
    return fetch(`${env.SUPABASE_URL}/rest/v1/${pathQuery}`, {
        ...opts,
        headers: {
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
            ...(opts.headers || {}),
        },
    });
}
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const digits = v => String(v || '').replace(/\D/g, '');
const enc = encodeURIComponent;
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const subset = (keys, allowed) => keys.every(k => allowed.includes(k));
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const kstHourNow = () => new Date(Date.now() + 9 * 3600 * 1000).getUTCHours();
const PERF_MIN_SLOTS = 3;

// ───────── 세션 토큰 (HMAC-SHA256, 키는 service role 키에서 파생 — 새 환경변수 없음) ─────────
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uText = (s) => b64u(new TextEncoder().encode(s));
function b64uDecode(s) {
    const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
async function hmacKey(env) {
    const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('gatheo-session:v1:' + env.SUPABASE_SERVICE_ROLE_KEY));
    return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
export async function signSession(env, kid, now = Date.now()) {
    const exp = now + SESSION_DAYS * 86400 * 1000;
    const payload = b64uText(JSON.stringify({ k: String(kid), e: exp }));
    const sig = b64u(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(payload)));
    return { session: payload + '.' + sig, exp };
}
export async function verifySession(env, token, now = Date.now()) {
    if (!token || typeof token !== 'string' || token.length > 600) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const want = b64u(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(payload)));
    if (want.length !== sig.length) return null;
    let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
    if (diff) return null;
    try {
        const p = JSON.parse(b64uDecode(payload));
        if (!p || !p.k || !(p.e > now)) return null;
        return String(p.k);
    } catch (_) { return null; }
}

async function verifyKakao(token) {
    if (!token || typeof token !== 'string' || token.length > 512) return null;
    try {
        const r = await fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: 'Bearer ' + token } });
        if (!r.ok) return null;
        const u = await r.json().catch(() => null);
        return u && u.id ? String(u.id) : null;
    } catch (_) { return null; }
}
async function verifySb(env, jwt) {
    if (!jwt || typeof jwt !== 'string' || jwt.length > 4096) return null;
    try {
        const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + jwt } });
        if (!r.ok) return null;
        const u = await r.json().catch(() => null);
        return u && u.id && isUuid(u.id) ? { id: String(u.id), email: String(u.email || '') } : null;
    } catch (_) { return null; }
}

// ───────── 요청자 ─────────
const isAdminLogin = (p) => !!p && (String(p.instruments || '').trim().toLowerCase() === 'wearegatheo' || String(p.email || '').toLowerCase().startsWith('wearegatheo@'));
export function makeActor({ kid = null, sb = null, profile = null } = {}) {
    const p = profile || null;
    const approved = !!p && p.status === 'approved';
    const band = !!p && p.member_type === 'band';
    const member = approved && !band;
    const role = p ? String(p.role || '') : '';
    const sup = kid === ADMIN_KAKAO_ID || (member && role === '운영 총괄');
    const lead = sup || (member && role === '총괄');
    const mgr = lead || (member && role === '세션장');
    // 카카오와 연결된 이메일 계정(게더링 멤버)은 이메일로 로그인해도 「카카오 ID」가 그 사람의 기록 키(예약·게시글 kakao_id) —
    // 어느 방법으로 로그인하든 같은 사람으로 보이게(2026-11-23). 합주팀 계정은 해당 없음.
    const linkedKid = !kid && sb && p && !band && p.kakao_id ? String(p.kakao_id) : null;
    return {
        kid, sbUid: sb ? sb.id : null, sbEmail: sb ? sb.email : '', uid: kid || linkedKid || (sb ? sb.id : null), p,
        approved, band, member, role, sup, lead, mgr,
        bandOk: approved && band, bandAdmin: approved && band && isAdminLogin(p),
        ownFilter: kid ? `kakao_id=eq.${enc(kid)}` : (sb ? `id=eq.${sb.id}` : null),
    };
}
// ── 활동 구분 · 반기 조사(2026-12-30, 마이그레이션 20261230_activity_survey.sql) ──
//   멤버가 적는 「희망」(answer)과 운영진이 정하는 「확정 배치」(category·session·sub)를 따로 둔다 — 조사 답과 최종 표가 다른 사람이 있다.
//   act_state(멤버: 조사·내 줄·(확정됐으면) 배치표 / 세션장 이상: 전원의 답까지) · act_answer(멤버, 조사가 열려 있을 때) · act_sub(본인: 자유↔휴식)
//   act_place(세션장 이상: 배치) · act_term_save(운영 총괄: 조사 열기·고치기·마감) · act_confirm(운영 총괄: 확정 = 멤버 전체 공개)
export const ACT_SESSIONS = ['보컬', '기타', '베이스', '키보드', '드럼'];
const ACT_CATS = ['regular', 'free', 'beginner'];
const ACT_NO_TABLE_MSG = '활동 조사 표가 없습니다 — Supabase SQL Editor 에서 20261230_activity_survey.sql 을 실행해주세요.';
const ACT_SESSION_SYNC_MAX = 30;
// 메인 세션(쉼표로 나눈 instruments 의 첫 번째)을 ses 로 — 이미 메인이면 null(바꿀 것 없음), 아니면 ses 를 맨 앞으로 옮긴 새 값
export function actMainSession(instruments, ses) {
    if (!ACT_SESSIONS.includes(ses)) return null;
    const parts = String(instruments || '').split(',').map(x => x.trim()).filter(Boolean);
    if (parts[0] === ses) return null;
    return [ses, ...parts.filter(x => x !== ses)].join(', ');
}
export function actCleanAnswer(a) {
    a = a && typeof a === 'object' ? a : {};
    const txt = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
    const out = { active: a.active === true };
    if (out.active) {
        out.beginner = a.beginner === true;
        if (out.beginner) out.graduate = a.graduate === true;
        out.change = a.change === true;
        if (out.change) { out.want_session = ACT_SESSIONS.includes(a.want_session) ? a.want_session : ''; out.to_beginner = a.to_beginner === true; }
        if (!out.beginner || out.graduate) out.kind = a.kind === 'free' ? 'free' : 'regular';
    } else {
        out.reason = txt(a.reason, 200);
        out.back = ['yes', 'maybe', 'no'].includes(a.back) ? a.back : 'maybe';
    }
    out.note = txt(a.note, 300);
    return out;
}
async function activityAction(env, action, body, actors) {
    const me = actors.find(x => x.member || x.sup);
    if (!me) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: '승인된 멤버만 이용할 수 있습니다.' }];
    const mgr = actors.find(x => x.mgr), sup = actors.find(x => x.sup);
    const pid = (actors.find(x => x.member && x.p) || me).p ? String((actors.find(x => x.member && x.p) || me).p.id) : null;
    const tid = body.term_id == null || body.term_id === '' ? null : String(body.term_id);
    if (tid && !/^\d{4}-[12]$/.test(tid)) return [400, { ok: false, error: 'bad_request' }];
    const noTable = async (r) => { const t = await r.text().catch(() => ''); return r.status === 404 || /activity_|PGRST205|42P01/.test(t); };
    const loadTerm = async () => {
        const r = await sbFetch(env, `activity_terms?select=*&${tid ? `id=eq.${tid}&` : ''}order=created_at.desc&limit=1`);
        if (!r.ok) return { missing: true };
        return { term: ((await r.json().catch(() => [])) || [])[0] || null };
    };
    const fail = (msg) => [500, { ok: false, error: 'save_failed', message: msg || '저장하지 못했습니다. 잠시 후 다시 시도해주세요.' }];

    if (action === 'act_term_save') {
        if (!sup) return [403, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        const id = String(body.id || '');
        const title = String(body.title || '').trim().slice(0, 40);
        if (!/^\d{4}-[12]$/.test(id) || !title) return [400, { ok: false, error: 'bad_request', message: '반기와 제목을 확인해주세요.' }];
        const closes = body.closes_on ? String(body.closes_on) : null;
        if (closes && !/^\d{4}-\d{2}-\d{2}$/.test(closes)) return [400, { ok: false, error: 'bad_request', message: '마감일을 확인해주세요.' }];
        const n = (v, d) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x >= 0 && x <= 12 ? x : d; };
        const tm = body.teams && typeof body.teams === 'object' ? body.teams : {};
        const row = { id, title, closes_on: closes, teams: { regular: n(tm.regular, 4), beginner: n(tm.beginner, 2) } };
        if (['open', 'closed'].includes(body.status)) row.status = body.status;
        const w = await sbFetch(env, 'activity_terms?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify([row]) });
        if (!w.ok) { if (await noTable(w)) return [409, { ok: false, error: 'no_table', message: ACT_NO_TABLE_MSG }]; return fail(); }
        return [200, { ok: true, term: ((await w.json().catch(() => [])) || [])[0] || row }];
    }

    const { term, missing } = await loadTerm();
    if (missing) return action === 'act_state' ? [200, { ok: true, missing: true, term: null }] : [409, { ok: false, error: 'no_table', message: '아직 준비 중인 기능입니다. 운영진에게 문의해주세요.' }];
    if (action === 'act_state') {
        if (!term) return [200, { ok: true, term: null, sup: !!sup, mgr: !!mgr }];
        const pub = term.status === 'confirmed';
        let board = [], mine = null;
        if (mgr || pub) {
            const r = await sbFetch(env, `activity_members?select=${mgr ? '*' : 'profile_id,category,session,sub'}&term_id=eq.${term.id}${mgr ? '' : '&category=not.is.null'}&limit=2000`);
            board = r.ok ? ((await r.json().catch(() => [])) || []) : [];
        }
        if (pid) {
            if (mgr) mine = board.find(x => String(x.profile_id) === pid) || null;
            else { const r = await sbFetch(env, `activity_members?select=*&term_id=eq.${term.id}&profile_id=eq.${enc(pid)}&limit=1`); mine = r.ok ? (((await r.json().catch(() => [])) || [])[0] || null) : null; }
        }
        return [200, { ok: true, term, mine, board, mgr: !!mgr, sup: !!sup }];
    }
    if (!term) return [404, { ok: false, error: 'no_term', message: '진행 중인 조사가 없습니다.' }];

    if (action === 'act_answer') {
        if (!pid) return [403, { ok: false, error: 'forbidden', message: '멤버 프로필이 필요합니다.' }];
        if (term.status !== 'open' || (term.closes_on && kstToday() > String(term.closes_on))) return [409, { ok: false, error: 'closed', message: '조사가 마감됐습니다. 변경은 세션장에게 말씀해주세요.' }];
        const row = { term_id: term.id, profile_id: pid, answer: actCleanAnswer(body.answer), answered_at: new Date().toISOString() };
        const w = await sbFetch(env, 'activity_members?on_conflict=term_id,profile_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([row]) });
        if (!w.ok) return fail();
        return [200, { ok: true, answer: row.answer }];
    }
    if (action === 'act_sub') {
        if (!pid || !['free', 'rest'].includes(body.sub)) return [400, { ok: false, error: 'bad_request' }];
        const w = await sbFetch(env, `activity_members?term_id=eq.${term.id}&profile_id=eq.${enc(pid)}&category=eq.free`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ sub: body.sub }) });
        const rows = w.ok ? ((await w.json().catch(() => [])) || []) : [];
        if (!rows.length) return [409, { ok: false, error: 'not_free', message: '자유·휴식 구분인 멤버만 직접 바꿀 수 있어요. 세션장에게 말씀해주세요.' }];
        return [200, { ok: true, sub: body.sub }];
    }
    if (action === 'act_place') {
        if (!mgr) return [403, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        const items = Array.isArray(body.items) ? body.items : [];
        if (!items.length || items.length > 300) return [400, { ok: false, error: 'bad_request' }];
        const now = new Date().toISOString(), rows = [];
        for (const it of items) {
            const id = String((it && it.profile_id) || '');
            if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return [400, { ok: false, error: 'bad_request' }];
            const cat = it.category == null || it.category === '' ? null : String(it.category);
            if (cat && !ACT_CATS.includes(cat)) return [400, { ok: false, error: 'bad_request' }];
            const ses = ACT_SESSIONS.includes(it.session) ? it.session : null;
            if (cat && !ses) return [400, { ok: false, error: 'bad_request', message: '세션을 골라주세요.' }];
            rows.push({ term_id: term.id, profile_id: id, category: cat, session: cat ? ses : null, sub: cat === 'free' ? (it.sub === 'rest' ? 'rest' : 'free') : null, placed_at: cat ? now : null });
        }
        const w = await sbFetch(env, 'activity_members?on_conflict=term_id,profile_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
        if (!w.ok) return fail();
        return [200, { ok: true, placed: rows.length }];
    }
    if (action === 'act_confirm') {
        if (!sup) return [403, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        const on = body.confirmed !== false;
        const w = await sbFetch(env, `activity_terms?id=eq.${term.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: on ? 'confirmed' : 'closed', confirmed_at: on ? new Date().toISOString() : null }) });
        if (!w.ok) return fail();
        // 정기·비기너만(자유·휴식은 팀 세션이 정해진 것이 아니라 건드리지 않는다 — 2026-12-30 요청).
        // 확정하면 배치표의 세션이 그 멤버의 메인 세션(프로필 instruments 의 첫 번째)이 된다 — 원래 메인은 뒤로 밀려 부세션으로 남는다.
        // 한 번에 ACT_SESSION_SYNC_MAX 명까지(Workers 요청당 외부 호출 한도) — 넘으면 left 로 알려 주고 다시 확정하면 이어서 바뀐다.
        const changed = []; let left = 0;
        if (on) {
            const pr = await sbFetch(env, `activity_members?select=profile_id,session&term_id=eq.${term.id}&category=in.(regular,beginner)&session=not.is.null&limit=2000`);
            const placed = pr.ok ? ((await pr.json().catch(() => [])) || []) : [];
            const want = new Map(placed.filter(x => isUuid(x.profile_id) && ACT_SESSIONS.includes(x.session)).map(x => [String(x.profile_id), x.session]));
            const ids = [...want.keys()], profs = [];
            for (let i = 0; i < ids.length; i += 80) {
                const r = await sbFetch(env, `profiles?select=id,instruments&id=in.(${ids.slice(i, i + 80).join(',')})`);
                if (r.ok) profs.push(...(((await r.json().catch(() => [])) || [])));
            }
            for (const p of profs) {
                const next = actMainSession(p.instruments, want.get(String(p.id)));
                if (!next) continue;
                if (changed.length >= ACT_SESSION_SYNC_MAX) { left++; continue; }
                const u = await sbFetch(env, `profiles?id=eq.${p.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ instruments: next }) });
                if (u.ok) changed.push(String(p.id)); else left++;
            }
        }
        return [200, { ok: true, status: on ? 'confirmed' : 'closed', sessions_changed: changed.length, sessions_left: left }];
    }
    return [400, { ok: false, error: 'unknown_action' }];
}
// ── 게더링 운영 도구 3종(2026-12-30, 마이그레이션 20261230_member_ops.sql) — 행사 신청(mev_) · 팀 배정 도우미(tdr_) · 당일 시간표(rs_) ──
//   읽기는 승인된 게더링 멤버, 만들기·고치기·배정은 세션장 이상(mgr). 표는 전부 정책 없음(이 함수만 접근).
const OPS_NOT_READY = '아직 준비 중인 기능입니다. 운영진에게 문의해주세요.';
const opsTxt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);
const opsDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
export function mevCleanFields(arr) {
    const out = [], seen = new Set();
    for (const f of (Array.isArray(arr) ? arr : []).slice(0, 12)) {
        const label = opsTxt(f && f.label, 40); if (!label || seen.has(label)) continue; seen.add(label);
        const type = ['text', 'select', 'check'].includes(f.type) ? f.type : 'text';
        const row = { label, type, required: f.required === true };
        if (type === 'select') { row.options = [...new Set((Array.isArray(f.options) ? f.options : []).map(o => opsTxt(o, 30)).filter(Boolean))].slice(0, 12); if (!row.options.length) continue; }
        out.push(row);
    }
    return out;
}
// 신청 답 정리 — 문제가 있으면 { error }
export function mevCleanAnswers(fields, data) {
    const out = {}; data = data && typeof data === 'object' ? data : {};
    for (const f of fields || []) {
        let v = data[f.label];
        if (f.type === 'check') v = v === true;
        else if (f.type === 'select') v = (f.options || []).includes(v) ? v : '';
        else v = opsTxt(v, 200);
        if (f.required && (v === '' || v === false)) return { error: `「${f.label}」 항목을 채워주세요.` };
        out[f.label] = v;
    }
    return { data: out };
}
// 프로필 음악 취향(문자열 JSON·객체, 값은 글자·배열) → 보컬 카드에 미리 채울 글자
export function tasteCard(raw) {
    let mt = raw; if (typeof mt === 'string') { try { mt = JSON.parse(mt); } catch { mt = { artists: mt }; } }
    if (!mt || typeof mt !== 'object') return { genre: '', artists: '' };
    const flat = (v) => (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map(x => String((x && (x.name || x.title)) || x || '').trim()).filter(Boolean).join(', ');
    return { genre: opsTxt(flat(mt.genres || mt.genre), 30), artists: opsTxt(flat(mt.artists), 80) };
}
const RS_KINDS = ['gather', 'rehearsal', 'show', 'booth', 'etc'];
// 시간표 줄 정리 + 「바뀐 줄」 표시: 공개된 시간표를 고치면 달라진 줄에 ch(바뀐 시각)를 남긴다
export function rsCleanRows(arr, oldRows, mark) {
    const old = new Map((Array.isArray(oldRows) ? oldRows : []).map(r => [String(r.id), r]));
    const hm = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : '');
    const now = new Date().toISOString(); let changed = 0; const out = [];
    for (const r of (Array.isArray(arr) ? arr : []).slice(0, 60)) {
        const t = hm(r && r.t); if (!t) continue;
        const row = { id: /^[A-Za-z0-9_-]{1,24}$/.test(String(r.id || '')) ? String(r.id) : crypto.randomUUID().slice(0, 8), t, e: hm(r.e),
            kind: RS_KINDS.includes(r.kind) ? r.kind : 'etc', label: opsTxt(r.label, 40), team_id: /^[A-Za-z0-9_-]{1,64}$/.test(String(r.team_id || '')) ? String(r.team_id) : '', note: opsTxt(r.note, 80) };
        const o = old.get(row.id);
        const same = o && o.t === row.t && (o.e || '') === row.e && o.kind === row.kind && (o.label || '') === row.label && (o.team_id || '') === row.team_id && (o.note || '') === row.note;
        if (same) { if (o.ch) row.ch = o.ch; } else if (mark) { row.ch = now; changed++; }
        out.push(row);
    }
    out.sort((a, b) => a.t.localeCompare(b.t));
    return { rows: out, changed };
}
async function opsAction(env, action, body, actors, meta) {
    const me = actors.find(x => x.member || x.sup);
    if (!me) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: '승인된 멤버만 이용할 수 있습니다.' }];
    const mgr = actors.find(x => x.mgr);
    const mp = (actors.find(x => x.member && x.p) || me).p;
    const pid = mp ? String(mp.id) : null;
    const J = async (r) => (r.ok ? ((await r.json().catch(() => [])) || []) : []);
    const noRole = [403, { ok: false, error: 'forbidden', message: NEED_ROLE }];
    const fail = (msg) => [500, { ok: false, error: 'save_failed', message: msg || '저장하지 못했습니다. 잠시 후 다시 시도해주세요.' }];
    const post = (path, rows, prefer) => sbFetch(env, path, { method: 'POST', headers: { Prefer: prefer || 'return=representation' }, body: JSON.stringify(rows) });
    const patch = (path, row) => sbFetch(env, path, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
    const del = (path) => sbFetch(env, path, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    const missing = [200, { ok: true, missing: true }];
    const pidOk = (v) => /^[A-Za-z0-9_-]{1,64}$/.test(String(v || ''));

    // ═══ ① 행사 신청 ═══
    if (action === 'mev_list') {
        const er = await sbFetch(env, 'member_events?select=*&order=created_at.desc&limit=30');
        if (!er.ok) return missing;
        const events = await J(er);
        if (!events.length) return [200, { ok: true, events: [], counts: {}, mine: {}, mgr: !!mgr }];
        const inIds = `event_id=in.(${events.map(e => e.id).join(',')})`;
        const all = await J(await sbFetch(env, `member_event_apps?select=${mgr ? '*' : 'event_id,profile_id'}&${inIds}&limit=5000`));
        const counts = {}; all.forEach(a => { counts[a.event_id] = (counts[a.event_id] || 0) + 1; });
        const mineRows = !pid ? [] : (mgr ? all.filter(a => String(a.profile_id) === pid) : await J(await sbFetch(env, `member_event_apps?select=*&profile_id=eq.${enc(pid)}&${inIds}`)));
        const mine = {}; mineRows.forEach(a => { mine[a.event_id] = a; });
        return [200, { ok: true, events, counts, mine, apps: mgr ? all : undefined, mgr: !!mgr }];
    }
    if (action === 'mev_save') {
        if (!mgr) return noRole;
        const title = opsTxt(body.title, 60); if (!title) return [400, { ok: false, error: 'bad_request', message: '행사 이름을 적어주세요.' }];
        const num = (v, max) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x > 0 && x <= max ? x : null; };
        const row = { title, event_date: opsDate(body.event_date), time_text: opsTxt(body.time_text, 30), place: opsTxt(body.place, 60), fee: num(body.fee, 10000000) || 0,
            deadline: opsDate(body.deadline), capacity: num(body.capacity, 500), descr: String(body.descr == null ? '' : body.descr).trim().slice(0, 1000),
            form_fields: mevCleanFields(body.form_fields), status: body.status === 'closed' ? 'closed' : 'open' };
        const w = body.id ? (isUuid(body.id) ? await patch(`member_events?id=eq.${body.id}`, row) : null) : await post('member_events', [row]);
        if (!w) return [400, { ok: false, error: 'bad_request' }];
        if (!w.ok) { const t = await w.text().catch(() => ''); return w.status === 404 || /member_events|PGRST205/.test(t) ? [409, { ok: false, error: 'no_table', message: '행사 표가 없습니다 — Supabase SQL Editor 에서 20261230_member_ops.sql 을 실행해주세요.' }] : fail(); }
        return [200, { ok: true, event: (await J(w))[0] || null }];
    }
    if (action === 'mev_delete') {
        if (!mgr) return noRole; if (!isUuid(body.id)) return [400, { ok: false, error: 'bad_request' }];
        const w = await del(`member_events?id=eq.${body.id}`); return w.ok ? [200, { ok: true }] : fail('삭제하지 못했습니다.');
    }
    if (action === 'mev_apply' || action === 'mev_cancel' || action === 'mev_paid') {
        if (!isUuid(body.id)) return [400, { ok: false, error: 'bad_request' }];
        const ev = (await J(await sbFetch(env, `member_events?select=*&id=eq.${body.id}&limit=1`)))[0];
        if (!ev) return [404, { ok: false, error: 'not_found', message: '행사를 찾지 못했습니다.' }];
        if (action === 'mev_paid') {
            if (!mgr) return noRole; if (!pidOk(body.profile_id)) return [400, { ok: false, error: 'bad_request' }];
            const w = await patch(`member_event_apps?event_id=eq.${ev.id}&profile_id=eq.${enc(body.profile_id)}`, { paid_at: body.paid === false ? null : new Date().toISOString() });
            return w.ok ? [200, { ok: true }] : fail();
        }
        if (!pid) return [403, { ok: false, error: 'forbidden', message: '멤버 프로필이 필요합니다.' }];
        const closed = ev.status !== 'open' || (ev.deadline && kstToday() > String(ev.deadline));
        if (closed) return [409, { ok: false, error: 'closed', message: '신청이 마감됐습니다. 변경은 운영진에게 말씀해주세요.' }];
        if (action === 'mev_cancel') { const w = await del(`member_event_apps?event_id=eq.${ev.id}&profile_id=eq.${enc(pid)}`); return w.ok ? [200, { ok: true }] : fail('취소하지 못했습니다.'); }
        const ans = mevCleanAnswers(ev.form_fields, body.form_data);
        if (ans.error) return [400, { ok: false, error: 'bad_request', message: ans.error }];
        if (ev.capacity) {
            const cur = await J(await sbFetch(env, `member_event_apps?select=profile_id&event_id=eq.${ev.id}&limit=1000`));
            if (!cur.some(a => String(a.profile_id) === pid) && cur.length >= ev.capacity) return [409, { ok: false, error: 'full', message: '정원이 찼습니다.' }];
        }
        const w = await post('member_event_apps?on_conflict=event_id,profile_id', [{ event_id: ev.id, profile_id: pid, form_data: ans.data }], 'resolution=merge-duplicates,return=minimal');
        return w.ok ? [200, { ok: true }] : fail();
    }

    // ═══ ② 팀 배정 도우미 ═══
    if (action.startsWith('tdr_')) {
        if (action === 'tdr_save') {
            if (!mgr) return noRole;
            const title = opsTxt(body.title, 40); if (!title) return [400, { ok: false, error: 'bad_request', message: '이름을 적어주세요.' }];
            const roster = (Array.isArray(body.roster) ? body.roster : []).filter(m => m && pidOk(m.profile_id) && ACT_SESSIONS.includes(m.session)).slice(0, 200);
            const seen = new Set(); const uniq = roster.filter(m => !seen.has(String(m.profile_id)) && seen.add(String(m.profile_id)));
            const leads = uniq.filter(m => m.session === '보컬');
            if (!leads.length || uniq.length === leads.length) return [400, { ok: false, error: 'bad_request', message: '보컬과 세션 멤버가 각각 한 명 이상 있어야 합니다.' }];
            const w = await post('team_drafts', [{ title, deadline: opsDate(body.deadline), hide_vocal: body.hide_vocal !== false, status: 'leads' }]);
            if (!w.ok) { const t = await w.text().catch(() => ''); return w.status === 404 || /team_drafts|PGRST205/.test(t) ? [409, { ok: false, error: 'no_table', message: '팀 배정 표가 없습니다 — Supabase SQL Editor 에서 20261230_member_ops.sql 을 실행해주세요.' }] : fail(); }
            const draft = (await J(w))[0]; if (!draft) return fail();
            // 보컬 번호는 무작위(이름을 가릴 때 가입 순서로 짐작하지 못하게)
            const order = leads.map((m, i) => i); for (let i = order.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
            // 보컬 카드는 프로필에 적어 둔 음악 취향으로 미리 채운다(보컬이 고칠 수 있음)
            const lids = leads.map(m => String(m.profile_id)).filter(isUuid);
            const tp = lids.length ? await J(await sbFetch(env, `profiles?select=id,music_taste&id=in.(${lids.join(',')})`)) : [];
            const taste = new Map(tp.map(p => [String(p.id), tasteCard(p.music_taste)]));
            const rows = uniq.map(m => { const li = leads.indexOf(m); const t = (li >= 0 && taste.get(String(m.profile_id))) || { genre: '', artists: '' }; return { draft_id: draft.id, profile_id: String(m.profile_id), session: m.session, is_lead: li >= 0, no: li >= 0 ? order[li] + 1 : null, genre: t.genre, artists: t.artists, picks: [], team_no: null }; });
            const mw = await post('team_draft_members', rows, 'return=minimal');
            if (!mw.ok) { await del(`team_drafts?id=eq.${draft.id}`); return fail(); }
            return [200, { ok: true, draft }];
        }
        const dq = isUuid(body.draft_id) ? `id=eq.${body.draft_id}&` : '';
        const dr = await sbFetch(env, `team_drafts?select=*&${dq}order=created_at.desc&limit=1`);
        if (!dr.ok) return action === 'tdr_state' ? missing : [409, { ok: false, error: 'no_table', message: OPS_NOT_READY }];
        const draft = (await J(dr))[0] || null;
        if (action === 'tdr_state' && !draft) return [200, { ok: true, draft: null, mgr: !!mgr }];
        if (!draft) return [404, { ok: false, error: 'not_found', message: '진행 중인 팀 배정이 없습니다.' }];
        const members = await J(await sbFetch(env, `team_draft_members?select=*&draft_id=eq.${draft.id}&limit=500`));
        const mineRow = pid ? members.find(m => String(m.profile_id) === pid) || null : null;
        if (action === 'tdr_state') {
            const showWho = !!mgr || !draft.hide_vocal || draft.status === 'done';
            const leads = members.filter(m => m.is_lead).sort((a, b) => a.no - b.no).map(m => ({ no: m.no, genre: m.genre || '', artists: m.artists || '', profile_id: showWho || String(m.profile_id) === pid ? m.profile_id : undefined }));
            const teams = draft.status === 'done' ? members.filter(m => m.is_lead || m.team_no).map(m => ({ profile_id: m.profile_id, session: m.session, team_no: m.is_lead ? m.no : m.team_no, is_lead: m.is_lead })) : undefined;
            const mine = mineRow ? { session: mineRow.session, is_lead: mineRow.is_lead, no: mineRow.no, genre: mineRow.genre, artists: mineRow.artists, picks: mineRow.picks || [], team_no: draft.status === 'done' || mgr ? mineRow.team_no : undefined } : null;
            const outDraft = showWho ? draft : { ...draft, leaders: undefined }; // 가리는 동안은 팀장(보컬일 수 있음)도 안 준다
            return [200, { ok: true, draft: outDraft, leads, mine, teams, members: mgr ? members : undefined, mgr: !!mgr }];
        }
        if (action === 'tdr_lead') {
            if (!mineRow || !mineRow.is_lead) return [403, { ok: false, error: 'forbidden', message: '이번 배정의 보컬만 작성할 수 있어요.' }];
            if (draft.status !== 'leads') return [409, { ok: false, error: 'closed', message: '보컬 카드 작성이 끝났습니다. 변경은 운영진에게 말씀해주세요.' }];
            const genre = opsTxt(body.genre, 30), artists = opsTxt(body.artists, 80);
            if (!genre || !artists) return [400, { ok: false, error: 'bad_request', message: '장르와 아티스트를 적어주세요.' }];
            const w = await patch(`team_draft_members?draft_id=eq.${draft.id}&profile_id=eq.${enc(pid)}`, { genre, artists });
            return w.ok ? [200, { ok: true }] : fail();
        }
        if (action === 'tdr_pick') {
            if (!mineRow || mineRow.is_lead) return [403, { ok: false, error: 'forbidden', message: '이번 배정의 세션 멤버만 고를 수 있어요.' }];
            if (draft.status !== 'picks' || (draft.deadline && kstToday() > String(draft.deadline))) return [409, { ok: false, error: 'closed', message: '지망 선택 기간이 아닙니다.' }];
            const nos = new Set(members.filter(m => m.is_lead).map(m => m.no));
            const picks = [...new Set((Array.isArray(body.picks) ? body.picks : []).map(n => Math.floor(Number(n))).filter(n => nos.has(n)))].slice(0, 3);
            if (!picks.length) return [400, { ok: false, error: 'bad_request', message: '1지망은 꼭 골라주세요.' }];
            const w = await patch(`team_draft_members?draft_id=eq.${draft.id}&profile_id=eq.${enc(pid)}`, { picks });
            return w.ok ? [200, { ok: true, picks }] : fail();
        }
        if (!mgr) return noRole;
        if (action === 'tdr_status') {
            if (!['leads', 'picks', 'assign'].includes(body.status)) return [400, { ok: false, error: 'bad_request' }];
            const row = { status: body.status }; if ('deadline' in body) row.deadline = opsDate(body.deadline);
            const w = await patch(`team_drafts?id=eq.${draft.id}`, row); return w.ok ? [200, { ok: true, status: body.status }] : fail();
        }
        // 팀장 지정(운영진): 그 팀의 보컬·팀원 중 한 명, 비우면 자동(세션장)
        if (action === 'tdr_leader') {
            if (draft.status === 'done') return [409, { ok: false, error: 'done', message: '확정된 뒤에는 팀 목록의 [팀 수정]에서 바꿔주세요.' }];
            const tn = Math.floor(Number(body.team_no)); const lid = String(body.profile_id || '');
            if (!members.some(m => m.is_lead && m.no === tn)) return [400, { ok: false, error: 'bad_request' }];
            if (lid && !members.some(m => String(m.profile_id) === lid && (m.is_lead ? m.no === tn : m.team_no === tn))) return [400, { ok: false, error: 'not_in_team', message: '그 팀에 배정된 멤버만 팀장으로 정할 수 있어요.' }];
            const leaders = { ...(draft.leaders && typeof draft.leaders === 'object' ? draft.leaders : {}) };
            if (lid) leaders[tn] = lid; else delete leaders[tn];
            const w = await patch(`team_drafts?id=eq.${draft.id}`, { leaders });
            if (!w.ok) { const t = await w.text().catch(() => ''); return /leaders/.test(t) ? [409, { ok: false, error: 'not_ready', message: '팀장 지정 칸이 아직 없습니다 — 20261230_member_ops.sql 을 다시 실행해주세요.' }] : fail(); }
            return [200, { ok: true, leaders }];
        }
        if (action === 'tdr_assign') {
            const nos = new Set(members.filter(m => m.is_lead).map(m => m.no));
            const by = new Map(members.filter(m => !m.is_lead).map(m => [String(m.profile_id), m]));
            const items = (Array.isArray(body.items) ? body.items : []).slice(0, 300); let n = 0;
            // team_no 별로 묶어 한 번씩만 PATCH(요청당 외부 호출 한도)
            const groups = new Map();
            for (const it of items) {
                const id = String((it && it.profile_id) || ''); if (!by.has(id)) return [400, { ok: false, error: 'bad_request' }];
                const tn = it.team_no == null || it.team_no === '' ? null : Math.floor(Number(it.team_no)); if (tn !== null && !nos.has(tn)) return [400, { ok: false, error: 'bad_request' }];
                const k = String(tn); if (!groups.has(k)) groups.set(k, { tn, ids: [] }); groups.get(k).ids.push(id); n++;
            }
            for (const g of groups.values()) {
                const w = await patch(`team_draft_members?draft_id=eq.${draft.id}&profile_id=in.(${g.ids.map(x => `"${x}"`).join(',')})`, { team_no: g.tn });
                if (!w.ok) return fail();
            }
            return [200, { ok: true, assigned: n }];
        }
        if (action === 'tdr_finish') {
            if (draft.status === 'done') return [200, { ok: true, already: true }];
            let made = 0;
            if (body.create_teams !== false) {
                const leads = members.filter(m => m.is_lead).sort((a, b) => a.no - b.no);
                const ids = members.filter(m => m.is_lead || m.team_no).map(m => m.profile_id).filter(isUuid);
                const profs = ids.length ? await J(await sbFetch(env, `profiles?select=id,name,role&id=in.(${ids.join(',')})`)) : [];
                const chief = new Set(profs.filter(p => p.role === '세션장').map(p => String(p.id))); // 정기팀 팀장 = 그 팀의 세션장(없으면 팀장 없이 등록 — 팀 목록에서 지정)
                const nameOf = new Map(profs.map(p => [String(p.id), String(p.name || '').replace(/\(.*?\)/g, '').trim()]));
                const order = { '보컬': 0, '기타': 1, '베이스': 2, '키보드': 3, '드럼': 4 };
                const rows = leads.map(l => {
                    const ms = [{ session: '보컬', memberId: l.profile_id }, ...members.filter(m => !m.is_lead && m.team_no === l.no).sort((a, b) => order[a.session] - order[b.session]).map(m => ({ session: m.session, memberId: m.profile_id }))];
                    const pickId = draft.leaders && draft.leaders[l.no] ? String(draft.leaders[l.no]) : ''; // 운영진이 정한 팀장 먼저, 없으면 세션장
                    const ld = ms.find(x => pickId && String(x.memberId) === pickId) || ms.find(x => chief.has(String(x.memberId))); if (ld) ld.leader = true;
                    return { name: `팀 ${nameOf.get(String(l.profile_id)) || l.no + '호'}`, start_date: kstToday(), end_date: opsDate(body.end_date), members: ms };
                });
                const tw = await post('teams', rows, 'return=minimal');
                if (!tw.ok) { console.error('tdr_finish 팀 등록 실패:', tw.status, (await tw.text().catch(() => '')).slice(0, 200)); return fail('팀 목록에 등록하지 못했습니다. 잠시 후 다시 시도해주세요.'); }
                made = rows.length;
            }
            const w = await patch(`team_drafts?id=eq.${draft.id}`, { status: 'done' });
            return w.ok ? [200, { ok: true, teams_created: made }] : fail();
        }
        if (action === 'tdr_delete') { const w = await del(`team_drafts?id=eq.${draft.id}`); return w.ok ? [200, { ok: true }] : fail('삭제하지 못했습니다.'); }
        return [400, { ok: false, error: 'unknown_action' }];
    }

    // ═══ ③ 당일 시간표 ═══
    if (action === 'rs_list') {
        const since = new Date(Date.now() + 9 * 3600e3 - 86400e3).toISOString().slice(0, 10);
        const r = await sbFetch(env, `run_sheets?select=*&${mgr ? '' : `status=eq.published&event_date=gte.${since}&`}order=event_date.desc&limit=20`);
        if (!r.ok) return missing;
        const sheets = await J(r);
        if (!sheets.length) return [200, { ok: true, sheets: [], lates: [], mgr: !!mgr }];
        const lq = `sheet_id=in.(${sheets.map(x => x.id).join(',')})`;
        const lates = mgr ? await J(await sbFetch(env, `run_sheet_lates?select=*&${lq}&limit=500`)) : (pid ? await J(await sbFetch(env, `run_sheet_lates?select=*&${lq}&profile_id=eq.${enc(pid)}`)) : []);
        return [200, { ok: true, sheets, lates, mgr: !!mgr }];
    }
    if (action === 'rs_save') {
        if (!mgr) return noRole;
        const title = opsTxt(body.title, 60), date = opsDate(body.event_date);
        if (!title || !date) return [400, { ok: false, error: 'bad_request', message: '이름과 날짜를 적어주세요.' }];
        const status = body.status === 'published' ? 'published' : 'draft';
        let old = null;
        if (body.id) { if (!isUuid(body.id)) return [400, { ok: false, error: 'bad_request' }]; old = (await J(await sbFetch(env, `run_sheets?select=*&id=eq.${body.id}&limit=1`)))[0] || null; if (!old) return [404, { ok: false, error: 'not_found' }]; }
        const { rows, changed } = rsCleanRows(body.rows, old ? old.rows : [], !!old && old.status === 'published');
        const row = { title, event_date: date, place: opsTxt(body.place, 60), note: String(body.note == null ? '' : body.note).trim().slice(0, 500), rows, status, updated_at: new Date().toISOString() };
        const w = old ? await patch(`run_sheets?id=eq.${old.id}`, row) : await post('run_sheets', [row]);
        if (!w.ok) { const t = await w.text().catch(() => ''); return w.status === 404 || /run_sheets|PGRST205/.test(t) ? [409, { ok: false, error: 'no_table', message: '시간표 표가 없습니다 — Supabase SQL Editor 에서 20261230_member_ops.sql 을 실행해주세요.' }] : fail(); }
        return [200, { ok: true, sheet: (await J(w))[0] || null, changed, first_publish: status === 'published' && (!old || old.status !== 'published') }];
    }
    if (action === 'rs_delete') {
        if (!mgr) return noRole; if (!isUuid(body.id)) return [400, { ok: false, error: 'bad_request' }];
        const w = await del(`run_sheets?id=eq.${body.id}`); return w.ok ? [200, { ok: true }] : fail('삭제하지 못했습니다.');
    }
    if (action === 'rs_late' || action === 'rs_late_clear') {
        if (!pid || !isUuid(body.id)) return [400, { ok: false, error: 'bad_request' }];
        if (action === 'rs_late_clear') { const w = await del(`run_sheet_lates?sheet_id=eq.${body.id}&profile_id=eq.${enc(pid)}`); return w.ok ? [200, { ok: true }] : fail(); }
        const sh = (await J(await sbFetch(env, `run_sheets?select=id,title,status&id=eq.${body.id}&limit=1`)))[0];
        if (!sh || sh.status !== 'published') return [404, { ok: false, error: 'not_found', message: '시간표를 찾지 못했습니다.' }];
        const eta = opsTxt(body.eta, 20), note = opsTxt(body.note, 80);
        if (!eta) return [400, { ok: false, error: 'bad_request', message: '예상 도착 시간을 적어주세요.' }];
        const w = await post('run_sheet_lates?on_conflict=sheet_id,profile_id', [{ sheet_id: sh.id, profile_id: pid, eta, note, created_at: new Date().toISOString() }], 'resolution=merge-duplicates,return=minimal');
        if (!w.ok) return fail();
        const origin = String((meta && meta.origin) || '');
        if (origin) await fetch(`${origin}/notify-admins`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: '⏰ 지각 알림', body: `${String((mp && mp.name) || '멤버').slice(0, 20)} · ${eta} 도착 예정${note ? ' · ' + note : ''} (${String(sh.title).slice(0, 30)})`, roles: ['운영 총괄'] }) }).catch(() => {});
        return [200, { ok: true }];
    }
    return [400, { ok: false, error: 'unknown_action' }];
}
// 이 프로필 id 로 이메일 로그인 계정(Supabase Auth)이 있는가 — 확인하지 못하면 「있다」로 본다(안전한 쪽)
async function hasAuthUser(env, id) {
    if (!isUuid(id)) return false;
    try {
        const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${id}`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY } });
        if (r.status === 404) return false;
        return true;
    } catch (_) { return true; }
}
// 이메일 로그인 때 계정 id(uuid)로 남긴 내 기록을 카카오 ID 로 옮긴다 → 어느 방법으로 로그인해도 「내 예약·내 글」이 같다. 옮긴 행 수.
const IDENTITY_TABLES = [['reservations', 'kakao_id'], ['comments', 'kakao_id'], ['polls', 'created_by']];
async function syncIdentity(env, profileId, kid) {
    if (!isUuid(profileId) || !kid || String(kid) === String(profileId)) return 0;
    let moved = 0;
    for (const [table, col] of IDENTITY_TABLES) {
        try {
            const r = await sbFetch(env, `${table}?${col}=eq.${profileId}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ [col]: String(kid) }) });
            if (r.ok) moved += ((await r.json().catch(() => [])) || []).length;
        } catch (_) {}
    }
    return moved;
}
async function profileBy(env, filter) {
    const r = await sbFetch(env, `profiles?select=*&${filter}&limit=1`);
    return r.ok ? (((await r.json().catch(() => [])) || [])[0] || null) : null;
}
// 한 브라우저에 카카오 멤버와 합주팀 계정이 같이 로그인돼 있을 수 있어 둘 다 받는다 — 규칙을 통과하는 첫 신원으로 실행.
// prefer:'sb' 면 합주팀 화면에서 온 요청(계정 신원 먼저). 보낸 신원이 전부 무효면 bad.
async function resolveActors(env, body) {
    const out = [];
    let sent = 0;
    const kakaoCred = body.session || body.kakao_token;
    if (kakaoCred) {
        sent++;
        const kid = body.session ? await verifySession(env, body.session) : await verifyKakao(body.kakao_token);
        if (kid) out.push(makeActor({ kid, profile: await profileBy(env, `kakao_id=eq.${enc(kid)}`) }));
    }
    if (body.sb_token) {
        sent++;
        const sb = await verifySb(env, body.sb_token);
        if (sb) out.push(makeActor({ sb, profile: await profileBy(env, `id=eq.${sb.id}`) }));
    }
    if (sent && !out.length) return { bad: true, actors: [] };
    if (body.prefer === 'sb') out.sort((x, y) => (y.sbUid ? 1 : 0) - (x.sbUid ? 1 : 0));
    if (!out.length) out.push(makeActor());
    return { bad: false, actors: out };
}

// ───────── supabase-js 호출 목록 → 실행 명세 ─────────
const FILTERS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'not'];
export function parseCalls(calls) {
    if (!Array.isArray(calls) || !calls.length || calls.length > 40) throw new Error('bad_calls');
    const [op, a1, a2] = calls[0];
    const spec = { op, values: null, opts: {}, filters: [], order: [], limit: null, range: null, select: null, single: null };
    if (op === 'select') { spec.select = a1 == null ? '*' : String(a1); spec.opts = a2 || {}; }
    else if (op === 'insert' || op === 'upsert' || op === 'update') { spec.values = a1; spec.opts = a2 || {}; }
    else if (op === 'delete') { /* no args */ }
    else throw new Error('bad_op');
    for (const c of calls.slice(1)) {
        const [m, ...a] = c;
        if (FILTERS.includes(m)) {
            if (!IDENT.test(String(a[0]))) throw new Error('bad_column');
            spec.filters.push([m, ...a]);
        } else if (m === 'order') {
            if (!IDENT.test(String(a[0]))) throw new Error('bad_column');
            spec.order.push([a[0], a[1] || {}]);
        } else if (m === 'limit') spec.limit = Math.max(0, Math.min(5000, parseInt(a[0], 10) || 0));
        else if (m === 'range') spec.range = [parseInt(a[0], 10) || 0, parseInt(a[1], 10) || 0];
        else if (m === 'select') spec.select = a[0] == null ? '*' : String(a[0]);
        else if (m === 'single' || m === 'maybeSingle') spec.single = m;
        else throw new Error('bad_method:' + m);
    }
    if (spec.select != null && !/^[A-Za-z0-9_,* ]{1,400}$/.test(spec.select)) throw new Error('bad_select');
    if (spec.values != null) {
        const rows = Array.isArray(spec.values) ? spec.values : [spec.values];
        if (!rows.length || rows.length > 500) throw new Error('bad_values');
        for (const r of rows) {
            if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('bad_values');
            for (const k of Object.keys(r)) if (!IDENT.test(k)) throw new Error('bad_column');
        }
    }
    if ((op === 'update' || op === 'delete') && !spec.filters.some(f => f[0] === 'eq' || f[0] === 'in' || f[0] === 'lt')) throw new Error('no_filter');
    return spec;
}
const fval = (v) => (v === null ? 'null' : String(v));
const inList = (arr) => '(' + (arr || []).map(v => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') + ')';
function filterQS(f) {
    const [m, col, a, b] = f;
    if (m === 'in') return `${col}=in.${enc(inList(a))}`;
    if (m === 'not') return `${col}=not.${a}.${enc(Array.isArray(b) ? inList(b) : fval(b))}`;
    return `${col}=${m}.${enc(fval(a))}`;
}
export function buildQuery(table, spec, extra = []) {
    const qs = spec.filters.map(filterQS).concat(extra);
    const returning = spec.op === 'select' || spec.select != null;
    if (returning) qs.push('select=' + enc((spec.select || '*').replace(/\s+/g, '')));
    for (const [col, o] of spec.order) qs.push(`order=${col}.${o && o.ascending === false ? 'desc' : 'asc'}${o && o.nullsFirst ? '.nullsfirst' : ''}`);
    if (spec.limit != null) qs.push('limit=' + spec.limit);
    if (spec.range) { qs.push('offset=' + spec.range[0]); qs.push('limit=' + Math.max(0, spec.range[1] - spec.range[0] + 1)); }
    const prefer = [];
    let method = 'GET';
    if (spec.op === 'insert') { method = 'POST'; prefer.push(returning ? 'return=representation' : 'return=minimal'); }
    else if (spec.op === 'upsert') {
        method = 'POST'; prefer.push('resolution=' + (spec.opts && spec.opts.ignoreDuplicates ? 'ignore-duplicates' : 'merge-duplicates'), returning ? 'return=representation' : 'return=minimal');
        if (spec.opts && spec.opts.onConflict && /^[a-z0-9_,]+$/.test(spec.opts.onConflict)) qs.push('on_conflict=' + spec.opts.onConflict);
    } else if (spec.op === 'update') { method = 'PATCH'; prefer.push(returning ? 'return=representation' : 'return=minimal'); }
    else if (spec.op === 'delete') { method = 'DELETE'; prefer.push(returning ? 'return=representation' : 'return=minimal'); }
    return { path: `${table}?${qs.join('&')}`, method, prefer: prefer.join(','), returning };
}
async function execSpec(env, table, spec, extra = []) {
    const q = buildQuery(table, spec, extra);
    const r = await sbFetch(env, q.path, {
        method: q.method,
        headers: q.prefer ? { Prefer: q.prefer } : {},
        body: spec.values != null ? JSON.stringify(spec.values) : undefined,
    });
    const text = await r.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch (_) {}
    if (!r.ok) return { data: null, error: { message: (j && j.message) || `HTTP ${r.status}`, code: (j && j.code) || String(r.status), details: (j && j.details) || null, hint: (j && j.hint) || null } };
    let data = q.returning ? (j || []) : null;
    if (q.returning && spec.single) {
        const rows = Array.isArray(data) ? data : [data];
        if (rows.length === 1) data = rows[0];
        else if (rows.length === 0 && spec.single === 'maybeSingle') data = null;
        else return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116', details: `Results contain ${rows.length} rows` } };
    }
    return { data, error: null };
}
const deny = (message, code = 'FORBIDDEN') => ({ data: null, error: { message, code } });
const NEED_LOGIN = '로그인이 필요합니다. 다시 로그인한 뒤 시도해주세요.';
const NEED_ROLE = '이 작업을 할 권한이 없습니다.';

const rowsOf = (v) => (Array.isArray(v) ? v : [v]);
const eqFilter = (spec, col) => { const f = spec.filters.find(x => x[0] === 'eq' && x[1] === col); return f ? f[2] : undefined; };

// 겹침 확인 — 같은 날짜의 게더링 예약 + 살아 있는 대관(확정 + 4시간 안 지난 대기). 슬롯은 시작 시각 기준(끝 = 마지막 슬롯 시작)
async function slotTaken(env, date, start, end) {
    const s = TIMES.indexOf(String(start).slice(0, 5)), e = TIMES.indexOf(String(end).slice(0, 5));
    if (s < 0 || e < 0 || e < s) return 'bad';
    const [r1, r2] = await Promise.all([
        sbFetch(env, `reservations?select=start_time,end_time,status&res_date=eq.${enc(date)}`),
        sbFetch(env, `performance_bookings?select=start_time,end_time,status,created_at&date=eq.${enc(date)}`),
    ]);
    const res = r1.ok ? await r1.json().catch(() => []) : [];
    const pb = r2.ok ? await r2.json().catch(() => []) : [];
    const live = [
        ...res.filter(x => x.status !== 'rejected' && x.status !== 'cancelled'),
        ...pb.filter(x => x.status === 'approved' || (x.status === 'pending' && Date.now() - new Date(x.created_at).getTime() < PERF_EXPIRE_MS)),
    ];
    return live.some(c => {
        const cs = TIMES.indexOf(String(c.start_time).slice(0, 5)), ce = TIMES.indexOf(String(c.end_time).slice(0, 5));
        return cs >= 0 && ce >= 0 && s <= ce && e >= cs;
    });
}
const SLOT_TAKEN_MSG = 'SLOT_TAKEN: 방금 다른 예약이 먼저 들어왔습니다. 다른 시간을 선택해주세요.';

function guardAdminMarks(a, rows) {
    for (const v of rows) {
        if ('instruments' in v && String(v.instruments || '').trim().toLowerCase() === 'wearegatheo' && !a.bandAdmin) return true;
        if ('email' in v && String(v.email || '').toLowerCase().startsWith('wearegatheo@') && !a.bandAdmin) return true;
    }
    return false;
}

// ───────── 표별 규칙 ─────────
// 반환: { error } 로 거절하거나 { extra:[추가 필터], post:(rows)=>rows } 로 통과. spec 은 필요하면 고쳐 쓴다(값 강제).
export const POLICY = {
    async profiles(env, a, spec) {
        const cols = spec.select ? spec.select.replace(/\s+/g, '').split(',') : [];
        if (spec.op === 'select') {
            if (!a.uid) return deny(NEED_LOGIN, 'UNAUTHORIZED');
            if (a.mgr || a.bandAdmin) return {};
            if (a.member) {
                const strip = (rows) => rows.map(r => (r && a.p && r.id !== a.p.id && 'push_subscription' in r && cols.join() !== 'push_subscription') ? { ...r, push_subscription: null } : r);
                return { extra: ['or=(member_type.is.null,member_type.neq.band)'], post: strip };
            }
            if (a.bandOk) {
                if (cols.length && !cols.includes('*') && subset(cols, BAND_PUBLIC_COLS)) return { extra: ['member_type=eq.band', 'status=eq.approved'] };
                if (cols.join() === 'push_subscription') return {};
                return { extra: [a.ownFilter] };
            }
            return { extra: [a.ownFilter] }; // 미가입·승인 대기: 본인 행만
        }
        const rows = spec.values != null ? rowsOf(spec.values) : [];
        if (guardAdminMarks(a, rows)) return deny(NEED_ROLE);
        if (spec.op === 'insert' || spec.op === 'upsert') {
            if (rows.length !== 1) return deny(NEED_ROLE);
            const v = rows[0];
            if (v.member_type === 'band') { // 합주팀 가입 신청 — 방금 만든 auth 계정 본인
                if (a.kid) return deny(NEED_ROLE);
                if (a.p && !(a.p.member_type === 'band' && a.p.status === 'pending')) return deny('이미 가입된 계정입니다.');
                const out = {}; for (const k of BAND_SIGNUP_COLS) if (k in v) out[k] = v[k];
                out.member_type = 'band'; out.status = 'pending'; out.role = '일반';
                if (a.sbUid) { out.id = a.sbUid; out.instruments = String(a.sbEmail || '').split('@')[0] || out.instruments; }
                else { // 가입 직후 세션이 없는 설정(이메일 확인 등) — 새 행 추가만(기존 행 덮어쓰기 불가)
                    if (!isUuid(out.id)) return deny('잘못된 요청입니다.', 'BAD_REQUEST');
                    spec.op = 'insert'; spec.opts = {};
                }
                spec.values = Array.isArray(spec.values) ? [out] : out;
                return {};
            }
            if (spec.op === 'upsert') return deny(NEED_ROLE);
            if (a.p) return deny('이미 가입 신청된 계정입니다.');
            { const dup = await findSignupDup(env, { phone: v.phone, email: v.email, exceptId: a.sbUid }); if (dup) return deny(dup.message, dup.code); }
            const out = {}; for (const k of SIGNUP_COLS) if (k in v) out[k] = v[k];
            out.status = 'pending'; out.role = '일반';
            // 카카오 ID 는 카카오 가입(요청 행에 kakao_id 가 있을 때)만 붙인다 — 이메일 가입에 브라우저에 남아 있던 카카오가 딸려 붙지 않게(2026-11-30)
            if (a.kid && v.kakao_id != null && v.kakao_id !== '') out.kakao_id = a.kid; else delete out.kakao_id; // 값은 항상 내 카카오 ID 로 강제
            if (a.sbUid) out.id = a.sbUid;
            if (!isUuid(out.id)) return deny('잘못된 요청입니다.', 'BAD_REQUEST');
            spec.values = Array.isArray(spec.values) ? [out] : out;
            return {};
        }
        if (spec.op === 'update') {
            if (!a.uid) return deny(NEED_LOGIN, 'UNAUTHORIZED');
            const keys = Object.keys(rows[0] || {});
            if ('kakao_id' in rows[0] || 'member_type' in rows[0] || 'id' in rows[0]) return deny(NEED_ROLE);
            if (a.bandAdmin) return 'role' in rows[0] ? deny(NEED_ROLE) : { extra: ['member_type=eq.band'] };
            const selfCols = a.p && a.p.member_type === 'band' ? BAND_SELF_COLS : SELF_COLS;
            const targetsSelf = a.p && (eqFilter(spec, 'id') === a.p.id || (a.kid && eqFilter(spec, 'kakao_id') === a.kid));
            if (targetsSelf && subset(keys, selfCols)) {
                if (a.p.member_type === 'band' && rows[0].band_name_kr === '게더링' && a.p.band_name_kr !== '게더링') return deny('사용할 수 없는 밴드명입니다.');
                return { extra: [a.ownFilter] };
            }
            const gatheoOnly = 'or=(member_type.is.null,member_type.neq.band)';
            if (keys.includes('role')) return a.sup && subset(keys, ['role']) ? { extra: [gatheoOnly] } : deny(NEED_ROLE);
            if (a.mgr && subset(keys, MGR_PROFILE_COLS)) return { extra: [gatheoOnly] };
            return deny(NEED_ROLE);
        }
        return deny(NEED_ROLE); // delete
    },

    async reservations(env, a, spec) {
        if (!a.member) return deny(a.uid ? NEED_ROLE : NEED_LOGIN, a.uid ? 'FORBIDDEN' : 'UNAUTHORIZED');
        if (spec.op === 'insert') {
            const rows = rowsOf(spec.values);
            if (rows.length !== 1) return deny(NEED_ROLE);
            const v = { ...rows[0], kakao_id: a.uid };
            const s = TIMES.indexOf(String(v.start_time)), e = TIMES.indexOf(String(v.end_time));
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.res_date)) || s < 0 || e < s) return deny('날짜·시간이 올바르지 않습니다.', 'BAD_REQUEST');
            if (!a.mgr) {
                v.status = (e - s) > 1 ? 'pending' : 'approved';
                const max = new Date(Date.now() + 9 * 3600 * 1000); max.setUTCMonth(max.getUTCMonth() + 2);
                if (String(v.res_date) > max.toISOString().slice(0, 10)) return deny('일반 멤버는 오늘로부터 2개월 이내만 선예약할 수 있어요.');
                if (String(v.res_date) < kstToday()) return deny('지난 날짜는 예약할 수 없습니다.');
                const r = await sbFetch(env, `reservations?select=id&kakao_id=eq.${enc(a.uid)}&created_at=gte.${enc(new Date(Date.now() - 5 * 60 * 1000).toISOString())}&limit=1`);
                if (r.ok && ((await r.json().catch(() => [])) || []).length) return deny('예약은 5분에 1회만 가능해요. 잠시 후 다시 시도해주세요.', 'RATE_LIMIT');
            } else if (!['approved', 'pending'].includes(v.status)) v.status = 'approved';
            if (await slotTaken(env, v.res_date, v.start_time, v.end_time) === true) return deny(SLOT_TAKEN_MSG, 'SLOT_TAKEN');
            spec.values = Array.isArray(spec.values) ? [v] : v;
            return {};
        }
        if (spec.op === 'update') {
            const keys = Object.keys(rowsOf(spec.values)[0] || {});
            if (a.mgr) return {};
            return subset(keys, ['participant_ids', 'participant_etc']) ? {} : deny(NEED_ROLE);
        }
        // 본인 취소는 오늘 이후 예약만(2026-12-23) — 지난 예약을 지우면 참여횟수 기록이 사라진다. 운영 총괄은 전부.
        if (spec.op === 'delete') return a.sup ? {} : { extra: [`kakao_id=eq.${enc(a.uid)}`, `res_date=gte.${enc(kstToday())}`] };
        return deny(NEED_ROLE);
    },

    async time_blocks(env, a, spec) {
        if (a.sup || a.bandAdmin) return {};
        const rows = spec.values != null ? rowsOf(spec.values) : [];
        if (spec.op === 'insert' && rows.length === 1) {
            const v = rows[0], reason = String(v.reason || '');
            if (a.bandOk && (reason.startsWith('[고정팀 대체]') || reason.startsWith('[고정팀 예약]')) && !v.is_recurring) return {}; // 대체 합주·예약권 사용(1회 차단)
            if (reason.startsWith('[커뮤니티] ') && v.start_date && v.start_date === v.end_date && subset(Object.keys(v), ['day_of_week', 'start_time', 'end_time', 'reason', 'start_date', 'end_date'])) {
                // 방금 만든(공개 상태) 모임의 시간만 — 제목·날짜가 맞는 모임이 있어야 한다
                const r = await sbFetch(env, `community_meetings?select=id&meeting_date=eq.${enc(v.start_date)}&title=eq.${enc(reason.slice('[커뮤니티] '.length))}&limit=1`);
                if (r.ok && ((await r.json().catch(() => [])) || []).length) return {};
            }
        }
        if (spec.op === 'update' && a.bandOk && rows.length === 1 && subset(Object.keys(rows[0]), ['skip_dates'])) return {};
        if (spec.op === 'delete' && spec.filters.length === 2 && spec.filters.every(f => f[0] === 'eq')) {
            // 모임 삭제(비밀번호 확인은 DB RPC) 뒤 남은 차단 정리 — 그 제목·날짜의 모임이 더 없을 때만
            const reason = String(eqFilter(spec, 'reason') || ''), date = String(eqFilter(spec, 'start_date') || '');
            if (reason.startsWith('[커뮤니티] ') && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
                const r = await sbFetch(env, `community_meetings?select=id&meeting_date=eq.${enc(date)}&title=eq.${enc(reason.slice('[커뮤니티] '.length))}&limit=1`);
                if (r.ok && !((await r.json().catch(() => [1])) || []).length) return { extra: [`end_date=eq.${enc(date)}`] };
            }
        }
        return deny(a.uid ? NEED_ROLE : NEED_LOGIN, a.uid ? 'FORBIDDEN' : 'UNAUTHORIZED');
    },

    async performance_bookings(env, a, spec) {
        if (spec.op === 'select') return a.sup ? {} : deny(NEED_ROLE);
        if (spec.op === 'insert') {
            const rows = rowsOf(spec.values);
            if (rows.length !== 1) return deny(NEED_ROLE);
            const v = {}; for (const k of PERF_INSERT_COLS) if (k in rows[0]) v[k] = rows[0][k];
            const s = TIMES.indexOf(String(v.start_time)), e = TIMES.indexOf(String(v.end_time));
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.date)) || s < 0 || e < s || String(v.date) < kstToday()) return deny('날짜·시간이 올바르지 않습니다.', 'BAD_REQUEST');
            // 2026-12-14 QA: 오늘 이미 시작 시각이 지난 시간·3시간 미만·인원 범위 밖·휴대폰이 아닌 번호(접수·안내 문자가 못 감, 9자리는 조회도 안 됨)를 화면만 막고 있었다
            if (String(v.date) === kstToday() && Number(String(v.start_time).slice(0, 2)) <= kstHourNow()) return deny('이미 지난 시간은 예약할 수 없습니다.', 'BAD_REQUEST');
            if (e - s + 1 < PERF_MIN_SLOTS) return deny(`최소 ${PERF_MIN_SLOTS}시간 이상 선택해주세요.`, 'BAD_REQUEST');
            if (v.headcount != null && !(Number(v.headcount) >= 1 && Number(v.headcount) <= 30)) return deny('인원을 확인해주세요.', 'BAD_REQUEST');
            if (!String(v.name || '').trim() || !/^01[016789]\d{7,8}$/.test(digits(v.phone))) return deny('이름과 휴대폰 번호를 확인해주세요.', 'BAD_REQUEST');
            if (await slotTaken(env, v.date, v.start_time, v.end_time) === true) return deny(SLOT_TAKEN_MSG, 'SLOT_TAKEN');
            spec.values = Array.isArray(spec.values) ? [v] : v;
            if (spec.select && !subset(spec.select.replace(/\s+/g, '').split(','), ['id', 'booking_code'])) spec.select = 'id,booking_code';
            return {};
        }
        if (spec.op === 'update') {
            const v = rowsOf(spec.values)[0] || {};
            if (Object.keys(v).length === 1 && v.status === 'expired') // 4시간 자동취소 반영 — 누가 불러도 기한 지난 대기 건만
                return { extra: ['status=eq.pending', `created_at=lt.${enc(new Date(Date.now() - PERF_EXPIRE_MS).toISOString())}`] };
        }
        return a.sup ? {} : deny(a.uid ? NEED_ROLE : NEED_LOGIN, a.uid ? 'FORBIDDEN' : 'UNAUTHORIZED');
    },

    async comments(env, a, spec) {
        if (!a.member) return deny(a.uid ? NEED_ROLE : NEED_LOGIN, a.uid ? 'FORBIDDEN' : 'UNAUTHORIZED');
        if (spec.op === 'insert') { spec.values = Array.isArray(spec.values) ? spec.values.map(v => ({ ...v, kakao_id: a.uid })) : { ...spec.values, kakao_id: a.uid }; return {}; }
        if (spec.op === 'update') {
            const keys = Object.keys(rowsOf(spec.values)[0] || {});
            if (subset(keys, ['likes'])) return {};
            if (subset(keys, ['pinned', 'pinned_at'])) return a.mgr ? {} : deny(NEED_ROLE);
            if (subset(keys, ['content'])) return a.mgr ? {} : { extra: [`kakao_id=eq.${enc(a.uid)}`] };
            return deny(NEED_ROLE);
        }
        if (spec.op === 'delete') return a.mgr ? {} : { extra: [`kakao_id=eq.${enc(a.uid)}`] };
        return deny(NEED_ROLE);
    },

    async schedule_guests(env, a, spec) {
        if (!a.member) return deny(a.uid ? NEED_ROLE : NEED_LOGIN, a.uid ? 'FORBIDDEN' : 'UNAUTHORIZED');
        if (spec.op === 'insert') { const f = (v) => ({ ...v, host_profile_id: a.p.id }); spec.values = Array.isArray(spec.values) ? spec.values.map(f) : f(spec.values); return {}; }
        return a.mgr ? {} : { extra: [`host_profile_id=eq.${a.p.id}`] };
    },
};
const memberOnly = async (env, a) => (a.member ? {} : deny(a.uid ? NEED_ROLE : NEED_LOGIN, a.uid ? 'FORBIDDEN' : 'UNAUTHORIZED'));
const roleOnly = (flag) => async (env, a) => (a[flag] ? {} : deny(a.uid ? NEED_ROLE : NEED_LOGIN, a.uid ? 'FORBIDDEN' : 'UNAUTHORIZED'));
POLICY.schedule_attendees = memberOnly;
POLICY.teams = memberOnly;
POLICY.poll_votes = memberOnly;
POLICY.polls = roleOnly('mgr');
POLICY.schedules = roleOnly('mgr');
POLICY.documents = roleOnly('mgr');
POLICY.notices = roleOnly('lead');

// 신원이 둘(카카오 세션 + 이메일/합주팀 세션)일 때 어느 쪽으로 실행할지.
// ⚠ 2026-11-30 「이메일 로그인하면 프로필 정보를 불러올 수 없습니다」: 같은 브라우저에 카카오 로그인 흔적(미가입·승인 대기·다른 계정)이 남아 있으면
//   서버가 그 카카오 신원으로 먼저 조회했고, 「본인 행만」 필터(kakao_id=eq.<카카오>)가 이메일 계정 행을 걸러 0건 → 로그인 불가였다.
//   ① 요청이 가리키는 프로필(id / kakao_id 필터 · 가입 insert 의 id / kakao_id)의 주인인 신원을 먼저 쓴다.
//   ② 조회(select)가 비어 있으면 다음 신원으로 다시 본다(둘 다 요청자가 증명한 본인 신원이다).
function orderActors(actors, table, spec) {
    if (actors.length < 2 || table !== 'profiles') return actors;
    const id = eqFilter(spec, 'id'), kk = eqFilter(spec, 'kakao_id');
    const v = (spec.op === 'insert' || spec.op === 'upsert') && spec.values != null ? (rowsOf(spec.values)[0] || {}) : {};
    const owns = (a) => (id != null && (a.sbUid === id || (a.p && a.p.id === id)))
        || (kk != null && !!a.kid && String(a.kid) === String(kk))
        || (v.id != null && a.sbUid === v.id)
        || (v.kakao_id != null && !!a.kid && String(a.kid) === String(v.kakao_id));
    return actors.map((a, i) => [a, i]).sort((x, y) => ((owns(y[0]) ? 1 : 0) - (owns(x[0]) ? 1 : 0)) || (x[1] - y[1])).map(x => x[0]);
}
const emptyRead = (out) => !!out && (out.error ? (out.error.code === 'PGRST116' && /\b0 rows\b/.test(String(out.error.details || ''))) : (out.data == null || (Array.isArray(out.data) && !out.data.length)));

async function dbAction(env, actors, body) {
    const table = String(body.table || '');
    const policy = POLICY[table];
    if (!policy) return deny('지원하지 않는 요청입니다.', 'BAD_TABLE');
    let first = null, emptyOut = null, ordered = null;
    for (let i = 0; i < actors.length; i++) {
        let spec;
        try { spec = parseCalls(body.calls); } catch (e) { return deny('잘못된 요청입니다. (' + e.message + ')', 'BAD_REQUEST'); }
        if (spec.op === 'select' && table !== 'profiles' && table !== 'performance_bookings') return deny('지원하지 않는 요청입니다.', 'BAD_TABLE');
        if (!ordered) ordered = orderActors(actors, table, spec);
        const actor = ordered[i];
        const verdict = await policy(env, actor, spec);
        if (verdict.error) { first = first || verdict; continue; }
        const out = await execSpec(env, table, spec, (verdict.extra || []).filter(Boolean));
        if (!out.error && verdict.post && out.data) out.data = Array.isArray(out.data) ? verdict.post(out.data) : verdict.post([out.data])[0];
        if (spec.op === 'select' && i < actors.length - 1 && emptyRead(out)) { emptyOut = emptyOut || out; continue; } // 이 신원으로는 안 보임 → 다른 신원으로
        return out;
    }
    return emptyOut || first;
}

// ── 가입 중복 확인(2026-11-30) — 같은 연락처·이메일의 게더링 계정이 이미 있으면 가입 신청을 받지 않는다 ──
//   종전엔 이메일 가입만 「같은 이메일」을 (Supabase 가) 막았고, 카카오 가입·연락처는 아무 확인이 없어 한 사람이 계정을 둘 만들 수 있었다.
//   돌려주는 것은 「있다/없다 + 어느 칸 + 거절 여부」뿐(이름·이메일 없음).
const DUP_MSG = {
    phone: '이미 가입된 연락처입니다. 기존 계정으로 로그인해주세요.',
    email: '이미 가입된 이메일입니다. 기존 계정으로 로그인해주세요.',
    rejected: '가입할 수 없는 정보입니다. 운영진에게 문의해주세요.',
};
const orVal = (v) => '"' + String(v).replace(/[\\"]/g, '') + '"';
export async function findSignupDup(env, { phone, email, exceptId } = {}) {
    const d = digits(phone || ''), em = String(email || '').trim();
    const conds = [];
    if (d.length >= 10) {
        const hy = d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
        conds.push(`phone.eq.${orVal(d)}`, `phone.eq.${orVal(hy)}`);
    }
    if (/^[^\s@"(),]+@[^\s@"(),]+\.[^\s@"(),]+$/.test(em)) conds.push(`email.ilike.${orVal(em.replace(/[*%]/g, ''))}`); // 대소문자 무시
    if (!conds.length) return null;
    const r = await sbFetch(env, `profiles?select=id,phone,email,status,member_type&or=(${enc(conds.join(','))})&limit=20`);
    if (!r.ok) return null; // 확인하지 못하면 막지 않는다
    const rows = ((await r.json().catch(() => [])) || []).filter(x => x.member_type !== 'band' && String(x.id) !== String(exceptId || ''));
    if (!rows.length) return null;
    const byPhone = rows.find(x => d.length >= 10 && digits(x.phone || '') === d);
    const byEmail = rows.find(x => em && String(x.email || '').toLowerCase() === em.toLowerCase()); // ilike 의 _ 가 한 글자 아무거나와 맞는 것을 걸러낸다
    const hit = byPhone || byEmail;
    if (!hit) return null;
    const field = byPhone ? 'phone' : 'email';
    const rejected = hit.status === 'rejected';
    return { field, rejected, code: field === 'phone' ? 'DUP_PHONE' : 'DUP_EMAIL', message: rejected ? DUP_MSG.rejected : DUP_MSG[field] };
}
const MEMBER_PUSH_PAGE = 30;
const SPACE_KEYS = ['door_1f', 'door_b1', 'ops_contact', 'sound_contact']; // js/app-6-band.js BAND_SETTING_KEYS 와 같은 목록
const maskEmail = (email) => {
    const [local, domain] = String(email).split('@');
    const masked = local.length <= 2 ? local[0] + '**' : local.slice(0, 2) + '*'.repeat(Math.min(local.length - 2, 4));
    return masked + '@' + (domain || '');
};

async function perfNewPush(body, meta) {
    const origin = String((meta && meta.origin) || ''); if (!origin) return;
    const ins = (Array.isArray(body.calls) ? body.calls : []).find(c => Array.isArray(c) && c[0] === 'insert'); if (!ins) return;
    const row = Array.isArray(ins[1]) ? ins[1][0] : ins[1]; if (!row || !row.date || !row.start_time) return;
    const endI = TIMES.indexOf(String(row.end_time || '').slice(0, 5));
    const text = `${String(row.name || '').slice(0, 30)} · ${row.date} ${row.start_time}~${TIMES[endI + 1] || '23:00'}${/관람객 미정/.test(String(row.purpose || '')) ? ' · 관람객 미정' : ''}`;
    await fetch(`${origin}/notify-admins`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: '🎭 공간 대관 신청', body: text, roles: ['운영 총괄'] }) });
}
// 고정팀이 예약권·대체 합주로 1회 차단을 잡으면 운영 총괄 푸시를 서버가 보낸다(2026-12-29, 「예약권으로 잡아도 알람이 안 온다」 — 대관 접수와 같은 이유로 팀 브라우저에 맡기지 않는다)
async function bandBlockPush(body, meta) {
    const origin = String((meta && meta.origin) || ''); if (!origin) return;
    const ins = (Array.isArray(body.calls) ? body.calls : []).find(c => Array.isArray(c) && c[0] === 'insert'); if (!ins) return;
    const row = Array.isArray(ins[1]) ? ins[1][0] : ins[1]; if (!row || !row.start_date || row.start_date !== row.end_date) return;
    const reason = String(row.reason || '');
    const kind = reason.startsWith('[고정팀 예약]') ? 'ticket' : reason.startsWith('[고정팀 대체]') ? 'sub' : null; if (!kind) return;
    const team = reason.replace(/^\[[^\]]*\]\s*/, '').slice(0, 30);
    const endI = TIMES.indexOf(String(row.end_time || '').slice(0, 5));
    const [, mm, dd] = String(row.start_date).split('-');
    const text = `${team} · ${Number(mm)}/${Number(dd)} ${row.start_time}~${TIMES[endI + 1] || '23:00'}`;
    await fetch(`${origin}/notify-admins`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: kind === 'ticket' ? '🎟️ 고정팀 예약권 사용' : '🔁 고정팀 대체 합주', body: text, roles: ['운영 총괄'] }) });
}
export async function handle(env, body, meta = {}) {
    const action = String(body.action || '');
    if (action === 'ping') return [200, { ok: true }];

    if (action === 'login') {
        const kid = await verifyKakao(body.kakao_token);
        if (!kid) return [401, { ok: false, error: 'unauthorized', message: '카카오 로그인을 확인하지 못했습니다.' }];
        const r = await sbFetch(env, `profiles?select=*&kakao_id=eq.${enc(kid)}&limit=1`);
        const profile = r.ok ? (((await r.json().catch(() => [])) || [])[0] || null) : null;
        const s = await signSession(env, kid);
        return [200, { ok: true, session: s.session, exp: s.exp, kakao_id: kid, profile }];
    }

    if (action === 'perf_lookup' || action === 'perf_cancel') {
        const phone = digits(body.phone);
        if (phone.length < 10) return [400, { ok: false, error: 'bad_request', message: '연락처를 정확히 입력해주세요.' }];
        const cols = 'id,name,booking_code,phone,status,date,start_time,end_time,headcount,purpose,created_at';
        let filter;
        if (action === 'perf_lookup') {
            const code = String(body.code || '').trim().toUpperCase();
            if (!/^[A-Z2-9]{6}$/.test(code)) return [400, { ok: false, error: 'bad_request', message: '예약번호 6자리를 입력해주세요.' }];
            filter = `booking_code=eq.${code}`;
        } else {
            if (!isUuid(body.id)) return [400, { ok: false, error: 'bad_request', message: '잘못된 요청입니다.' }];
            filter = `id=eq.${body.id}`;
        }
        const r = await sbFetch(env, `performance_bookings?select=${cols}&${filter}&limit=1`);
        if (!r.ok) return [500, { ok: false, error: 'db', message: '조회 중 오류가 발생했습니다.' }];
        const b = ((await r.json().catch(() => [])) || [])[0];
        if (!b || digits(b.phone) !== phone) return [200, { ok: true, booking: null }]; // 불일치 시 존재 여부도 알리지 않는다
        if (action === 'perf_lookup') return [200, { ok: true, booking: b }];
        if (String(b.date) < kstToday()) return [200, { ok: false, error: 'past', message: '이용일이 지난 예약은 취소할 수 없습니다.' }];
        const u = await sbFetch(env, `performance_bookings?id=eq.${b.id}&status=in.(pending,approved)&select=id`, {
            method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'cancelled' }) });
        if (!u.ok) return [500, { ok: false, error: 'db', message: '취소 중 오류가 발생했습니다.' }];
        const done = (await u.json().catch(() => [])) || [];
        if (done.length) try { await perfCheckoutSync(env, await loadPerfBooking(env, b.id)); } catch (_) {} // 걸어 둔 퇴실 문자 예약 취소
        // 고객 취소 푸시도 서버가(2026-12-14) — 접수 푸시와 같은 이유(방문자 브라우저의 요청은 빠질 수 있다)
        if (done.length && meta && meta.origin) { const ei = TIMES.indexOf(String(b.end_time).slice(0, 5)); await fetch(`${meta.origin}/notify-admins`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: '🚫 공간 대관 고객 취소', body: `${String(b.name || '').slice(0, 30)} · ${b.date} ${b.start_time}~${TIMES[ei + 1] || '23:00'}${b.status === 'approved' ? ' (확정 건)' : ''}`, roles: ['운영 총괄'] }) }).catch(() => {}); }
        return [200, { ok: true, cancelled: done.length > 0 }];
    }

    if (action === 'find_id') {
        const name = String(body.name || '').trim(), phone = String(body.phone || '').trim();
        if (!name || digits(phone).length < 9) return [400, { ok: false, error: 'bad_request', message: '이름과 전화번호를 입력해주세요.' }];
        const r = await sbFetch(env, `profiles?select=email,phone&name=eq.${enc(name)}&limit=20`);
        const rows = r.ok ? ((await r.json().catch(() => [])) || []) : [];
        const hit = rows.find(p => p.email && digits(p.phone) === digits(phone));
        return [200, { ok: true, masked: hit ? maskEmail(hit.email) : null }];
    }

    // 가입 전에 같은 연락처·이메일이 있는지 — 누구나(가입 전이라 신원 없음). IP 당 1시간 30회(표 auth_attempts 가 없으면 제한 없이).
    if (action === 'signup_check') {
        const ip = String(meta.ip || '').slice(0, 64);
        if (ip) {
            const since = enc(new Date(Date.now() - 3600 * 1000).toISOString());
            const c = await sbFetch(env, `auth_attempts?select=id&scope=eq.signup-check&ip=eq.${enc(ip)}&created_at=gte.${since}&limit=40`);
            if (c.ok) {
                if ((((await c.json().catch(() => [])) || []).length) >= 30) return [429, { ok: false, error: 'rate_limited', message: '요청이 많습니다. 잠시 후 다시 시도해주세요.' }];
                await sbFetch(env, 'auth_attempts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([{ scope: 'signup-check', ip }]) }).catch(() => {});
            }
        }
        const dup = await findSignupDup(env, { phone: body.phone, email: body.email });
        return [200, dup ? { ok: true, dup: true, field: dup.field, rejected: dup.rejected, message: dup.message } : { ok: true, dup: false }];
    }

    const { bad, actors } = await resolveActors(env, body);
    if (bad) return [401, { ok: false, error: 'unauthorized', message: NEED_LOGIN }];
    const actor = actors.find(x => x.kid) || actors[0];

    // ── 이메일 계정 ↔ 카카오 계정 연결(2026-11-23) ──
    // kakao_link_self: 「이메일 계정의 주인」임을 Supabase 세션으로, 「카카오 계정의 주인」임을 카카오 토큰(또는 서버 세션)으로 둘 다 증명해야 연결한다.
    //   마이 › 카카오 계정 연결(이메일 로그인 상태에서 카카오 팝업) · 카카오 첫 로그인 모달 「기존 계정 연동」(이메일+비밀번호) 두 화면이 쓴다.
    if (action === 'kakao_link_self') {
        const kidActor = actors.find(x => x.kid), sbActor = actors.find(x => x.sbUid);
        if (!kidActor || !sbActor) return [401, { ok: false, error: 'unauthorized', message: '이메일 계정과 카카오 계정 둘 다 확인이 필요합니다. 다시 시도해주세요.' }];
        const p = sbActor.p;
        if (!p || p.member_type === 'band') return [400, { ok: false, error: 'not_member', message: '게더링 이메일 계정만 카카오와 연결할 수 있습니다.' }];
        if (p.status === 'rejected') return [403, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        const kid = kidActor.kid;
        if (p.kakao_id && String(p.kakao_id) !== kid) return [409, { ok: false, error: 'linked_other', message: '이 계정은 이미 다른 카카오 계정과 연결되어 있습니다. 바꾸려면 운영진에게 문의해주세요.' }];
        if (kidActor.p && kidActor.p.id !== p.id) return [409, { ok: false, error: 'kakao_taken', message: '이 카카오 계정은 이미 다른 게더링 계정(카카오로 가입·신청한 계정)에 연결되어 있습니다. 운영진에게 문의해주세요.' }];
        if (!p.kakao_id) {
            const u = await sbFetch(env, `profiles?id=eq.${p.id}&kakao_id=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ kakao_id: kid }) });
            const done = u.ok ? ((await u.json().catch(() => [])) || []) : [];
            if (!done.length) return [500, { ok: false, error: 'db', message: '연결하지 못했습니다. 잠시 후 다시 시도해주세요.' }];
        }
        const moved = await syncIdentity(env, p.id, kid);
        return [200, { ok: true, linked: true, kakao_id: kid, status: p.status, moved }];
    }
    // identity_sync: 이미 연결된 계정의 옛 기록(이메일 로그인 때 계정 id 로 남긴 예약·게시글)을 카카오 ID 로 옮긴다 — 이메일 로그인 때 브라우저가 한 번 부른다.
    if (action === 'identity_sync') {
        const sbActor = actors.find(x => x.sbUid);
        if (!sbActor || !sbActor.p) return [401, { ok: false, error: 'unauthorized', message: NEED_LOGIN }];
        const p = sbActor.p;
        if (p.member_type === 'band' || !p.kakao_id) return [200, { ok: true, moved: 0 }];
        return [200, { ok: true, moved: await syncIdentity(env, p.id, String(p.kakao_id)) }];
    }

    // kakao_link(옛 방식: 이름+전화번호) — 이메일 로그인 계정이 있는 프로필은 더 이상 이 방법으로 연결하지 않는다
    // (이름·연락처만 알면 남의 계정에 자기 카카오를 붙일 수 있었다, 2026-11-23). 로그인 수단이 없는 프로필만 종전대로.
    if (action === 'kakao_link') {
        if (!actor.kid) return [401, { ok: false, error: 'unauthorized', message: NEED_LOGIN }];
        if (actor.p) return [409, { ok: false, error: 'exists', message: '이미 연결된 계정이 있습니다.' }];
        const name = String(body.name || '').trim(), phone = digits(body.phone);
        if (!name || phone.length < 9) return [400, { ok: false, error: 'bad_request', message: '이름과 전화번호를 확인해주세요.' }];
        const r = await sbFetch(env, `profiles?select=id,phone,member_type&name=eq.${enc(name)}&kakao_id=is.null&limit=20`);
        const rows = r.ok ? ((await r.json().catch(() => [])) || []) : [];
        const match = rows.find(p => digits(p.phone) === phone && p.member_type !== 'band');
        if (!match) return [200, { ok: true, linked: false }];
        if (await hasAuthUser(env, match.id)) return [200, { ok: false, error: 'need_login', message: '이메일로 가입한 계정은 이메일·비밀번호로 연결해주세요. 화면을 새로고침한 뒤 다시 시도해주세요.' }];
        const u = await sbFetch(env, `profiles?id=eq.${match.id}&kakao_id=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ kakao_id: actor.kid }) });
        if (!u.ok) return [500, { ok: false, error: 'db', message: '연동하지 못했습니다.' }];
        return [200, { ok: true, linked: true }];
    }

    // ── 회원 탈퇴 · 거절된 멤버 삭제(2026-11-24) — DB 함수 gaa_delete_profile 로 한 번에 ──
    // profile_withdraw {profile_id}: 로그인한 본인 프로필만(게더링 계정, 운영 총괄은 역할을 넘긴 뒤).
    // profile_delete {ids[]}: 운영 총괄만, **거절(차단) 상태인 게더링 계정만** — 승인·대기 계정은 여기서 못 지운다.
    if (action === 'profile_withdraw' || action === 'profile_delete' || action === 'profile_remove') {
        const NO_FN = '이 기능을 쓰려면 Supabase SQL Editor 에서 20261124_profile_delete.sql 을 한 번 실행해야 합니다.';
        // 프로필 하나 삭제 → {ok} | {ok:false, error, message}
        const removeOne = async (p) => {
            const r = await sbFetch(env, 'rpc/gaa_delete_profile', { method: 'POST', body: JSON.stringify({ p_id: p.id }) });
            if (!r.ok) {
                const why = (await r.text().catch(() => '')).slice(0, 400);
                if (r.status === 404 || /PGRST202|could not find the function/i.test(why)) return { ok: false, error: 'no_function', message: NO_FN };
                if (/PROFILE_DELETE_NOT_FOUND/.test(why)) return { ok: true, gone: true }; // 이미 없음
                console.error(action + ' 실패:', r.status, why);
                return { ok: false, error: 'db', message: '처리하지 못했습니다. 아무것도 바뀌지 않았습니다. 잠시 후 다시 시도해주세요.' };
            }
            const out = await r.json().catch(() => null) || {};
            // DB 함수가 이메일 로그인 계정을 못 지웠으면(권한) 관리 API 로 지운다 — 남으면 같은 이메일로 다시 가입할 수 없다
            let authLeft = false;
            if (out.auth === 'failed' && isUuid(p.id)) {
                try {
                    const d = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${p.id}`, { method: 'DELETE', headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY } });
                    authLeft = !(d.ok || d.status === 404);
                } catch (_) { authLeft = true; }
                if (authLeft) console.error(action + ': 로그인 계정 삭제 실패', p.id);
            }
            // 프로필 사진 파일(community-images/avatars/<id>-<ts>.jpg) — 있으면 지운다(실패해도 탈퇴는 끝난 것)
            try {
                const m = String(p.avatar_url || '').match(/\/community-images\/(avatars\/[A-Za-z0-9._-]+)$/);
                if (m && m[1].startsWith(`avatars/${p.id}-`)) {
                    await fetch(`${env.SUPABASE_URL}/storage/v1/object/community-images/${m[1]}`, { method: 'DELETE', headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY } });
                }
            } catch (_) {}
            return { ok: true, auth_left: authLeft };
        };

        if (action === 'profile_withdraw') {
            const me = actors.find(x => x.p && x.p.id === String(body.profile_id || ''));
            if (!me) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: '본인 계정만 탈퇴할 수 있습니다. 다시 로그인한 뒤 시도해주세요.' }];
            if (me.p.member_type === 'band') return [400, { ok: false, error: 'band', message: '합주팀 계정은 여기서 탈퇴할 수 없습니다. 운영진에게 문의해주세요.' }];
            if (me.sup) return [400, { ok: false, error: 'sup', message: '운영 총괄은 다른 멤버에게 운영 총괄 역할을 넘긴 뒤 탈퇴할 수 있습니다.' }];
            const out = await removeOne(me.p);
            if (!out.ok) return [out.error === 'no_function' ? 200 : 500, out];
            return [200, { ok: true, withdrawn: true, auth_left: !!out.auth_left }];
        }

        if (!actors.some(x => x.sup)) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        // profile_remove {id}: 운영 총괄이 승인·대기 멤버를 바로 탈퇴 처리(2026-12-22) — 한 번에 한 명, 본인·다른 운영 총괄·합주팀 계정은 안 됨
        if (action === 'profile_remove') {
            const id = String(body.id || '');
            if (!isUuid(id)) return [400, { ok: false, error: 'bad_request', message: '탈퇴 처리할 계정을 확인해주세요.' }];
            const p = await profileBy(env, `id=eq.${id}`);
            if (!p) return [404, { ok: false, error: 'not_found', message: '계정을 찾지 못했습니다. 목록을 새로고침해주세요.' }];
            if (p.member_type === 'band') return [400, { ok: false, error: 'band', message: '합주팀 계정은 여기서 탈퇴 처리할 수 없습니다.' }];
            if (actors.some(x => x.p && x.p.id === p.id)) return [400, { ok: false, error: 'self', message: '로그인한 본인 계정은 여기서 지울 수 없습니다.' }];
            if (p.role === '운영 총괄') return [400, { ok: false, error: 'sup', message: '운영 총괄 계정은 역할을 먼저 바꾼 뒤 탈퇴 처리할 수 있습니다.' }];
            const out = await removeOne(p);
            if (!out.ok) return [out.error === 'no_function' ? 200 : 500, out];
            return [200, { ok: true, removed: true, auth_left: !!out.auth_left }];
        }
        const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))];
        if (!ids.length || ids.length > 100 || !ids.every(isUuid)) return [400, { ok: false, error: 'bad_request', message: '삭제할 계정을 확인해주세요.' }];
        const r = await sbFetch(env, `profiles?select=*&id=in.(${ids.join(',')})`);
        const rows = r.ok ? ((await r.json().catch(() => [])) || []) : [];
        const myIds = new Set(actors.filter(x => x.p).map(x => x.p.id));
        const targets = rows.filter(p => p.status === 'rejected' && p.member_type !== 'band' && !myIds.has(p.id));
        if (!targets.length) return [409, { ok: false, error: 'not_rejected', message: '거절(차단) 상태인 계정만 삭제할 수 있습니다. 목록을 새로고침해주세요.' }];
        let deleted = 0;
        for (const p of targets) {
            const out = await removeOne(p);
            if (!out.ok) return [out.error === 'no_function' ? 200 : 500, { ...out, deleted }];
            deleted++;
        }
        return [200, { ok: true, deleted, skipped: ids.length - deleted }];
    }

    // ── 계정 통합(운영 총괄만, 2026-11-23) — 같은 사람의 두 게더링 프로필을 하나로 ──
    // {a_id, b_id, dry:true[, keep_id]} → 계획(어느 쪽이 남는지·왜)만.  {keep_id, drop_id} → DB 함수 gaa_merge_profiles 로 한 번에 실행.
    // 남길 쪽 규칙: 이메일 로그인 계정이 있는 쪽(없앨 쪽에 로그인이 있으면 그 로그인이 갈 곳을 잃는다) → 둘 다 없으면 역할 높은 쪽 → 먼저 가입한 쪽.
    if (action === 'profile_merge') {
        const sup = actors.find(x => x.sup);
        if (!sup) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        const dry = !!body.dry;
        const idA = String((dry ? body.a_id : body.keep_id) || ''), idB = String((dry ? body.b_id : body.drop_id) || '');
        if (!isUuid(idA) || !isUuid(idB) || idA.toLowerCase() === idB.toLowerCase()) return [400, { ok: false, error: 'bad_request', message: '통합할 두 계정을 확인해주세요.' }];
        const [pa, pb] = await Promise.all([profileBy(env, `id=eq.${idA}`), profileBy(env, `id=eq.${idB}`)]);
        if (!pa || !pb) return [404, { ok: false, error: 'not_found', message: '계정을 찾지 못했습니다. 목록을 새로고침한 뒤 다시 시도해주세요.' }];
        if (pa.member_type === 'band' || pb.member_type === 'band') return [400, { ok: false, error: 'band', message: '합주팀 계정은 통합할 수 없습니다.' }];
        const [la, lb] = await Promise.all([hasAuthUser(env, pa.id), hasAuthUser(env, pb.id)]);
        const view = (p, login) => ({ id: p.id, name: p.name || '', email: p.email || '', phone: p.phone || '', role: p.role || '일반', status: p.status || '', created_at: p.created_at || null, kakao: !!p.kakao_id, login });
        if (dry) {
            if (la && lb) return [409, { ok: false, error: 'both_login', message: '두 계정 모두 이메일 로그인 계정이라 통합할 수 없습니다. (한쪽이 카카오로만 가입한 계정이어야 합니다)' }];
            const rank = (p) => ['일반', '세션장', '총괄', '운영 총괄'].indexOf(p.role || '일반');
            let keepA;
            if (la !== lb) keepA = la;                                                 // 로그인 있는 쪽을 남긴다(고를 수 없음)
            else if (body.keep_id === pa.id || body.keep_id === pb.id) keepA = body.keep_id === pa.id; // 운영자가 고른 쪽
            else if (rank(pa) !== rank(pb)) keepA = rank(pa) > rank(pb);
            else keepA = String(pa.created_at || '') <= String(pb.created_at || '');
            const keep = keepA ? pa : pb, drop = keepA ? pb : pa;
            if (sup.p && sup.p.id === drop.id) return [400, { ok: false, error: 'self', message: '지금 로그인한 본인 계정은 없앨 수 없습니다. 본인 계정을 남기는 쪽으로 통합해주세요.' }];
            return [200, { ok: true, dry: true, keep: view(keep, keepA ? la : lb), drop: view(drop, keepA ? lb : la), swappable: la === lb,
                kakao_lost: !!(keep.kakao_id && drop.kakao_id && String(keep.kakao_id) !== String(drop.kakao_id)) }];
        }
        if (lb) return [409, { ok: false, error: 'drop_has_login', message: '없앨 계정에 이메일 로그인이 있습니다. 그 계정을 남기는 쪽으로 통합해주세요.' }];
        if (sup.p && sup.p.id === pb.id) return [400, { ok: false, error: 'self', message: '지금 로그인한 본인 계정은 없앨 수 없습니다.' }];
        const r = await sbFetch(env, 'rpc/gaa_merge_profiles', { method: 'POST', body: JSON.stringify({ p_keep: pa.id, p_drop: pb.id }) });
        if (!r.ok) {
            const why = (await r.text().catch(() => '')).slice(0, 400);
            if (r.status === 404 || /PGRST202|could not find the function/i.test(why)) return [200, { ok: false, error: 'no_function', message: '통합 기능을 쓰려면 Supabase SQL Editor 에서 20261123_profile_merge.sql 을 한 번 실행해야 합니다.' }];
            if (/MERGE_DROP_HAS_LOGIN/.test(why)) return [409, { ok: false, error: 'drop_has_login', message: '없앨 계정에 이메일 로그인이 있습니다. 그 계정을 남기는 쪽으로 통합해주세요.' }];
            if (/MERGE_NOT_FOUND/.test(why)) return [404, { ok: false, error: 'not_found', message: '계정을 찾지 못했습니다. 목록을 새로고침한 뒤 다시 시도해주세요.' }];
            console.error('profile_merge 실패:', r.status, why);
            return [500, { ok: false, error: 'db', message: '통합하지 못했습니다. 아무것도 바뀌지 않았습니다. 잠시 후 다시 시도해주세요.' }];
        }
        const out = await r.json().catch(() => null) || {};
        return [200, { ok: true, merged: true, keep_id: pa.id, kakao_linked: !!out.kakao_linked, moved: out.moved || {} }];
    }

    // ── 공간 대관 안내 문자 테스트(운영 총괄, 본인 번호로만) — guide/checkout: 예시 예약 문구를 지금 발송, schedule: 30일 뒤로 예약했다가 바로 취소 ──
    if (action === 'perf_sms_test') {
        const me = actors.find(x => x.sup);
        if (!me) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        if (!perfSmsOn(env)) return [200, { ok: false, error: 'sms-disabled', message: '문자 발송 설정(솔라피 키)이 없습니다.' }];
        const to = digits(me.p && me.p.phone);
        if (!/^01[016789][0-9]{7,8}$/.test(to)) return [400, { ok: false, error: 'bad-phone', message: '내 프로필에 휴대폰 번호를 먼저 등록해주세요.' }];
        const kind = String(body.kind || '');
        const s = (await loadSpaceSettings(env)) || {};
        const d = new Date(Date.now() + 9 * 3600e3 + 2 * 86400e3).toISOString().slice(0, 10);
        const sample = { name: (me.p && me.p.name) || '홍길동', date: d, start_time: '14:00', end_time: '17:00', headcount: 12, booking_code: 'ABC234' };
        if (kind === 'guide' || kind === 'checkout') {
            const text = '[테스트] ' + (kind === 'guide' ? buildGuideText(sample, s) : buildCheckoutText(sample, s));
            const r = await solapiSendNow(env, to, text, kind === 'guide' ? GUIDE_SUBJECT : CHECKOUT_SUBJECT);
            return [200, r.ok ? { ok: true, door: !!(s.door_1f || s.door_b1) } : { ok: false, error: 'solapi', message: '문자 발송에 실패했습니다.', status: r.status, detail: r.detail }];
        }
        if (kind === 'schedule') {
            const at = Date.now() + 30 * 86400e3;
            const sch = await solapiSchedule(env, to, '[테스트] ' + buildCheckoutText(sample, s), CHECKOUT_SUBJECT, at);
            if (!sch.ok) return [200, { ok: false, step: 'schedule', message: '예약 발송 접수에 실패했습니다.', status: sch.status, detail: sch.detail }];
            const un = await solapiUnschedule(env, sch.groupId);
            return [200, { ok: un.ok, step: un.ok ? 'done' : 'cancel', scheduled_for: kstIso(at), message: un.ok ? '예약 발송 접수와 취소가 모두 정상입니다.' : '예약은 접수됐지만 취소에 실패했습니다. 솔라피 콘솔에서 예약 문자를 직접 취소해주세요.', status: un.status, detail: un.detail }];
        }
        return [400, { ok: false, error: 'bad_request' }];
    }

    // ── 공간 이용 안내의 「로그인한 사람에게만 보일 값」(출입 번호·담당자 연락처, 표 band_settings — 합주팀 운영 안내와 같은 값) ──
    //   읽기: 승인된 게더링 멤버 · 쓰기: 운영 총괄. 표가 없으면(마이그레이션 전) 빈 값 + missing.
    // 고정팀: 예약권으로 잡은 시간을 팀이 직접 취소(2026-12-30) — 사용일 전날까지. 차단을 지우고 권을 미사용으로 되돌린다(다시 쓸 수 있음).
    //   팀 계정은 time_blocks 를 지울 권한도, 쓴 권을 되돌릴 권한(DB 트리거 TICKET_USED)도 없어 서버(service role)가 본인 권인지 확인하고 대신 한다.
    if (action === 'band_ticket_cancel') {
        const a = actors.find(x => x.bandOk && x.sbUid);
        if (!a) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: '승인된 합주팀만 할 수 있습니다.' }];
        const id = String(body.ticket_id || '');
        if (!/^[0-9a-f-]{36}$/i.test(id)) return [400, { ok: false, error: 'bad_request', message: '요청이 올바르지 않습니다.' }];
        const r = await sbFetch(env, `band_tickets?select=*&id=eq.${enc(id)}&profile_id=eq.${enc(a.sbUid)}&limit=1`);
        const k = r.ok ? (((await r.json().catch(() => [])) || [])[0] || null) : null;
        if (!k) return [404, { ok: false, error: 'not_found', message: '예약권을 찾지 못했습니다.' }];
        if (!k.used_date) return [409, { ok: false, error: 'not_used', message: '아직 쓰지 않은 예약권입니다.' }];
        if (String(k.used_date) <= kstToday()) return [409, { ok: false, error: 'late', message: '예약 취소는 사용일 전날까지 할 수 있습니다.' }];
        if (!k.block_id) return [409, { ok: false, error: 'changed', message: '이미 취소된 예약입니다.' }];
        // 사용일 7일 전까지 취소 = 권이 미사용으로 돌아옴 / 그 뒤 취소 = 시간만 풀리고 권은 사용 처리(used_date 남기고 block_id 만 비움)
        const daysLeft = Math.round((Date.parse(String(k.used_date) + 'T00:00:00Z') - Date.parse(kstToday() + 'T00:00:00Z')) / 86400000);
        const refund = daysLeft >= 7;
        // 권을 먼저 고친다(그 사용 기록일 때만) → 차단 삭제. 순서가 반대면 차단만 지워지고 권은 그대로 남을 수 있다.
        const w = await sbFetch(env, `band_tickets?id=eq.${enc(id)}&used_date=eq.${enc(k.used_date)}&block_id=eq.${enc(k.block_id)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(refund ? { used_date: null, used_start: null, used_end: null, used_at: null, block_id: null } : { block_id: null }) });
        const done = w.ok ? ((await w.json().catch(() => [])) || []) : [];
        if (!done.length) return [409, { ok: false, error: 'changed', message: '이미 처리된 예약권입니다. 새로고침 후 확인해주세요.' }];
        if (k.block_id) await sbFetch(env, `time_blocks?id=eq.${enc(k.block_id)}`, { method: 'DELETE' }).catch(() => {});
        const origin = String((meta && meta.origin) || '');
        if (origin) {
            const [, mm, dd] = String(k.used_date).split('-');
            const team = String((a.p && (a.p.band_name_kr || a.p.name)) || '').slice(0, 30);
            await fetch(`${origin}/notify-admins`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: '🎟️ 고정팀 예약권 취소', body: `${team} · ${Number(mm)}/${Number(dd)} ${k.used_start}~${k.used_end}${refund ? ' · 예약권 반환' : ' · 예약권 사용 처리'}`, roles: ['운영 총괄'] }) }).catch(() => {});
        }
        return [200, { ok: true, refund }];
    }
    if (action.startsWith('act_')) return activityAction(env, action, body, actors);
    if (/^(mev|tdr|rs)_/.test(action)) return opsAction(env, action, body, actors, meta);
    if (action === 'space_info' || action === 'space_info_save') {
        const okRead = actors.some(x => x.member || x.sup);
        if (!okRead) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: '승인된 멤버만 볼 수 있습니다.' }];
        if (action === 'space_info_save') {
            if (!actors.some(x => x.sup)) return [403, { ok: false, error: 'forbidden', message: NEED_ROLE }];
            const src = body.settings && typeof body.settings === 'object' ? body.settings : {};
            const now = new Date().toISOString();
            const rows = SPACE_KEYS.map(k => ({ key: k, value: String(src[k] == null ? '' : src[k]).trim().slice(0, 60), updated_at: now }));
            const w = await sbFetch(env, 'band_settings?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
            if (!w.ok) {
                const t = await w.text().catch(() => '');
                if (w.status === 404 || /band_settings|PGRST205|42P01/.test(t)) return [409, { ok: false, error: 'no_table', message: '저장 표가 없습니다 — Supabase SQL Editor 에서 20261124_band_settings.sql 을 실행해주세요.' }];
                console.error('space_info_save 실패:', w.status, t.slice(0, 200));
                return [500, { ok: false, error: 'save_failed', message: '저장하지 못했습니다. 잠시 후 다시 시도해주세요.' }];
            }
            return [200, { ok: true, settings: Object.fromEntries(rows.map(r => [r.key, r.value])) }];
        }
        const r = await sbFetch(env, 'band_settings?select=key,value');
        if (!r.ok) return [200, { ok: true, missing: true, settings: {} }];
        const settings = {};
        ((await r.json().catch(() => [])) || []).forEach(x => { if (SPACE_KEYS.includes(x.key)) settings[x.key] = String(x.value || ''); });
        return [200, { ok: true, settings }];
    }

    // ── 멤버에게 보내는 푸시(2026-11-30) — 종전 푸시는 전부 운영진용(/notify-admins)이라 일반 멤버는 켜도 받을 것이 없었다 ──
    //   kind 'res' {reservation_id}: 내 예약이 승인·거절됨 → 그 예약의 주인 한 명(mgr)
    //   kind 'notice' {title}: 새 공지 → 승인된 게더링 멤버 전체(lead) · kind 'schedule' {date}: 새 합주 일정 → 전체(mgr)
    //   전체 발송은 한 번에 MEMBER_PUSH_PAGE 명씩(Workers 의 요청당 외부 호출 한도) — 화면이 more 가 false 일 때까지 offset 을 올려 다시 부른다. 보낸 사람 본인은 제외.
    if (action === 'member_push') {
        const kind = String(body.kind || '');
        const me = actors.find(x => (kind === 'notice' ? x.lead : x.mgr));
        if (!me) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        const origin = String(meta.origin || '');
        if (!origin) return [200, { ok: true, sent: 0, skipped: 'no-origin' }];
        const push = (sub, title, text) => fetch(`${origin}/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, body: text, subscription: sub }) }).then(r => r.ok).catch(() => false);
        const md = (d) => { const m = String(d || '').match(/^\d{4}-(\d{2})-(\d{2})$/); if (!m) return ''; const w = '일월화수목금토'[new Date(d + 'T00:00:00Z').getUTCDay()]; return `${+m[1]}/${+m[2]}(${w})`; };
        if (kind === 'res') {
            if (!isUuid(body.reservation_id)) return [400, { ok: false, error: 'bad_request' }];
            const r = await sbFetch(env, `reservations?select=kakao_id,res_date,start_time,end_time,status&id=eq.${body.reservation_id}&limit=1`);
            const row = r.ok ? (((await r.json().catch(() => [])) || [])[0]) : null;
            if (!row || !row.kakao_id || !['approved', 'rejected'].includes(row.status)) return [200, { ok: true, sent: 0 }];
            const k = String(row.kakao_id);
            const who = isUuid(k) ? `or=(${enc(`kakao_id.eq."${k}",id.eq."${k}"`)})` : `kakao_id=eq.${enc(k)}`;
            const pr = await sbFetch(env, `profiles?select=id,push_subscription&${who}&push_subscription=not.is.null&limit=2`);
            const subs = (pr.ok ? ((await pr.json().catch(() => [])) || []) : []).filter(x => !me.p || x.id !== me.p.id).map(x => x.push_subscription).filter(Boolean);
            const endI = TIMES.indexOf(String(row.end_time).slice(0, 5));
            const when = `${md(row.res_date)} ${String(row.start_time).slice(0, 5)}~${endI >= 0 ? (TIMES[endI + 1] || '23:00') : String(row.end_time).slice(0, 5)}`;
            const ok = await Promise.all(subs.map(sub => push(sub, row.status === 'approved' ? '✅ 예약이 승인됐어요' : '🚫 예약이 거절됐어요', when)));
            return [200, { ok: true, sent: ok.filter(Boolean).length }];
        }
        let title, text;
        if (kind === 'notice') { title = '📢 새 공지'; text = String(body.title || '').trim().slice(0, 80) || '새 공지가 올라왔어요.'; }
        else if (kind === 'schedule') { const d = md(body.date); if (!d) return [400, { ok: false, error: 'bad_request' }]; title = '🎸 새 합주 일정'; text = `${d} 일정이 올라왔어요. 참여 신청해주세요.`; }
        else if (kind === 'event') { const t = String(body.title || '').trim().slice(0, 40); if (!t) return [400, { ok: false, error: 'bad_request' }]; title = '🎉 새 행사 신청'; text = `「${t}」 신청을 받고 있어요.`; }
        else if (kind === 'draft') { const t = String(body.title || '').trim().slice(0, 40); if (!t) return [400, { ok: false, error: 'bad_request' }]; title = '🎸 팀 지망 선택'; text = `「${t}」 지망을 골라주세요.`; }
        else if (kind === 'sheet') { const t = String(body.title || '').trim().slice(0, 40); if (!t) return [400, { ok: false, error: 'bad_request' }]; title = body.changed ? '🗓 시간표가 바뀌었어요' : '🗓 당일 시간표'; text = `「${t}」 시간표를 확인해주세요.`; }
        else return [400, { ok: false, error: 'bad_kind' }];
        const offset = Math.max(0, parseInt(body.offset, 10) || 0);
        const lr = await sbFetch(env, `profiles?select=id,push_subscription&status=eq.approved&push_subscription=not.is.null&or=(member_type.is.null,member_type.neq.band)&order=id.asc&limit=${MEMBER_PUSH_PAGE}&offset=${offset}`);
        const rows = lr.ok ? ((await lr.json().catch(() => [])) || []) : [];
        const subs = rows.filter(x => !me.p || x.id !== me.p.id).map(x => x.push_subscription).filter(Boolean);
        const ok = await Promise.all(subs.map(sub => push(sub, title, text)));
        return [200, { ok: true, sent: ok.filter(Boolean).length, more: rows.length === MEMBER_PUSH_PAGE, next: offset + rows.length }];
    }

    // ── 운영 도구(운영 총괄만): 브라우저 오류 기록 · 백업 내려받기 ──
    if (action === 'client_errors' || action === 'client_errors_clear' || action === 'backup_tables' || action === 'backup_table') {
        if (!actors.some(x => x.sup)) return [actors.some(x => x.uid) ? 403 : 401, { ok: false, error: 'forbidden', message: NEED_ROLE }];
        if (action === 'client_errors') {
            const r = await sbFetch(env, 'client_errors?select=*&order=created_at.desc&limit=200');
            if (!r.ok) return [200, { ok: true, missing: true, rows: [] }]; // 표 없음(마이그레이션 전)
            return [200, { ok: true, rows: (await r.json().catch(() => [])) || [] }];
        }
        if (action === 'client_errors_clear') {
            const r = await sbFetch(env, 'client_errors?id=gt.0', { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
            return [r.ok ? 200 : 500, { ok: r.ok }];
        }
        if (action === 'backup_tables') return [200, { ok: true, tables: BACKUP_TABLES, page: BACKUP_PAGE }];
        const table = String(body.table || '');
        if (!BACKUP_TABLES.includes(table)) return [400, { ok: false, error: 'bad_table', message: '백업 대상이 아닙니다.' }];
        const offset = Math.max(0, parseInt(body.offset, 10) || 0);
        const r = await sbFetch(env, `${table}?select=*&limit=${BACKUP_PAGE}&offset=${offset}`);
        if (!r.ok) return [200, { ok: true, missing: true, rows: [] }]; // 표가 없는 환경은 건너뛴다
        const rows = (await r.json().catch(() => [])) || [];
        return [200, { ok: true, rows, more: rows.length === BACKUP_PAGE }];
    }

    if (action === 'db') {
        const out = await dbAction(env, actors, body);
        // 새 공간 대관 접수 → 운영 총괄 푸시를 **서버가** 보낸다(2026-12-09). 종전엔 접수한 방문자의 브라우저가 /notify-admins 를 불렀는데,
        // 방문자 쪽(인앱 브라우저·광고 차단 등)에서 그 요청이 안 나가면 알림이 통째로 빠졌다. 접수 저장과 같은 요청 안에서 보내면 빠질 수 없다.
        if (body.table === 'performance_bookings' && out && !out.error && out.data) await perfNewPush(body, meta).catch(() => {});
        if (body.table === 'time_blocks' && out && !out.error && out.data) await bandBlockPush(body, meta).catch(() => {});
        return [200, out];
    }
    return [400, { ok: false, error: 'bad_action', message: '지원하지 않는 요청입니다.' }];
}

export async function onRequestOptions({ request }) {
    return new Response(null, { status: 204, headers: corsFor(request.headers.get('Origin') || '') });
}
export async function onRequestPost({ request, env }) {
    const cors = corsFor(request.headers.get('Origin') || '');
    const send = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    if (!fromOurSite(request)) return send(403, { ok: false, error: 'forbidden', message: '허용되지 않은 출처입니다.' });
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return send(500, { ok: false, error: 'config', message: '서버 설정이 필요합니다.' });
    let body;
    try { body = await request.json(); } catch (_) { return send(400, { ok: false, error: 'bad_request', message: '잘못된 요청입니다.' }); }
    if (!body || typeof body !== 'object') return send(400, { ok: false, error: 'bad_request', message: '잘못된 요청입니다.' });
    try {
        const ip = String(request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
        const [status, obj] = await handle(env, body, { ip, origin: new URL(request.url).origin });
        return send(status, obj);
    } catch (e) {
        console.error('gatheo-api:', e && e.stack || e);
        return send(500, { ok: false, error: 'server', message: '서버 오류가 발생했습니다.' });
    }
}
