import { createRenderer, palette } from './ascii.js';
import { CLIENT_ID } from './config.js';

const $ = id => document.getElementById(id);
const scene = createRenderer($('bg'));
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
const SCOPES = 'streaming user-read-email user-read-private user-library-read user-modify-playback-state user-read-playback-state playlist-read-private playlist-read-collaborative';
const TOKEN = 'wl_token3';
let player, localId, activeId, np, tracks = [], trackId = '', lines = [], shown = null, lyricsOn = false, font = '', status = '', last;

const say = (title, sub) => { $('title').textContent = title; $('artist').textContent = sub; };

// ---------- sign-in (Authorization Code + PKCE, no server, no secret) ----------
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));

async function login() {
  if (CLIENT_ID.startsWith('PASTE')) return say('One step first', 'Add your Client ID to config.js');
  const verifier = random(), st = random();
  sessionStorage.setItem('wl_pkce', JSON.stringify({ verifier, st }));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.href = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: CLIENT_ID, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES,
    state: st, code_challenge_method: 'S256', code_challenge: b64(new Uint8Array(hash))
  });
}

async function requestToken(params) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', body: new URLSearchParams({ client_id: CLIENT_ID, ...params })
  });
  if (!res.ok) { localStorage.removeItem(TOKEN); throw new Error('Sign in again'); }
  const j = await res.json();
  const t = { access: j.access_token, refresh: j.refresh_token || params.refresh_token, expires: Date.now() + (j.expires_in - 60) * 1000 };
  localStorage.setItem(TOKEN, JSON.stringify(t));
  return t;
}

async function token() {
  let t = JSON.parse(localStorage.getItem(TOKEN) || 'null');
  if (t && Date.now() > t.expires) t = await requestToken({ grant_type: 'refresh_token', refresh_token: t.refresh });
  return t?.access;
}

async function api(path, options = {}) {
  const res = await fetch('https://api.spotify.com/v1' + path, {
    ...options, headers: { Authorization: 'Bearer ' + await token() }
  });
  if (!res.ok) throw new Error(res.status === 429 ? 'Spotify is busy, try again shortly' : res.status === 403 ? 'Spotify refused: check Premium and User Management' : 'Spotify error ' + res.status);
  return res.status === 200 && res.headers.get('content-type')?.includes('json') ? res.json() : null;
}

// ---------- library: liked songs, playlists, search ----------
let pager, tab = 'liked';

function row(image, title, detail, onclick) {
  const li = document.createElement('li'), btn = document.createElement('button');
  const img = new Image(), span = document.createElement('span'), small = document.createElement('small');
  img.loading = 'lazy'; img.alt = ''; if (image) img.src = image;
  small.textContent = detail; span.append(title, small); btn.append(img, span); li.append(btn);
  btn.onclick = onclick;
  return li;
}

function songRows(list, context) {
  return list.filter(t => t?.album && !t.is_local).map(t => {
    const i = tracks.push(t) - 1;
    return row(t.album.images.at(-1)?.url, t.name, t.artists.map(a => a.name).join(', '), () => playFrom(i, context));
  });
}

async function play(body) {
  try {
    player?.activateElement();
    await api('/me/player/play?device_id=' + (activeId || localId), { method: 'PUT', body: JSON.stringify(body) });
    setTimeout(poll, 700);
  } catch (e) { say('Could not play', e.message); }
}
// inside a playlist Spotify queues the whole list; elsewhere queue the loaded songs from here on
const playFrom = (i, context) => play(context
  ? { context_uri: context, offset: { uri: tracks[i].uri } }
  : { uris: tracks.slice(i, i + 200).map(t => t.uri) });

// Shows one page at a time and fetches the next as you scroll
function open(load, head = []) {
  pager = { load, offset: 0, busy: false, done: false };
  tracks = [];
  $('list').replaceChildren(...head);
  $('list').scrollTop = 0;
  return more();
}

async function more() {
  const p = pager, list = $('list');
  if (!p || p.busy || p.done) return;
  p.busy = true;
  try {
    const page = await p.load(p.offset);
    if (p !== pager) return;
    p.offset += 50; p.done = !page.next;
    list.append(...page.rows());
  } catch (e) {
    if (p !== pager) return;
    p.done = true; list.append(Object.assign(document.createElement('li'), { textContent: e.message }));
  }
  p.busy = false;
  if (list.scrollHeight <= list.clientHeight + 200) more();
}
$('list').onscroll = e => { const l = e.target; if (l.scrollTop + l.clientHeight > l.scrollHeight - 400) more(); };

