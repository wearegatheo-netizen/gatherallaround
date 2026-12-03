// 곡·가수 검색(musicSearch) — 애플 US 곡 검색 + KR lookup(한글 표기) + KR 뮤직비디오 + Deezer 합치기
//   node tests/ui-music-search.js   (포트 8765 정적 서버 필요)
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
let pass = 0, fail = 0;
const chk = (n, ok, x) => { if (ok) { pass++; console.log('✅ ' + n); } else { fail++; console.log('❌ ' + n + (x ? '  [' + x + ']' : '')); } };
const US = [{ trackId: 1, trackName: 'For Lovers Who Hesitate', artistName: 'JANNABI', artworkUrl100: 'https://a/1.jpg' },
            { trackId: 2, trackName: 'Summer', artistName: 'JANNABI', artworkUrl100: 'https://a/2.jpg' },
            { trackId: 3, trackName: 'Only In US Store', artistName: 'JANNABI & IU', artworkUrl100: 'https://a/3.jpg' }];
const KR = [{ trackId: 2, trackName: '뜨거운 여름밤은 가고 남은 건 볼품없지만', artistName: '잔나비', artworkUrl100: 'https://a/2.jpg' },
            { trackId: 1, trackName: '주저하는 연인들을 위해', artistName: '잔나비', artworkUrl100: 'https://a/1.jpg' }];
const MV = [{ trackName: '주저하는 연인들을 위해', artistName: '잔나비', artworkUrl100: 'https://a/mv.jpg' }, { trackName: '초록을거머쥔우리는', artistName: '잔나비' }];
(async () => {
  const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const p = await (await br.newContext()).newPage();
  const calls = []; let mode = 'ok';
  await p.route('**://**', async r => {
    const u = new URL(r.request().url());
    if (u.hostname === '127.0.0.1') { if (u.pathname === '/music-search') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, results: [{ title: 'Deezer Only', artist: 'D', artwork: '', source: 'deezer' }] }) }); return r.continue(); }
    if (u.hostname === 'itunes.apple.com') {
      calls.push(u.pathname + '?' + u.searchParams.toString());
      const json = (o) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
      if (u.pathname === '/lookup') return mode === 'nolookup' ? r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '' }) : json({ results: KR });
      if (u.searchParams.get('entity') === 'song') return u.searchParams.get('country') === 'US' ? json({ results: US }) : json({ results: [] });
      return json({ results: MV });
    }
    return r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => typeof musicSearch === 'function');
  const songs = await p.evaluate(() => musicSearch('잔나비', 'song', 8));
  chk('곡 검색: US 스토어 곡 검색 → KR lookup(id 3개) → KR 뮤직비디오', calls.some(c => /^\/search\?/.test(c) && /country=US/.test(c) && /entity=song/.test(c)) && calls.some(c => /^\/lookup\?/.test(c) && /id=1%2C2%2C3/.test(c) && /country=KR/.test(c)) && calls.some(c => /entity=musicVideo/.test(c) && /country=KR/.test(c)), calls.join(' | '));
  chk('한글 표기로 바뀜(순서는 US 검색 순) · KR 에 없는 곡은 US 표기 그대로', songs[0].title === '주저하는 연인들을 위해' && songs[0].artist === '잔나비' && songs[1].title === '뜨거운 여름밤은 가고 남은 건 볼품없지만' && songs[2].title === 'Only In US Store', JSON.stringify(songs.slice(0, 3)));
  chk('뮤직비디오·Deezer 결과가 중복 없이 뒤에 붙음', songs.filter(s => s.title === '주저하는 연인들을 위해').length === 1 && songs.some(s => s.title === '초록을거머쥔우리는') && songs.some(s => s.title === 'Deezer Only'), JSON.stringify(songs.map(s => s.title)));
  const artists = await p.evaluate(() => musicSearch('잔나비', 'artist', 8));
  chk('가수 검색: 한글 이름 먼저 · 합작 표기는 쪼갬', artists[0].name === '잔나비' && artists.some(a => a.name === 'IU') && artists.filter(a => a.name === '잔나비').length === 1, JSON.stringify(artists.map(a => a.name)));
  mode = 'nolookup';
  const fb = await p.evaluate(() => musicSearch('잔나비', 'song', 8));
  chk('KR lookup 실패 → US 표기로라도 결과를 낸다', fb[0].title === 'For Lovers Who Hesitate' && fb.length >= 3, JSON.stringify(fb.map(s => s.title)));
  chk('pageerror 없음', errs.length === 0, errs.join(' | ').slice(0, 200));
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  await br.close(); process.exit(fail ? 1 : 0);
})();
