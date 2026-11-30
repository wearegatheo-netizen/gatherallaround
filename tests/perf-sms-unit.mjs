// 공간 대관 안내 문자(shared/perf-sms.js) 단위 테스트 — 가짜 fetch 로 Supabase·솔라피를 흉내
//   node tests/perf-sms-unit.mjs   (SHOW_TEXT=1 이면 본문 출력)
import { readFileSync } from 'node:fs';
import * as M from '../shared/perf-sms.js';
import { onRequest as sendSms } from '../functions/send-sms.js';

let pass = 0, fail = 0;
const chk = (name, ok, extra) => { if (ok) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name + (extra ? '  [' + extra + ']' : '')); } };
const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', SMS_SENDER: '02-1234-5678' };
const bytes = (t) => { let n = 0; for (const c of t) n += c.charCodeAt(0) < 128 ? 1 : 2; return n; };

// ── 가짜 백엔드 ──
let rows, settings, calls, solapi;
const reset = () => { rows = []; settings = { door_1f: '1234*', door_b1: '87654321*', ops_contact: '010-0000-0000 (운영)', sound_contact: '' }; calls = []; solapi = { sendOk: true, schedOk: true, unschedOk: true, n: 0 }; };
const match = (row, qs) => {
    for (const [k, v] of qs) {
        if (['select', 'limit', 'order', 'or'].includes(k)) continue;
        const [op, ...rest] = v.split('.'); const val = rest.join('.');
        const cur = row[k];
        if (op === 'eq' && String(cur) !== val) return false;
        if (op === 'is' && val === 'null' && cur != null) return false;
    }
    return true;
};
globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url); const method = init.method || 'GET';
    const res = (status, body) => new Response(body == null ? null : JSON.stringify(body), { status });
    if (u.host === 'sb.test') {
        if (u.pathname.endsWith('/band_settings')) return settings ? res(200, Object.entries(settings).map(([key, value]) => ({ key, value }))) : res(404, {});
        if (u.pathname.endsWith('/performance_bookings')) {
            const qs = [...u.searchParams.entries()];
            if (method === 'GET') {
                if (u.searchParams.get('or')) return res(200, rows.map(r => ({ ...r })));
                return res(200, rows.filter(r => match(r, qs)).map(r => ({ ...r })));
            }
            if (method === 'PATCH') {
                const hit = rows.filter(r => match(r, qs)); const v = JSON.parse(init.body);
                hit.forEach(r => Object.assign(r, v));
                return res(200, hit.map(r => ({ ...r })));
            }
        }
        return res(404, {});
    }
    if (u.host === 'api.solapi.com') {
        const body = init.body ? JSON.parse(init.body) : null;
        calls.push({ method, path: u.pathname, body });
        if (u.pathname === '/messages/v4/send') return solapi.sendOk ? res(200, { groupId: 'G0' }) : res(400, { errorCode: 'X' });
        if (u.pathname === '/messages/v4/send-many/detail') return solapi.schedOk ? res(200, { groupInfo: { groupId: 'GRP' + (++solapi.n) }, failedMessageList: [] }) : res(400, { errorCode: 'X' });
        if (method === 'DELETE') return solapi.unschedOk ? res(200, {}) : res(400, {});
    }
    return res(404, {});
};

const NOW = Date.parse('2026-12-03T10:00:00+09:00');
const mk = (o = {}) => ({ id: '11111111-1111-4111-8111-111111111111', name: '홍길동', phone: '010-1234-5678', status: 'approved', date: '2026-12-05', start_time: '14:00', end_time: '17:00',
    headcount: 12, booking_code: 'ABC234', guide_sms_sent_at: null, checkout_sms_group_id: null, checkout_sms_at: null, ...o });
const sends = () => calls.filter(c => c.path === '/messages/v4/send');
const scheds = () => calls.filter(c => c.path === '/messages/v4/send-many/detail');
const cancels = () => calls.filter(c => c.method === 'DELETE');