const liked = () => open(async offset => {
  const r = await api(`/me/tracks?limit=50&offset=${offset}`);
  return { next: r.next, rows: () => songRows(r.items.map(x => x.track)) };
});

const playlists = () => open(async offset => {
  const r = await api(`/me/playlists?limit=50&offset=${offset}`);
  return { next: r.next, rows: () => r.items.filter(Boolean).map(p =>
    row(p.images?.at(-1)?.url, p.name, p.owner?.display_name || 'Playlist', () => openPlaylist(p))) };
});

function openPlaylist(p) {
  const head = [row(null, '← All playlists', p.name, playlists), row(p.images?.at(-1)?.url, 'Play this playlist', p.name, () => play({ context_uri: p.uri }))];
  open(async offset => {
    try {
      const r = await api(`/playlists/${p.id}/items?limit=50&offset=${offset}`);
      return { next: r.next, rows: () => songRows(r.items.map(x => x.item || x.track), p.uri) };
    } catch {
      throw new Error('Spotify does not share this playlist’s song list. You can still play it above.');
    }
  }, head);
}

function showTab(name) {
  tab = name; $('q').value = '';
  $('tabLiked').classList.toggle('on', name === 'liked');
  $('tabLists').classList.toggle('on', name !== 'liked');
  return name === 'liked' ? liked() : playlists();
}
$('tabLiked').onclick = () => showTab('liked');
$('tabLists').onclick = () => showTab('lists');

let timer;
$('q').oninput = () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const q = $('q').value.trim();
    if (!q) return showTab(tab);
    open(async () => {
      const r = await api('/search?type=track&limit=10&q=' + encodeURIComponent(q));
      return { next: null, rows: () => songRows(r.tracks.items) };
    });
  }, 350);
};

// ---------- cover art ----------
const loadImage = url => new Promise((ok, fail) => {
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => ok(img); img.onerror = fail; img.src = url;
});
const norm = s => s.toLowerCase().replace(/\(.*?\)|\[.*?\]| - .*|[^\p{L}\p{N}]/gu, '');

// Spotify stops at 640px, so look for the same album at screen resolution on Apple's catalogue
async function largeCover(t) {
  const q = new URLSearchParams({ term: `${t.artists[0].name} ${t.album.name}`, entity: 'album', limit: 15 });
  const { results } = await (await fetch('https://itunes.apple.com/search?' + q)).json();
  const hit = results.find(r => norm(r.collectionName) === norm(t.album.name) && norm(r.artistName).includes(norm(t.artists[0].name)));
  const size = Math.min(3000, Math.round(Math.max(screen.width, screen.height) * devicePixelRatio));
  return hit && loadImage(hit.artworkUrl100.replace('100x100bb', `${size}x${size}bb`));
}

async function setTheme(t, id) {
  const url = [...t.album.images].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
  if (!url) return;
  const img = await loadImage(url);
  if (id !== trackId) return;
  // wait briefly for the sharp copy so the picture is set once and never changes afterwards
  const big = await Promise.race([largeCover(t).catch(() => null), new Promise(r => setTimeout(r, 2500))]);
  if (id !== trackId) return;
  scene.setCover(big && big.width > img.width ? big : img);
  const colours = palette(img);
  scene.setColors(colours);
  colours.forEach((c, i) => document.documentElement.style.setProperty(['--a', '--b', '--c'][i], c));
  $('art').src = url; $('art').hidden = false;
}

// ---------- lyrics (LRCLIB), in Latin letters ----------
const CONS = Object.fromEntries('क:k ख:kh ग:g घ:gh ङ:n च:ch छ:chh ज:j झ:jh ञ:n ट:t ठ:th ड:d ढ:dh ण:n त:t थ:th द:d ध:dh न:n प:p फ:ph ब:b भ:bh म:m य:y र:r ल:l व:v श:sh ष:sh स:s ह:h'.split(' ').map(x => x.split(':')));
const VOW = Object.fromEntries('अ:a आ:aa इ:i ई:i उ:u ऊ:u ए:e ऐ:ai ओ:o औ:au ऋ:ri ऑ:o'.split(' ').map(x => x.split(':')));
const SIGN = Object.fromEntries('ा:a ि:i ी:i ु:u ू:u े:e ै:ai ो:o ौ:au ृ:ri ॉ:o'.split(' ').map(x => x.split(':')));
const NUKTA = { j: 'z', ph: 'f', d: 'r', dh: 'rh', k: 'q' };

