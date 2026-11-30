// 공간 대관 안내 문자 2종(2026-11-30) — 서버 함수 전용 모듈(send-sms · send-reminders · gatheo-api 가 import)
//   ① 「공간 사용 안내」: 이용 2일 전(그 안에 승인되면 승인 직후) — 출입 번호·매뉴얼·주의사항. 승인(입금 확인)된 예약에만.
//   ② 「퇴실 안내」: 종료 10분 전 — 솔라피 **예약 발송**(scheduledDate)으로 미리 걸어 두고, 취소·시간 변경 때 예약을 취소한다.
// 출입 번호·담당자 연락처는 소스에 없다 — DB band_settings(door_1f·door_b1·ops_contact·sound_contact)에서 읽는다.
// 솔라피 API(공식 SDK 6.1 소스로 확인): 예약 = POST /messages/v4/send-many/detail {messages, scheduledDate} → groupInfo.groupId,
//   취소 = DELETE /messages/v4/groups/<groupId>/schedule. 과금은 발송 시점.
// 컬럼(마이그레이션 20261130_perf_guide_sms.sql): guide_sms_sent_at · checkout_sms_group_id · checkout_sms_at. 없으면 아무것도 보내지 않는다.
import './rules.js';
const RULES = globalThis.GAA_RULES;
const TIMES = RULES.TIMES;
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const SITE = 'https://gatherallaround.com/perf';
const DEFAULT_CONTACT = '010-5109-1042'; // index.html PORTAL_PHONE
export const PERF_GUIDE_DAYS = 2;        // 이용 며칠 전부터 안내 문자 대상인가
export const PERF_CHECKOUT_MIN = 10;     // 종료 몇 분 전에 퇴실 문자를 보내나
export const PERF_SMS_MIGRATION = 'supabase/migrations/20261130_perf_guide_sms.sql';
const SETTING_KEYS = ['door_1f', 'door_b1', 'ops_contact', 'sound_contact'];

const digits = (v) => String(v || '').replace(/\D/g, '');
const phoneOk = (v) => /^01[016789][0-9]{7,8}$/.test(digits(v));
export const kstToday = (now = Date.now()) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);
const ymdAdd = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
// end_time 은 마지막 슬롯의 시작 → 실제 종료 시각
export function perfEndExcl(bk) { const i = TIMES.indexOf(String(bk.end_time).slice(0, 5)); return i < 0 ? null : (TIMES[i + 1] || '23:00'); }
const kstMs = (ymd, hm) => Date.parse(`${ymd}T${hm}:00+09:00`);
export function perfStartMs(bk) { return kstMs(bk.date, String(bk.start_time).slice(0, 5)); }
export function perfCheckoutMs(bk) { const e = perfEndExcl(bk); return e ? kstMs(bk.date, e) - PERF_CHECKOUT_MIN * 60000 : NaN; }
// 솔라피 scheduledDate 형식: 2026-12-05T17:50:00+09:00
export const kstIso = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';
const whenText = (bk) => {
    const [, m, d] = String(bk.date).split('-').map(Number);
    return `${m}/${d}(${DOW[new Date(bk.date + 'T00:00:00Z').getUTCDay()]}) ${String(bk.start_time).slice(0, 5)}~${perfEndExcl(bk) || ''}`;
};