// ── 1. 본문 ──
{
    const g = M.buildGuideText(mk(), { door_1f: '1234*', door_b1: '87654321*', ops_contact: '010-0000-0000 (운영)', sound_contact: '010-1111-2222 (음향)' });
    const c = M.buildCheckoutText(mk(), {});
    if (process.env.SHOW_TEXT) console.log('\n' + g + '\n\n----\n' + c + '\n');
    chk('안내 문자: 일시·인원·예약번호', /12\/5\(토\) 14:00~18:00/.test(g) && /12명/.test(g) && /ABC234/.test(g));
    chk('안내 문자: 출입 번호 두 줄', /1층 현관 비밀번호: 1234\*/.test(g) && /지하 1층\(합주실\) 비밀번호: 87654321\*/.test(g));
    chk('안내 문자: 매뉴얼·홈페이지 주소는 한 줄에 혼자(https)', /\nhttps:\/\/docs\.google\.com\/[^\s]+\n/.test(g) && /\nhttps:\/\/gatherallaround\.com\/perf$/.test(g));
    chk('안내 문자: 담당자 연락처(음향은 값 있을 때만)', /운영담당자: 010-0000-0000/.test(g) && /음향담당자: 010-1111-2222/.test(g) && !/음향담당자/.test(M.buildGuideText(mk(), { door_1f: '1' })));
    chk('안내 문자: LMS 2,000byte 안 · 이모지 없음', bytes(g) < 2000 && !/[\u{1F000}-\u{1FFFF}]/u.test(g), String(bytes(g)));
    chk('퇴실 문자: 10분 뒤 18:00 · 냉난방기·전원·잠금', /10분 뒤 18:00/.test(c) && /냉난방기 전원 OFF/.test(c) && /출입문 잠금/.test(c) && bytes(c) < 2000);
    chk('퇴실 10분 전 시각(KST)', M.kstIso(M.perfCheckoutMs(mk())) === '2026-12-05T17:50:00+09:00' && M.kstIso(M.perfCheckoutMs(mk({ end_time: '22:00' }))) === '2026-12-05T22:50:00+09:00');
    const src = readFileSync(new URL('../shared/perf-sms.js', import.meta.url), 'utf8');
    chk('소스에 출입 번호 없음(숫자 4자리 이상 + *)', !/\d{4,}\*/.test(src));
}
// ── 2. 안내 문자 발송 + 퇴실 문자 예약 ──
{
    reset(); rows = [mk()];
    const r = await M.perfGuideRun(env, { ...rows[0] }, { now: NOW });
    chk('이용 2일 전: 안내 문자 1통 + 퇴실 문자 예약', r.ok && sends().length === 1 && scheds().length === 1 && r.sync.at === '2026-12-05T17:50:00+09:00', JSON.stringify(r));
    chk('안내 문자 수신·발신 번호는 숫자만', sends()[0].body.message.to === '01012345678' && sends()[0].body.message.from === '0212345678');
    chk('예약 요청: scheduledDate + 퇴실 문구', scheds()[0].body.scheduledDate === '2026-12-05T17:50:00+09:00' && /퇴실 안내/.test(scheds()[0].body.messages[0].text));
    chk('DB: 발송 시각·그룹 ID·예약 시각 기록', !!rows[0].guide_sms_sent_at && rows[0].checkout_sms_group_id === 'GRP1' && Date.parse(rows[0].checkout_sms_at) === M.perfCheckoutMs(rows[0]));
    const again = await M.perfGuideRun(env, { ...rows[0] }, { now: NOW });
    chk('다시 불러도 더 보내지 않음', again.skipped === 'already-sent' && sends().length === 1 && scheds().length === 1);
}
{
    reset(); rows = [mk({ date: '2026-12-08' })];
    const r = await M.perfGuideRun(env, { ...rows[0] }, { now: NOW });
    chk('이용일이 3일 넘게 남음 → too-early(발송 없음)', r.skipped === 'too-early' && !calls.length);
    reset(); rows = [mk({ status: 'pending' })];
    chk('승인 전 예약 → 발송 없음', (await M.perfGuideRun(env, { ...rows[0] }, { now: NOW })).skipped === 'not-approved' && !calls.length);
    reset(); rows = [mk({ date: '2026-12-03', start_time: '08:00', end_time: '09:00' })];
    chk('이미 시작한 예약 → past', (await M.perfGuideRun(env, { ...rows[0] }, { now: NOW })).skipped === 'past' && !calls.length);
    reset(); rows = [mk()]; settings = { ops_contact: '010' };
    const nd = await M.perfGuideRun(env, { ...rows[0] }, { now: NOW });
    chk('출입 번호 미설정 → no-door(선점·발송 없음)', nd.skipped === 'no-door' && !calls.length && !rows[0].guide_sms_sent_at);
    reset(); const bare = mk(); delete bare.guide_sms_sent_at; rows = [bare];
    chk('컬럼 없음 → no-column + SQL 파일 안내', (await M.perfGuideRun(env, { ...bare }, { now: NOW })).skipped === 'no-column' && !calls.length);
    reset(); rows = [mk()]; solapi.sendOk = false;
    const f = await M.perfGuideRun(env, { ...rows[0] }, { now: NOW });
    chk('발송 실패 → 선점 되돌림(다음에 다시 시도)', f.error === 'solapi' && rows[0].guide_sms_sent_at === null && !scheds().length);
    reset(); rows = [mk()]; solapi.schedOk = false;
    const s = await M.perfGuideRun(env, { ...rows[0] }, { now: NOW });
    chk('예약 접수 실패 → 안내는 보냄 · 예약 기록은 비움', s.ok && s.sync.scheduled === false && rows[0].checkout_sms_group_id === null);
    reset(); rows = [mk({ date: '2026-12-03', start_time: '09:00', end_time: '09:00' })];
    const late = await M.perfGuideRun(env, { ...rows[0] }, { now: Date.parse('2026-12-03T08:00:00+09:00') });
    reset(); rows = [mk({ date: '2026-12-03', start_time: '09:00', end_time: '09:00', guide_sms_sent_at: 'x' })];
    const gone = await M.perfCheckoutSync(env, { ...rows[0] }, { now: Date.parse('2026-12-03T09:55:00+09:00') });
    chk('퇴실 10분 전이 이미 지남 → 예약 안 함', late.ok && gone.scheduled === false && !scheds().length);
}
// ── 3. 취소·수정 때 예약 정리 ──
{
    const sent = { guide_sms_sent_at: '2026-12-03T01:00:00Z', checkout_sms_group_id: 'GRPX', checkout_sms_at: new Date(M.perfCheckoutMs(mk())).toISOString() };
    reset(); rows = [mk({ ...sent, status: 'cancelled' })];
    const c = await M.perfCheckoutSync(env, { ...rows[0] }, { now: NOW });
    chk('취소된 예약 → 솔라피 예약 취소 + 기록 비움', c.cancelled === true && cancels()[0].path === '/messages/v4/groups/GRPX/schedule' && rows[0].checkout_sms_group_id === null && !scheds().length);
    reset(); rows = [mk({ ...sent, end_time: '19:00' })];
    const m = await M.perfCheckoutSync(env, { ...rows[0] }, { now: NOW });
    chk('시간 수정 → 옛 예약 취소 + 새 시각으로 다시 예약', cancels().length === 1 && scheds()[0].body.scheduledDate === '2026-12-05T19:50:00+09:00' && rows[0].checkout_sms_group_id === 'GRP1' && m.scheduled === true);
    reset(); rows = [mk({ ...sent })];
    const same = await M.perfCheckoutSync(env, { ...rows[0] }, { now: NOW });
    chk('바뀐 것 없음 → 아무 호출 없음', same.scheduled === true && !calls.length);
    reset(); rows = [mk({ ...sent })];
    await M.perfCheckoutSync(env, { ...rows[0] }, { drop: true, now: NOW });
    chk('삭제 직전(drop) → 예약 취소', cancels().length === 1 && rows[0].checkout_sms_group_id === null);
    reset(); rows = [mk({ ...sent, status: 'rejected', checkout_sms_at: '2026-12-01T00:00:00Z' })];
    await M.perfCheckoutSync(env, { ...rows[0] }, { now: NOW });
    chk('이미 나간 예약 문자는 취소 호출 없이 기록만 비움', !cancels().length && rows[0].checkout_sms_group_id === null);
}
// ── 4. 크론 묶음 ──
{
    reset();
    rows = [mk(), mk({ id: '22222222-2222-4222-8222-222222222222', status: 'cancelled', guide_sms_sent_at: 'x', checkout_sms_group_id: 'OLDGRP', checkout_sms_at: new Date(M.perfCheckoutMs(mk())).toISOString() })];
    const realNow = Date.now; Date.now = () => NOW;
    const r = await M.perfGuideSweep(env, { now: NOW });
    Date.now = realNow;
    chk('크론: 안내 1건 + 예약 1건 + 취소 1건', r.guide === 1 && r.scheduled === 1 && r.cancelled === 1, JSON.stringify(r));
    const off = await M.perfGuideSweep({ ...env, SOLAPI_API_KEY: '' }, { now: NOW });
    chk('솔라피 키 없으면 꺼짐', off.off === 'sms-disabled');
}
// ── 5. /send-sms 분기 ──
{
    const call = async (body) => (await sendSms({ request: new Request('https://gatherallaround.com/send-sms', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://gatherallaround.com' }, body: JSON.stringify(body) }), env })).json();
    reset(); rows = [mk({ date: new Date(Date.now() + 9 * 3600e3 + 86400e3).toISOString().slice(0, 10) })];
    const g = await call({ booking_id: rows[0].id, kind: 'guide' });
    chk('/send-sms kind=guide → 안내 문자 + 예약', g.ok === true && sends().length === 1 && scheds().length === 1, JSON.stringify(g));
    rows[0].status = 'rejected';
    const s = await call({ booking_id: rows[0].id, kind: 'perf_sync' });
    chk('/send-sms kind=perf_sync → 거절된 예약의 퇴실 문자 취소', s.ok === true && cancels().length === 1 && rows[0].checkout_sms_group_id === null, JSON.stringify(s));
    const nf = await call({ booking_id: '33333333-3333-4333-8333-333333333333', kind: 'guide' });
    chk('없는 예약 → not-found', nf.skipped === 'not-found');
}
console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