// Hindi to Hinglish: the unwritten "a" is dropped at word ends and before a following syllable
function hinglishWord(word) {
  const s = [];
  for (const ch of word.normalize('NFD')) {
    const last = s.at(-1);
    if (CONS[ch]) s.push({ c: CONS[ch], v: 'a', soft: true });
    else if (ch === '़' && last) last.c = NUKTA[last.c] || last.c;
    else if (SIGN[ch] && last) { last.v = SIGN[ch]; last.soft = false; }
    else if (ch === '्' && last) { last.v = ''; last.soft = false; }
    else if ((ch === 'ं' || ch === 'ँ') && last) { last.v += 'n'; last.soft = false; }
    else s.push({ c: VOW[ch] || (ch === 'ः' ? 'h' : ch === '।' ? '' : ch), v: '' });
  }
  if (s.length > 1 && s.at(-1).soft) s.at(-1).v = '';
  for (let i = s.length - 2; i > 0; i--)
    if (s[i].soft && s[i - 1].v && !s[i - 1].v.endsWith('n') && CONS_SET.has(s[i + 1].c) && s[i + 1].v) s[i].v = '';
  return s.map(x => x.c + x.v).join('').replace(/en$/, 'ein');
}
const CONS_SET = new Set([...Object.values(CONS), ...Object.values(NUKTA)]);
const hinglish = text => text.replace(/[\u0900-\u097F]+/g, hinglishWord);
const latin = text => !/[\u0900-\u0D7F]/.test(text);

// Mood is a guess from words in the title and lyrics
function moodFont(text) {
  const score = re => (text.match(re) || []).length;
  const moods = [
    ['italic 600 SIZE Lora', score(/\b(love|heart|kiss|dil|pyaa?r|ishq|mohabbat|sanam|jaana|tum)\b/gi)],
    ['500 SIZE Quicksand', 2 * score(/\b(alone|cry|tears|goodbye|lonely|dard|judai|tanha|aansu|bewafa|alvida)\b/gi)],
    ['600 SIZE Oswald', 2 * score(/\b(money|gang|party|bitch|fuck|club|drip|nach|beat|flex)\b/gi)]
  ].sort((a, b) => b[1] - a[1]);
  return moods[0][1] > 2 ? moods[0][0] : '600 SIZE Figtree';
}

const keyOf = t => t.name + '|' + t.artists[0].name; // same key from the browser player and the Web API
const jobs = new Map();
const pause = ms => new Promise(r => setTimeout(r, ms));

// LRCLIB turns requests away when busy (429/503), so retry those quickly
async function lrclib(path, params) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(`https://lrclib.net/api/${path}?` + new URLSearchParams(params), { signal: AbortSignal.timeout(20000) });
    if (r.ok) return r.json();
    if (r.status === 404) return null;
    const wait = Number(r.headers.get('retry-after')) || 0;
    if ((r.status !== 429 && r.status !== 503) || wait > 5) break;
    await pause(wait * 1000 || 500 + attempt * 300);
  }
  throw new Error('LRCLIB unavailable');
}