// ── 본문(이모지 없음 — EUC-KR, LMS 2,000byte 안. 주소는 한 줄에 혼자) ──
export function buildGuideText(bk, s = {}) {
    const doors = [s.door_1f ? `- 1층 현관 비밀번호: ${s.door_1f}` : '', s.door_b1 ? `- 지하 1층(합주실) 비밀번호: ${s.door_b1}` : ''].filter(Boolean).join('\n');
    const info = [`- 일시: ${whenText(bk)}`, bk.headcount ? `- 인원: ${bk.headcount}명` : '', bk.booking_code ? `- 예약번호: ${bk.booking_code}` : ''].filter(Boolean).join('\n');
    const contact = [`- 운영담당자: ${s.ops_contact || DEFAULT_CONTACT}`, s.sound_contact ? `- 음향담당자: ${s.sound_contact}` : ''].filter(Boolean).join('\n');
    return `[게더 올 어라운드] 공간 사용 안내

${bk.name || '고객'}님, 예약하신 날이 다가와 이용 안내를 드립니다.

■ 예약 정보
${info}

■ 오시는 길 · 출입
- 주소: ${RULES.SPACE_ADDRESS}
${doors}
- Wi-Fi: 거울 쪽 선반 2번째 칸 공유기에서 확인

■ 음향 · 장비 매뉴얼
마이크·키보드·드럼·믹서·앰프 사용법은 아래 문서에서 볼 수 있습니다.
${RULES.MANUAL_URL}

■ 냉난방기 · 빔프로젝터
- 냉난방기: 에어컨 전원 ON, 난방은 본체의 [난방/히터] 버튼
- 빔프로젝터(무선): EPSON iProjection 앱 → 와이파이 연결 → 프로젝터(EB334581) 등록
- 빔프로젝터(유선): 선반 위 파란색 HDMI(또는 C타입) 연결 → 리모컨으로 외부입력 전환

■ 이용 시 주의사항
- 악기·장비·물품 파손은 100% 본인 과실로 처리됩니다.
- 화구·전기그릴은 사용할 수 없습니다.
- 음식물 취식은 가능하지만 러그·패브릭이 오염되지 않게 주의해주세요.
- 건물 전체 실내 금연이며, 건물 입구에서는 조용히 해주세요.
- 밤 11시 이후에는 음향장비를 사용할 수 없습니다.
- 예약 시간 안에 입실·정리·퇴실을 마쳐주세요.

■ 문의
${contact}

예약 조회는 아래 주소에서 하실 수 있습니다.
${SITE}`;
}
export function buildCheckoutText(bk, s = {}) {
    return `[게더 올 어라운드] 퇴실 안내

${bk.name || '고객'}님, ${PERF_CHECKOUT_MIN}분 뒤 ${perfEndExcl(bk) || ''}에 이용 시간이 끝납니다.
퇴실 전에 아래 사항을 확인해주세요.

1. 냉난방기 전원 OFF
2. 음향장비·앰프·빔프로젝터 전원 OFF
3. 전등 소등
4. 쓰레기 분리수거 (음식물은 싱크대 아래 검은 비닐봉투에 묶어 현관문 밖 분리수거통 쪽에)
5. 사용한 물품·가구 원래 자리로
6. 출입문 잠금 확인

이용해주셔서 감사합니다.
문의: ${s.ops_contact || DEFAULT_CONTACT}`;
}
export const GUIDE_SUBJECT = '게더 올 어라운드 공간 사용 안내';
export const CHECKOUT_SUBJECT = '게더 올 어라운드 퇴실 안내';

// ── 솔라피 ──
const toHex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function solapiAuth(env) {
    const date = new Date().toISOString();
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SOLAPI_API_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(date + salt)));
    return `HMAC-SHA256 apiKey=${env.SOLAPI_API_KEY}, date=${date}, salt=${salt}, signature=${signature}`;
}
export const smsOn = (env) => !!(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SMS_SENDER);
const fromOf = (env) => digits(env.SMS_SENDER);
export async function solapiSendNow(env, to, text, subject) {
    const r = await fetch('https://api.solapi.com/messages/v4/send', {
        method: 'POST', headers: { Authorization: await solapiAuth(env), 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { to, from: fromOf(env), text, subject } }) });
    return r.ok ? { ok: true } : { ok: false, status: r.status, detail: (await r.text().catch(() => '')).slice(0, 300) };
}
// 예약 발송 → { ok, groupId }. 접수 실패(전 건 등록 실패)도 실패로 본다.
export async function solapiSchedule(env, to, text, subject, atMs) {
    const body = JSON.stringify({ messages: [{ to, from: fromOf(env), text, subject }], scheduledDate: kstIso(atMs) });
    let r = await fetch('https://api.solapi.com/messages/v4/send-many/detail', { method: 'POST', headers: { Authorization: await solapiAuth(env), 'Content-Type': 'application/json' }, body });
    if (r.status === 404) // 주소가 바뀐 경우를 대비(SDK 6.x 는 send-many/fast 를 쓴다)
        r = await fetch('https://api.solapi.com/messages/v4/send-many/fast', { method: 'POST', headers: { Authorization: await solapiAuth(env), 'Content-Type': 'application/json' }, body });
    if (!r.ok) return { ok: false, status: r.status, detail: (await r.text().catch(() => '')).slice(0, 300) };
    const j = await r.json().catch(() => null);
    const g = (j && j.groupInfo) || {};
    const groupId = g.groupId || g._id || (j && j.groupId) || '';
    const failed = j && Array.isArray(j.failedMessageList) ? j.failedMessageList.length : 0;
    if (failed > 0) { if (groupId) await solapiUnschedule(env, groupId); return { ok: false, status: 200, detail: 'registered-failed: ' + JSON.stringify(j.failedMessageList[0] || {}).slice(0, 200) }; }
    if (!groupId) return { ok: false, status: 200, detail: 'no-group-id: ' + JSON.stringify(j || {}).slice(0, 200) };
    return { ok: true, groupId: String(groupId) };
}
export async function solapiUnschedule(env, groupId) {
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(groupId || ''))) return { ok: false, status: 0, detail: 'bad-group-id' };
    const r = await fetch(`https://api.solapi.com/messages/v4/groups/${groupId}/schedule`, { method: 'DELETE', headers: { Authorization: await solapiAuth(env) } });
    return r.ok ? { ok: true } : { ok: false, status: r.status, detail: (await r.text().catch(() => '')).slice(0, 300) };
}

