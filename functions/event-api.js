// Cloudflare Pages Function: /event-api
// 공연 티켓 예매 플랫폼의 유일한 쓰기 경로 (service role).
// 클라이언트(anon)는 events/event_seats 읽기만 가능 — RLS가 나머지를 전면 차단하므로
// 예매·취소·호스트 작업은 전부 이 함수를 거친다.
//
// 에러 응답 규약: { ok:false, error:'<기계코드>', message:'<사용자 문구>' }
//   400 형식 오류 / 401 카카오 토큰 무효 / 403 소유권 없음 / 404 없음
//   409 상태 충돌(sold_out, duplicate, not_cancellable …) / 502 upstream
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (기존 /send-sms, /notify-admins와 공유)

function corsFor(origin) {
    const host = (() => { try { return new URL(origin).hostname; } catch { return ''; } })();
    const allowed = origin && (
        origin === 'https://gatherallaround.com' ||
        origin === 'https://www.gatherallaround.com' ||
        /\.(pages\.dev|gatherallaround\.com)$/.test(host)
    );
    return {
        'Access-Control-Allow-Origin': allowed ? origin : 'https://gatherallaround.com',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Vary': 'Origin',
    };
}

// 예매번호: 혼동 문자(I/L/O/0/1) 제외 31자 × 6자리
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => {
    const b = crypto.getRandomValues(new Uint8Array(6));
    return [...b].map(x => CODE_CHARS[x % CODE_CHARS.length]).join('');
};
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const normPhone = v => {
    const d = String(v || '').replace(/\D/g, '');
    return /^01[016789][0-9]{7,8}$/.test(d) ? d : null;
};
const normCode = v => {
    const c = String(v || '').trim().toUpperCase();
    return /^[A-HJ-NP-Z2-9]{6}$/.test(c) ? c : null;
};
// ── 티켓 양도 링크(2026-10-20): 토큰 24자(예매번호와 같은 charset), DB 에는 sha256 해시만. 48시간·1회용 ──
const TRANSFER_TTL_MS = 48 * 3600e3;
const newToken = () => { const b = crypto.getRandomValues(new Uint8Array(24)); return [...b].map(x => CODE_CHARS[x % CODE_CHARS.length]).join(''); };
const normToken = v => { const t = String(v || '').trim().toUpperCase(); return /^[A-HJ-NP-Z2-9]{24}$/.test(t) ? t : null; };
async function sha256Hex(str) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const maskName = n => { const t = String(n || '').trim(); if (t.length <= 1) return t; if (t.length === 2) return t[0] + '*'; return t[0] + '*'.repeat(t.length - 2) + t[t.length - 1]; };
const TRANSFER_SEL = 'seat_code,seat_no,status,to_name,expires_at,claimed_at,created_at';
// 티켓의 양도 현황(대기·완료). 대기인데 만료가 지난 건 expired 로 표시(DB 는 lazy). 테이블이 없거나 실패하면 빈 배열(옛 데이터 호환).
async function listTransfers(env, ticketId) {
    try {
        const r = await sbFetch(env, `event_ticket_transfers?ticket_id=eq.${ticketId}&status=in.(pending,claimed)&select=${TRANSFER_SEL}&order=created_at.desc`);
        if (!r.ok) return [];
        const now = Date.now();
        return (await r.json()).map(x => ({ ...x, status: x.status === 'pending' && new Date(x.expires_at).getTime() < now ? 'expired' : x.status, to_name: x.to_name ? maskName(x.to_name) : null }));
    } catch (_) { return []; }
}
// 좌석·예매 취소 때 걸려 있던 양도 링크 정리(best effort)
function voidPendingTransfers(env, ticketId, seatCode) {
    const q = `event_ticket_transfers?ticket_id=eq.${ticketId}&status=eq.pending` + (seatCode ? `&seat_code=eq.${seatCode}` : '');
    return sbFetch(env, q, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled', cancelled_at: new Date().toISOString() }) }).catch(() => {});
}
// 양도로 원 예매 매수 −1 (조건부 PATCH 재시도). closeIfEmpty = 활성 좌석이 하나도 안 남는 합치기 경로 → qty 는 1 미만이 될 수 없어 예매를 닫는다
async function decrementQtyForTransfer(env, ticketId, closeIfEmpty) {
    const nowIso = new Date().toISOString();
    if (closeIfEmpty) {
        await sbFetch(env, `event_tickets?id=eq.${ticketId}`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled', cancelled_at: nowIso, cancelled_by: 'buyer', transferred_at: nowIso }) }).catch(() => {});
        return;
    }
    for (let i = 0; i < 3; i++) {
        const qr = await sbFetch(env, `event_tickets?id=eq.${ticketId}&select=qty,status`);
        const [cur] = qr.ok ? await qr.json() : [];
        if (!cur || cur.qty <= 1) break;
        const dq = await sbFetch(env, `event_tickets?id=eq.${ticketId}&qty=eq.${cur.qty}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ qty: cur.qty - 1 }) });
        if (dq.ok && (await dq.json().catch(() => [])).length) break;
    }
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

// 티켓을 code로 찾아 전화번호를 대조. 코드 존재 여부를 노출하지 않도록
// "코드 없음"과 "전화 불일치"는 동일한 null(→404)로 처리한다.
async function findTicketByCodePhone(env, code, phone) {
    const sel = '*,events(id,title,host_name,venue,starts_at,price,bank_info,status)';
    const r = await sbFetch(env, `event_tickets?code=eq.${code}&select=${encodeURIComponent(sel)}&limit=1`);
    if (!r.ok) throw new Error('ticket lookup failed: ' + r.status);
    const [t] = await r.json();
    if (!t || t.buyer_phone !== phone) return null;
    return t;
}

// ── 매수별 QR: 티켓(qty N)의 좌석 N개 보장 — 1번 좌석 코드 = 예매번호, 없거나 모자라면 생성 ──
// 초대/할인 코드 맞혀 보기 방지 — IP 당 10분에 PROMO_TRY_MAX 회(코드 확인 + 코드를 쓴 예매 시도 합산). 표 auth_attempts 가 없거나 오류면 통과.
const PROMO_TRY_MAX = 15, PROMO_TRY_MS = 10 * 60e3;
const clientIp = (request) => request.headers.get('cf-connecting-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
async function promoTryLimited(env, request) {
    try {
        const ip = clientIp(request), since = new Date(Date.now() - PROMO_TRY_MS).toISOString();
        const r = await sbFetch(env, `auth_attempts?select=id&scope=eq.promo-try&ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(since)}&limit=${PROMO_TRY_MAX + 1}`);
        if (!r.ok) return false;
        if ((await r.json()).length >= PROMO_TRY_MAX) return true;
        await sbFetch(env, 'auth_attempts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([{ scope: 'promo-try', ip }]) }).catch(() => {});
        return false;
    } catch (_) { return false; }
}
const PROMO_LIMIT_MSG = '코드를 너무 여러 번 확인했어요. 10분쯤 뒤에 다시 시도해주세요.';

async function ensureSeats(env, ticket) {
    const fetchSeats = async () => {
        const r = await sbFetch(env, `event_ticket_seats?ticket_id=eq.${ticket.id}&select=code,seat_no,checked_in_at,cancelled_at,transferred_from_name&order=seat_no.asc`);
        return r.ok ? await r.json() : [];
    };
    let seats = await fetchSeats();
    if (ticket.status === 'cancelled') return seats;
    for (let attempt = 0; attempt < 5 && seats.length < ticket.qty; attempt++) {
        const have = new Set(seats.map(s => s.seat_no));
        const rows = [];
        for (let n = 1; n <= ticket.qty; n++) {
            if (!have.has(n)) rows.push({ code: n === 1 ? ticket.code : newCode(), ticket_id: ticket.id, seat_no: n });
        }
        if (!rows.length) break;
        // 코드(PK)·좌석번호 충돌 시 전체 실패 → 새 코드로 재시도 (동시 생성도 재조회로 수습)
        await sbFetch(env, 'event_ticket_seats', { method: 'POST', body: JSON.stringify(rows) }).catch(() => {});
        seats = await fetchSeats();
    }
    return seats;
}

// ── 좌석(티켓 1장) 단위 취소 — 활성 좌석이 마지막 1장이면 예매 전체 취소로 전환 ──
// 취소 시 event_tickets.qty를 1 차감해 잔여석(event_seats 뷰)·입금 금액과 정합을 유지한다.
async function cancelSeatFlow(env, seat, t, by) {
    const nowIso = new Date().toISOString();
    if (t.status === 'cancelled') return { status: 409, body: { ok: false, error: 'cancelled', message: '이미 취소된 예매입니다.' } };
    if (seat.cancelled_at) return { status: 409, body: { ok: false, error: 'seat_cancelled', message: '이미 취소된 티켓입니다.' } };
    if (seat.checked_in_at) return { status: 409, body: { ok: false, error: 'checked_in', message: '입장한 티켓은 취소할 수 없습니다.' } };
    if (seat.transferred_from_name && by === 'buyer') return { status: 409, body: { ok: false, error: 'transferred', message: '양도받은 티켓은 직접 취소할 수 없어요. 호스트에게 문의해주세요.' } };
    if (t.status !== 'pending_payment' && t.status !== 'confirmed') {
        return { status: 409, body: { ok: false, error: 'conflict', message: '취소할 수 없는 상태입니다.' } };
    }
    const refetch = async () => {
        const tr = await sbFetch(env, `event_tickets?id=eq.${t.id}&select=*`);
        const [row] = tr.ok ? await tr.json() : [];
        const cur = row || t;
        return { ticket: cur, seats: await ensureSeats(env, cur), whole: cur.status === 'cancelled' };
    };
    const active = (await ensureSeats(env, t)).filter(s => !s.cancelled_at);
    if (active.length <= 1) {
        // 마지막 활성 좌석 → 예매 전체 취소 (미입장 조건부)
        const r = await sbFetch(env, `event_tickets?id=eq.${t.id}&status=in.(pending_payment,confirmed)&checked_in_at=is.null`, {
            method: 'PATCH', headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ status: 'cancelled', cancelled_at: nowIso, cancelled_by: by }),
        });
        if (!r.ok) return { status: 502, body: { ok: false, error: 'db', message: '취소 처리 중 오류가 발생했습니다.' } };
        if (!(await r.json().catch(() => [])).length) {
            return { status: 409, body: { ok: false, error: 'conflict', message: '취소할 수 없는 상태입니다.' } };
        }
        await sbFetch(env, `event_ticket_seats?code=eq.${seat.code}`, {
            method: 'PATCH', body: JSON.stringify({ cancelled_at: nowIso }) }).catch(() => {});
        await voidPendingTransfers(env, t.id);
        return { status: 200, body: { ok: true, ...(await refetch()) } };
    }
    // 좌석 취소 표시 (미입장·미취소 조건부 — 경합 시 0행 → 409)
    const sp = await sbFetch(env, `event_ticket_seats?code=eq.${seat.code}&cancelled_at=is.null&checked_in_at=is.null`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ cancelled_at: nowIso }),
    });
    if (!sp.ok) return { status: 502, body: { ok: false, error: 'db', message: '취소 처리 중 오류가 발생했습니다.' } };
    if (!(await sp.json().catch(() => [])).length) {
        return { status: 409, body: { ok: false, error: 'conflict', message: '방금 다른 곳에서 처리되었습니다.' } };
    }
    // 매수 차감 (qty 조건부 PATCH 재시도 — 동시 취소 경합 대비)
    for (let i = 0; i < 3; i++) {
        const qr = await sbFetch(env, `event_tickets?id=eq.${t.id}&select=qty,status`);
        const [cur] = qr.ok ? await qr.json() : [];
        if (!cur || (cur.status !== 'pending_payment' && cur.status !== 'confirmed')) break;
        const dq = await sbFetch(env, `event_tickets?id=eq.${t.id}&qty=eq.${cur.qty}`, {
            method: 'PATCH', headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ qty: Math.max(1, cur.qty - 1) }),
        });
        if (dq.ok && (await dq.json().catch(() => [])).length) {
            await voidPendingTransfers(env, t.id, seat.code);
            return { status: 200, body: { ok: true, ...(await refetch()) } };
        }
    }
    // 차감 실패 → 좌석 취소 되돌림 (정합 우선)
    await sbFetch(env, `event_ticket_seats?code=eq.${seat.code}`, {
        method: 'PATCH', body: JSON.stringify({ cancelled_at: null }) }).catch(() => {});
    return { status: 409, body: { ok: false, error: 'conflict', message: '동시 처리 충돌이 발생했습니다. 다시 시도해주세요.' } };
}

// ── 호스트 인증 — 카카오 access token을 카카오 서버에서 직접 검증 ──
// 이 사이트의 카카오 로그인은 Supabase auth 없이 동작하므로, 서버가 신뢰할 수 있는
// 유일한 근거는 카카오 API가 토큰 주인의 id를 확인해주는 것뿐이다.
const ADMIN_KAKAO_ID = '4883868250'; // index.html ADMIN_ID와 동일 — 전체 관리 백스톱

async function verifyKakao(token) {
    if (!token || typeof token !== 'string' || token.length > 512) return null;
    try {
        const r = await fetch('https://kapi.kakao.com/v2/user/me', {
            headers: { Authorization: 'Bearer ' + token },
        });
        if (!r.ok) return null;
        const u = await r.json().catch(() => null);
        if (!u || !u.id) return null;
        const nickname = (u.kakao_account && u.kakao_account.profile && u.kakao_account.profile.nickname)
            || (u.properties && u.properties.nickname) || '';
        return { id: String(u.id), nickname };
    } catch (_) { return null; }
}

// 내가 속한 팀 목록 (멤버십 join)
async function getMyTeams(env, kakaoId) {
    const sel = 'role,event_hosts(*)';
    const r = await sbFetch(env, `event_host_members?kakao_id=eq.${encodeURIComponent(kakaoId)}&select=${encodeURIComponent(sel)}&order=created_at.asc`);
    if (!r.ok) throw new Error('teams lookup failed: ' + r.status);
    return (await r.json()).filter(m => m.event_hosts).map(m => ({ ...m.event_hosts, my_role: m.role }));
}

// 팀 멤버십 확인 — 멤버 행(role 포함) 또는 null
async function getMembership(env, hostId, kakaoId) {
    const r = await sbFetch(env, `event_host_members?host_id=eq.${hostId}&kakao_id=eq.${encodeURIComponent(kakaoId)}&select=role&limit=1`);
    if (!r.ok) throw new Error('membership lookup failed: ' + r.status);
    const [m] = await r.json();
    return m || null;
}

// 공연 관리 권한 = 주최팀 멤버 ∪ 공동 관리팀(event_co_teams) 멤버
async function canManageEvent(env, ev, kakaoId) {
    if (await getMembership(env, ev.host_id, kakaoId)) return true;
    const r = await sbFetch(env, `event_co_teams?event_id=eq.${ev.id}&select=host_id`);
    if (!r.ok) return false;
    const ids = (await r.json()).map(x => x.host_id);
    if (!ids.length) return false;
    const m = await sbFetch(env, `event_host_members?kakao_id=eq.${encodeURIComponent(kakaoId)}&host_id=in.(${ids.join(',')})&select=host_id&limit=1`);
    if (!m.ok) return false;
    return (await m.json()).length > 0;
}

// 공연 소유권 확인 — 주최팀·공동 관리팀 멤버이거나 ADMIN.
// 반환: { ev } 또는 { err: [status, code, msg] }
async function getEventOwned(env, eventId, kakaoId) {
    if (!isUuid(eventId)) return { err: [400, 'bad_event', '공연 정보가 올바르지 않습니다.'] };
    const r = await sbFetch(env, `events?id=eq.${eventId}&select=*&limit=1`);
    if (!r.ok) return { err: [502, 'db', '공연 조회에 실패했습니다.'] };
    const [ev] = await r.json();
    if (!ev) return { err: [404, 'not_found', '공연을 찾을 수 없습니다.'] };
    if (kakaoId !== ADMIN_KAKAO_ID && !(await canManageEvent(env, ev, kakaoId))) {
        return { err: [403, 'not_owner', '이 공연을 관리할 권한이 없습니다.'] };
    }
    return { ev };
}

// 티켓 소유권 확인 (티켓 → 공연 → 관리팀 역추적)
async function getTicketOwned(env, ticketId, kakaoId) {
    if (!isUuid(ticketId)) return { err: [400, 'bad_ticket', '티켓 정보가 올바르지 않습니다.'] };
    const sel = '*,events(id,title,starts_at,price,host_id)';
    const r = await sbFetch(env, `event_tickets?id=eq.${ticketId}&select=${encodeURIComponent(sel)}&limit=1`);
    if (!r.ok) return { err: [502, 'db', '티켓 조회에 실패했습니다.'] };
    const [t] = await r.json();
    if (!t) return { err: [404, 'not_found', '티켓을 찾을 수 없습니다.'] };
    if (kakaoId !== ADMIN_KAKAO_ID) {
        const ok = t.events ? await canManageEvent(env, t.events, kakaoId) : false;
        if (!ok) return { err: [403, 'not_owner', '이 티켓을 관리할 권한이 없습니다.'] };
    }
    return { t };
}

// 초대 코드 — 예매번호와 같은 6자리 규격(혼동 문자 제외). 직접 입력하기 쉽도록 짧게.
const newInviteCode = () => newCode();

// 공연 필드 검증 (create/update 공용). partial=true면 존재하는 필드만 검증.
function validateEventFields(e, { partial = false } = {}) {
    const out = {}, bad = (m) => ({ error: m });
    const has = (k) => e[k] !== undefined && e[k] !== null;
    if (has('title') || !partial) {
        const v = String(e.title || '').trim();
        if (!v || v.length > 80) return bad('공연명을 확인해주세요. (80자 이내)');
        out.title = v;
    }
    if (has('venue') || !partial) {
        const v = String(e.venue || '게더 올 어라운드 (신촌)').trim();
        if (!v || v.length > 120) return bad('장소를 확인해주세요.');
        out.venue = v;
    }
    if (has('starts_at') || !partial) {
        const d = new Date(e.starts_at);
        if (isNaN(d)) return bad('공연 일시를 확인해주세요.');
        if (!partial && d <= new Date()) return bad('공연 일시는 미래여야 합니다.');
        out.starts_at = d.toISOString();
    }
    if (has('capacity') || !partial) {
        const v = parseInt(e.capacity, 10);
        if (!Number.isInteger(v) || v < 1 || v > 1000) return bad('정원은 1~1000명 사이여야 합니다.');
        out.capacity = v;
    }
    if (has('price') || !partial) {
        const v = parseInt(e.price, 10) || 0;
        if (v < 0 || v > 1000000) return bad('티켓 가격을 확인해주세요.');
        out.price = v;
    }
    if (has('max_per_booking') || !partial) {
        const v = parseInt(e.max_per_booking, 10) || 4;
        if (v < 1 || v > 10) return bad('1인 최대 매수는 1~10 사이여야 합니다.');
        out.max_per_booking = v;
    }
    if (has('description') || !partial) {
        const v = String(e.description || '').slice(0, 12000);
        if (!v.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').trim()) return bad('공연 소개를 입력해주세요.');
        out.description = v;
    }
    if (e.booking_question !== undefined) out.booking_question = String(e.booking_question || '').trim().slice(0, 200) || null;
    if (e.booking_question_required !== undefined) out.booking_question_required = !!e.booking_question_required;
    if (e.booking_questions !== undefined) {
        const arr = Array.isArray(e.booking_questions) ? e.booking_questions : [];
        const qs = arr.map(x => ({ q: String((x && x.q) || '').trim().slice(0, 200), required: !!(x && x.required) }))
            .filter(x => x.q).slice(0, 5);
        out.booking_questions = qs.length ? qs : null;
        // 구형 단일 컬럼도 첫 질문으로 동기 — 배포 전환기 화면 호환
        out.booking_question = qs.length ? qs[0].q : null;
        out.booking_question_required = qs.length ? qs[0].required : false;
    }
    if (has('bank_info')) out.bank_info = String(e.bank_info || '').trim().slice(0, 120) || null;
    if (e.sales_open_at !== undefined) {
        if (e.sales_open_at === null || e.sales_open_at === '') out.sales_open_at = null;
        else {
            const d = new Date(e.sales_open_at);
            if (isNaN(d)) return bad('예매 오픈 일시를 확인해주세요.');
            out.sales_open_at = d.toISOString();
        }
    }
    if (e.sales_close_at !== undefined) {
        if (e.sales_close_at === null || e.sales_close_at === '') out.sales_close_at = null;
        else {
            const d = new Date(e.sales_close_at);
            if (isNaN(d)) return bad('예매 마감 일시를 확인해주세요.');
            out.sales_close_at = d.toISOString();
        }
    }
    // 티켓 종류(2026-12-31): [{id, name, price, limit, until}] 최대 6개. 종류가 있으면 events.price 는 최저가(목록 표시·유료 판정용)
    if (e.ticket_types !== undefined) {
        const arr = Array.isArray(e.ticket_types) ? e.ticket_types : [];
        const seen = new Set(), types = [];
        for (const x of arr.slice(0, TICKET_TYPE_MAX)) {
            const name = String((x && x.name) || '').trim().slice(0, 20);
            if (!name) continue;
            const price = parseInt(x.price, 10) || 0;
            if (price < 0 || price > 1000000) return bad(`'${name}' 티켓의 가격을 확인해주세요.`);
            let limit = (x.limit === null || x.limit === undefined || x.limit === '') ? null : parseInt(x.limit, 10);
            if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 1000)) return bad(`'${name}' 티켓의 수량은 1~1000 사이여야 합니다.`);
            let until = null;
            if (x.until) { const d = new Date(x.until); if (isNaN(d)) return bad(`'${name}' 티켓의 판매 종료 일시를 확인해주세요.`); until = d.toISOString(); }
            let id = /^[a-z0-9]{4,12}$/.test(String(x.id || '')) ? String(x.id) : '';
            while (!id || seen.has(id)) id = 't' + Math.random().toString(36).slice(2, 8);
            if (types.some(t => t.name === name)) return bad(`티켓 종류 이름이 겹칩니다: ${name}`);
            seen.add(id);
            types.push({ id, name, price, limit, until });
        }
        out.ticket_types = types.length ? types : null;
        if (types.length) out.price = Math.min(...types.map(t => t.price));
    }
    if (e.venue_address !== undefined) out.venue_address = String(e.venue_address || '').trim().slice(0, 500) || null; // 장소 상세설명(주소·찾아오는 길)
    if (e.venue_lat !== undefined || e.venue_lng !== undefined) {
        const lat = (e.venue_lat === null || e.venue_lat === undefined || e.venue_lat === '') ? null : Number(e.venue_lat);
        const lng = (e.venue_lng === null || e.venue_lng === undefined || e.venue_lng === '') ? null : Number(e.venue_lng);
        if (lat === null && lng === null) { out.venue_lat = null; out.venue_lng = null; }
        else if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return bad('장소 좌표가 올바르지 않습니다.');
        } else { out.venue_lat = lat; out.venue_lng = lng; }
    }
    return { fields: out };
}

const TICKET_TYPE_MAX = 6;
// 2026-12-31 마이그레이션(20261231_event_tiers_promo.sql) 전의 DB — 새 칸·새 함수가 없다는 응답인지
const NEW_COLS = ['sales_close_at', 'ticket_types'];
const missingNewCol = (txt) => NEW_COLS.find(c => String(txt || '').includes(c)) || '';
const NOT_READY = '이 기능은 아직 준비 중입니다. 운영진에게 문의해주세요.';
// 새 칸이 없는 DB 에는 빈 값(null)인 새 칸을 빼고 다시 보낸다. 값이 있는데 칸이 없으면 준비 중 안내.
async function writeEvent(env, path, method, fields) {
    const send = (f) => sbFetch(env, path, { method, headers: { Prefer: 'return=representation' }, body: JSON.stringify(f) });
    let r = await send(fields);
    if (r.ok) return { r };
    const txt = await r.text().catch(() => '');
    if (!missingNewCol(txt)) return { r, txt };
    if (NEW_COLS.some(c => fields[c] !== undefined && fields[c] !== null)) return { notReady: true, txt };
    const f2 = { ...fields }; NEW_COLS.forEach(c => delete f2[c]);
    r = await send(f2);
    return r.ok ? { r } : { r, txt: await r.text().catch(() => '') };
}
// 예매 마감이 공연·오픈 시각과 맞는지
function salesCloseProblem(close, starts, open) {
    if (!close) return '';
    if (new Date(close) > new Date(starts)) return '예매 마감 일시는 공연 일시보다 늦을 수 없습니다.';
    if (open && new Date(close) <= new Date(open)) return '예매 마감 일시는 예매 오픈 일시보다 뒤여야 합니다.';
    return '';
}
// 코드 한 개의 할인 적용 — DB 함수(book_event_ticket_v2)와 같은 계산
function promoUnit(price, promo) {
    if (!promo) return price;
    if (promo.kind === 'free') return 0;
    if (promo.kind === 'percent') return Math.max(price - Math.floor(price * Math.min(promo.value, 100) / 100), 0);
    return Math.max(price - promo.value, 0);
}
const normPromo = (v) => { const c = String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^[A-Z0-9]{4,16}$/.test(c) ? c : ''; };
const promoLabel = (p) => p.kind === 'free' ? '초대권 (무료)' : p.kind === 'percent' ? `${p.value}% 할인` : `${Number(p.value).toLocaleString()}원 할인`;

const BOOK_ERR = {
    not_found: [404, '공연을 찾을 수 없습니다.'],
    closed:    [409, '예매가 마감된 공연입니다.'],
    started:   [409, '이미 시작된 공연입니다.'],
    bad_qty:   [400, '예매 가능한 매수를 초과했습니다.'],
    duplicate: [409, '이미 이 공연에 예매된 전화번호입니다. "내 티켓 조회"에서 확인해주세요.'],
    sales_closed: [409, '예매가 마감된 공연입니다.'],
    need_type: [400, '티켓 종류를 골라주세요.'],
    bad_type:  [400, '고른 티켓 종류를 찾을 수 없습니다. 새로고침 후 다시 시도해주세요.'],
    type_closed: [409, '이 티켓 종류는 판매가 끝났습니다.'],
    bad_promo: [400, '코드를 확인해주세요.'],
    promo_expired: [409, '사용 기간이 지난 코드입니다.'],
};

export async function onRequest(context) {
    const { request, env } = context;
    const corsHeaders = corsFor(request.headers.get('Origin'));
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
        status, headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
    const fail = (status, error, message) => json({ ok: false, error, message }, status);

    if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

    // GET: 셀프 진단 (PII 없음)
    if (request.method === 'GET') {
        const out = { 시각: new Date().toISOString() };
        try {
            out.환경변수_SUPABASE = !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
            if (out.환경변수_SUPABASE) {
                const ev = await sbFetch(env, 'events?select=id&limit=1');
                out.events_테이블 = ev.ok;
                if (!ev.ok) out.events_오류 = (await ev.text().catch(() => '')).slice(0, 200);
                const tk = await sbFetch(env, 'event_tickets?select=id&limit=1');
                out.event_tickets_테이블 = tk.ok;
                const st = await sbFetch(env, 'event_ticket_seats?select=code&limit=1');
                out.event_ticket_seats_테이블 = st.ok; // 20260823 마이그레이션 확인용
                // 존재하지 않는 uuid로 RPC 존재 여부만 확인 (부작용 없음)
                const rpc = await sbFetch(env, 'rpc/book_event_ticket', {
                    method: 'POST',
                    body: JSON.stringify({ p_event_id: '00000000-0000-4000-8000-000000000000', p_name: 'x', p_phone: '01000000000', p_qty: 1, p_code: 'AAAAAA' }),
                });
                out.book_rpc = rpc.ok;
                if (!rpc.ok) out.rpc_오류 = (await rpc.text().catch(() => '')).slice(0, 200);
            }
        } catch (e) {
            out.진단_오류 = String(e && e.message || e);
        }
        return json(out);
    }

    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });

    try {
        const body = await request.json().catch(() => ({}));
        const action = String(body.action || '');
        if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return fail(500, 'env', '서버 설정 오류입니다.');

        // ── 공개: 예매 ─────────────────────────────────────────────
        if (action === 'book') {
            const name = String(body.name || '').trim();
            const phone = normPhone(body.phone);
            const qty = parseInt(body.qty, 10);
            if (!isUuid(body.event_id)) return fail(400, 'bad_event', '공연 정보가 올바르지 않습니다.');
            if (!name || name.length > 40) return fail(400, 'bad_name', '이름을 확인해주세요.');
            if (!phone) return fail(400, 'bad_phone', '휴대폰 번호를 확인해주세요.');
            if (!Number.isInteger(qty) || qty < 1 || qty > 10) return fail(400, 'bad_qty', '매수를 확인해주세요.');

            // 답변 정규화 — 신형 answers([{q,a}]) 우선, 구형 answer(단일 문자열) 폴백
            let answers = [];
            if (Array.isArray(body.answers)) {
                answers = body.answers.slice(0, 5).map(x => ({
                    q: String((x && x.q) || '').trim().slice(0, 200),
                    a: String((x && x.a) || '').trim().slice(0, 300),
                }));
            } else if (body.answer) {
                answers = [{ q: '', a: String(body.answer).trim().slice(0, 300) }];
            }
            // 티켓 종류 · 초대/할인 코드(2026-12-31) — 검사는 DB 함수 book_event_ticket_v2 가 공연 행 잠금 안에서 한다
            const typeId = /^[a-z0-9]{4,12}$/.test(String(body.type_id || '')) ? String(body.type_id) : '';
            const promoRaw = String(body.promo || '').trim();
            const promo = normPromo(promoRaw);
            if (promoRaw && !promo) return fail(400, 'bad_promo', '코드를 확인해주세요.');
            if (promo && await promoTryLimited(env, request)) return fail(429, 'too_many', PROMO_LIMIT_MSG);
            let evHasTypes = false, useV2 = true;
            // 공연 시작 시간이 지나면 예매 자동 마감 + 필수 질문 답변 검증 (서버에서도 차단)
            const evr = await sbFetch(env, `events?id=eq.${body.event_id}&select=*&limit=1`);
            if (evr.ok) {
                const [ev0] = await evr.json();
                if (ev0 && new Date(ev0.starts_at) <= new Date()) {
                    return fail(409, 'started', '공연이 시작되어 예매가 마감되었습니다.');
                }
                if (ev0 && ev0.sales_open_at && new Date(ev0.sales_open_at) > new Date()) {
                    return fail(409, 'not_open', '아직 예매 오픈 전입니다.');
                }
                if (ev0 && ev0.sales_close_at && new Date(ev0.sales_close_at) <= new Date()) {
                    return fail(409, 'sales_closed', '예매가 마감된 공연입니다.');
                }
                evHasTypes = !!(ev0 && Array.isArray(ev0.ticket_types) && ev0.ticket_types.length);
                const evQs = ev0 && Array.isArray(ev0.booking_questions) && ev0.booking_questions.length
                    ? ev0.booking_questions
                    : (ev0 && ev0.booking_question ? [{ q: ev0.booking_question, required: !!ev0.booking_question_required }] : []);
                for (let i = 0; i < evQs.length; i++) {
                    if (evQs[i] && evQs[i].required && !(answers[i] && answers[i].a)) {
                        return fail(400, 'need_answer', `'${evQs[i].q}' 질문에 답변을 입력해주세요.`);
                    }
                }
            }
            const answerStored = answers.filter(x => x.a);

            for (let attempt = 0; attempt < 5; attempt++) {
                const base = { p_event_id: body.event_id, p_name: name, p_phone: phone, p_qty: qty, p_code: newCode() };
                let r = useV2
                    ? await sbFetch(env, 'rpc/book_event_ticket_v2', { method: 'POST', body: JSON.stringify({ ...base, p_type_id: typeId || null, p_promo: promo || null }) })
                    : await sbFetch(env, 'rpc/book_event_ticket', { method: 'POST', body: JSON.stringify(base) });
                if (useV2 && !r.ok) {
                    // 새 함수가 아직 없는 DB(마이그레이션 전) — 종류·코드 없는 예매는 종전 함수로
                    const txt = await r.text().catch(() => '');
                    if (r.status === 404 || /PGRST202|book_event_ticket_v2/.test(txt)) {
                        if (typeId || promo || evHasTypes) return fail(409, 'not_ready', NOT_READY);
                        useV2 = false;
                        r = await sbFetch(env, 'rpc/book_event_ticket', { method: 'POST', body: JSON.stringify(base) });
                    } else {
                        return json({ ok: false, error: 'db', message: '예매 처리 중 오류가 발생했습니다.', detail: txt.slice(0, 300) }, 502);
                    }
                }
                if (!r.ok) {
                    return json({ ok: false, error: 'db', message: '예매 처리 중 오류가 발생했습니다.',
                        detail: (await r.text().catch(() => '')).slice(0, 300) }, 502);
                }
                const out = await r.json();
                if (out.ok) {
                    // 호스트 설정 질문에 대한 답변 저장 — [{q,a}] JSON (RPC는 좌석 정합만 담당)
                    if (answerStored.length && out.ticket && out.ticket.id) {
                        const answerJson = JSON.stringify(answerStored);
                        await sbFetch(env, `event_tickets?id=eq.${out.ticket.id}`, {
                            method: 'PATCH', body: JSON.stringify({ answer: answerJson }) }).catch(() => {});
                        out.ticket.answer = answerJson;
                    }
                    const seats = await ensureSeats(env, out.ticket); // 매수별 QR — 좌석 코드 발급
                    return json({ ok: true, ticket: out.ticket, event: out.event, seats });
                }
                if (out.error === 'code_collision') continue; // 새 코드로 재시도
                if (out.error === 'type_sold_out') {
                    return json({ ok: false, error: 'type_sold_out', remaining: out.remaining,
                        message: out.remaining > 0 ? `이 티켓 종류는 ${out.remaining}매만 남았습니다.` : '이 티켓 종류는 매진되었습니다.' }, 409);
                }
                if (out.error === 'promo_used_up') {
                    return json({ ok: false, error: 'promo_used_up', remaining: out.remaining,
                        message: out.remaining > 0 ? `이 코드는 ${out.remaining}매까지만 쓸 수 있습니다.` : '이미 모두 사용된 코드입니다.' }, 409);
                }
                if (out.error === 'sold_out') {
                    return json({ ok: false, error: 'sold_out', remaining: out.remaining,
                        message: out.remaining > 0 ? `남은 자리가 부족합니다. (잔여 ${out.remaining}석)` : '아쉽지만 매진되었습니다.' }, 409);
                }
                const [st, msg] = BOOK_ERR[out.error] || [502, '예매 처리 중 오류가 발생했습니다.'];
                return fail(st, out.error, msg);
            }
            return fail(502, 'code_collision', '예매번호 생성에 실패했습니다. 다시 시도해주세요.');
        }

        // ── 공개: 초대/할인 코드 확인(예매 전 금액 미리보기) — 실제 적용·수량 검사는 예매 때 DB 함수가 다시 한다
        if (action === 'promo_check') {
            if (!isUuid(body.event_id)) return fail(400, 'bad_event', '공연 정보가 올바르지 않습니다.');
            const code = normPromo(body.code);
            if (!code) return fail(400, 'bad_promo', '코드를 확인해주세요.');
            if (await promoTryLimited(env, request)) return fail(429, 'too_many', PROMO_LIMIT_MSG);
            const pr = await sbFetch(env, `event_promos?event_id=eq.${body.event_id}&code=eq.${code}&select=code,kind,value,max_uses,expires_at&limit=1`);
            if (!pr.ok) return fail(pr.status === 404 ? 409 : 502, pr.status === 404 ? 'not_ready' : 'db', pr.status === 404 ? NOT_READY : '코드를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.');
            const [p] = await pr.json();
            if (!p) return fail(404, 'bad_promo', '코드를 확인해주세요.');
            if (p.expires_at && new Date(p.expires_at) <= new Date()) return fail(409, 'promo_expired', '사용 기간이 지난 코드입니다.');
            let remaining = null;
            if (p.max_uses != null) {
                const ur = await sbFetch(env, `event_tickets?event_id=eq.${body.event_id}&promo_code=eq.${code}&status=in.(pending_payment,confirmed)&select=qty`);
                const used = ur.ok ? (await ur.json()).reduce((n, t) => n + (t.qty || 0), 0) : 0;
                remaining = Math.max(p.max_uses - used, 0);
                if (remaining <= 0) return fail(409, 'promo_used_up', '이미 모두 사용된 코드입니다.');
            }
            return json({ ok: true, promo: { code: p.code, kind: p.kind, value: p.value, label: promoLabel(p), remaining } });
        }

        // ── 공개: 예매 조회 ────────────────────────────────────────
        if (action === 'lookup') {
            const code = normCode(body.code);
            const phone = normPhone(body.phone);
            if (!code || !phone) return fail(400, 'bad_input', '예매번호와 휴대폰 번호를 확인해주세요.');
            const t = await findTicketByCodePhone(env, code, phone);
            if (!t) return fail(404, 'not_found', '일치하는 예매가 없습니다. 예매번호와 전화번호를 확인해주세요.');
            const { events: ev, ...ticket } = t;
            const seats = await ensureSeats(env, ticket); // 매수별 QR — 과거 예매도 여기서 좌석 보충
            return json({ ok: true, ticket, event: ev, seats, transfers: await listTransfers(env, ticket.id) });
        }

        // ── 공개: 관객 직접 취소 ───────────────────────────────────
        if (action === 'cancel') {
            const code = normCode(body.code);
            const phone = normPhone(body.phone);
            if (!code || !phone) return fail(400, 'bad_input', '예매번호와 휴대폰 번호를 확인해주세요.');
            const t = await findTicketByCodePhone(env, code, phone);
            if (!t) return fail(404, 'not_found', '일치하는 예매가 없습니다.');
            if (t.checked_in_at) return fail(409, 'checked_in', '이미 입장 처리된 티켓은 취소할 수 없습니다.');
            if (t.events && new Date(t.events.starts_at) <= new Date()) {
                return fail(409, 'started', '공연 시작 후에는 취소할 수 없습니다. 호스트에게 문의해주세요.');
            }
            // 양도받은 티켓(예매 단위·합쳐진 좌석)은 받는 사람이 직접 취소 불가 — 환불은 호스트와 (2026-10-20)
            if (t.transferred_from_name) return fail(409, 'transferred', '양도받은 티켓은 직접 취소할 수 없어요. 호스트에게 문의해주세요.');
            try {
                const { events: _e, ...tk } = t;
                if ((await ensureSeats(env, tk)).some(s => !s.cancelled_at && s.transferred_from_name)) return fail(409, 'transferred', '양도받은 티켓이 포함되어 있어 직접 취소할 수 없어요. 호스트에게 문의해주세요.');
            } catch (_) { /* 좌석 조회 실패는 취소를 막지 않는다 */ }
            // 조건부 PATCH — 이미 취소된 건은 갱신 0행 → 409
            const r = await sbFetch(env,
                `event_tickets?id=eq.${t.id}&status=in.(pending_payment,confirmed)&checked_in_at=is.null`,
                { method: 'PATCH', headers: { Prefer: 'return=representation' },
                  body: JSON.stringify({ status: 'cancelled', cancelled_at: new Date().toISOString(), cancelled_by: 'buyer' }) });
            if (!r.ok) return json({ ok: false, error: 'db', message: '취소 처리 중 오류가 발생했습니다.',
                detail: (await r.text().catch(() => '')).slice(0, 300) }, 502);
            const rows = await r.json().catch(() => []);
            if (!Array.isArray(rows) || rows.length === 0) return fail(409, 'not_cancellable', '취소할 수 없는 상태입니다.');
            await voidPendingTransfers(env, t.id);
            return json({ ok: true, ticket: rows[0] });
        }

        // ── 공개: 티켓 1장(좌석) 부분 취소 — 예: 3장 중 1장만 취소 ──────
        if (action === 'cancel_seat') {
            const code = normCode(body.code);
            const phone = normPhone(body.phone);
            if (!code || !phone) return fail(400, 'bad_input', '티켓 코드와 휴대폰 번호를 확인해주세요.');
            const ssel = '*,event_tickets(*,events(id,title,starts_at))';
            const r = await sbFetch(env, `event_ticket_seats?code=eq.${code}&select=${encodeURIComponent(ssel)}&limit=1`);
            if (!r.ok) return fail(502, 'db', '조회에 실패했습니다.');
            const [seat] = await r.json();
            const t = seat && seat.event_tickets;
            if (!t || t.buyer_phone !== phone) return fail(404, 'not_found', '일치하는 예매가 없습니다.');
            if (t.events && new Date(t.events.starts_at) <= new Date()) {
                return fail(409, 'started', '공연 시작 후에는 취소할 수 없습니다. 호스트에게 문의해주세요.');
            }
            const out = await cancelSeatFlow(env, seat, t, 'buyer');
            return json(out.body, out.status);
        }

        // ── 공개: 티켓 양도(링크 방식, 2026-10-20) ─────────────────────────────
        // 규칙: 입금 확정(confirmed)·공연 전·미입장·미취소 좌석만. 링크는 48시간·1회용. 받는 사람이 이름·연락처를 넣으면 그 사람 명의 예매로 —
        //   원 예매에 다른 활성 좌석이 남으면 새 예매(1매·confirmed)로 분리(+원 qty −1) / 마지막 1장이면 원 예매 명의·예매번호를 통째로 변경 /
        //   같은 공연에 받는 사람의 활성 예매가 있으면 그 예매에 좌석 합침(qty +1). 좌석 코드는 재발급(원 QR 무효). 양도받은 좌석은 받는 사람이 직접 취소 불가.
        if (action === 'create_transfer' || action === 'cancel_transfer') {
            const code = normCode(body.code), phone = normPhone(body.phone), seatCode = normCode(body.seat_code);
            if (!code || !phone || !seatCode) return fail(400, 'bad_input', '예매번호·휴대폰 번호·티켓 코드를 확인해주세요.');
            const t = await findTicketByCodePhone(env, code, phone);
            if (!t) return fail(404, 'not_found', '일치하는 예매가 없습니다.');
            if (action === 'cancel_transfer') {
                const r = await sbFetch(env, `event_ticket_transfers?ticket_id=eq.${t.id}&seat_code=eq.${seatCode}&status=eq.pending`, {
                    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'cancelled', cancelled_at: new Date().toISOString() }) });
                if (!r.ok) return fail(502, 'db', '취소 처리 중 오류가 발생했습니다.');
                if (!(await r.json().catch(() => [])).length) return fail(404, 'no_transfer', '대기 중인 양도 링크가 없습니다.');
                return json({ ok: true, transfers: await listTransfers(env, t.id) });
            }
            if (t.status !== 'confirmed') return fail(409, 'not_confirmed', '입금이 확정된 뒤에 양도할 수 있어요.');
            if (t.events && new Date(t.events.starts_at) <= new Date()) return fail(409, 'started', '공연 시작 후에는 양도할 수 없어요.');
            const { events: _ev, ...ticket } = t;
            const seat = (await ensureSeats(env, ticket)).find(x => x.code === seatCode);
            if (!seat) return fail(404, 'no_seat', '이 예매의 티켓이 아닙니다.');
            if (seat.cancelled_at) return fail(409, 'seat_cancelled', '취소된 티켓은 양도할 수 없어요.');
            if (seat.checked_in_at) return fail(409, 'checked_in', '입장한 티켓은 양도할 수 없어요.');
            if ((await listTransfers(env, t.id)).some(x => x.seat_code === seatCode && x.status === 'pending')) {
                return fail(409, 'pending', '이미 양도 링크가 있어요. 취소한 뒤 다시 만들어 주세요.');
            }
            const token = newToken();
            const expiresAt = new Date(Date.now() + TRANSFER_TTL_MS).toISOString();
            const ins = await sbFetch(env, 'event_ticket_transfers', { method: 'POST', headers: { Prefer: 'return=representation' },
                body: JSON.stringify({ event_id: t.event_id, ticket_id: t.id, seat_code: seatCode, seat_no: seat.seat_no, token_hash: await sha256Hex(token), from_name: t.buyer_name, expires_at: expiresAt }) });
            if (!ins.ok) return json({ ok: false, error: 'db', message: '양도 링크를 만들지 못했습니다. 잠시 후 다시 시도해주세요.',
                detail: (await ins.text().catch(() => '')).slice(0, 200) }, 502); // 20261020 마이그레이션 미실행이면 여기서 실패
            return json({ ok: true, token, expires_at: expiresAt, seat_no: seat.seat_no, transfers: await listTransfers(env, t.id) });
        }
        if (action === 'transfer_info' || action === 'claim_transfer') {
            const token = normToken(body.token);
            if (!token) return fail(400, 'bad_token', '유효하지 않은 양도 링크입니다.');
            const sel = '*,events(id,title,host_name,venue,starts_at,price,bank_info,status)';
            const tr0 = await sbFetch(env, `event_ticket_transfers?token_hash=eq.${await sha256Hex(token)}&select=${encodeURIComponent(sel)}&limit=1`);
            if (!tr0.ok) return fail(502, 'db', '양도 정보를 확인하지 못했습니다.');
            const [tr] = await tr0.json();
            if (!tr) return fail(404, 'not_found', '유효하지 않은 양도 링크입니다.');
            const ev = tr.events || {};
            const pub = { id: ev.id, title: ev.title, host_name: ev.host_name, venue: ev.venue, starts_at: ev.starts_at, price: ev.price };
            const info = (status) => json({ ok: true, status, event: pub, from_name: maskName(tr.from_name), seat_no: tr.seat_no, expires_at: tr.expires_at });
            const isInfo = action === 'transfer_info';
            if (tr.status !== 'pending') return isInfo ? info(tr.status) : fail(409, 'used', tr.status === 'claimed' ? '이미 양도가 완료된 링크입니다.' : '취소된 양도 링크입니다.');
            if (new Date(tr.expires_at).getTime() < Date.now()) return isInfo ? info('expired') : fail(409, 'expired', '만료된 양도 링크입니다. 양도하는 분께 새 링크를 요청해주세요.');
            if (ev.starts_at && new Date(ev.starts_at) <= new Date()) return isInfo ? info('started') : fail(409, 'started', '공연이 시작되어 양도할 수 없습니다.');
            // 원 예매·좌석이 아직 유효한지(취소·입장·입금 취소 등)
            const or = await sbFetch(env, `event_tickets?id=eq.${tr.ticket_id}&select=*`);
            const [origin] = or.ok ? await or.json() : [];
            const sr = await sbFetch(env, `event_ticket_seats?code=eq.${tr.seat_code}&ticket_id=eq.${tr.ticket_id}&select=*`);
            const [seat] = sr.ok ? await sr.json() : [];
            if (!(origin && origin.status === 'confirmed' && seat && !seat.cancelled_at && !seat.checked_in_at)) {
                return isInfo ? info('unavailable') : fail(409, 'unavailable', '이 티켓은 더 이상 양도할 수 없는 상태입니다. (취소·입장 등)');
            }
            if (isInfo) return info('pending');

            // ── 수락 ──
            const name = String(body.name || '').trim();
            const phone = normPhone(body.phone);
            if (!name || name.length > 40) return fail(400, 'bad_name', '이름을 확인해주세요.');
            if (!phone) return fail(400, 'bad_phone', '휴대폰 번호를 확인해주세요.');
            if (origin.buyer_phone === phone) return fail(409, 'self', '본인 예매는 양도받을 수 없어요.');
            const nowIso = new Date().toISOString();
            // 토큰 선점 — pending 조건부 PATCH 로 두 사람이 동시에 받는 일을 막는다
            const lock = await sbFetch(env, `event_ticket_transfers?id=eq.${tr.id}&status=eq.pending`, {
                method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'claimed', claimed_at: nowIso, to_name: name }) });
            if (!lock.ok || !(await lock.json().catch(() => [])).length) return fail(409, 'used', '방금 다른 분이 받았거나 취소된 링크입니다.');
            const revert = () => sbFetch(env, `event_ticket_transfers?id=eq.${tr.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'pending', claimed_at: null, to_name: null }) }).catch(() => {});
            const conflict = async () => { await revert(); return fail(409, 'conflict', '티켓 상태가 바뀌어 양도하지 못했습니다. 다시 시도해주세요.'); };
            const code = newCode();
            const moved = { transferred_from_name: origin.buyer_name };
            const seatMove = (patch) => sbFetch(env, `event_ticket_seats?code=eq.${tr.seat_code}&ticket_id=eq.${origin.id}&cancelled_at=is.null&checked_in_at=is.null`, {
                method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ code, ...moved, ...patch }) });
            const activeCnt = (await ensureSeats(env, origin)).filter(x => !x.cancelled_at).length;
            const exr = await sbFetch(env, `event_tickets?event_id=eq.${origin.event_id}&buyer_phone=eq.${phone}&status=in.(pending_payment,confirmed)&select=*&limit=1`);
            const [ex] = exr.ok ? await exr.json() : [];
            let targetId;
            if (ex) {
                // 받는 사람의 기존 예매에 좌석 합치기
                const seatNo = (await ensureSeats(env, ex)).reduce((m, x) => Math.max(m, x.seat_no), 0) + 1;
                const mv = await seatMove({ ticket_id: ex.id, seat_no: seatNo });
                if (!mv.ok || !(await mv.json().catch(() => [])).length) return conflict();
                const mergePatch = { qty: Math.min(10, ex.qty + 1) };
                if (ex.unit_price != null && origin.unit_price != null && ex.unit_price !== origin.unit_price) {
                    mergePatch.unit_price = Math.round((ex.unit_price * ex.qty + origin.unit_price) / (ex.qty + 1)); // 확정 매출 합계를 지키기 위한 평균
                }
                await sbFetch(env, `event_tickets?id=eq.${ex.id}`, { method: 'PATCH', body: JSON.stringify(mergePatch) }).catch(() => {});
                // 종류가 다른 예매로 들어간 좌석은 「처음 팔린 종류」를 좌석에 남긴다(종류별 수량 집계용 — 이미 적혀 있으면 그대로, 칸이 없는 DB 면 조용히 실패)
                if (origin.type_id && origin.type_id !== (ex.type_id || null)) {
                    await sbFetch(env, `event_ticket_seats?code=eq.${code}&ticket_id=eq.${ex.id}&type_id=is.null`, { method: 'PATCH', body: JSON.stringify({ type_id: origin.type_id }) }).catch(() => {});
                }
                await decrementQtyForTransfer(env, origin.id, activeCnt <= 1);
                targetId = ex.id;
            } else if (activeCnt <= 1) {
                // 마지막 1장 → 예매 통째 명의 변경 + 예매번호·QR 재발급
                const up = await sbFetch(env, `event_tickets?id=eq.${origin.id}&status=eq.confirmed`, {
                    method: 'PATCH', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ buyer_name: name, buyer_phone: phone, code, transferred_at: nowIso, ...moved }) });
                if (!up.ok || !(await up.json().catch(() => [])).length) return conflict();
                await sbFetch(env, `event_ticket_seats?code=eq.${tr.seat_code}&ticket_id=eq.${origin.id}`, { method: 'PATCH', body: JSON.stringify({ code, seat_no: 1, ...moved }) }).catch(() => {});
                targetId = origin.id;
            } else {
                // 분리: 받는 사람 명의 새 예매(1매·confirmed) → 좌석 이동 → 원 예매 qty −1
                const nt = await sbFetch(env, 'event_tickets', { method: 'POST', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ event_id: origin.event_id, code, buyer_name: name, buyer_phone: phone, qty: 1, status: 'confirmed', confirmed_at: nowIso,
                        transferred_from: origin.id, transferred_at: nowIso, ...moved,
                        ...(origin.unit_price != null ? { unit_price: origin.unit_price, type_id: origin.type_id || null, type_name: origin.type_name || null } : {}) }) });
                const [created] = nt.ok ? await nt.json().catch(() => []) : [];
                if (!created) { await revert(); return json({ ok: false, error: 'db', message: '양도 처리 중 오류가 발생했습니다. 다시 시도해주세요.', detail: (await nt.text().catch(() => '')).slice(0, 200) }, 502); }
                const mv = await seatMove({ ticket_id: created.id, seat_no: 1 });
                if (!mv.ok || !(await mv.json().catch(() => [])).length) {
                    await sbFetch(env, `event_tickets?id=eq.${created.id}`, { method: 'DELETE' }).catch(() => {});
                    return conflict();
                }
                await decrementQtyForTransfer(env, origin.id, false);
                targetId = created.id;
            }
            await sbFetch(env, `event_ticket_transfers?id=eq.${tr.id}`, { method: 'PATCH', body: JSON.stringify({ to_ticket_id: targetId }) }).catch(() => {});
            const fr = await sbFetch(env, `event_tickets?id=eq.${targetId}&select=*`);
            const [tk] = fr.ok ? await fr.json() : [];
            if (!tk) return fail(502, 'db', '양도는 처리됐지만 티켓을 불러오지 못했습니다. 「내 티켓 조회」에서 확인해주세요.');
            return json({ ok: true, ticket: tk, event: { ...pub, bank_info: ev.bank_info, status: ev.status }, seats: await ensureSeats(env, tk), transfers: await listTransfers(env, tk.id) });
        }

        // ── 호스트 액션 (카카오 토큰 검증 필수) ────────────────────
        const HOST_ACTIONS = ['host_me', 'create_team', 'update_team', 'list_members', 'remove_member',
            'create_invite', 'accept_invite', 'create_event', 'update_event', 'set_event_status',
            'my_events', 'attendees', 'list_promos', 'create_promo', 'delete_promo', 'confirm_payment', 'revert_payment', 'host_cancel', 'checkin', 'uncheckin', 'host_cancel_seat', 'delete_event',
            'create_event_invite', 'event_invite_info', 'accept_event_invite', 'remove_co_team', 'lookup_invite'];
        if (HOST_ACTIONS.includes(action)) {
            const kk = await verifyKakao(body.kakao_token);
            if (!kk) return fail(401, 'auth', '카카오 로그인이 만료되었습니다. 다시 로그인해주세요.');
            const kakaoId = kk.id;
            const isAdmin = kakaoId === ADMIN_KAKAO_ID;
            // 포스터 URL 은 우리 스토리지만: 호스트 업로드(community-images/events/) 또는 포스터 꾸미기 작품 미리보기(wappen/previews/)
            const POSTER_PREFIXES = ['community-images/events/', 'wappen/previews/'];
            const posterOk = (u) => !u || POSTER_PREFIXES.some(pre => String(u).startsWith(`${env.SUPABASE_URL}/storage/v1/object/public/${pre}`));
            // 팀 대상 액션 공통 게이트 — needOwner=true면 owner(또는 ADMIN)만
            const requireTeam = async (hostId, needOwner) => {
                if (!isUuid(hostId)) return { err: [400, 'bad_team', '팀 정보가 올바르지 않습니다.'] };
                if (isAdmin) return { role: 'owner' };
                const m = await getMembership(env, hostId, kakaoId);
                if (!m) return { err: [403, 'not_member', '이 팀의 멤버가 아닙니다.'] };
                if (needOwner && m.role !== 'owner') return { err: [403, 'not_team_owner', '팀 소유자만 할 수 있습니다.'] };
                return { role: m.role };
            };

            if (action === 'host_me') {
                const teams = await getMyTeams(env, kakaoId);
                return json({ ok: true, teams, is_admin: isAdmin });
            }

            if (action === 'create_team' || action === 'update_team') {
                const name = String(body.name || '').trim();
                if (!name || name.length > 40) return fail(400, 'bad_name', '팀 이름을 확인해주세요. (40자 이내)');
                const bio = String(body.bio || '').trim().slice(0, 500) || null;
                const sns = String(body.sns || '').trim().slice(0, 200) || null;
                // 로고는 우리 스토리지 업로드 산출물만 허용
                if (body.logo_url && !String(body.logo_url).startsWith(`${env.SUPABASE_URL}/storage/v1/object/public/community-images/`)) {
                    return fail(400, 'bad_logo', '로고 이미지가 올바르지 않습니다.');
                }
                const logo_url = body.logo_url ? String(body.logo_url) : null;
                if (action === 'create_team') {
                    const r = await sbFetch(env, 'event_hosts', {
                        method: 'POST', headers: { Prefer: 'return=representation' },
                        body: JSON.stringify({ kakao_id: kakaoId, name, bio, sns, logo_url }),
                    });
                    if (!r.ok) return json({ ok: false, error: 'db', message: '팀 생성에 실패했습니다.',
                        detail: (await r.text().catch(() => '')).slice(0, 300) }, 502);
                    const [team] = await r.json();
                    const mr = await sbFetch(env, 'event_host_members', {
                        method: 'POST', body: JSON.stringify({ host_id: team.id, kakao_id: kakaoId, name: kk.nickname || null, role: 'owner' }),
                    });
                    if (!mr.ok) return fail(502, 'db', '팀 멤버십 생성에 실패했습니다.');
                    return json({ ok: true, team: { ...team, my_role: 'owner' } });
                }
                const gate = await requireTeam(body.host_id, true);
                if (gate.err) return fail(...gate.err);
                const r = await sbFetch(env, `events?host_id=eq.${body.host_id}`, {
                    method: 'PATCH', body: JSON.stringify({ host_name: name }),
                });
                if (!r.ok) { /* host_name 동기화 실패는 치명적이지 않음 */ }
                const tr = await sbFetch(env, `event_hosts?id=eq.${body.host_id}`, {
                    method: 'PATCH', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ name, bio, sns, logo_url }),
                });
                if (!tr.ok) return fail(502, 'db', '팀 수정에 실패했습니다.');
                const [team] = await tr.json();
                return json({ ok: true, team: { ...team, my_role: gate.role } });
            }

            if (action === 'list_members') {
                const gate = await requireTeam(body.host_id, false);
                if (gate.err) return fail(...gate.err);
                const r = await sbFetch(env, `event_host_members?host_id=eq.${body.host_id}&select=kakao_id,name,role,created_at&order=created_at.asc`);
                if (!r.ok) return fail(502, 'db', '멤버 조회에 실패했습니다.');
                return json({ ok: true, members: await r.json(), my_role: gate.role, my_kakao_id: kakaoId });
            }

            if (action === 'remove_member') {
                const gate = await requireTeam(body.host_id, true);
                if (gate.err) return fail(...gate.err);
                const target = String(body.member_kakao_id || '');
                if (!target) return fail(400, 'bad_member', '대상이 올바르지 않습니다.');
                // owner는 내보낼 수 없음(창설자 보호) — 조건부 DELETE
                const r = await sbFetch(env, `event_host_members?host_id=eq.${body.host_id}&kakao_id=eq.${encodeURIComponent(target)}&role=eq.member`, {
                    method: 'DELETE', headers: { Prefer: 'return=representation' },
                });
                if (!r.ok) return fail(502, 'db', '멤버 삭제에 실패했습니다.');
                const rows = await r.json().catch(() => []);
                if (!rows.length) return fail(409, 'not_removable', '팀 소유자는 내보낼 수 없습니다.');
                return json({ ok: true });
            }

            if (action === 'create_invite') {
                const gate = await requireTeam(body.host_id, true);
                if (gate.err) return fail(...gate.err);
                // 기존 토큰은 대체(취소) — 팀당 유효 토큰 1개
                await sbFetch(env, `event_host_invites?host_id=eq.${body.host_id}`, { method: 'DELETE' }).catch(() => {});
                const token = newInviteCode();
                const expires = new Date(Date.now() + 7 * 86400e3).toISOString();
                const r = await sbFetch(env, 'event_host_invites', {
                    method: 'POST', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ token, host_id: body.host_id, created_by: kakaoId, expires_at: expires }),
                });
                if (!r.ok) return fail(502, 'db', '초대 생성에 실패했습니다.');
                return json({ ok: true, token, expires_at: expires });
            }

            if (action === 'accept_invite') {
                const token = normCode(body.token);
                if (!token) return fail(400, 'bad_token', '초대 코드를 확인해주세요.');
                const sel = '*,event_hosts(id,name)';
                const r = await sbFetch(env, `event_host_invites?token=eq.${token}&select=${encodeURIComponent(sel)}&limit=1`);
                if (!r.ok) return fail(502, 'db', '초대 확인에 실패했습니다.');
                const [inv] = await r.json();
                if (!inv || !inv.event_hosts) return fail(404, 'not_found', '유효하지 않은 초대입니다. 호스트에게 새 초대 링크를 요청해주세요.');
                if (new Date(inv.expires_at) <= new Date()) return fail(409, 'expired', '만료된 초대입니다. 호스트에게 새 초대 링크를 요청해주세요.');
                const mr = await sbFetch(env, 'event_host_members?on_conflict=host_id,kakao_id', {
                    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
                    body: JSON.stringify({ host_id: inv.host_id, kakao_id: kakaoId, name: kk.nickname || null, role: 'member' }),
                });
                if (!mr.ok) return fail(502, 'db', '팀 합류에 실패했습니다.');
                return json({ ok: true, team: { id: inv.event_hosts.id, name: inv.event_hosts.name } });
            }

            if (action === 'create_event') {
                const gate = await requireTeam(body.host_id, false);
                if (gate.err) return fail(...gate.err);
                const hr = await sbFetch(env, `event_hosts?id=eq.${body.host_id}&select=*&limit=1`);
                if (!hr.ok) return fail(502, 'db', '팀 조회에 실패했습니다.');
                const [host] = await hr.json();
                if (!host) return fail(404, 'no_host', '팀을 찾을 수 없습니다. 먼저 팀을 등록해주세요.');
                const e = body.event || {};
                const v = validateEventFields(e, { partial: false });
                if (v.error) return fail(400, 'bad_event', v.error);
                if (!posterOk(e.poster_url)) return fail(400, 'bad_poster', '포스터 이미지가 올바르지 않습니다.');
                const fields = v.fields;
                if (fields.sales_open_at && new Date(fields.sales_open_at) >= new Date(fields.starts_at)) {
                    return fail(400, 'bad_sales_open', '예매 오픈 일시는 공연 일시보다 앞서야 합니다.');
                }
                const closeBad = salesCloseProblem(fields.sales_close_at, fields.starts_at, fields.sales_open_at);
                if (closeBad) return fail(400, 'bad_sales_close', closeBad);
                const anyPaid = fields.price > 0 || (fields.ticket_types || []).some(t => t.price > 0);
                if (anyPaid) {
                    fields.bank_info = String(e.bank_info || '').trim().slice(0, 120) || host.bank_info || null;
                    if (!fields.bank_info) return fail(400, 'need_bank', '유료 공연은 입금 계좌가 필요합니다.');
                } else {
                    fields.bank_info = null;
                }
                const w = await writeEvent(env, 'events', 'POST', { ...fields, poster_url: e.poster_url || null, host_id: host.id, host_name: host.name });
                if (w.notReady) return fail(409, 'not_ready', NOT_READY);
                const r = w.r;
                if (!r.ok) return json({ ok: false, error: 'db', message: '공연 등록에 실패했습니다.',
                    detail: String(w.txt || '').slice(0, 300) }, 502);
                const [ev] = await r.json();
                return json({ ok: true, event: ev });
            }

            if (action === 'update_event') {
                const { ev, err } = await getEventOwned(env, body.event_id, kakaoId);
                if (err) return fail(...err);
                const e = body.patch || {};
                const v = validateEventFields(e, { partial: true });
                if (v.error) return fail(400, 'bad_event', v.error);
                const fields = v.fields;
                // 이미 걸려 있는 포스터를 그대로 보내면 검사하지 않는다 — 운영자가 SQL 로 옮겨 넣은 지난 공연(사이트 /img/shows/ 포스터 등)도
                // 호스트 센터에서 다른 칸을 고칠 수 있게(2026-12-21). 새 URL 로 바꿀 때만 접두를 본다.
                if (e.poster_url !== undefined && (e.poster_url || null) !== (ev.poster_url || null)) {
                    if (!posterOk(e.poster_url)) return fail(400, 'bad_poster', '포스터 이미지가 올바르지 않습니다.');
                    fields.poster_url = e.poster_url || null;
                }
                if (fields.capacity !== undefined) {
                    const tr = await sbFetch(env, `event_tickets?event_id=eq.${ev.id}&status=in.(pending_payment,confirmed)&select=qty`);
                    const taken = tr.ok ? (await tr.json()).reduce((n, t) => n + (t.qty || 0), 0) : 0;
                    if (fields.capacity < taken) return fail(409, 'capacity_low', `이미 ${taken}석이 예매되어 정원을 그 아래로 줄일 수 없습니다.`);
                }
                const newPrice = fields.price !== undefined ? fields.price : ev.price;
                const newBank = fields.bank_info !== undefined ? fields.bank_info : ev.bank_info;
                const newTypes = fields.ticket_types !== undefined ? fields.ticket_types : ev.ticket_types;
                if ((newPrice > 0 || (newTypes || []).some(t => t.price > 0)) && !newBank) return fail(400, 'need_bank', '유료 공연은 입금 계좌가 필요합니다.');
                const newStarts = fields.starts_at !== undefined ? fields.starts_at : ev.starts_at;
                const newOpen = fields.sales_open_at !== undefined ? fields.sales_open_at : ev.sales_open_at;
                if (newOpen && new Date(newOpen) >= new Date(newStarts)) {
                    return fail(400, 'bad_sales_open', '예매 오픈 일시는 공연 일시보다 앞서야 합니다.');
                }
                const closeBad = salesCloseProblem(fields.sales_close_at !== undefined ? fields.sales_close_at : ev.sales_close_at, newStarts, newOpen);
                if (closeBad) return fail(400, 'bad_sales_close', closeBad);
                if (!Object.keys(fields).length) return fail(400, 'empty_patch', '수정할 내용이 없습니다.');
                fields.updated_at = new Date().toISOString();
                const w = await writeEvent(env, `events?id=eq.${ev.id}`, 'PATCH', fields);
                if (w.notReady) return fail(409, 'not_ready', NOT_READY);
                const r = w.r;
                if (!r.ok) return json({ ok: false, error: 'db', message: '공연 수정에 실패했습니다.',
                    detail: String(w.txt || '').slice(0, 300) }, 502);
                const [row] = await r.json();
                return json({ ok: true, event: row });
            }

            if (action === 'set_event_status') {
                const { ev, err } = await getEventOwned(env, body.event_id, kakaoId);
                if (err) return fail(...err);
                const st = String(body.status || '');
                if (!['published', 'closed', 'hidden'].includes(st)) return fail(400, 'bad_status', '상태 값이 올바르지 않습니다.');
                const r = await sbFetch(env, `events?id=eq.${ev.id}`, {
                    method: 'PATCH', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ status: st, updated_at: new Date().toISOString() }),
                });
                if (!r.ok) return fail(502, 'db', '상태 변경에 실패했습니다.');
                const [row] = await r.json();
                return json({ ok: true, event: row });
            }

            // 공연 삭제 — 주최팀만. 살아있는 예매가 있으면 불가(전부 취소 후에만).
            if (action === 'delete_event') {
                if (!isUuid(body.event_id)) return fail(400, 'bad_event', '공연 정보가 올바르지 않습니다.');
                const er = await sbFetch(env, `events?id=eq.${body.event_id}&select=id,host_id&limit=1`);
                if (!er.ok) return fail(502, 'db', '공연 조회에 실패했습니다.');
                const [ev] = await er.json();
                if (!ev) return fail(404, 'not_found', '공연을 찾을 수 없습니다.');
                if (!isAdmin && !(await getMembership(env, ev.host_id, kakaoId))) {
                    return fail(403, 'not_host_team', '공연 삭제는 주최팀만 할 수 있습니다.');
                }
                const tr = await sbFetch(env, `event_tickets?event_id=eq.${ev.id}&status=in.(pending_payment,confirmed)&select=id&limit=1`);
                if (!tr.ok) return fail(502, 'db', '예매 확인에 실패했습니다.');
                if ((await tr.json()).length) {
                    return fail(409, 'has_tickets', '예매가 있는 공연은 삭제할 수 없습니다. 예매자 관리에서 예매를 모두 취소한 뒤 삭제해주세요.');
                }
                // 취소된 예매 기록(좌석은 cascade) → 공연 순으로 삭제 (초대·공동팀은 events cascade)
                await sbFetch(env, `event_tickets?event_id=eq.${ev.id}`, { method: 'DELETE' }).catch(() => {});
                const dr = await sbFetch(env, `events?id=eq.${ev.id}`, {
                    method: 'DELETE', headers: { Prefer: 'return=representation' } });
                if (!dr.ok) return fail(502, 'db', '삭제에 실패했습니다.');
                if (!(await dr.json().catch(() => [])).length) return fail(404, 'not_found', '공연을 찾을 수 없습니다.');
                return json({ ok: true });
            }

            if (action === 'my_events') {
                let events;
                if (isAdmin && !body.host_id) {
                    const r = await sbFetch(env, 'events?select=*&order=starts_at.desc'); // 관리자 전체 보기
                    if (!r.ok) return fail(502, 'db', '공연 목록 조회에 실패했습니다.');
                    events = await r.json();
                } else {
                    const gate = await requireTeam(body.host_id, false);
                    if (gate.err) return fail(...gate.err);
                    const r = await sbFetch(env, `events?host_id=eq.${body.host_id}&select=*&order=starts_at.desc`);
                    if (!r.ok) return fail(502, 'db', '공연 목록 조회에 실패했습니다.');
                    events = await r.json();
                    // 이 팀이 '공동 관리팀'으로 초대된 공연도 함께 (co_hosted 플래그)
                    const cr = await sbFetch(env, `event_co_teams?host_id=eq.${body.host_id}&select=event_id`);
                    const coIds = cr.ok ? (await cr.json()).map(x => x.event_id) : [];
                    if (coIds.length) {
                        const er = await sbFetch(env, `events?id=in.(${coIds.join(',')})&select=*`);
                        if (er.ok) events = events.concat((await er.json()).map(e => ({ ...e, co_hosted: true })));
                    }
                    events.sort((a, b) => (a.starts_at < b.starts_at ? 1 : -1));
                }
                const stats = {};
                if (events.length) {
                    const ids = events.map(e => e.id).join(',');
                    let tr = await sbFetch(env, `event_tickets?event_id=in.(${ids})&select=event_id,qty,status,unit_price`);
                    if (!tr.ok) tr = await sbFetch(env, `event_tickets?event_id=in.(${ids})&select=event_id,qty,status`); // unit_price 칸이 없는 DB
                    if (tr.ok) {
                        const priceOf = Object.fromEntries(events.map(e => [e.id, e.price || 0]));
                        for (const t of await tr.json()) {
                            const s = stats[t.event_id] || (stats[t.event_id] = { taken: 0, pending: 0, confirmed: 0, checked_in: 0, sales: 0 });
                            if (t.status === 'pending_payment') { s.pending += t.qty; s.taken += t.qty; }
                            else if (t.status === 'confirmed') { s.confirmed += t.qty; s.taken += t.qty; s.sales = (s.sales || 0) + t.qty * (t.unit_price != null ? t.unit_price : (priceOf[t.event_id] || 0)); }
                        }
                    }
                    // 입장 수는 좌석 단위 체크인 기준
                    const sq = 'checked_in_at,event_tickets!inner(event_id)';
                    const sr = await sbFetch(env, `event_ticket_seats?select=${encodeURIComponent(sq)}&checked_in_at=not.is.null&event_tickets.event_id=in.(${ids})`);
                    if (sr.ok) {
                        for (const s of await sr.json()) {
                            const eid = s.event_tickets && s.event_tickets.event_id;
                            if (!eid) continue;
                            (stats[eid] || (stats[eid] = { taken: 0, pending: 0, confirmed: 0, checked_in: 0 })).checked_in += 1;
                        }
                    }
                }
                return json({ ok: true, is_admin: isAdmin,
                    events: events.map(e => ({ ...e, stats: stats[e.id] || { taken: 0, pending: 0, confirmed: 0, checked_in: 0 } })) });
            }

            if (action === 'attendees') {
                const { ev, err } = await getEventOwned(env, body.event_id, kakaoId);
                if (err) return fail(...err);
                const r = await sbFetch(env, `event_tickets?event_id=eq.${ev.id}&select=*&order=created_at.desc`);
                if (!r.ok) return fail(502, 'db', '예매자 명단 조회에 실패했습니다.');
                const tickets = await r.json();
                // 매수별 QR: 티켓마다 좌석 배열 첨부 (좌석이 모자란 과거 예매는 여기서 보충 생성)
                let seatRows = [];
                if (tickets.length) {
                    const tids = tickets.map(t => t.id).join(',');
                    const sr = await sbFetch(env, `event_ticket_seats?ticket_id=in.(${tids})&select=ticket_id,code,seat_no,checked_in_at,cancelled_at,transferred_from_name&order=seat_no.asc`);
                    seatRows = sr.ok ? await sr.json() : [];
                }
                const byTicket = {};
                for (const s of seatRows) (byTicket[s.ticket_id] = byTicket[s.ticket_id] || []).push(s);
                for (const t of tickets) {
                    if (t.status !== 'cancelled' && (byTicket[t.id] || []).length < t.qty) byTicket[t.id] = await ensureSeats(env, t);
                    t.seats = byTicket[t.id] || [];
                }
                // 공동 관리팀 목록 + 요청자가 주최팀 소속인지 (초대·제외 버튼 노출 판단용)
                const ct = await sbFetch(env, `event_co_teams?event_id=eq.${ev.id}&select=${encodeURIComponent('host_id,event_hosts(id,name,logo_url)')}`);
                const co_teams = ct.ok ? (await ct.json()).map(x => x.event_hosts).filter(Boolean) : [];
                const is_host_team = isAdmin || !!(await getMembership(env, ev.host_id, kakaoId));
                return json({ ok: true, event: ev, tickets, co_teams, is_host_team });
            }

            // ── 초대/할인 코드 관리(2026-12-31) ──────────
            if (action === 'list_promos' || action === 'create_promo' || action === 'delete_promo') {
                const { ev, err } = await getEventOwned(env, body.event_id, kakaoId);
                if (err) return fail(...err);
                const noTable = (st, txt) => st === 404 || /event_promos|PGRST205|42P01/.test(String(txt || ''));
                if (action === 'create_promo') {
                    const kind = ['percent', 'amount', 'free'].includes(body.kind) ? body.kind : '';
                    if (!kind) return fail(400, 'bad_kind', '할인 방식을 골라주세요.');
                    let value = kind === 'free' ? 0 : parseInt(body.value, 10);
                    if (kind === 'percent' && !(value >= 1 && value <= 100)) return fail(400, 'bad_value', '할인율은 1~100 사이여야 합니다.');
                    if (kind === 'amount' && !(value >= 100 && value <= 1000000)) return fail(400, 'bad_value', '할인 금액을 확인해주세요. (100원 이상)');
                    const rawCode = String(body.code || '').trim();
                    const code = rawCode ? normPromo(rawCode) : newCode();
                    if (!code) return fail(400, 'bad_code', '코드는 영문·숫자 4~16자로 적어주세요.');
                    const maxUses = (body.max_uses === null || body.max_uses === undefined || body.max_uses === '') ? null : parseInt(body.max_uses, 10);
                    if (maxUses !== null && !(maxUses >= 1 && maxUses <= 1000)) return fail(400, 'bad_max', '사용 가능 매수는 1~1000 사이여야 합니다.');
                    let expires = null;
                    if (body.expires_at) { const d = new Date(body.expires_at); if (isNaN(d)) return fail(400, 'bad_expires', '사용 기한을 확인해주세요.'); expires = d.toISOString(); }
                    const r = await sbFetch(env, 'event_promos', { method: 'POST', headers: { Prefer: 'return=representation' },
                        body: JSON.stringify({ event_id: ev.id, code, kind, value, max_uses: maxUses, expires_at: expires, memo: String(body.memo || '').trim().slice(0, 60) || null }) });
                    if (!r.ok) {
                        const txt = await r.text().catch(() => '');
                        if (r.status === 409 || /23505|duplicate/.test(txt)) return fail(409, 'dup_code', '이 공연에 이미 있는 코드입니다.');
                        if (noTable(r.status, txt)) return fail(409, 'not_ready', NOT_READY);
                        return json({ ok: false, error: 'db', message: '코드를 만들지 못했습니다.', detail: txt.slice(0, 200) }, 502);
                    }
                    const [row] = await r.json();
                    return json({ ok: true, promo: { ...row, used: 0, label: promoLabel(row) } });
                }
                if (action === 'delete_promo') {
                    if (!isUuid(body.promo_id)) return fail(400, 'bad_promo', '코드를 찾을 수 없습니다.');
                    const r = await sbFetch(env, `event_promos?id=eq.${body.promo_id}&event_id=eq.${ev.id}`, { method: 'DELETE' });
                    if (!r.ok) return fail(502, 'db', '코드를 지우지 못했습니다.');
                    return json({ ok: true });
                }
                const r = await sbFetch(env, `event_promos?event_id=eq.${ev.id}&select=*&order=created_at.asc`);
                if (!r.ok) {
                    const txt = await r.text().catch(() => '');
                    if (noTable(r.status, txt)) return json({ ok: true, promos: [], not_ready: true });
                    return fail(502, 'db', '코드 목록 조회에 실패했습니다.');
                }
                const promos = await r.json();
                const used = {};
                if (promos.length) {
                    const ur = await sbFetch(env, `event_tickets?event_id=eq.${ev.id}&promo_code=not.is.null&status=in.(pending_payment,confirmed)&select=promo_code,qty`);
                    if (ur.ok) for (const t of await ur.json()) used[t.promo_code] = (used[t.promo_code] || 0) + (t.qty || 0);
                }
                return json({ ok: true, promos: promos.map(p => ({ ...p, used: used[p.code] || 0, label: promoLabel(p) })) });
            }

            // ── 공연 공동 관리팀 초대 (팀 단위 — 연합공연) ──────────
            if (action === 'create_event_invite') {
                if (!isUuid(body.event_id)) return fail(400, 'bad_event', '공연 정보가 올바르지 않습니다.');
                const er = await sbFetch(env, `events?id=eq.${body.event_id}&select=id,title,host_id&limit=1`);
                if (!er.ok) return fail(502, 'db', '공연 조회에 실패했습니다.');
                const [ev] = await er.json();
                if (!ev) return fail(404, 'not_found', '공연을 찾을 수 없습니다.');
                if (!isAdmin && !(await getMembership(env, ev.host_id, kakaoId))) {
                    return fail(403, 'not_host_team', '주최팀만 관리팀을 초대할 수 있습니다.');
                }
                await sbFetch(env, `event_co_invites?event_id=eq.${ev.id}`, { method: 'DELETE' }).catch(() => {});
                const token = newInviteCode();
                const expires = new Date(Date.now() + 7 * 86400e3).toISOString();
                const ir = await sbFetch(env, 'event_co_invites', {
                    method: 'POST', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ token, event_id: ev.id, created_by: kakaoId, expires_at: expires }),
                });
                if (!ir.ok) return fail(502, 'db', '초대 생성에 실패했습니다.');
                return json({ ok: true, token, expires_at: expires, event: { id: ev.id, title: ev.title } });
            }

            // 초대 코드 조회 — 공연 관리팀 초대(event) / 팀원 초대(team) 어느 쪽인지 판별
            if (action === 'lookup_invite') {
                const token = normCode(body.token);
                if (!token) return fail(400, 'bad_token', '초대 코드를 확인해주세요. (6자리)');
                const sel1 = '*,events(id,title,starts_at,host_name)';
                const r1 = await sbFetch(env, `event_co_invites?token=eq.${token}&select=${encodeURIComponent(sel1)}&limit=1`);
                if (r1.ok) {
                    const [inv] = await r1.json();
                    if (inv && inv.events) {
                        if (new Date(inv.expires_at) <= new Date()) return fail(409, 'expired', '만료된 초대 코드입니다.');
                        return json({ ok: true, type: 'event', event: inv.events });
                    }
                }
                const sel2 = '*,event_hosts(id,name)';
                const r2 = await sbFetch(env, `event_host_invites?token=eq.${token}&select=${encodeURIComponent(sel2)}&limit=1`);
                if (r2.ok) {
                    const [inv] = await r2.json();
                    if (inv && inv.event_hosts) {
                        if (new Date(inv.expires_at) <= new Date()) return fail(409, 'expired', '만료된 초대 코드입니다.');
                        return json({ ok: true, type: 'team', team: { id: inv.event_hosts.id, name: inv.event_hosts.name } });
                    }
                }
                return fail(404, 'not_found', '유효하지 않은 초대 코드입니다. 코드를 다시 확인해주세요.');
            }

            if (action === 'event_invite_info') {
                const token = normCode(body.token);
                if (!token) return fail(400, 'bad_token', '초대 코드를 확인해주세요.');
                const sel = '*,events(id,title,starts_at,host_name)';
                const r = await sbFetch(env, `event_co_invites?token=eq.${token}&select=${encodeURIComponent(sel)}&limit=1`);
                if (!r.ok) return fail(502, 'db', '초대 확인에 실패했습니다.');
                const [inv] = await r.json();
                if (!inv || !inv.events) return fail(404, 'not_found', '유효하지 않은 초대입니다. 주최팀에게 새 초대 링크를 요청해주세요.');
                if (new Date(inv.expires_at) <= new Date()) return fail(409, 'expired', '만료된 초대입니다. 주최팀에게 새 초대 링크를 요청해주세요.');
                return json({ ok: true, event: inv.events });
            }

            if (action === 'accept_event_invite') {
                const token = normCode(body.token);
                if (!token) return fail(400, 'bad_token', '초대 코드를 확인해주세요.');
                const gate = await requireTeam(body.host_id, true); // 팀을 대표해 수락 — 팀 소유자만
                if (gate.err) return fail(...gate.err);
                const sel = '*,events(id,title,host_id)';
                const r = await sbFetch(env, `event_co_invites?token=eq.${token}&select=${encodeURIComponent(sel)}&limit=1`);
                if (!r.ok) return fail(502, 'db', '초대 확인에 실패했습니다.');
                const [inv] = await r.json();
                if (!inv || !inv.events) return fail(404, 'not_found', '유효하지 않은 초대입니다.');
                if (new Date(inv.expires_at) <= new Date()) return fail(409, 'expired', '만료된 초대입니다.');
                if (inv.events.host_id === body.host_id) return fail(409, 'own_team', '주최팀은 이미 이 공연을 관리하고 있습니다.');
                const mr = await sbFetch(env, 'event_co_teams?on_conflict=event_id,host_id', {
                    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
                    body: JSON.stringify({ event_id: inv.events.id, host_id: body.host_id }),
                });
                if (!mr.ok) return fail(502, 'db', '공연 관리팀 합류에 실패했습니다.');
                return json({ ok: true, event: { id: inv.events.id, title: inv.events.title } });
            }

            if (action === 'remove_co_team') {
                if (!isUuid(body.event_id) || !isUuid(body.host_id)) return fail(400, 'bad_input', '요청이 올바르지 않습니다.');
                const er = await sbFetch(env, `events?id=eq.${body.event_id}&select=id,host_id&limit=1`);
                if (!er.ok) return fail(502, 'db', '공연 조회에 실패했습니다.');
                const [ev] = await er.json();
                if (!ev) return fail(404, 'not_found', '공연을 찾을 수 없습니다.');
                // 참여팀 수정(제외)은 주최팀만 — 초대(create_event_invite)와 동일 정책
                const allowed = isAdmin || !!(await getMembership(env, ev.host_id, kakaoId));
                if (!allowed) return fail(403, 'not_host_team', '공연 관리팀 수정은 주최팀만 할 수 있습니다.');
                const dr = await sbFetch(env, `event_co_teams?event_id=eq.${body.event_id}&host_id=eq.${body.host_id}`, {
                    method: 'DELETE', headers: { Prefer: 'return=representation' },
                });
                if (!dr.ok) return fail(502, 'db', '처리에 실패했습니다.');
                const rows = await dr.json().catch(() => []);
                if (!rows.length) return fail(404, 'not_found', '해당 관리팀이 없습니다.');
                return json({ ok: true });
            }

            if (action === 'confirm_payment' || action === 'revert_payment' || action === 'host_cancel') {
                const { t, err } = await getTicketOwned(env, body.ticket_id, kakaoId);
                if (err) return fail(...err);
                const now = new Date().toISOString();
                const spec = {
                    confirm_payment: { cond: 'status=eq.pending_payment', set: { status: 'confirmed', confirmed_at: now },
                        msg: '입금 확인할 수 없는 상태입니다.' },
                    revert_payment: { cond: 'status=eq.confirmed&checked_in_at=is.null', set: { status: 'pending_payment', confirmed_at: null },
                        msg: '확정 취소할 수 없는 상태입니다. (입장 완료 여부 확인)' },
                    host_cancel: { cond: 'status=in.(pending_payment,confirmed)&checked_in_at=is.null',
                        set: { status: 'cancelled', cancelled_at: now, cancelled_by: 'host' }, msg: '취소할 수 없는 상태입니다.' },
                }[action];
                const r = await sbFetch(env, `event_tickets?id=eq.${t.id}&${spec.cond}`, {
                    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(spec.set),
                });
                if (!r.ok) return fail(502, 'db', '처리 중 오류가 발생했습니다.');
                const rows = await r.json().catch(() => []);
                if (!rows.length) return fail(409, 'conflict', spec.msg);
                return json({ ok: true, ticket: rows[0] });
            }

            // 체크인 — 좌석 코드 단위 (QR 1장 = 1명 입장). 예매번호 = 1번 좌석 코드.
            if (action === 'checkin') {
                const code = normCode(body.code);
                if (!code) return fail(400, 'bad_code', '예매번호를 확인해주세요.');
                const ssel = '*,event_tickets(*,events(id,title,starts_at,host_id))';
                const fetchSeat = async () => {
                    const r = await sbFetch(env, `event_ticket_seats?code=eq.${code}&select=${encodeURIComponent(ssel)}&limit=1`);
                    return r.ok ? (await r.json())[0] : null;
                };
                let seat = await fetchSeat();
                if (!seat) {
                    // 좌석 미생성 과거 예매 — 티켓 코드로 찾아 좌석을 만들고 재시도
                    const tsel = 'id,code,buyer_name,qty,status';
                    const tr = await sbFetch(env, `event_tickets?code=eq.${code}&select=${encodeURIComponent(tsel)}&limit=1`);
                    if (!tr.ok) return fail(502, 'db', '티켓 조회에 실패했습니다.');
                    const [tk] = await tr.json();
                    if (!tk) return fail(404, 'not_found', '없는 예매번호입니다.');
                    await ensureSeats(env, tk);
                    seat = await fetchSeat();
                    if (!seat) return fail(404, 'not_found', '없는 예매번호입니다.');
                }
                const t = seat.event_tickets;
                if (!t || !t.events) return fail(502, 'db', '티켓 조회에 실패했습니다.');
                if (!isAdmin) {
                    const ok = await canManageEvent(env, t.events, kakaoId);
                    if (!ok) return fail(403, 'not_owner', '이 공연의 티켓이 아닙니다. (다른 팀의 공연)');
                }
                const info = { id: t.id, code, buyer_name: t.buyer_name, qty: t.qty, seat_no: seat.seat_no,
                    event_id: t.events.id, event_title: t.events.title };
                if (t.status === 'cancelled') return json({ ok: false, error: 'cancelled', message: '취소된 티켓입니다.', ticket: info }, 409);
                if (seat.cancelled_at) return json({ ok: false, error: 'cancelled', message: '취소된 티켓입니다. (부분 취소)', ticket: info }, 409);
                if (seat.checked_in_at) return json({ ok: false, error: 'already_checked_in',
                    message: '이미 입장 처리된 티켓입니다.', checked_in_at: seat.checked_in_at, ticket: info }, 409);
                if (t.status === 'pending_payment') return json({ ok: false, error: 'not_confirmed',
                    message: '입금 확인이 안 된 티켓입니다.', ticket: info }, 409);
                const nowIso = new Date().toISOString();
                const pr = await sbFetch(env, `event_ticket_seats?code=eq.${code}&checked_in_at=is.null&cancelled_at=is.null`, {
                    method: 'PATCH', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ checked_in_at: nowIso }),
                });
                if (!pr.ok) return fail(502, 'db', '체크인 처리에 실패했습니다.');
                const rows = await pr.json().catch(() => []);
                if (!rows.length) return fail(409, 'conflict', '방금 다른 기기에서 처리되었습니다. 명단을 확인해주세요.');
                // 티켓의 첫 입장 표시 (revert/취소 가드용) + 이 예매의 입장 현황(활성 좌석 기준)
                await sbFetch(env, `event_tickets?id=eq.${t.id}&checked_in_at=is.null`, {
                    method: 'PATCH', body: JSON.stringify({ checked_in_at: nowIso }) }).catch(() => {});
                const cr = await sbFetch(env, `event_ticket_seats?ticket_id=eq.${t.id}&select=checked_in_at,cancelled_at`);
                const all = (cr.ok ? await cr.json() : []).filter(s => !s.cancelled_at);
                const seats_checked = all.filter(s => s.checked_in_at).length;
                const seats_total = all.length || t.qty;
                return json({ ok: true, ticket: { ...info, checked_in_at: nowIso, seats_checked, seats_total } });
            }

            // 입장 취소 — 좌석 코드 단위
            if (action === 'uncheckin') {
                const code = normCode(body.code);
                if (!code) return fail(400, 'bad_code', '좌석 코드를 확인해주세요.');
                const ssel = '*,event_tickets(*,events(id,title,starts_at,host_id))';
                const r = await sbFetch(env, `event_ticket_seats?code=eq.${code}&select=${encodeURIComponent(ssel)}&limit=1`);
                if (!r.ok) return fail(502, 'db', '조회에 실패했습니다.');
                const [seat] = await r.json();
                if (!seat || !seat.event_tickets) return fail(404, 'not_found', '해당 좌석을 찾을 수 없습니다.');
                const t = seat.event_tickets;
                if (!isAdmin) {
                    const ok = t.events ? await canManageEvent(env, t.events, kakaoId) : false;
                    if (!ok) return fail(403, 'not_owner', '이 공연의 티켓이 아닙니다.');
                }
                const pr = await sbFetch(env, `event_ticket_seats?code=eq.${code}&checked_in_at=not.is.null`, {
                    method: 'PATCH', headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({ checked_in_at: null }),
                });
                if (!pr.ok) return fail(502, 'db', '처리 중 오류가 발생했습니다.');
                const rows = await pr.json().catch(() => []);
                if (!rows.length) return fail(409, 'conflict', '입장 처리된 좌석이 아닙니다.');
                // 입장한 좌석이 하나도 안 남으면 티켓의 첫 입장 표시도 해제
                const cr = await sbFetch(env, `event_ticket_seats?ticket_id=eq.${t.id}&checked_in_at=not.is.null&select=code&limit=1`);
                const left = cr.ok ? await cr.json() : [{}];
                if (!left.length) {
                    await sbFetch(env, `event_tickets?id=eq.${t.id}`, {
                        method: 'PATCH', body: JSON.stringify({ checked_in_at: null }) }).catch(() => {});
                }
                return json({ ok: true });
            }

            // 티켓 1장(좌석) 부분 취소 — 호스트는 부분 입장 후 남은 미입장 티켓도 취소 가능
            if (action === 'host_cancel_seat') {
                const code = normCode(body.code);
                if (!code) return fail(400, 'bad_code', '티켓 코드를 확인해주세요.');
                const ssel = '*,event_tickets(*,events(id,title,starts_at,host_id))';
                const r = await sbFetch(env, `event_ticket_seats?code=eq.${code}&select=${encodeURIComponent(ssel)}&limit=1`);
                if (!r.ok) return fail(502, 'db', '조회에 실패했습니다.');
                const [seat] = await r.json();
                if (!seat || !seat.event_tickets) return fail(404, 'not_found', '해당 티켓을 찾을 수 없습니다.');
                const t = seat.event_tickets;
                if (!isAdmin) {
                    const ok = t.events ? await canManageEvent(env, t.events, kakaoId) : false;
                    if (!ok) return fail(403, 'not_owner', '이 공연의 티켓이 아닙니다.');
                }
                const out = await cancelSeatFlow(env, seat, t, 'host');
                return json(out.body, out.status);
            }
        }

        return fail(400, 'unknown_action', '알 수 없는 요청입니다.');
    } catch (e) {
        return json({ ok: false, error: 'internal', message: '서버 오류가 발생했습니다.', detail: String(e && e.message || e) }, 500);
    }
}
