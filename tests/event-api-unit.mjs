// /event-api Cloudflare 함수 단위 테스트 — fetch 목으로 시나리오 검증
// 실행: node tests/event-api-unit.mjs
import { onRequest } from '../functions/event-api.js';

let pass = 0, fail = 0;
const chk = (l, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${l}${x ? '  [' + x + ']' : ''}`); c ? pass++ : fail++; };

const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'sk-service' };
const EV_ID = '11111111-1111-4111-8111-111111111111';
const TK_ID = '22222222-2222-4222-8222-222222222222';

const req = (body, method = 'POST', origin = 'https://gatherallaround.com') =>
  new Request('https://gatherallaround.com/event-api', {
    method, headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
const run = (body, method = 'POST', env = ENV) => onRequest({ request: req(body, method), env });

let calls;
function mockFetch(routes) {
  calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const rec = { url: String(url), method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body };
    calls.push(rec);
    for (const [pat, resp] of routes) {
      if (rec.url.includes(pat) && (!resp.method || resp.method === rec.method)) {
        const body = typeof resp.body === 'function' ? resp.body(rec) : resp.body;
        return new Response(JSON.stringify(body ?? {}), { status: resp.status ?? 200 });
      }
    }
    throw new Error('unexpected fetch: ' + rec.method + ' ' + rec.url);
  };
}

const FUTURE = new Date(Date.now() + 7 * 86400e3).toISOString();
const PAST = new Date(Date.now() - 3600e3).toISOString();
const TICKET = (over = {}) => ({
  id: TK_ID, event_id: EV_ID, code: 'ABCXYZ', buyer_name: '홍길동', buyer_phone: '01012345678',
  qty: 2, status: 'confirmed', checked_in_at: null, created_at: PAST,
  events: { id: EV_ID, title: '여름 공연', host_name: '밴드X', venue: '게더', starts_at: FUTURE, price: 15000, bank_info: '토스 111', status: 'published' },
  ...over,
});

// ── 1. CORS/메서드
{
  mockFetch([]);
  const r = await run(null, 'OPTIONS');
  chk('OPTIONS: 허용 Origin 반사', r.headers.get('Access-Control-Allow-Origin') === 'https://gatherallaround.com');
  const r2 = await onRequest({ request: req({}, 'OPTIONS', 'https://evil.example'), env: ENV });
  chk('비허용 Origin → 기본 도메인 고정', r2.headers.get('Access-Control-Allow-Origin') === 'https://gatherallaround.com');
  const r3 = await run(null, 'PUT');
  chk('PUT: 405', r3.status === 405);
}
// ── 2. GET 진단
{
  mockFetch([
    ['events?select=id', { body: [] }],
    ['event_tickets?select=id', { body: [] }],
    ['event_ticket_seats?select=code', { body: [] }],
    ['rpc/book_event_ticket', { method: 'POST', body: { ok: false, error: 'not_found' } }],
  ]);
  const j = await (await run(null, 'GET')).json();
  chk('진단: 테이블(좌석 포함)·RPC 확인', j['환경변수_SUPABASE'] === true && j['events_테이블'] === true
    && j['event_ticket_seats_테이블'] === true && j['book_rpc'] === true, JSON.stringify(j).slice(0, 120));
}
// ── 3. book 입력 검증 (fetch 0회)
{
  mockFetch([]);
  const cases = [
    [{ action: 'book', event_id: 'x', name: 'a', phone: '01012345678', qty: 1 }, 'bad_event'],
    [{ action: 'book', event_id: EV_ID, name: '', phone: '01012345678', qty: 1 }, 'bad_name'],
    [{ action: 'book', event_id: EV_ID, name: 'a', phone: '021234567', qty: 1 }, 'bad_phone'],
    [{ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 0 }, 'bad_qty'],
    [{ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 'x' }, 'bad_qty'],
  ];
  let ok = true;
  for (const [b, code] of cases) {
    const r = await run(b); const j = await r.json();
    if (r.status !== 400 || j.error !== code) { ok = false; console.log('   ✗', code, r.status, j.error); }
  }
  chk('book: 형식 검증 5종 → 400 + fetch 0회', ok && calls.length === 0);
}
// ── 4. book 성공 (RPC 패스스루 + 코드 형식 + 매수별 좌석 QR)
{
  let sentCode = null, seatStore = [];
  mockFetch([
    ['events?id=eq.' + EV_ID, { body: [{ starts_at: FUTURE }] }],
    ['rpc/book_event_ticket', { method: 'POST', body: (rec) => {
      sentCode = JSON.parse(rec.body).p_code;
      return { ok: true, ticket: { id: TK_ID, code: sentCode, qty: 2, status: 'pending_payment' }, event: { id: EV_ID, price: 15000 } };
    } }],
    ['event_ticket_seats?ticket_id=', { method: 'GET', body: () => seatStore }],
    ['event_ticket_seats', { method: 'POST', body: (rec) => {
      seatStore = JSON.parse(rec.body).map(x => ({ code: x.code, seat_no: x.seat_no, checked_in_at: null }));
      return seatStore;
    } }],
    ['event_tickets?id=eq.' + TK_ID, { method: 'PATCH', body: [] }],
  ]);
  const j = await (await run({ action: 'book', event_id: EV_ID, name: ' 홍길동 ', phone: '010-1234-5678', qty: 2, answer: ' 밴드 스컬 보러요 ' })).json();
  const rpcCall = calls.find(c => c.url.includes('rpc/book_event_ticket'));
  const sent = JSON.parse(rpcCall.body);
  const ansPatch = calls.find(c => c.method === 'PATCH' && c.url.includes('event_tickets?id=eq.'));
  const ansSaved = ansPatch ? JSON.parse(JSON.parse(ansPatch.body).answer) : null;
  chk('book: 성공 패스스루', j.ok === true && j.ticket.code === sentCode);
  chk('book: 구형 answer도 문답 JSON으로 저장(trim)', Array.isArray(ansSaved) && ansSaved[0].a === '밴드 스컬 보러요'
    && j.ticket.answer === JSON.parse(ansPatch.body).answer, ansPatch && JSON.parse(ansPatch.body).answer);
  chk('book: 코드 6자리(혼동문자 제외) 서버 생성', /^[A-HJ-NP-Z2-9]{6}$/.test(sentCode), sentCode);
  chk('book: 이름 trim + 전화 정규화', sent.p_name === '홍길동' && sent.p_phone === '01012345678');
  chk('book: service key 헤더', rpcCall.headers.apikey === 'sk-service');
  chk('book: 매수별 좌석 QR — 1번=예매번호, 2번=별도 6자리 코드', Array.isArray(j.seats) && j.seats.length === 2
    && j.seats[0].code === sentCode && j.seats[1].code !== sentCode && /^[A-HJ-NP-Z2-9]{6}$/.test(j.seats[1].code),
    JSON.stringify(j.seats));
}
// ── 5. book: code_collision 재시도 → 성공 / 5회 초과 포기
{
  let n = 0;
  mockFetch([
    ['events?id=', { body: [] }],
    ['rpc/', { method: 'POST', body: () => (++n < 3 ? { ok: false, error: 'code_collision' } : { ok: true, ticket: {}, event: {} }) }],
    ['event_ticket_seats', { body: [] }],
  ]);
  const j = await (await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 })).json();
  chk('book: 충돌 2회 후 3번째 성공', j.ok === true && n === 3);
  mockFetch([['events?id=', { body: [] }], ['rpc/', { method: 'POST', body: { ok: false, error: 'code_collision' } }]]);
  const r2 = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 });
  chk('book: 5회 모두 충돌 → 502 + 5회 시도', r2.status === 502 && calls.filter(c => c.url.includes('rpc/')).length === 5);
}
// ── 6. book: RPC 에러 매핑 + 시작 시간 마감
{
  mockFetch([['events?id=', { body: [] }], ['rpc/', { method: 'POST', body: { ok: false, error: 'sold_out', remaining: 3 } }]]);
  const r = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 5 });
  const j = await r.json();
  chk('book: sold_out → 409 + 잔여석 메시지', r.status === 409 && j.remaining === 3 && j.message.includes('잔여 3석'));
  mockFetch([['events?id=', { body: [] }], ['rpc/', { method: 'POST', body: { ok: false, error: 'duplicate' } }]]);
  const r2 = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 });
  chk('book: duplicate → 409', r2.status === 409);
  mockFetch([['events?id=', { body: [] }], ['rpc/', { method: 'POST', body: { ok: false, error: 'started' } }]]);
  const r3 = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 });
  chk('book: started(RPC) → 409', r3.status === 409);
  mockFetch([['events?id=', { body: [{ starts_at: PAST }] }]]);
  const r4 = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 });
  chk('book: 공연 시작 후 → 409 started (RPC 미호출)', r4.status === 409 && (await r4.json()).error === 'started'
    && !calls.some(c => c.url.includes('rpc/')));
  mockFetch([['events?id=', { body: [{ starts_at: FUTURE, booking_question: '어느 팀?', booking_question_required: true }] }]]);
  const r5 = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 });
  chk('book: 필수 질문(구형) 미답변 → 400 need_answer (RPC 미호출)', r5.status === 400 && (await r5.json()).error === 'need_answer'
    && !calls.some(c => c.url.includes('rpc/')));
  mockFetch([['events?id=', { body: [{ starts_at: FUTURE,
    booking_questions: [{ q: '어느 팀?', required: false }, { q: '동행인?', required: true }] }] }]]);
  const r6 = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1,
    answers: [{ q: '어느 팀?', a: '스컬' }, { q: '동행인?', a: '' }] });
  chk('book: 복수 질문 중 필수(2번) 미답변 → 400 need_answer', r6.status === 400 && (await r6.json()).error === 'need_answer');
  mockFetch([['events?id=', { body: [{ starts_at: FUTURE, sales_open_at: new Date(Date.now() + 3600e3).toISOString() }] }]]);
  const r7 = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 });
  chk('book: 예매 오픈 전 → 409 not_open (RPC 미호출)', r7.status === 409 && (await r7.json()).error === 'not_open'
    && !calls.some(c => c.url.includes('rpc/')));
}
// ── 7. lookup: 코드 존재+전화 불일치 = 코드 없음과 동일 404
{
  mockFetch([['event_tickets?code=eq.ABCXYZ', { body: [TICKET()] }]]);
  const rA = await run({ action: 'lookup', code: 'abcxyz', phone: '01099999999' });
  mockFetch([['event_tickets?code=eq.QQQQQQ', { body: [] }]]);
  const rB = await run({ action: 'lookup', code: 'QQQQQQ', phone: '01012345678' });
  const [jA, jB] = [await rA.json(), await rB.json()];
  chk('lookup: 전화 불일치와 코드 없음이 동일 응답', rA.status === 404 && rB.status === 404 && jA.message === jB.message);
}
// ── 8. lookup 성공 (소문자 code 정규화 + event 분리 + 좌석 지연 생성)
{
  let seatStore = [];
  mockFetch([
    ['event_tickets?code=eq.ABCXYZ', { body: [TICKET()] }],
    ['event_ticket_seats?ticket_id=', { method: 'GET', body: () => seatStore }],
    ['event_ticket_seats', { method: 'POST', body: (rec) => {
      seatStore = JSON.parse(rec.body).map(x => ({ code: x.code, seat_no: x.seat_no, checked_in_at: null }));
      return seatStore;
    } }],
  ]);
  const j = await (await run({ action: 'lookup', code: ' abcxyz ', phone: '010-1234-5678' })).json();
  chk('lookup: 성공 + ticket/event 분리', j.ok === true && j.ticket.code === 'ABCXYZ' && j.event.title === '여름 공연' && !j.ticket.events);
  chk('lookup: 과거 예매도 좌석 보충(qty 2 → 좌석 2, 1번=예매번호)', j.seats.length === 2
    && j.seats[0].code === 'ABCXYZ' && j.seats[0].seat_no === 1 && j.seats[1].code !== 'ABCXYZ', JSON.stringify(j.seats));
}
// ── 9. cancel 성공 (조건부 PATCH)
{
  mockFetch([
    ['event_tickets?code=eq.ABCXYZ', { body: [TICKET()] }],
    ['status=in.(pending_payment,confirmed)', { method: 'PATCH', body: [{ id: TK_ID, status: 'cancelled' }] }],
  ]);
  const j = await (await run({ action: 'cancel', code: 'ABCXYZ', phone: '01012345678' })).json();
  const patch = calls.find(c => c.method === 'PATCH');
  chk('cancel: 성공 + cancelled_by=buyer', j.ok === true && JSON.parse(patch.body).cancelled_by === 'buyer');
  chk('cancel: 조건부 PATCH(미체크인 한정)', patch.url.includes('checked_in_at=is.null'));
}
// ── 10. cancel 차단 3종
{
  mockFetch([['event_tickets?code=eq.ABCXYZ', { body: [TICKET({ checked_in_at: PAST })] }]]);
  const r1 = await run({ action: 'cancel', code: 'ABCXYZ', phone: '01012345678' });
  chk('cancel: 입장 완료 → 409', r1.status === 409 && (await r1.json()).error === 'checked_in');
  mockFetch([['event_tickets?code=eq.ABCXYZ', { body: [TICKET({ events: { ...TICKET().events, starts_at: PAST } })] }]]);
  const r2 = await run({ action: 'cancel', code: 'ABCXYZ', phone: '01012345678' });
  chk('cancel: 공연 시작 후 → 409', r2.status === 409 && (await r2.json()).error === 'started');
  mockFetch([
    ['event_tickets?code=eq.ABCXYZ', { body: [TICKET()] }],
    ['status=in.(pending_payment,confirmed)', { method: 'PATCH', body: [] }],
  ]);
  const r3 = await run({ action: 'cancel', code: 'ABCXYZ', phone: '01012345678' });
  chk('cancel: 갱신 0행(경합) → 409', r3.status === 409 && (await r3.json()).error === 'not_cancellable');
}
// ── 10b. cancel_seat: 티켓 1장(좌석) 부분 취소
{
  const seatLookup = (tOver = {}, sOver = {}) => ['event_ticket_seats?code=eq.ZZ9PQR&select', { method: 'GET',
    body: [{ code: 'ZZ9PQR', seat_no: 2, checked_in_at: null, cancelled_at: null, ...sOver,
      event_tickets: { id: TK_ID, code: 'ABCXYZ', buyer_phone: '01012345678', qty: 3, status: 'confirmed', checked_in_at: null,
        events: { id: EV_ID, title: '공연', starts_at: FUTURE }, ...tOver } }] }];
  const SEATS3 = [
    { code: 'ABCXYZ', seat_no: 1, checked_in_at: null, cancelled_at: null },
    { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null, cancelled_at: null },
    { code: 'KM4TUV', seat_no: 3, checked_in_at: null, cancelled_at: null }];

  // 성공: 3장 중 1장 취소 → 좌석 cancelled + qty 3→2 (조건부 차감)
  mockFetch([seatLookup(),
    ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&select=code,seat_no', { method: 'GET', body: SEATS3 }],
    ['event_ticket_seats?code=eq.ZZ9PQR&cancelled_at=is.null&checked_in_at=is.null', { method: 'PATCH', body: [{ code: 'ZZ9PQR' }] }],
    ['event_tickets?id=eq.' + TK_ID + '&select=qty,status', { method: 'GET', body: [{ qty: 3, status: 'confirmed' }] }],
    ['event_tickets?id=eq.' + TK_ID + '&qty=eq.3', { method: 'PATCH', body: [{ id: TK_ID, qty: 2 }] }],
    ['event_tickets?id=eq.' + TK_ID + '&select=*', { method: 'GET', body: [{ id: TK_ID, code: 'ABCXYZ', qty: 2, status: 'confirmed' }] }],
  ]);
  const j = await (await run({ action: 'cancel_seat', code: 'zz9pqr', phone: '010-1234-5678' })).json();
  const dq = calls.find(c => c.method === 'PATCH' && c.url.includes('qty=eq.3'));
  chk('cancel_seat: 3장 중 1장 취소 → 좌석 취소 + qty 3→2', j.ok === true && j.whole === false
    && j.ticket.qty === 2 && dq && JSON.parse(dq.body).qty === 2, JSON.stringify(j).slice(0, 100));

  // 입장한 좌석 → 409 / 공연 시작 후 → 409 / 전화 불일치 → 404
  mockFetch([seatLookup({}, { checked_in_at: PAST })]);
  chk('cancel_seat: 입장한 좌석 → 409', (await (await run({ action: 'cancel_seat', code: 'ZZ9PQR', phone: '01012345678' })).json()).error === 'checked_in');
  mockFetch([seatLookup({ events: { id: EV_ID, title: '공연', starts_at: PAST } })]);
  chk('cancel_seat: 공연 시작 후 → 409 started', (await (await run({ action: 'cancel_seat', code: 'ZZ9PQR', phone: '01012345678' })).json()).error === 'started');
  mockFetch([seatLookup()]);
  chk('cancel_seat: 전화 불일치 → 404 (존재 은닉)', (await run({ action: 'cancel_seat', code: 'ZZ9PQR', phone: '01099999999' })).status === 404);

  // 마지막 활성 좌석 → 예매 전체 취소로 전환
  mockFetch([
    ['event_ticket_seats?code=eq.ZZ9PQR&select', { method: 'GET',
      body: [{ code: 'ZZ9PQR', seat_no: 1, checked_in_at: null, cancelled_at: null,
        event_tickets: { id: TK_ID, code: 'ZZ9PQR', buyer_phone: '01012345678', qty: 1, status: 'pending_payment', checked_in_at: null,
          events: { id: EV_ID, title: '공연', starts_at: FUTURE } } }] }],
    ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&select=code,seat_no', { method: 'GET',
      body: [{ code: 'ZZ9PQR', seat_no: 1, checked_in_at: null, cancelled_at: null }] }],
    ['event_tickets?id=eq.' + TK_ID + '&status=in.(pending_payment,confirmed)', { method: 'PATCH', body: [{ id: TK_ID, status: 'cancelled' }] }],
    ['event_ticket_seats?code=eq.ZZ9PQR', { method: 'PATCH', body: [] }],
    ['event_tickets?id=eq.' + TK_ID + '&select=*', { method: 'GET', body: [{ id: TK_ID, qty: 1, status: 'cancelled' }] }],
  ]);
  const j5 = await (await run({ action: 'cancel_seat', code: 'ZZ9PQR', phone: '01012345678' })).json();
  const wp = calls.find(c => c.method === 'PATCH' && c.url.includes('status=in.'));
  chk('cancel_seat: 마지막 1장 → 예매 전체 취소(cancelled_by=buyer)', j5.ok === true && j5.whole === true
    && j5.ticket.status === 'cancelled' && JSON.parse(wp.body).cancelled_by === 'buyer');
}
// ── 11. 알 수 없는 action
{
  mockFetch([]);
  const r = await run({ action: 'hack' });
  chk('unknown action → 400', r.status === 400);
}

// ═══════════ 호스트 액션 (멀티팀 + 공동호스트) ═══════════
const HOST_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TEAM = { id: HOST_ID, kakao_id: '777', name: '밴드X', bio: '소개', sns: 'instagram.com/x', bank_info: '토스 111' };
const KAPI_OK = ['kapi.kakao.com', { body: { id: 777, kakao_account: { profile: { nickname: '닉네임' } } } }];
const KAPI_ADMIN = ['kapi.kakao.com', { body: { id: 4883868250 } }];
const MEMBERSHIP = (role) => [`event_host_members?host_id=eq.${HOST_ID}&kakao_id=eq.777`, { body: role ? [{ role }] : [] }];
const EVENT_ROW = (over = {}) => ({ id: EV_ID, host_id: HOST_ID, host_name: '밴드X', title: '공연', venue: '게더',
  starts_at: FUTURE, capacity: 40, price: 15000, bank_info: '토스 111', max_per_booking: 4, status: 'published', ...over });

// ── 12. 토큰 무효 → 401
{
  mockFetch([['kapi.kakao.com', { status: 401, body: { code: -401 } }]]);
  const r = await run({ action: 'my_events', kakao_token: 'expired', host_id: HOST_ID });
  chk('호스트: 카카오 토큰 무효 → 401', r.status === 401 && (await r.json()).error === 'auth');
  mockFetch([]);
  const r2 = await run({ action: 'my_events', kakao_token: '' });
  chk('호스트: 토큰 없음 → 401 + kapi 미호출', r2.status === 401 && calls.length === 0);
}
// ── 13. host_me: 팀 배열 반환
{
  mockFetch([KAPI_OK, ['event_host_members?kakao_id=eq.777', { body: [{ role: 'owner', event_hosts: TEAM }] }]]);
  const j = await (await run({ action: 'host_me', kakao_token: 't' })).json();
  chk('host_me: 팀 배열 + my_role', j.ok === true && j.teams.length === 1 && j.teams[0].id === HOST_ID && j.teams[0].my_role === 'owner');
  mockFetch([KAPI_OK, ['event_host_members?kakao_id=eq.777', { body: [] }]]);
  const j2 = await (await run({ action: 'host_me', kakao_token: 't' })).json();
  chk('host_me: 팀 없음 → 빈 배열', j2.ok === true && j2.teams.length === 0);
}
// ── 14. create_team / update_team
{
  mockFetch([KAPI_OK,
    ['event_hosts', { method: 'POST', body: [TEAM] }],
    ['event_host_members', { method: 'POST', body: [] }]]);
  const j = await (await run({ action: 'create_team', kakao_token: 't', name: ' 밴드X ', bio: '소개', sns: 'instagram.com/x' })).json();
  const memberIns = calls.find(c => c.url.endsWith('/event_host_members') && c.method === 'POST');
  chk('create_team: 팀 생성 + owner 멤버십(닉네임 저장)', j.ok === true && j.team.my_role === 'owner'
    && JSON.parse(memberIns.body).role === 'owner' && JSON.parse(memberIns.body).name === '닉네임');

  mockFetch([KAPI_OK, MEMBERSHIP('member')]);
  const r2 = await run({ action: 'update_team', kakao_token: 't', host_id: HOST_ID, name: 'x' });
  chk('update_team: 공동호스트(member)는 403', r2.status === 403 && (await r2.json()).error === 'not_team_owner');

  mockFetch([KAPI_OK, MEMBERSHIP('owner'),
    [`events?host_id=eq.${HOST_ID}`, { method: 'PATCH', body: [] }],
    [`event_hosts?id=eq.${HOST_ID}`, { method: 'PATCH', body: [{ ...TEAM, name: '새이름' }] }]]);
  const j3 = await (await run({ action: 'update_team', kakao_token: 't', host_id: HOST_ID, name: '새이름' })).json();
  const sync = calls.find(c => c.url.includes('events?host_id=eq.'));
  chk('update_team: owner 성공 + events.host_name 동기화', j3.ok === true && j3.team.name === '새이름'
    && JSON.parse(sync.body).host_name === '새이름');
}
// ── 15. create_event: 멤버십·검증
{
  mockFetch([KAPI_OK, MEMBERSHIP(null)]);
  const r = await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID, event: {} });
  chk('create_event: 비멤버 → 403', r.status === 403 && (await r.json()).error === 'not_member');

  const base = { title: '공연', venue: '게더', starts_at: FUTURE, capacity: 40, price: 15000, max_per_booking: 4, description: '<p>소개</p>' };
  mockFetch([KAPI_OK, MEMBERSHIP('member'),
    [`event_hosts?id=eq.${HOST_ID}`, { body: [{ ...TEAM, bank_info: null }] }]]);
  const r2 = await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID, event: { ...base, bank_info: '' } });
  chk('create_event: 유료 무계좌 → 400 need_bank', r2.status === 400 && (await r2.json()).error === 'need_bank');

  mockFetch([KAPI_OK, MEMBERSHIP('member'),
    [`event_hosts?id=eq.${HOST_ID}`, { body: [TEAM] }],
    ['events', { method: 'POST', body: [{ id: EV_ID }] }]]);
  const poster = 'https://sb.test/storage/v1/object/public/community-images/events/1.jpg';
  const j3 = await (await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID,
    event: { ...base, poster_url: poster, sales_open_at: new Date(Date.now() + 86400e3).toISOString(),
      booking_questions: [{ q: ' 어떤 팀을 보러 오시나요? ', required: true }, { q: '동행인이 있나요?', required: false }, { q: '   ', required: true }],
      venue_address: '서울 마포구', venue_lat: 37.5511, venue_lng: 126.9203 } })).json();
  const ins = JSON.parse(calls.find(c => c.url.endsWith('/events') && c.method === 'POST').body);
  chk('create_event: 공동호스트도 등록 가능 + host_id/host_name/좌표', j3.ok === true && ins.host_id === HOST_ID
    && ins.host_name === '밴드X' && ins.venue_lat === 37.5511 && ins.bank_info === '토스 111');
  chk('create_event: 질문 배열 저장(trim·빈 질문 제거) + 구형 컬럼 동기', Array.isArray(ins.booking_questions)
    && ins.booking_questions.length === 2 && ins.booking_questions[0].q === '어떤 팀을 보러 오시나요?'
    && ins.booking_questions[0].required === true && ins.booking_question === '어떤 팀을 보러 오시나요?'
    && ins.booking_question_required === true, JSON.stringify(ins.booking_questions));

  chk('create_event: 예매 오픈 일시 저장', !!ins.sales_open_at);

  // 소개 비어 있으면 400
  mockFetch([KAPI_OK, MEMBERSHIP('owner'), [`event_hosts?id=eq.${HOST_ID}`, { body: [TEAM] }]]);
  const rNoDesc = await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID, event: { ...base, description: '<p><br></p>' } });
  chk('create_event: 공연 소개 필수 → 400', rNoDesc.status === 400 && (await rNoDesc.json()).message.includes('소개'));

  // 예매 오픈이 공연 일시 이후면 400
  mockFetch([KAPI_OK, MEMBERSHIP('owner'), [`event_hosts?id=eq.${HOST_ID}`, { body: [TEAM] }]]);
  const rBadOpen = await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID,
    event: { ...base, sales_open_at: new Date(Date.now() + 14 * 86400e3).toISOString() } });
  chk('create_event: 오픈 일시가 공연 이후 → 400', rBadOpen.status === 400 && (await rBadOpen.json()).error === 'bad_sales_open');

  mockFetch([KAPI_OK, MEMBERSHIP('owner'), [`event_hosts?id=eq.${HOST_ID}`, { body: [TEAM] }]]);
  const rBad = await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID, event: { ...base, venue_lat: 999, venue_lng: 126.9 } });
  chk('create_event: 좌표 범위 밖 → 400', rBad.status === 400);
}
// ── 16. update_event: 멤버십 소유권 + ADMIN 백스톱 + 정원 축소
{
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP(null),
    ['event_co_teams?event_id=eq.', { body: [] }]]);
  const r = await run({ action: 'update_event', kakao_token: 't', event_id: EV_ID, patch: { title: 'x' } });
  chk('update_event: 비멤버(공동팀도 아님) → 403', r.status === 403);

  mockFetch([KAPI_ADMIN, ['events?id=eq.', { body: [EVENT_ROW()] }],
    ['events?id=eq.' + EV_ID, { method: 'PATCH', body: [{ id: EV_ID, title: '관리자수정' }] }]]);
  const j2 = await (await run({ action: 'update_event', kakao_token: 't', event_id: EV_ID, patch: { title: '관리자수정' } })).json();
  chk('update_event: ADMIN 백스톱(멤버십 조회 없이) 통과', j2.ok === true);

  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP('member'),
    ['status=in.(pending_payment,confirmed)&select=qty', { body: [{ qty: 3 }, { qty: 2 }] }]]);
  const r3 = await run({ action: 'update_event', kakao_token: 't', event_id: EV_ID, patch: { capacity: 3 } });
  chk('update_event: 정원<예매(5석) → 409', r3.status === 409 && (await r3.json()).error === 'capacity_low');
}
// ── 16b. delete_event: 주최팀 전용 + 살아있는 예매 가드
{
  // 주최팀 아님 → 403 (공동 관리팀도 불가)
  mockFetch([KAPI_OK, [`events?id=eq.${EV_ID}&select=id,host_id`, { body: [{ id: EV_ID, host_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }] }],
    ['event_host_members?', { body: [] }]]);
  const r1 = await run({ action: 'delete_event', kakao_token: 't', event_id: EV_ID });
  chk('delete_event: 주최팀 아니면 403', r1.status === 403 && (await r1.json()).error === 'not_host_team');

  // 살아있는 예매 존재 → 409
  mockFetch([KAPI_OK, [`events?id=eq.${EV_ID}&select=id,host_id`, { body: [{ id: EV_ID, host_id: HOST_ID }] }],
    MEMBERSHIP('member'),
    ['event_tickets?event_id=eq.' + EV_ID + '&status=in.', { body: [{ id: TK_ID }] }]]);
  const r2 = await run({ action: 'delete_event', kakao_token: 't', event_id: EV_ID });
  chk('delete_event: 예매 있으면 409 has_tickets', r2.status === 409 && (await r2.json()).error === 'has_tickets');

  // 성공 — 취소 예매 기록 삭제 후 공연 삭제
  mockFetch([KAPI_OK, [`events?id=eq.${EV_ID}&select=id,host_id`, { body: [{ id: EV_ID, host_id: HOST_ID }] }],
    MEMBERSHIP('member'),
    ['event_tickets?event_id=eq.' + EV_ID + '&status=in.', { body: [] }],
    ['event_tickets?event_id=eq.' + EV_ID, { method: 'DELETE', body: [] }],
    ['events?id=eq.' + EV_ID, { method: 'DELETE', body: [{ id: EV_ID }] }]]);
  const j3 = await (await run({ action: 'delete_event', kakao_token: 't', event_id: EV_ID })).json();
  const delSeq = calls.filter(c => c.method === 'DELETE').map(c => c.url.includes('event_tickets') ? 'tickets' : 'events').join(',');
  chk('delete_event: 성공 — 예매 기록 → 공연 순 삭제', j3.ok === true && delSeq === 'tickets,events', delSeq);
}
// ── 17. my_events: host_id 스코프 + 집계
{
  mockFetch([KAPI_OK, MEMBERSHIP('member'),
    [`events?host_id=eq.${HOST_ID}`, { body: [EVENT_ROW()] }],
    [`event_co_teams?host_id=eq.${HOST_ID}`, { body: [] }],
    ['event_tickets?event_id=in.', { body: [
      { event_id: EV_ID, qty: 2, status: 'confirmed' },
      { event_id: EV_ID, qty: 3, status: 'pending_payment' },
      { event_id: EV_ID, qty: 1, status: 'cancelled' },
    ] }],
    ['event_ticket_seats?select=', { body: [
      { checked_in_at: PAST, event_tickets: { event_id: EV_ID } },
      { checked_in_at: PAST, event_tickets: { event_id: EV_ID } },
    ] }]]);
  const j = await (await run({ action: 'my_events', kakao_token: 't', host_id: HOST_ID })).json();
  const s = j.events[0].stats;
  chk('my_events: 팀 스코프 + 집계(taken 5/확정 2/대기 3/입장은 좌석 기준 2)', j.ok === true
    && s.taken === 5 && s.confirmed === 2 && s.pending === 3 && s.checked_in === 2, JSON.stringify(s));
  mockFetch([KAPI_OK, MEMBERSHIP(null)]);
  const r2 = await run({ action: 'my_events', kakao_token: 't', host_id: HOST_ID });
  chk('my_events: 비멤버 팀 조회 → 403', r2.status === 403);
}
// ── 18. confirm_payment: 멤버십 기반 티켓 소유권
{
  const T = { id: TK_ID, status: 'pending_payment', checked_in_at: null, events: { id: EV_ID, title: 'x', host_id: HOST_ID } };
  mockFetch([KAPI_OK, ['event_tickets?id=eq.' + TK_ID + '&select=', { body: [T] }], MEMBERSHIP('member'),
    ['status=eq.pending_payment', { method: 'PATCH', body: [{ id: TK_ID, status: 'confirmed' }] }]]);
  const j = await (await run({ action: 'confirm_payment', kakao_token: 't', ticket_id: TK_ID })).json();
  chk('confirm_payment: 공동호스트 성공', j.ok === true && j.ticket.status === 'confirmed');
  mockFetch([KAPI_OK, ['event_tickets?id=eq.' + TK_ID + '&select=', { body: [T] }], MEMBERSHIP('member'),
    ['status=eq.pending_payment', { method: 'PATCH', body: [] }]]);
  const r2 = await run({ action: 'confirm_payment', kakao_token: 't', ticket_id: TK_ID });
  chk('confirm_payment: 경합 0행 → 409', r2.status === 409);
}
// ── 19. checkin 상태머신 (좌석 코드 단위 — QR 1장 = 1명)
{
  const seatBody = (tOver = {}, sOver = {}) => [{ code: 'ABCXYZ', seat_no: 1, checked_in_at: null, ...sOver,
    event_tickets: { id: TK_ID, code: 'ABCXYZ', buyer_name: '홍길동', qty: 2, status: 'confirmed', checked_in_at: null,
      events: { id: EV_ID, title: '공연', starts_at: FUTURE, host_id: HOST_ID }, ...tOver } }];
  const seat = (tOver, sOver) => ['event_ticket_seats?code=eq.ABCXYZ&select', { method: 'GET', body: seatBody(tOver, sOver) }];

  mockFetch([KAPI_OK, ['event_ticket_seats?code=eq.QQQQQQ', { body: [] }], ['event_tickets?code=eq.QQQQQQ', { body: [] }]]);
  chk('checkin: 없는 코드 → 404', (await run({ action: 'checkin', kakao_token: 't', code: 'QQQQQQ' })).status === 404);
  mockFetch([KAPI_OK, seat({ status: 'cancelled' }), MEMBERSHIP('member')]);
  chk('checkin: 취소 티켓 → 409 cancelled', (await (await run({ action: 'checkin', kakao_token: 't', code: 'abcxyz' })).json()).error === 'cancelled');
  mockFetch([KAPI_OK, seat({ status: 'pending_payment' }), MEMBERSHIP('member')]);
  const jNC = await (await run({ action: 'checkin', kakao_token: 't', code: 'ABCXYZ' })).json();
  chk('checkin: 입금 미확인 → 409 + 티켓 id·event_id 동봉', jNC.error === 'not_confirmed' && jNC.ticket.id === TK_ID && jNC.ticket.event_id === EV_ID);
  mockFetch([KAPI_OK, seat({}, { checked_in_at: PAST }), MEMBERSHIP('member')]);
  const jAC = await (await run({ action: 'checkin', kakao_token: 't', code: 'ABCXYZ' })).json();
  chk('checkin: 좌석 중복 → 409 + 시각', jAC.error === 'already_checked_in' && jAC.checked_in_at === PAST);
  mockFetch([KAPI_OK, seat({}, { cancelled_at: PAST }), MEMBERSHIP('member')]);
  chk('checkin: 부분 취소된 좌석 → 409 cancelled', (await (await run({ action: 'checkin', kakao_token: 't', code: 'ABCXYZ' })).json()).error === 'cancelled');
  mockFetch([KAPI_OK, seat({}), MEMBERSHIP(null), ['event_co_teams?event_id=eq.', { body: [] }]]);
  chk('checkin: 타 팀 공연 → 403', (await run({ action: 'checkin', kakao_token: 't', code: 'ABCXYZ' })).status === 403);
  mockFetch([KAPI_OK, seat({}), MEMBERSHIP('member'),
    ['event_ticket_seats?code=eq.ABCXYZ&checked_in_at=is.null', { method: 'PATCH', body: [{ code: 'ABCXYZ', checked_in_at: 'now' }] }],
    ['event_tickets?id=eq.' + TK_ID, { method: 'PATCH', body: [] }],
    ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&select=checked_in_at', { method: 'GET', body: [{ checked_in_at: 'now' }, { checked_in_at: null }] }]]);
  const jOK = await (await run({ action: 'checkin', kakao_token: 't', code: 'ABCXYZ' })).json();
  chk('checkin: 성공 — 좌석 PATCH + 입장 현황(1/2) + 공연명', jOK.ok === true && jOK.ticket.event_title === '공연'
    && jOK.ticket.seat_no === 1 && jOK.ticket.seats_checked === 1 && jOK.ticket.seats_total === 2, JSON.stringify(jOK.ticket));

  // 과거 예매(좌석 미생성) — 티켓 코드로 좌석 만들어 이어감 (1번 좌석 = 예매번호)
  let seeded = false, seededRows = null;
  mockFetch([KAPI_OK,
    ['event_ticket_seats?code=eq.ABCXYZ&select', { method: 'GET', body: () => (seeded ? seatBody() : []) }],
    ['event_tickets?code=eq.ABCXYZ', { method: 'GET', body: [{ id: TK_ID, code: 'ABCXYZ', buyer_name: '홍길동', qty: 2, status: 'confirmed' }] }],
    ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&select=code,seat_no', { method: 'GET',
      body: () => (seeded ? [{ code: 'ABCXYZ', seat_no: 1 }, { code: 'QQ7MNP', seat_no: 2 }] : []) }],
    ['event_ticket_seats', { method: 'POST', body: (rec) => { seeded = true; seededRows = JSON.parse(rec.body); return []; } }],
    MEMBERSHIP('member'),
    ['event_ticket_seats?code=eq.ABCXYZ&checked_in_at=is.null', { method: 'PATCH', body: [{ code: 'ABCXYZ', checked_in_at: 'now' }] }],
    ['event_tickets?id=eq.' + TK_ID, { method: 'PATCH', body: [] }],
    ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&select=checked_in_at', { method: 'GET', body: [{ checked_in_at: 'now' }, { checked_in_at: null }] }]]);
  const jLG = await (await run({ action: 'checkin', kakao_token: 't', code: 'ABCXYZ' })).json();
  chk('checkin: 좌석 미생성 과거 예매 → 좌석 생성(1번=예매번호) 후 체크인', jLG.ok === true
    && seededRows && seededRows[0].code === 'ABCXYZ' && seededRows[0].seat_no === 1 && seededRows.length === 2, JSON.stringify(seededRows));
}
// ── 19b. uncheckin — 좌석 단위 입장 취소
{
  const seatRow = [{ code: 'ABCXYZ', seat_no: 2, checked_in_at: PAST,
    event_tickets: { id: TK_ID, qty: 2, status: 'confirmed', checked_in_at: PAST,
      events: { id: EV_ID, title: '공연', starts_at: FUTURE, host_id: HOST_ID } } }];
  mockFetch([KAPI_OK, ['event_ticket_seats?code=eq.ABCXYZ&select', { method: 'GET', body: seatRow }], MEMBERSHIP('member'),
    ['event_ticket_seats?code=eq.ABCXYZ&checked_in_at=not.is.null', { method: 'PATCH', body: [{ code: 'ABCXYZ', checked_in_at: null }] }],
    ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&checked_in_at=not.is.null', { method: 'GET', body: [] }],
    ['event_tickets?id=eq.' + TK_ID, { method: 'PATCH', body: [] }]]);
  const j = await (await run({ action: 'uncheckin', kakao_token: 't', code: 'ABCXYZ' })).json();
  const tkPatch = calls.find(c => c.method === 'PATCH' && c.url.includes('event_tickets?id=eq.'));
  chk('uncheckin: 좌석 해제 + 남은 입장 0 → 티켓 표시도 해제', j.ok === true && !!tkPatch
    && JSON.parse(tkPatch.body).checked_in_at === null);
  mockFetch([KAPI_OK, ['event_ticket_seats?code=eq.ABCXYZ&select', { method: 'GET', body: seatRow }], MEMBERSHIP('member'),
    ['event_ticket_seats?code=eq.ABCXYZ&checked_in_at=not.is.null', { method: 'PATCH', body: [] }]]);
  chk('uncheckin: 경합 0행 → 409', (await run({ action: 'uncheckin', kakao_token: 't', code: 'ABCXYZ' })).status === 409);
}
// ── 19c. host_cancel_seat — 부분 입장 후에도 미입장 티켓 취소 (시작 후 가능)
{
  mockFetch([KAPI_OK,
    ['event_ticket_seats?code=eq.KM4TUV&select', { method: 'GET',
      body: [{ code: 'KM4TUV', seat_no: 3, checked_in_at: null, cancelled_at: null,
        event_tickets: { id: TK_ID, qty: 3, status: 'confirmed', checked_in_at: PAST,
          events: { id: EV_ID, title: '공연', starts_at: PAST, host_id: HOST_ID } } }] }],
    MEMBERSHIP('member'),
    ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&select=code,seat_no', { method: 'GET', body: [
      { code: 'ABCXYZ', seat_no: 1, checked_in_at: PAST, cancelled_at: null },
      { code: 'QQ7MNP', seat_no: 2, checked_in_at: null, cancelled_at: null },
      { code: 'KM4TUV', seat_no: 3, checked_in_at: null, cancelled_at: null }] }],
    ['event_ticket_seats?code=eq.KM4TUV&cancelled_at=is.null', { method: 'PATCH', body: [{ code: 'KM4TUV' }] }],
    ['event_tickets?id=eq.' + TK_ID + '&select=qty,status', { method: 'GET', body: [{ qty: 3, status: 'confirmed' }] }],
    ['event_tickets?id=eq.' + TK_ID + '&qty=eq.3', { method: 'PATCH', body: [{ id: TK_ID, qty: 2 }] }],
    ['event_tickets?id=eq.' + TK_ID + '&select=*', { method: 'GET', body: [{ id: TK_ID, qty: 2, status: 'confirmed', checked_in_at: PAST }] }],
  ]);
  const j = await (await run({ action: 'host_cancel_seat', kakao_token: 't', code: 'KM4TUV' })).json();
  chk('host_cancel_seat: 1명 입장 후 미입장 1장 취소 — 공연 시작 후에도 가능', j.ok === true && j.whole === false && j.ticket.qty === 2,
    JSON.stringify(j).slice(0, 100));
  // 입장한 좌석은 호스트도 취소 불가
  mockFetch([KAPI_OK,
    ['event_ticket_seats?code=eq.KM4TUV&select', { method: 'GET',
      body: [{ code: 'KM4TUV', seat_no: 3, checked_in_at: PAST, cancelled_at: null,
        event_tickets: { id: TK_ID, qty: 3, status: 'confirmed', checked_in_at: PAST,
          events: { id: EV_ID, title: '공연', starts_at: PAST, host_id: HOST_ID } } }] }],
    MEMBERSHIP('member')]);
  chk('host_cancel_seat: 입장한 좌석 → 409', (await (await run({ action: 'host_cancel_seat', kakao_token: 't', code: 'KM4TUV' })).json()).error === 'checked_in');
}
// ── 20. 초대: 생성(owner만)·수락·만료
{
  mockFetch([KAPI_OK, MEMBERSHIP('member')]);
  const r = await run({ action: 'create_invite', kakao_token: 't', host_id: HOST_ID });
  chk('create_invite: member → 403 (owner 전용)', r.status === 403);

  mockFetch([KAPI_OK, MEMBERSHIP('owner'),
    [`event_host_invites?host_id=eq.${HOST_ID}`, { method: 'DELETE', body: [] }],
    ['event_host_invites', { method: 'POST', body: [] }]]);
  const j2 = await (await run({ action: 'create_invite', kakao_token: 't', host_id: HOST_ID })).json();
  const del = calls.find(c => c.method === 'DELETE');
  chk('create_invite: 기존 코드 대체 + 6자리 + 7일 만료', j2.ok === true && /^[A-HJ-NP-Z2-9]{6}$/.test(j2.token)
    && !!del && new Date(j2.expires_at) > new Date(Date.now() + 6 * 86400e3));

  mockFetch([KAPI_OK]);
  const r3 = await run({ action: 'accept_invite', kakao_token: 't', token: 'zzz' });
  chk('accept_invite: 형식 오류 → 400 + DB 미조회', r3.status === 400 && calls.length === 1);

  const TOKEN = 'HJKMNP';
  mockFetch([KAPI_OK, [`event_host_invites?token=eq.${TOKEN}`, { body: [] }]]);
  chk('accept_invite: 없는 토큰 → 404', (await run({ action: 'accept_invite', kakao_token: 't', token: TOKEN })).status === 404);

  mockFetch([KAPI_OK, [`event_host_invites?token=eq.${TOKEN}`, { body: [{ token: TOKEN, host_id: HOST_ID, expires_at: PAST, event_hosts: { id: HOST_ID, name: '밴드X' } }] }]]);
  chk('accept_invite: 만료 → 409', (await run({ action: 'accept_invite', kakao_token: 't', token: TOKEN })).status === 409);

  mockFetch([KAPI_OK,
    [`event_host_invites?token=eq.${TOKEN}`, { body: [{ token: TOKEN, host_id: HOST_ID, expires_at: FUTURE, event_hosts: { id: HOST_ID, name: '밴드X' } }] }],
    ['event_host_members?on_conflict=host_id,kakao_id', { method: 'POST', body: [] }]]);
  const j6 = await (await run({ action: 'accept_invite', kakao_token: 't', token: TOKEN })).json();
  const memIns = calls.find(c => c.url.includes('on_conflict=host_id,kakao_id'));
  chk('accept_invite: 성공 — member 멤버십(닉네임) + 팀명 반환', j6.ok === true && j6.team.name === '밴드X'
    && JSON.parse(memIns.body).role === 'member' && JSON.parse(memIns.body).name === '닉네임'
    && memIns.headers.Prefer.includes('ignore-duplicates'));
}
// ── 21. 멤버 관리
{
  mockFetch([KAPI_OK, MEMBERSHIP('member'),
    [`event_host_members?host_id=eq.${HOST_ID}&select=`, { body: [{ kakao_id: '777', name: '닉네임', role: 'owner' }] }]]);
  const j = await (await run({ action: 'list_members', kakao_token: 't', host_id: HOST_ID })).json();
  chk('list_members: 멤버 조회 + my_role/my_kakao_id', j.ok === true && j.members.length === 1 && j.my_role === 'member' && j.my_kakao_id === '777');

  mockFetch([KAPI_OK, MEMBERSHIP('owner'),
    ['role=eq.member', { method: 'DELETE', body: [] }]]);
  const r2 = await run({ action: 'remove_member', kakao_token: 't', host_id: HOST_ID, member_kakao_id: '888' });
  chk('remove_member: owner 대상 → 409 (조건부 DELETE 0행)', r2.status === 409);

  mockFetch([KAPI_OK, MEMBERSHIP('owner'),
    ['role=eq.member', { method: 'DELETE', body: [{ kakao_id: '888' }] }]]);
  const j3 = await (await run({ action: 'remove_member', kakao_token: 't', host_id: HOST_ID, member_kakao_id: '888' })).json();
  chk('remove_member: member 내보내기 성공', j3.ok === true);
}
// ── 22. 공연 공동 관리팀 (연합공연)
{
  const CO_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  // 공동 관리팀 멤버가 공연 관리 가능 (주최팀 멤버십 없음 → co-teams 경유)
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP(null),
    ['event_co_teams?event_id=eq.', { body: [{ host_id: CO_ID }] }],
    [`event_host_members?kakao_id=eq.777&host_id=in.(${CO_ID})`, { body: [{ host_id: CO_ID }] }],
    ['events?id=eq.' + EV_ID, { method: 'PATCH', body: [{ id: EV_ID, title: '공동수정' }] }]]);
  const j = await (await run({ action: 'update_event', kakao_token: 't', event_id: EV_ID, patch: { title: '공동수정' } })).json();
  chk('공동 관리팀 멤버: 공연 수정 가능', j.ok === true);

  // create_event_invite — 주최팀 아님(공동팀 소속) → 403
  mockFetch([KAPI_OK, [`events?id=eq.${EV_ID}&select=id,title,host_id`, { body: [{ id: EV_ID, title: '공연', host_id: HOST_ID }] }],
    MEMBERSHIP(null)]);
  const r2 = await run({ action: 'create_event_invite', kakao_token: 't', event_id: EV_ID });
  chk('create_event_invite: 주최팀 아니면 403', r2.status === 403 && (await r2.json()).error === 'not_host_team');

  // create_event_invite 성공 (기존 토큰 대체)
  mockFetch([KAPI_OK, [`events?id=eq.${EV_ID}&select=id,title,host_id`, { body: [{ id: EV_ID, title: '연합공연', host_id: HOST_ID }] }],
    MEMBERSHIP('member'),
    [`event_co_invites?event_id=eq.${EV_ID}`, { method: 'DELETE', body: [] }],
    ['event_co_invites', { method: 'POST', body: [] }]]);
  const j3 = await (await run({ action: 'create_event_invite', kakao_token: 't', event_id: EV_ID })).json();
  chk('create_event_invite: 성공 + 6자리 코드 + 공연명', j3.ok === true && /^[A-HJ-NP-Z2-9]{6}$/.test(j3.token) && j3.event.title === '연합공연');

  // accept_event_invite — 주최팀 자신 → 409 own_team
  const TOKEN = 'QRSTUV';
  const INV = (hostId) => [`event_co_invites?token=eq.${TOKEN}`, { body: [{ token: TOKEN, expires_at: FUTURE, events: { id: EV_ID, title: '연합공연', host_id: hostId } }] }];
  mockFetch([KAPI_OK, MEMBERSHIP('owner'), INV(HOST_ID)]);
  const r4 = await run({ action: 'accept_event_invite', kakao_token: 't', token: TOKEN, host_id: HOST_ID });
  chk('accept_event_invite: 주최팀 자신 → 409', r4.status === 409 && (await r4.json()).error === 'own_team');

  // accept_event_invite — 팀 owner가 수락 성공
  mockFetch([KAPI_OK, MEMBERSHIP('owner'), INV(CO_ID),
    ['event_co_teams?on_conflict=event_id,host_id', { method: 'POST', body: [] }]]);
  const j5 = await (await run({ action: 'accept_event_invite', kakao_token: 't', token: TOKEN, host_id: HOST_ID })).json();
  const ins = calls.find(c => c.url.includes('event_co_teams?on_conflict'));
  chk('accept_event_invite: 성공 — 팀 단위 합류(ignore-duplicates)', j5.ok === true && j5.event.title === '연합공연'
    && JSON.parse(ins.body).host_id === HOST_ID && ins.headers.Prefer.includes('ignore-duplicates'));

  // accept — member는 403 (팀 소유자만 팀을 대표해 수락)
  mockFetch([KAPI_OK, MEMBERSHIP('member')]);
  chk('accept_event_invite: 팀 member → 403', (await run({ action: 'accept_event_invite', kakao_token: 't', token: TOKEN, host_id: HOST_ID })).status === 403);

  // remove_co_team — 참여팀 수정은 주최팀만 (공동팀 owner의 자진 탈퇴도 불가)
  mockFetch([KAPI_OK, [`events?id=eq.${EV_ID}&select=id,host_id`, { body: [{ id: EV_ID, host_id: CO_ID }] }],
    [`event_host_members?host_id=eq.${CO_ID}&kakao_id=eq.777`, { body: [] }]]);      // 주최팀(CO_ID) 멤버 아님
  const r7 = await run({ action: 'remove_co_team', kakao_token: 't', event_id: EV_ID, host_id: HOST_ID });
  chk('remove_co_team: 주최팀 아니면(공동팀 owner 포함) 403', r7.status === 403 && (await r7.json()).error === 'not_host_team');
  mockFetch([KAPI_OK, [`events?id=eq.${EV_ID}&select=id,host_id`, { body: [{ id: EV_ID, host_id: HOST_ID }] }],
    MEMBERSHIP('member'),
    ['event_co_teams?event_id=eq.', { method: 'DELETE', body: [{ host_id: CO_ID }] }]]);
  const j7 = await (await run({ action: 'remove_co_team', kakao_token: 't', event_id: EV_ID, host_id: CO_ID })).json();
  chk('remove_co_team: 주최팀 멤버는 성공', j7.ok === true);

  // attendees에 co_teams + is_host_team + 티켓별 좌석 첨부
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP('member'),
    ['event_tickets?event_id=eq.', { body: [{ id: TK_ID, qty: 2, status: 'confirmed', checked_in_at: null }] }],
    ['event_ticket_seats?ticket_id=in.', { body: [
      { ticket_id: TK_ID, code: 'ABCXYZ', seat_no: 1, checked_in_at: PAST },
      { ticket_id: TK_ID, code: 'QQ7MNP', seat_no: 2, checked_in_at: null }] }],
    ['event_co_teams?event_id=eq.', { body: [{ host_id: CO_ID, event_hosts: { id: CO_ID, name: '어쿠스틱 팀', logo_url: null } }] }]]);
  const j8 = await (await run({ action: 'attendees', kakao_token: 't', event_id: EV_ID })).json();
  chk('attendees: co_teams + 티켓별 좌석(입장 1/2) 첨부', j8.ok === true && j8.co_teams[0].name === '어쿠스틱 팀'
    && j8.is_host_team === true && j8.tickets[0].seats.length === 2 && j8.tickets[0].seats[0].checked_in_at === PAST,
    JSON.stringify(j8.tickets && j8.tickets[0] && j8.tickets[0].seats));
}
// ── 23. my_events: 공동 관리 공연 병합
{
  const CO_EV = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  mockFetch([KAPI_OK, MEMBERSHIP('member'),
    [`events?host_id=eq.${HOST_ID}`, { body: [EVENT_ROW()] }],
    [`event_co_teams?host_id=eq.${HOST_ID}`, { body: [{ event_id: CO_EV }] }],
    [`events?id=in.(${CO_EV})`, { body: [EVENT_ROW({ id: CO_EV, title: '연합공연', host_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', host_name: '주최팀B' })] }],
    ['event_tickets?event_id=in.', { body: [] }],
    ['event_ticket_seats?select=', { body: [] }]]);
  const j = await (await run({ action: 'my_events', kakao_token: 't', host_id: HOST_ID })).json();
  const co = j.events.find(e => e.id === CO_EV);
  chk('my_events: 공동 관리 공연 병합 + co_hosted 플래그', j.ok === true && j.events.length === 2 && co && co.co_hosted === true && co.host_name === '주최팀B');
}

// ── 포스터 URL 접두: 호스트 업로드 + 포스터 꾸미기 미리보기(wappen/previews/)만, 그 밖은 bad_poster
{
  const base = { title: '공연', venue: '게더', starts_at: FUTURE, capacity: 40, price: 0, max_per_booking: 4, description: '<p>소개</p>' };
  const mk = () => mockFetch([KAPI_OK, MEMBERSHIP('member'), [`event_hosts?id=eq.${HOST_ID}`, { body: [TEAM] }], ['events', { method: 'POST', body: [{ id: EV_ID }] }]]);
  mk();
  const wp = 'https://sb.test/storage/v1/object/public/wappen/previews/u1/abc.jpg';
  const j = await (await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID, event: { ...base, poster_url: wp } })).json();
  const ins = JSON.parse(calls.find(c => c.url.endsWith('/events') && c.method === 'POST').body);
  chk('create_event: 포스터 꾸미기 미리보기 URL(wappen/previews/) 허용', j.ok === true && ins.poster_url === wp);
  mk();
  const r2 = await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID, event: { ...base, poster_url: 'https://sb.test/storage/v1/object/public/wappen/base/u1/x.png' } });
  chk('create_event: wappen 버킷이라도 previews/ 밖(base/)은 400 bad_poster', r2.status === 400 && (await r2.json()).error === 'bad_poster');
  mk();
  const r3 = await run({ action: 'create_event', kakao_token: 't', host_id: HOST_ID, event: { ...base, poster_url: 'https://evil.example/p.jpg' } });
  chk('create_event: 외부 URL → 400 bad_poster', r3.status === 400 && (await r3.json()).error === 'bad_poster');

  // update_event: 이미 걸린 포스터(접두 밖 — SQL 로 옮긴 지난 공연)를 그대로 보내면 통과, 다른 외부 URL 로 바꾸면 400
  const site = 'https://gatherallaround.com/img/shows/x.webp';
  mockFetch([KAPI_ADMIN, ['events?id=eq.', { body: [EVENT_ROW({ poster_url: site })] }],
    ['events?id=eq.' + EV_ID, { method: 'PATCH', body: [{ id: EV_ID }] }]]);
  const u1 = await (await run({ action: 'update_event', kakao_token: 't', event_id: EV_ID, patch: { title: '제목만', poster_url: site } })).json();
  const pb = JSON.parse((calls.find(c => c.method === 'PATCH') || {}).body || '{}');
  chk('update_event: 기존 포스터 그대로 → 통과(poster_url 은 건드리지 않음)', u1.ok === true && pb.title === '제목만' && !('poster_url' in pb));
  mockFetch([KAPI_ADMIN, ['events?id=eq.', { body: [EVENT_ROW({ poster_url: site })] }]]);
  const u2 = await run({ action: 'update_event', kakao_token: 't', event_id: EV_ID, patch: { poster_url: 'https://evil.example/p.jpg' } });
  chk('update_event: 다른 외부 URL 로 교체 → 400 bad_poster', u2.status === 400 && (await u2.json()).error === 'bad_poster');
}

// ── 13. 티켓 양도(링크 방식, 2026-10-20)
{
  const SEATS2 = [
    { code: 'ABCXYZ', seat_no: 1, checked_in_at: null, cancelled_at: null, transferred_from_name: null },
    { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null, cancelled_at: null, transferred_from_name: null }];
  const ticketLookup = (over = {}) => ['event_tickets?code=eq.ABCXYZ&select', { method: 'GET', body: [TICKET(over)] }];
  const seatsGet = (rows = SEATS2) => ['event_ticket_seats?ticket_id=eq.' + TK_ID + '&select=code,seat_no', { method: 'GET', body: rows }];
  // 13a. create_transfer 성공: 토큰 24자, DB 엔 sha256 해시만, 48시간, from_name·seat_no
  let inserted = null;
  mockFetch([ticketLookup(), seatsGet(),
    ['event_ticket_transfers?ticket_id=eq.' + TK_ID + '&status=in.(pending,claimed)', { method: 'GET', body: [] }],
    ['event_ticket_transfers', { method: 'POST', body: (rec) => { inserted = JSON.parse(rec.body); return [{ id: 'tr1', ...inserted }]; } }],
  ]);
  const j = await (await run({ action: 'create_transfer', code: 'abcxyz', phone: '010-1234-5678', seat_code: 'zz9pqr' })).json();
  const ttl = inserted ? (new Date(inserted.expires_at) - Date.now()) / 3600e3 : 0;
  chk('create_transfer: 토큰 24자 + DB 엔 해시(64 hex)만 + 48시간 + from_name·seat_no', j.ok === true && /^[A-HJ-NP-Z2-9]{24}$/.test(j.token)
    && inserted && /^[0-9a-f]{64}$/.test(inserted.token_hash) && inserted.token_hash !== j.token && inserted.from_name === '홍길동'
    && inserted.seat_no === 2 && inserted.seat_code === 'ZZ9PQR' && inserted.ticket_id === TK_ID && ttl > 47.9 && ttl <= 48, JSON.stringify(j).slice(0, 120));
  // 13b. 규칙: 입금 확정 전 / 입장한 좌석 / 대기 링크 있음 → 409
  mockFetch([ticketLookup({ status: 'pending_payment' })]);
  chk('create_transfer: 입금 확정 전 → 409 not_confirmed', (await (await run({ action: 'create_transfer', code: 'ABCXYZ', phone: '01012345678', seat_code: 'ZZ9PQR' })).json()).error === 'not_confirmed');
  mockFetch([ticketLookup(), seatsGet([SEATS2[0], { ...SEATS2[1], checked_in_at: PAST }])]);
  chk('create_transfer: 입장한 좌석 → 409 checked_in', (await (await run({ action: 'create_transfer', code: 'ABCXYZ', phone: '01012345678', seat_code: 'ZZ9PQR' })).json()).error === 'checked_in');
  mockFetch([ticketLookup(), seatsGet(), ['event_ticket_transfers?ticket_id=eq.' + TK_ID, { method: 'GET', body: [{ seat_code: 'ZZ9PQR', seat_no: 2, status: 'pending', expires_at: FUTURE }] }]]);
  chk('create_transfer: 대기 중 링크가 있으면 → 409 pending', (await (await run({ action: 'create_transfer', code: 'ABCXYZ', phone: '01012345678', seat_code: 'ZZ9PQR' })).json()).error === 'pending');
  mockFetch([ticketLookup(), ['event_ticket_transfers?ticket_id=eq.' + TK_ID + '&seat_code=eq.ZZ9PQR&status=eq.pending', { method: 'PATCH', body: [{ id: 'tr1' }] }],
    ['event_ticket_transfers?ticket_id=eq.' + TK_ID, { method: 'GET', body: [] }]]);
  chk('cancel_transfer: pending 조건부 PATCH → ok + 현황', (await (await run({ action: 'cancel_transfer', code: 'ABCXYZ', phone: '01012345678', seat_code: 'ZZ9PQR' })).json()).ok === true);
  // 13c. transfer_info / claim 거절 사유
  const TOKEN = 'ABCDEFGHJKMNPQRSTUVWXYZ2';
  const TR = (over = {}) => ({ id: 'tr1', event_id: EV_ID, ticket_id: TK_ID, seat_code: 'ZZ9PQR', seat_no: 2, status: 'pending', from_name: '홍길동', expires_at: FUTURE, to_name: null,
    events: { id: EV_ID, title: '여름 공연', host_name: '밴드X', venue: '게더', starts_at: FUTURE, price: 15000, bank_info: '토스 111', status: 'published' }, ...over });
  const trGet = (over) => ['event_ticket_transfers?token_hash=eq.', { method: 'GET', body: [TR(over)] }];
  let whole = null; // 13e 에서 통째 양도 결과를 담는다 — 원 예매 재조회가 같은 URL 이라 함수 본문으로
  const originGet = (over = {}) => ['event_tickets?id=eq.' + TK_ID + '&select=*', { method: 'GET',
    body: () => [{ id: TK_ID, event_id: EV_ID, code: 'ABCXYZ', buyer_name: '홍길동', buyer_phone: '01012345678', qty: 2, status: 'confirmed', ...over, ...(whole || {}) }] }];
  const seatGet = (over = {}) => ['event_ticket_seats?code=eq.ZZ9PQR&ticket_id=eq.' + TK_ID + '&select=*', { method: 'GET', body: [{ code: 'ZZ9PQR', ticket_id: TK_ID, seat_no: 2, checked_in_at: null, cancelled_at: null, ...over }] }];
  mockFetch([trGet(), originGet(), seatGet()]);
  const ji = await (await run({ action: 'transfer_info', token: TOKEN.toLowerCase() })).json();
  chk('transfer_info: pending → 공연·좌석·가려진 이름(홍*동), 계좌 정보 없음, 토큰 대소문자 무시', ji.ok === true && ji.status === 'pending' && ji.from_name === '홍*동'
    && ji.seat_no === 2 && ji.event.title === '여름 공연' && !('bank_info' in ji.event), JSON.stringify(ji).slice(0, 120));
  mockFetch([trGet({ expires_at: PAST })]);
  chk('transfer_info: 만료 → status expired', (await (await run({ action: 'transfer_info', token: TOKEN })).json()).status === 'expired');
  mockFetch([trGet(), originGet(), seatGet({ checked_in_at: PAST })]);
  chk('transfer_info: 좌석이 입장됨 → status unavailable', (await (await run({ action: 'transfer_info', token: TOKEN })).json()).status === 'unavailable');
  mockFetch([trGet({ status: 'claimed', to_name: '김철수' })]);
  chk('claim_transfer: 이미 받은 링크 → 409 used', (await (await run({ action: 'claim_transfer', token: TOKEN, name: '이영희', phone: '01099998888' })).json()).error === 'used');
  mockFetch([trGet(), originGet(), seatGet()]);
  chk('claim_transfer: 본인 번호 → 409 self', (await (await run({ action: 'claim_transfer', token: TOKEN, name: '홍길동', phone: '010-1234-5678' })).json()).error === 'self');
  chk('transfer_info: 토큰 형식 오류 → 400', (await run({ action: 'transfer_info', token: 'short' })).status === 400);
  // 13d. claim 분리 경로: 원 예매 2장 → 토큰 선점 → 새 예매 1매(confirmed) → 좌석 이동·코드 재발급 → 원 qty 2→1 → 링크에 to_ticket_id
  const NEW_ID = '33333333-3333-4333-8333-333333333333';
  let newTicket = null, seatPatch = null, lockBody = null, qtyPatch = null, linkPatch = null;
  mockFetch([trGet(), originGet(), seatGet(),
    ['event_ticket_transfers?id=eq.tr1&status=eq.pending', { method: 'PATCH', body: (rec) => { lockBody = JSON.parse(rec.body); return [{ id: 'tr1' }]; } }],
    seatsGet(),
    ['event_tickets?event_id=eq.' + EV_ID + '&buyer_phone=eq.01099998888', { method: 'GET', body: [] }],
    ['event_tickets', { method: 'POST', body: (rec) => { newTicket = JSON.parse(rec.body); return [{ id: NEW_ID, ...newTicket }]; } }],
    ['event_ticket_seats?code=eq.ZZ9PQR&ticket_id=eq.' + TK_ID + '&cancelled_at=is.null', { method: 'PATCH', body: (rec) => { seatPatch = JSON.parse(rec.body); return [{ code: seatPatch.code }]; } }],
    ['event_tickets?id=eq.' + TK_ID + '&select=qty,status', { method: 'GET', body: [{ qty: 2, status: 'confirmed' }] }],
    ['event_tickets?id=eq.' + TK_ID + '&qty=eq.2', { method: 'PATCH', body: (rec) => { qtyPatch = JSON.parse(rec.body); return [{ id: TK_ID, qty: 1 }]; } }],
    ['event_ticket_transfers?id=eq.tr1', { method: 'PATCH', body: (rec) => { linkPatch = JSON.parse(rec.body); return []; } }],
    ['event_tickets?id=eq.' + NEW_ID + '&select=*', { method: 'GET', body: () => [{ id: NEW_ID, ...newTicket }] }],
    ['event_ticket_seats?ticket_id=eq.' + NEW_ID + '&select=code,seat_no', { method: 'GET', body: () => [{ code: seatPatch.code, seat_no: 1, checked_in_at: null, cancelled_at: null, transferred_from_name: '홍길동' }] }],
    ['event_ticket_transfers?ticket_id=eq.' + NEW_ID, { method: 'GET', body: [] }],
  ]);
  const jc = await (await run({ action: 'claim_transfer', token: TOKEN, name: '이영희', phone: '010-9999-8888' })).json();
  chk('claim(분리): 토큰 선점(claimed·to_name) → 새 예매 1매·confirmed·원 예매 참조·원 예매자 이름', jc.ok === true && lockBody && lockBody.status === 'claimed' && lockBody.to_name === '이영희'
    && newTicket && newTicket.qty === 1 && newTicket.status === 'confirmed' && newTicket.buyer_phone === '01099998888' && newTicket.transferred_from === TK_ID
    && newTicket.transferred_from_name === '홍길동', JSON.stringify(newTicket));
  chk('claim(분리): 좌석 → 새 예매 1번으로 이동 + 코드 재발급(원 QR 무효) + 원 qty 2→1 + 링크 to_ticket_id + 응답 티켓·좌석', seatPatch && seatPatch.ticket_id === NEW_ID && seatPatch.seat_no === 1
    && /^[A-HJ-NP-Z2-9]{6}$/.test(seatPatch.code) && seatPatch.code !== 'ZZ9PQR' && seatPatch.code === newTicket.code && seatPatch.transferred_from_name === '홍길동'
    && qtyPatch && qtyPatch.qty === 1 && linkPatch && linkPatch.to_ticket_id === NEW_ID && jc.ticket.id === NEW_ID && jc.seats.length === 1, JSON.stringify(seatPatch));
  // 13e. 통째 양도(활성 1장): 원 예매의 명의·예매번호 변경 + 좌석 코드 재발급
  let wseat = null;
  mockFetch([trGet(), originGet({ qty: 1 }), seatGet(),
    ['event_ticket_transfers?id=eq.tr1&status=eq.pending', { method: 'PATCH', body: [{ id: 'tr1' }] }],
    seatsGet([SEATS2[1]]),
    ['event_tickets?event_id=eq.' + EV_ID + '&buyer_phone=eq.01099998888', { method: 'GET', body: [] }],
    ['event_tickets?id=eq.' + TK_ID + '&status=eq.confirmed', { method: 'PATCH', body: (rec) => { whole = JSON.parse(rec.body); return [{ id: TK_ID }]; } }],
    ['event_ticket_seats?code=eq.ZZ9PQR&ticket_id=eq.' + TK_ID, { method: 'PATCH', body: (rec) => { wseat = JSON.parse(rec.body); return []; } }],
    ['event_ticket_transfers?id=eq.tr1', { method: 'PATCH', body: [] }],
    ['event_ticket_transfers?ticket_id=eq.' + TK_ID, { method: 'GET', body: [] }],
  ]);
  const jw = await (await run({ action: 'claim_transfer', token: TOKEN, name: '이영희', phone: '01099998888' })).json();
  chk('claim(통째): 마지막 1장 → 원 예매 명의·번호 변경(새 코드) + 좌석 1번 코드 재발급 + 응답은 새 명의', jw.ok === true && whole && whole.buyer_name === '이영희' && whole.buyer_phone === '01099998888'
    && /^[A-HJ-NP-Z2-9]{6}$/.test(whole.code) && whole.code !== 'ABCXYZ' && whole.transferred_from_name === '홍길동' && wseat && wseat.code === whole.code && wseat.seat_no === 1
    && jw.ticket.buyer_name === '이영희', JSON.stringify(whole));
  whole = null;
  // 13f. 양도받은 티켓은 받는 사람이 직접 취소 불가
  mockFetch([['event_ticket_seats?code=eq.ZZ9PQR&select', { method: 'GET', body: [{ code: 'ZZ9PQR', seat_no: 2, checked_in_at: null, cancelled_at: null, transferred_from_name: '홍길동',
    event_tickets: { id: TK_ID, code: 'ABCXYZ', buyer_phone: '01099998888', qty: 2, status: 'confirmed', checked_in_at: null, events: { id: EV_ID, title: '공연', starts_at: FUTURE } } }] }]]);
  chk('cancel_seat: 양도받은 좌석 → 409 transferred', (await (await run({ action: 'cancel_seat', code: 'ZZ9PQR', phone: '01099998888' })).json()).error === 'transferred');
  mockFetch([ticketLookup({ transferred_from_name: '홍길동', buyer_phone: '01099998888' })]);
  chk('cancel: 양도받은 예매 → 409 transferred', (await (await run({ action: 'cancel', code: 'ABCXYZ', phone: '01099998888' })).json()).error === 'transferred');
  mockFetch([ticketLookup({ buyer_phone: '01099998888' }), seatsGet([SEATS2[0], { ...SEATS2[1], transferred_from_name: '홍길동' }])]);
  chk('cancel: 합쳐진 양도 좌석이 포함된 예매 → 409 transferred', (await (await run({ action: 'cancel', code: 'ABCXYZ', phone: '01099998888' })).json()).error === 'transferred');
}

// ── 14. 티켓 종류 · 초대/할인 코드 · 예매 마감 시각(2026-12-31)
{
  const TYPES = [{ id: 'early1', name: '얼리버드', price: 10000, limit: 2, until: null }, { id: 'gen001', name: '일반', price: 15000, limit: null, until: null }];
  const okTicket = { ok: true, ticket: { id: TK_ID, code: 'ABCXYZ', qty: 1, status: 'pending_payment', unit_price: 7500, type_id: 'gen001', promo_code: 'HALF50' }, event: { id: EV_ID, price: 10000 } };
  const seatRoutes = [['event_ticket_seats?ticket_id=', { method: 'GET', body: [{ code: 'ABCXYZ', seat_no: 1 }] }]];
  mockFetch([['events?id=eq.' + EV_ID, { body: [{ starts_at: FUTURE, ticket_types: TYPES }] }], ['rpc/book_event_ticket_v2', { method: 'POST', body: okTicket }], ...seatRoutes]);
  let r = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1, type_id: 'gen001', promo: ' half50 ' });
  let j = await r.json();
  let sent = JSON.parse(calls.find(c => c.url.includes('rpc/book_event_ticket_v2')).body);
  chk('book: 종류·코드를 새 예매 함수에 넘김(코드는 대문자) + 응답 그대로', j.ok && sent.p_type_id === 'gen001' && sent.p_promo === 'HALF50' && j.ticket.unit_price === 7500 && !calls.some(c => /rpc\/book_event_ticket$/.test(c.url)), JSON.stringify(sent));

  mockFetch([['events?id=eq.' + EV_ID, { body: [{ starts_at: FUTURE }] }], ['rpc/book_event_ticket_v2', { method: 'POST', status: 404, body: { code: 'PGRST202' } }],
    ['rpc/book_event_ticket', { method: 'POST', body: { ok: true, ticket: { id: TK_ID, code: 'ABCXYZ', qty: 1, status: 'confirmed' }, event: {} } }], ...seatRoutes]);
  j = await (await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 })).json();
  chk('book: 새 함수가 없는 DB — 종류·코드 없는 예매는 종전 함수로', j.ok === true && calls.some(c => /rpc\/book_event_ticket$/.test(c.url)));
  mockFetch([['events?id=eq.' + EV_ID, { body: [{ starts_at: FUTURE }] }], ['rpc/book_event_ticket_v2', { method: 'POST', status: 404, body: { code: 'PGRST202' } }]]);
  r = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1, promo: 'HALF50' });
  chk('book: 새 함수가 없는 DB — 코드를 쓴 예매는 준비 중 안내(종전 함수로 정가 예매하지 않음)', r.status === 409 && (await r.json()).error === 'not_ready' && !calls.some(c => /rpc\/book_event_ticket$/.test(c.url)));

  mockFetch([['events?id=eq.' + EV_ID, { body: [{ starts_at: FUTURE, sales_close_at: PAST }] }]]);
  r = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1 });
  chk('book: 예매 마감 시각이 지나면 409 sales_closed(예매 함수 호출 없음)', r.status === 409 && (await r.json()).error === 'sales_closed' && !calls.some(c => c.url.includes('rpc/')));
  mockFetch([]);
  r = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1, promo: '!!' });
  chk('book: 형식이 틀린 코드 → 400 bad_promo', r.status === 400 && (await r.json()).error === 'bad_promo');
  for (const [err, st, word] of [['type_sold_out', 409, '2매만'], ['promo_used_up', 409, '1매까지'], ['need_type', 400, '종류'], ['type_closed', 409, '끝났']]) {
    mockFetch([['events?id=', { body: [] }], ['rpc/', { method: 'POST', body: { ok: false, error: err, remaining: err === 'type_sold_out' ? 2 : 1 } }]]);
    r = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 3 }); j = await r.json();
    chk(`book: ${err} → ${st} + 안내`, r.status === st && j.error === err && j.message.includes(word), j.message);
  }

  // 코드 확인(공개)
  mockFetch([['event_promos?event_id=', { body: [{ code: 'HALF50', kind: 'percent', value: 50, max_uses: 3, expires_at: null }] }], ['event_tickets?event_id=', { body: [{ qty: 2 }] }]]);
  j = await (await run({ action: 'promo_check', event_id: EV_ID, code: 'half50' })).json();
  chk('promo_check: 할인 내용·남은 매수', j.ok && j.promo.code === 'HALF50' && j.promo.label === '50% 할인' && j.promo.remaining === 1, JSON.stringify(j));
  mockFetch([['event_promos?event_id=', { body: [{ code: 'INVITE', kind: 'free', value: 0, max_uses: 1, expires_at: null }] }], ['event_tickets?event_id=', { body: [{ qty: 1 }] }]]);
  r = await run({ action: 'promo_check', event_id: EV_ID, code: 'INVITE' });
  chk('promo_check: 다 쓴 코드 409', r.status === 409 && (await r.json()).error === 'promo_used_up');
  mockFetch([['event_promos?event_id=', { body: [{ code: 'OLD111', kind: 'amount', value: 1000, max_uses: null, expires_at: PAST }] }]]);
  r = await run({ action: 'promo_check', event_id: EV_ID, code: 'OLD111' });
  chk('promo_check: 기한 지난 코드 409', r.status === 409 && (await r.json()).error === 'promo_expired');
  mockFetch([['event_promos?event_id=', { body: [] }]]);
  r = await run({ action: 'promo_check', event_id: EV_ID, code: 'NOPE00' });
  chk('promo_check: 없는 코드 404(공연·코드 조합만 조회)', r.status === 404 && calls.some(c => c.url.includes('code=eq.NOPE00') && c.url.includes(EV_ID)));

  // 코드 맞혀 보기 방지: 10분에 15회
  mockFetch([['auth_attempts?select=id', { body: Array.from({ length: 15 }, (_, i) => ({ id: i })) }]]);
  r = await run({ action: 'promo_check', event_id: EV_ID, code: 'GUESS1' });
  chk('promo_check: 같은 IP 가 10분에 15회를 넘기면 429(코드 조회 없음)', r.status === 429 && (await r.json()).error === 'too_many' && !calls.some(c => c.url.includes('event_promos')) && calls[0].url.includes('scope=eq.promo-try'));
  mockFetch([['auth_attempts?select=id', { body: Array.from({ length: 15 }, (_, i) => ({ id: i })) }]]);
  r = await run({ action: 'book', event_id: EV_ID, name: 'a', phone: '01012345678', qty: 1, promo: 'GUESS1' });
  chk('book: 코드를 쓴 예매 시도도 같은 제한(429, 예매 함수 호출 없음)', r.status === 429 && !calls.some(c => c.url.includes('rpc/')));
  mockFetch([['auth_attempts?select=id', { body: [] }], ['auth_attempts', { method: 'POST', body: [] }], ['event_promos?event_id=', { body: [] }]]);
  r = await run({ action: 'promo_check', event_id: EV_ID, code: 'NOPE00' });
  chk('promo_check: 제한 안이면 시도 기록을 남기고 진행', r.status === 404 && calls.some(c => c.method === 'POST' && c.url.endsWith('/auth_attempts') && JSON.parse(c.body)[0].scope === 'promo-try'));
  mockFetch([['auth_attempts', { status: 404, body: {} }], ['event_promos?event_id=', { body: [] }]]);
  r = await run({ action: 'promo_check', event_id: EV_ID, code: 'NOPE00' });
  chk('promo_check: 제한 표가 없으면 통과', r.status === 404);

  // 공연 등록: 종류·마감 시각
  const HOST = '33333333-3333-4333-8333-333333333333';
  const KAPI = ['kapi.kakao.com', { body: { id: 777, properties: { nickname: '닉' } } }];
  const MEM = ['event_host_members?', { body: [{ host_id: HOST, kakao_id: '777', role: 'owner' }] }];
  const TEAMROW = [`event_hosts?id=eq.${HOST}`, { body: [{ id: HOST, name: '팀', bank_info: '토스 1' }] }];
  const base = { title: '공연', venue: '게더', starts_at: FUTURE, capacity: 40, price: 0, max_per_booking: 4, description: '<p>소개</p>' };
  let posted = null;
  mockFetch([KAPI, MEM, TEAMROW, ['events', { method: 'POST', body: (rec) => { posted = JSON.parse(rec.body); return [{ id: EV_ID, ...posted }]; } }]]);
  j = await (await run({ action: 'create_event', kakao_token: 't', host_id: HOST, event: { ...base,
    sales_close_at: new Date(Date.now() + 5 * 86400e3).toISOString(),
    ticket_types: [{ name: ' 얼리버드 ', price: '10000', limit: '20', until: '' }, { id: 'gen001', name: '일반', price: 15000 }, { name: '', price: 1 }] } })).json();
  chk('create_event: 종류 정리(빈 이름 제외·id 발급) + 가격은 최저가 + 유료 종류면 팀 계좌', j.ok && posted.ticket_types.length === 2 && /^t[a-z0-9]+$/.test(posted.ticket_types[0].id)
    && posted.ticket_types[0].name === '얼리버드' && posted.ticket_types[0].limit === 20 && posted.ticket_types[1].id === 'gen001' && posted.ticket_types[1].limit === null
    && posted.price === 10000 && posted.bank_info === '토스 1' && !!posted.sales_close_at, JSON.stringify(posted).slice(0, 260));
  mockFetch([KAPI, MEM, TEAMROW]);
  r = await run({ action: 'create_event', kakao_token: 't', host_id: HOST, event: { ...base, sales_close_at: new Date(Date.now() + 9 * 86400e3).toISOString() } });
  chk('create_event: 예매 마감이 공연보다 늦으면 400', r.status === 400 && (await r.json()).error === 'bad_sales_close');
  mockFetch([KAPI, MEM, TEAMROW]);
  r = await run({ action: 'create_event', kakao_token: 't', host_id: HOST, event: { ...base, ticket_types: [{ name: 'A', price: 1 }, { name: 'A', price: 2 }] } });
  chk('create_event: 종류 이름이 겹치면 400', r.status === 400 && /겹칩니다/.test((await r.json()).message));
  // 새 칸이 없는 DB: 빈 값이면 빼고 저장 / 값이 있으면 준비 중
  let n = 0, second = null;
  mockFetch([KAPI, MEM, TEAMROW, ['events', { method: 'POST', status: () => 0, body: (rec) => { n++; second = JSON.parse(rec.body); return [{ id: EV_ID }]; } }]]);
  globalThis.fetch = ((orig) => async (url, opts = {}) => {
    if (String(url).endsWith('/events') && opts.method === 'POST') { n++; const b = JSON.parse(opts.body); if ('ticket_types' in b || 'sales_close_at' in b) return new Response(JSON.stringify({ code: 'PGRST204', message: "Could not find the 'sales_close_at' column of 'events' in the schema cache" }), { status: 400 }); second = b; return new Response(JSON.stringify([{ id: EV_ID }]), { status: 201 }); }
    return orig(url, opts);
  })(globalThis.fetch);
  j = await (await run({ action: 'create_event', kakao_token: 't', host_id: HOST, event: { ...base, sales_close_at: null, ticket_types: [] } })).json();
  chk('create_event: 새 칸이 없는 DB — 빈 값이면 그 칸을 빼고 저장', j.ok === true && second && !('ticket_types' in second) && !('sales_close_at' in second) && second.title === '공연');
  r = await run({ action: 'create_event', kakao_token: 't', host_id: HOST, event: { ...base, ticket_types: [{ name: '일반', price: 0 }] } });
  chk('create_event: 새 칸이 없는 DB — 종류를 넣었으면 준비 중 안내(조용히 버리지 않음)', r.status === 409 && (await r.json()).error === 'not_ready');

  // 코드 관리(호스트)
  const EVROW = [`events?id=eq.${EV_ID}`, { body: [{ id: EV_ID, host_id: HOST, title: 'x' }] }];
  let made = null;
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP('member'), ['event_promos', { method: 'POST', body: (rec) => { made = JSON.parse(rec.body); return [{ id: '44444444-4444-4444-8444-444444444444', ...made }]; } }]]);
  j = await (await run({ action: 'create_promo', kakao_token: 't', event_id: EV_ID, kind: 'percent', value: 30, code: ' friend30 ', max_uses: '5', memo: '지인' })).json();
  chk('create_promo: 코드 대문자·할인·매수 저장', j.ok && made.code === 'FRIEND30' && made.kind === 'percent' && made.value === 30 && made.max_uses === 5 && j.promo.label === '30% 할인', JSON.stringify(made));
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP('member'), ['event_promos', { method: 'POST', body: (rec) => { made = JSON.parse(rec.body); return [{ id: 'x', ...made }]; } }]]);
  j = await (await run({ action: 'create_promo', kakao_token: 't', event_id: EV_ID, kind: 'free' })).json();
  chk('create_promo: 초대권은 코드 자동 발급(6자리)·값 0', j.ok && /^[A-Z0-9]{6}$/.test(made.code) && made.value === 0 && j.promo.label === '초대권 (무료)');
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP('member')]);
  r = await run({ action: 'create_promo', kakao_token: 't', event_id: EV_ID, kind: 'percent', value: 150 });
  chk('create_promo: 할인율 범위 밖 400', r.status === 400);
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP('member'), ['event_promos?event_id=', { body: [{ id: 'p1', code: 'HALF50', kind: 'percent', value: 50, max_uses: 3 }] }],
    ['event_tickets?event_id=', { body: [{ promo_code: 'HALF50', qty: 2 }] }]]);
  j = await (await run({ action: 'list_promos', kakao_token: 't', event_id: EV_ID })).json();
  chk('list_promos: 쓴 매수 포함', j.ok && j.promos[0].used === 2 && j.promos[0].label === '50% 할인');
  mockFetch([KAPI_OK, ['events?id=eq.', { body: [EVENT_ROW()] }], MEMBERSHIP(null), ['event_co_teams', { body: [] }]]);
  r = await run({ action: 'list_promos', kakao_token: 't', event_id: EV_ID });
  chk('list_promos: 이 공연의 호스트가 아니면 거부', r.status === 403 || r.status === 404, String(r.status));
}

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