// ── DB ──
const sbH = (env) => ({ apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` });
const sb = (env, path, init = {}) => fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH(env), ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) } });
const enc = encodeURIComponent;
export async function loadSpaceSettings(env) {
    const r = await sb(env, `band_settings?select=key,value&key=in.(${SETTING_KEYS.join(',')})`);
    if (!r.ok) return null; // 표 없음·오류
    const out = {};
    for (const row of ((await r.json().catch(() => [])) || [])) if (SETTING_KEYS.includes(row.key) && row.value) out[row.key] = String(row.value);
    return out;
}
export async function loadPerfBooking(env, id) {
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return null;
    const r = await sb(env, `performance_bookings?id=eq.${id}&select=*&limit=1`);
    if (!r.ok) return null;
    return ((await r.json().catch(() => [])) || [])[0] || null;
}
const hasCols = (bk) => bk && 'guide_sms_sent_at' in bk && 'checkout_sms_group_id' in bk && 'checkout_sms_at' in bk;
const patch = async (env, filter, values) => {
    const r = await sb(env, `performance_bookings?${filter}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(values) });
    return r.ok ? ((await r.json().catch(() => [])) || []) : null;
};

// 퇴실 문자 예약을 예약 상태에 맞춘다(여러 번 불러도 같은 결과).
//   있어야 하는 경우 = 승인됨 · 안내 문자를 이미 보냄 · 퇴실 10분 전이 아직 안 지남. 그 밖(취소·거절·삭제 직전 drop)에는 걸려 있던 예약을 취소.
export async function perfCheckoutSync(env, bk, { drop = false, settings = null, now = Date.now() } = {}) {
    if (!bk) return { skipped: 'not-found' };
    if (!hasCols(bk)) return { skipped: 'no-column' };
    if (!smsOn(env)) return { skipped: 'sms-disabled' };
    const at = perfCheckoutMs(bk);
    const want = !drop && bk.status === 'approved' && bk.guide_sms_sent_at && phoneOk(bk.phone) && at > now + 2 * 60000 ? at : null;
    let has = bk.checkout_sms_group_id || null;
    const hadAt = bk.checkout_sms_at ? Date.parse(bk.checkout_sms_at) : NaN;
    const out = {};
    if (has && (!want || hadAt !== want)) {
        if (hadAt > now && has !== 'pending') { const c = await solapiUnschedule(env, has); out.cancelled = c.ok; if (!c.ok) out.cancel_error = c.status; }
        await patch(env, `id=eq.${bk.id}&checkout_sms_group_id=eq.${enc(has)}`, { checkout_sms_group_id: null, checkout_sms_at: null });
        has = null;
    }
    if (want && !has) {
        const claimed = await patch(env, `id=eq.${bk.id}&status=eq.approved&checkout_sms_group_id=is.null`, { checkout_sms_group_id: 'pending', checkout_sms_at: new Date(want).toISOString() });
        if (!claimed || !claimed.length) return { ...out, skipped: 'busy' };
        const s = settings || (await loadSpaceSettings(env)) || {};
        const r = await solapiSchedule(env, digits(bk.phone), buildCheckoutText(bk, s), CHECKOUT_SUBJECT, want);
        if (!r.ok) {
            await patch(env, `id=eq.${bk.id}&checkout_sms_group_id=eq.pending`, { checkout_sms_group_id: null, checkout_sms_at: null });
            return { ...out, scheduled: false, error: 'solapi', status: r.status, detail: r.detail };
        }
        await patch(env, `id=eq.${bk.id}&checkout_sms_group_id=eq.pending`, { checkout_sms_group_id: r.groupId });
        return { ...out, scheduled: true, at: kstIso(want) };
    }
    return { ...out, scheduled: !!has };
}