// One lookup per song: searches run side by side, the first good answer shows at once, hits are saved
function lyricsFor(t, key) {
  if (jobs.has(key)) return jobs.get(key);
  let saved = '';
  try { saved = localStorage.getItem('wl_lyr:' + key) || ''; } catch {}
  const job = { raw: saved, failed: false };
  jobs.set(key, job);
  if (saved) { job.done = Promise.resolve(); return job; }

  const secs = t.duration_ms / 1000, name = t.name.replace(/\s*(\(.*|\[.*| - .*)$/, ''), artist = t.artists[0].name;
  const run = async (path, params, slack = 6, sameTitle = false) => {
    try {
      const data = await lrclib(path, params);
      const good = [].concat(data || []).filter(x => x.syncedLyrics && Math.abs(x.duration - secs) <= slack && (!sameTitle || norm(x.trackName) === norm(name)));
      const raw = (good.find(x => latin(x.syncedLyrics)) || good[0])?.syncedLyrics;
      if (raw && (!job.raw || (!latin(job.raw) && latin(raw)))) { job.raw = raw; job.onUpdate?.(); }
    } catch (e) { job.failed = true; console.warn('Lyrics request failed', e); }
  };
  job.done = (async () => {
    await Promise.all([
      run('get', { track_name: t.name, artist_name: artist, album_name: t.album.name, duration: Math.round(secs) }),
      run('search', { q: `${name} ${artist}` })
    ]);
    if (!job.raw || !latin(job.raw)) await Promise.all([
      run('search', { track_name: name, artist_name: artist }),
      run('search', { track_name: name }, 3, true)
    ]);
    if (job.raw) try { localStorage.setItem('wl_lyr:' + key, job.raw); } catch {}
    else if (job.failed) jobs.delete(key); // try again next time
  })();
  return job;
}

async function loadLyrics(t, id) {
  lines = []; shown = null; scene.setWords('', 0);
  status = 'Finding lyrics…';
  const job = lyricsFor(t, id);
  const use = () => {
    if (id !== trackId) return;
    lines = job.raw.split('\n').map(l => l.match(/^\[(\d+):([\d.]+)\]\s*(.*)/)).filter(Boolean)
      .map(m => ({ at: (m[1] * 60 + +m[2]) * 1000, words: hinglish(m[3]).split(/\s+/).filter(Boolean) }));
    font = moodFont(t.name + ' ' + lines.map(l => l.words.join(' ')).join(' '));
    status = ''; shown = null;
    document.fonts.load(font.replace('SIZE', '40px')).then(() => { shown = null; }).catch(() => {});
  };
  job.onUpdate = use;
  if (job.raw) use();
  await job.done;
  if (id === trackId && !job.raw) status = job.failed ? 'Lyrics service did not respond' : 'No timed lyrics for this song';
}

// Line times come from LRCLIB; word times are spread across each line by word length
function sung(pos) {
  const i = lines.findLastIndex(l => l.at <= pos);
  if (i < 0) return ['', 0];
  const { at, words } = lines[i];
  const span = Math.min((lines[i + 1]?.at ?? at + 5000) - at, words.length * 420 + 600) * .9;
  const total = words.join('').length;
  let before = 0, n = 0;
  for (const w of words) { if (pos - at < span * before / total) break; before += w.length; n++; }
  return [words.join(' '), n];
}

// ---------- playback state ----------
const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const position = () => Math.min(np.dur, np.pos + (np.paused ? 0 : Date.now() - np.at));

function apply(t, paused, pos) {
  scene.setPlaying(!!t && !paused);
  $('play').textContent = t && !paused ? '⏸' : '▶';
  if (!t) { np = null; return; }
  np = { paused, pos, dur: t.duration_ms, at: Date.now() };
  say(t.name, t.artists.map(a => a.name).join(', '));
  const id = keyOf(t);
  if (id !== trackId) {
    trackId = id;
    setTheme(t, id).catch(console.error);
    last = t;
    loadLyrics(t, id);
  }
}

// Covers playback on any device: phone, speaker or this browser
async function poll() {
  try {
    const s = await api('/me/player');
    activeId = s?.device?.id;
    if (s?.item?.album) apply(s.item, !s.is_playing, s.progress_ms);
    else if (!s) apply(null);
  } catch (e) { console.warn(e.message); }
}

setInterval(() => {
  if (!np) return;
  const pos = position();
  $('now').textContent = clock(pos); $('dur').textContent = clock(np.dur);
  if (document.activeElement !== $('seek')) $('seek').value = pos / np.dur * 1000;
  const [line, n] = !lyricsOn ? ['', 0] : lines.length ? sung(pos) : [status, 9];
  const key = line + n;
  if (key !== shown) { shown = key; scene.setWords(line, n, font || '600 SIZE Figtree'); }
}, 100);

async function command(path, method = 'PUT') {
  try { await api('/me/player/' + path, { method }); setTimeout(poll, 600); }
  catch (e) { say('Device did not respond', e.message); }
}

const note = text => Object.assign(document.createElement('p'), { textContent: text });

async function showDevices() {
  const box = $('devices');
  box.hidden = !box.hidden;
  if (box.hidden) return;
  box.replaceChildren(note('Finding devices…'));
  try {
    const { devices } = await api('/me/player/devices');
    box.replaceChildren(...devices.map(d => {
      const b = document.createElement('button');
      b.textContent = d.name + (d.id === localId ? ' (this browser)' : '');
      b.className = d.is_active ? 'on' : ''; b.disabled = d.is_restricted;
      b.onclick = async () => {
        box.hidden = true; player?.activateElement();
        try {
          await api('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [d.id], play: !!np && !np.paused }) });
          activeId = d.id; setTimeout(poll, 900);
        } catch (e) { say('Could not switch device', e.message); }
      };
      return b;
    }));
  } catch (e) { box.replaceChildren(note(e.message)); }
}

function startPlayer() {
  window.onSpotifyWebPlaybackSDKReady = () => {
    player = new Spotify.Player({ name: 'Winterlight', volume: .7, getOAuthToken: cb => token().then(cb) });
    player.addListener('ready', e => { localId = e.device_id; });
    player.addListener('player_state_changed', s => {
      if (!s) return void poll();
      activeId = localId;
      apply(s.track_window.current_track, s.paused, s.position);
      const next = s.track_window.next_tracks?.[0];
      if (next) lyricsFor(next, keyOf(next)); // fetch the next song's lyrics ahead of time
    });
    player.addListener('account_error', () => say('Premium needed', 'Spotify only streams to Premium accounts'));
    player.addListener('authentication_error', () => say('Signed out', 'Please sign in again'));
    player.connect();
  };
  document.body.append(Object.assign(document.createElement('script'), { src: 'https://sdk.scdn.co/spotify-player.js' }));
}

async function showAccount() {
  const me = await api('/me');
  $('name').textContent = me.display_name || 'Spotify account';
  const url = me.images?.[0]?.url;
  $('me').replaceChildren(url ? Object.assign(new Image(), { src: url, alt: '' }) : $('name').textContent[0]);
}

$('play').onclick = () => {
  if (np && !np.paused) return command('pause');
  player?.activateElement();
  command('play?device_id=' + (activeId || localId));
};
$('prev').onclick = () => command('previous', 'POST');
$('next').onclick = () => command('next', 'POST');
$('vol').onchange = e => command('volume?volume_percent=' + e.target.value);
$('seek').onchange = e => { if (np) command('seek?position_ms=' + Math.round(e.target.value / 1000 * np.dur)); e.target.blur(); };
$('me').onclick = () => { $('account').hidden = !$('account').hidden; };
$('logout').onclick = () => { localStorage.removeItem(TOKEN); location.reload(); };
$('devicesBtn').onclick = showDevices;
$('lyricsBtn').onclick = () => { lyricsOn = !lyricsOn; if (lyricsOn && status.endsWith('respond')) loadLyrics(last, trackId); $('lyricsBtn').classList.toggle('on', lyricsOn); shown = null; };

function showLibrary(open) {
  $('library').classList.toggle('away', !open);
  $('libBtn').textContent = open ? 'Hide songs' : 'Show songs';
  $('libBtn').setAttribute('aria-expanded', open);
  try { localStorage.setItem('wl_list', open ? '1' : '0'); } catch {}
}
$('libBtn').onclick = () => showLibrary($('library').classList.contains('away'));

async function boot() {
  const q = new URLSearchParams(location.search), code = q.get('code');
  if (code) {
    const saved = JSON.parse(sessionStorage.getItem('wl_pkce') || '{}');
    history.replaceState(null, '', location.pathname);
    if (q.get('state') === saved.st) await requestToken({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: saved.verifier });
  }
  if (!await token()) { $('login').hidden = false; return; }
  $('me').hidden = false;
  say('A quiet night', 'Choose a song');
  $('library').hidden = $('libBtn').hidden = false;
  let remembered = null;
  try { remembered = localStorage.getItem('wl_list'); } catch {}
  showLibrary(remembered ? remembered === '1' : innerWidth >= 760); // starts closed on phones
  startPlayer();
  showAccount().catch(console.warn);
  showTab('liked');
  poll();
  setInterval(() => { if (!document.hidden) poll(); }, 5000);
}
$('login').onclick = login;
boot().catch(e => { say('Sign-in failed', e.message); $('login').hidden = false; });