// 「공간 사용 안내」 1회 발송(+ 퇴실 문자 예약). 조건: 승인 · 이용일이 오늘~2일 뒤 · 시작 전 · 미발송 · 출입 번호가 설정돼 있음.
export async function perfGuideRun(env, bk, { settings = null, now = Date.now() } = {}) {
    if (!bk) return { ok: false, skipped: 'not-found' };
    if (!hasCols(bk)) return { ok: false, skipped: 'no-column', message: `공간 사용 안내 문자를 보내려면 ${PERF_SMS_MIGRATION} 을 실행해야 합니다.` };
    if (!smsOn(env)) return { ok: false, skipped: 'sms-disabled' };
    if (bk.status !== 'approved') return { ok: false, skipped: 'not-approved', sync: await perfCheckoutSync(env, bk, { now }) };
    if (bk.guide_sms_sent_at) return { ok: false, skipped: 'already-sent', sync: await perfCheckoutSync(env, bk, { settings, now }) };
    const today = kstToday(now);
    if (String(bk.date) < today || perfStartMs(bk) <= now) return { ok: false, skipped: 'past' };
    if (String(bk.date) > ymdAdd(today, PERF_GUIDE_DAYS)) return { ok: false, skipped: 'too-early' };
    if (!phoneOk(bk.phone)) return { ok: false, skipped: 'bad-phone' };
    const s = settings || await loadSpaceSettings(env);
    if (!s || (!s.door_1f && !s.door_b1)) return { ok: false, skipped: 'no-door', message: '출입 번호가 설정되지 않아 안내 문자를 보내지 않았습니다. 운영안내 › 공간 이용 안내에서 번호를 저장해주세요.' };
    const claimTs = new Date(now).toISOString();
    const claimed = await patch(env, `id=eq.${bk.id}&status=eq.approved&guide_sms_sent_at=is.null`, { guide_sms_sent_at: claimTs });
    if (!claimed || !claimed.length) return { ok: false, skipped: 'already-sent' };
    const r = await solapiSendNow(env, digits(bk.phone), buildGuideText(bk, s), GUIDE_SUBJECT);
    if (!r.ok) {
        await patch(env, `id=eq.${bk.id}&guide_sms_sent_at=eq.${enc(claimTs)}`, { guide_sms_sent_at: null });
        return { ok: false, error: 'solapi', status: r.status, detail: r.detail };
    }
    const sync = await perfCheckoutSync(env, { ...bk, ...claimed[0] }, { settings: s, now });
    return { ok: true, sync };
}

// 크론: 대상 예약을 한 번에 — ① 이용일이 오늘~2일 뒤인 승인 건에 안내 문자 ② 예약이 걸려 있는 건을 상태에 맞춤(취소·변경된 예약의 퇴실 문자 취소)
export async function perfGuideSweep(env, { now = Date.now() } = {}) {
    const res = { guide: 0, scheduled: 0, cancelled: 0, skipped: {} };
    if (!smsOn(env)) return { ...res, off: 'sms-disabled' };
    const today = kstToday(now), until = ymdAdd(today, PERF_GUIDE_DAYS);
    const r = await sb(env, `performance_bookings?select=*&date=gte.${today}&or=(and(status.eq.approved,date.lte.${until}),checkout_sms_group_id.not.is.null)&order=date&limit=60`);
    if (!r.ok) return { ...res, off: r.status === 400 ? 'no-column' : 'db-' + r.status };
    const rows = (await r.json().catch(() => [])) || [];
    let settings = null, loaded = false;
    for (const bk of rows) {
        if (!loaded) { settings = await loadSpaceSettings(env); loaded = true; }
        const out = bk.status === 'approved' && !bk.guide_sms_sent_at && String(bk.date) <= until
            ? await perfGuideRun(env, bk, { settings, now })
            : { sync: await perfCheckoutSync(env, bk, { settings, now }) };
        if (out.ok) res.guide++;
        else if (out.skipped) res.skipped[out.skipped] = (res.skipped[out.skipped] || 0) + 1;
        else if (out.error) res.skipped.error = (res.skipped.error || 0) + 1;
        if (out.sync && out.sync.at) res.scheduled++;
        if (out.sync && out.sync.cancelled) res.cancelled++;
    }
    return res;
}
