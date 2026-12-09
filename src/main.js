import { firebaseReady, auth, db } from './firebase.js';
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendPasswordResetEmail, updateProfile, signOut, onAuthStateChanged
} from 'firebase/auth';
import { doc, setDoc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import './style.css';

// Football data is requested through the Cloudflare Worker. The API key stays on the Worker.
const API_BASE = 'https://bet-bugs-api.bineeshakhilesh.workers.dev';
const CACHE_KEY = 'betbugs_fixtures_v1';
const CACHE_TTL = 10 * 60 * 1000; // Browser cache: 10 minutes.
const leagueRows = [
  ['ucl', 'UEFA Champions League', 'EUROPE', 'UCL', 2],
  ['epl', 'Premier League', 'ENGLAND', 'EPL', 39],
  ['bundesliga', 'Bundesliga', 'GERMANY', 'BUN', 78],
  ['laliga', 'La Liga', 'SPAIN', 'LL', 140],
  ['seriea', 'Serie A', 'ITALY', 'SA', 135],
  ['ligue1', 'Ligue 1', 'FRANCE', 'L1', 61],
  ['mls', 'Major League Soccer', 'USA / CANADA', 'MLS', 253],
  ['saudiproleague', 'Saudi Pro League', 'SAUDI ARABIA', 'SPL', 307],
  ['isl', 'Indian Super League', 'INDIA', 'ISL', 323]
];
const leagues = leagueRows.map(([id, name, region, code]) => [id, name, region, code]);
const leagueByApiId = new Map(leagueRows.map(([id, , , , apiId]) => [apiId, id]));
const LIVE_STATUSES = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT', 'SUSP', '休']);
const FINISHED_STATUSES = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);

const $ = (s, root = document) => root.querySelector(s);
const app = $('#app');
let currentUser = null, activePage = 'home', selectedLeague = 'all';
let matches = [], toastTimer, apiLoading = false, apiError = '', lastUpdated = null;

const logo = import.meta.env.BASE_URL + 'assets/bet-bugs-original-logo.jpg';
const safe = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

function toast(message, type = '') {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.className = 'toast show ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.className = 'toast', 3400);
}
function logoBlock() {
  return `<img class="brand-logo" src="${logo}" alt="Original Bet Bugs logo">`;
}
function authShell(content) {
  app.innerHTML = `<main class="auth-shell"><div class="auth-grain"></div><section class="auth-card">${logoBlock()}${content}<div class="auth-foot">FOOTBALL IS A GAME. PLAY IT SMART.</div></section><div id="toast" class="toast"></div></main>`;
}
function renderLogin() {
  authShell(`<div class="eyebrow">THE CLUBHOUSE IS WAITING</div><h1 class="auth-title">LOG <em>IN</em></h1><h2 class="welcome">WELCOME BACK, WARRIOR!</h2><p class="subline">Log in to keep building your empire.</p><form id="loginForm" class="auth-form"><label>Gmail address<input name="email" type="email" autocomplete="username" placeholder="Enter your registered Gmail" required></label><label>Password<input name="password" type="password" autocomplete="current-password" placeholder="Enter password" required minlength="6"></label><div class="auth-actions"><button type="button" class="text-button" id="forgotLink">Forgot password?</button><button class="btn btn-dark" type="submit">NEXT <span>↗</span></button></div><p class="form-error" id="loginError"></p><small class="legal-note">Your unique User ID is displayed on your profile. On the free Firebase Spark setup, sign in securely using your Gmail address.</small></form><div class="auth-bottom">DON'T HAVE AN ACCOUNT YET? <button class="inline-link" id="signupLink">SIGN UP</button></div><p class="legal-note">Free-to-play predictions • No cash wagering</p>`);
  $('#signupLink').onclick = renderSignup;
  $('#forgotLink').onclick = renderForgot;
  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')).trim().toLowerCase();
    const password = String(f.get('password'));
    const err = $('#loginError');
    err.textContent = '';
    if (!firebaseReady) {
      err.textContent = 'Firebase is not connected yet. Complete the setup steps to enable secure account login.';
      return;
    }
    try { await signInWithEmailAndPassword(auth, email, password); }
    catch (ex) { err.textContent = 'Input is incorrect. Please try again.'; console.error(ex); }
  };
}
function renderSignup() {
  authShell(`<div class="eyebrow">JOIN THE CREW</div><h1 class="auth-title">CREATE <em>ACCOUNT</em></h1><p class="subline">Your name goes on the team sheet. Make it count.</p><form id="signupForm" class="auth-form"><label>Your name<input name="name" placeholder="Enter your name" required maxlength="60"></label><label>Gmail address<input name="email" type="email" placeholder="you@gmail.com" required></label><label>Unique User ID<input name="username" placeholder="Create a user ID" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+"><small>3–20 characters · letters, numbers and underscore</small></label><label>Create password<input name="password" type="password" placeholder="At least 8 characters" required minlength="8"></label><p class="form-error" id="signupError"></p><div class="auth-actions"><button type="button" class="text-button" id="backLogin">← Back to login</button><button class="btn btn-dark" type="submit">NEXT <span>↗</span></button></div></form><p class="legal-note">By joining, you agree to use this free-to-play service responsibly.</p>`);
  $('#backLogin').onclick = renderLogin;
  $('#signupForm').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get('name')).trim();
    const email = String(f.get('email')).trim().toLowerCase();
    const username = String(f.get('username')).trim().toLowerCase();
    const password = String(f.get('password'));
    const err = $('#signupError');
    err.textContent = '';
    if (!email.endsWith('@gmail.com')) { err.textContent = 'Please enter a Gmail address.'; return; }
    if (!/^[a-z0-9_]{3,20}$/.test(username)) { err.textContent = 'Use 3–20 letters, numbers or underscores for your User ID.'; return; }
    if (!firebaseReady) { err.textContent = 'Firebase is not connected yet. Complete the setup steps to create a cloud account.'; return; }
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name });
      const batch = writeBatch(db);
      batch.set(doc(db, 'usernames', username), { uid: cred.user.uid, username, createdAt: serverTimestamp() });
      batch.set(doc(db, 'users', cred.user.uid), { name, email, username, createdAt: serverTimestamp(), virtualPoints: 1000 });
      await batch.commit();
      currentUser = { uid: cred.user.uid, displayName: name, email, username };
      renderApp();
    } catch (ex) {
      if (cred?.user) { try { await cred.user.delete(); } catch {} }
      err.textContent = (ex.code === 'permission-denied' || ex.code === 'firestore/permission-denied')
        ? 'This ID is already taken. Try another one.'
        : ex.code === 'auth/email-already-in-use'
          ? 'This Gmail is already registered. Try logging in.'
          : ex.code === 'auth/weak-password'
            ? 'Please choose a stronger password.'
            : 'Unable to create account. Please check your details and try again.';
      console.error(ex);
    }
  };
}
function renderForgot() {
  authShell(`<div class="eyebrow">ACCOUNT RECOVERY</div><h1 class="auth-title">FORGOT <em>PASSWORD?</em></h1><p class="subline">Enter the Gmail address linked to your account. Firebase will email you a secure password-reset link.</p><form id="forgotForm" class="auth-form"><label>Registered Gmail<input name="email" type="email" placeholder="you@gmail.com" required></label><button class="btn btn-dark btn-wide" type="submit">SEND RESET EMAIL <span>↗</span></button><p class="form-error" id="forgotError"></p><p class="legal-note" id="forgotSuccess" aria-live="polite"></p></form><button class="text-button back-centered" id="backLogin">← Back to login</button>`);
  $('#backLogin').onclick = renderLogin;
  $('#forgotForm').onsubmit = async e => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email')).trim().toLowerCase();
    const err = $('#forgotError'), success = $('#forgotSuccess');
    err.textContent = ''; success.textContent = '';
    if (!firebaseReady) { err.textContent = 'Firebase is not connected yet. Complete setup to enable password recovery.'; return; }
    try {
      await sendPasswordResetEmail(auth, email);
      success.textContent = 'If an account exists for this Gmail, a password-reset email has been sent. Check your inbox and spam folder.';
    } catch (ex) { err.textContent = 'Could not send the reset email. Check the Gmail address and try again.'; console.error(ex); }
  };
}

function navButton(id, label, icon) {
  return `<button class="nav-item ${activePage === id ? 'active' : ''}" data-page="${id}"><span>${icon}</span>${label}</button>`;
}
function renderApp() {
  app.innerHTML = `<div class="site-shell"><aside class="sidebar"><div class="side-brand">${logoBlock()}<span>BET<br>BUGS</span></div><div class="side-label">CLUBHOUSE</div>${navButton('home', 'Home', '⌂')}${navButton('matches', 'Matches', '◷')}${navButton('leagues', 'Leagues', '♜')}${navButton('predictions', 'My predictions', '✳')}${navButton('leaderboard', 'Leaderboard', '♛')}<div class="side-spacer"></div><div class="points-card"><small>YOUR VIRTUAL POINTS</small><strong id="pointsValue">1,000</strong><span>Play smart. No cash value.</span></div><button class="nav-item" id="profileBtn"><span>◉</span>Profile</button><button class="nav-item" id="logoutBtn"><span>↪</span>Log out</button></aside><main class="main-area"><header class="topbar"><div class="mobile-brand">BET BUGS <span>●</span></div><div class="crumb">THE FOOTBALL CLUBHOUSE <span>/</span> ${activePage.toUpperCase()}</div><div class="user-chip"><span class="avatar">${safe((currentUser?.displayName || 'B').slice(0, 1).toUpperCase())}</span><span>${safe(currentUser?.displayName || 'Guest')}</span></div></header><div id="pageContent" class="page-content"></div><footer class="site-footer">BET BUGS · FOOTBALL, COMMUNITY & SMART PREDICTIONS <span>FREE-TO-PLAY · NO CASH WAGERING</span></footer></main><div id="toast" class="toast"></div></div>`;
  document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => { activePage = b.dataset.page; renderApp(); });
  $('#logoutBtn').onclick = async () => { if (firebaseReady) await signOut(auth); currentUser = null; renderLogin(); };
  $('#profileBtn').onclick = () => { activePage = 'profile'; renderApp(); };
  renderPage();
  loadFixtures();
}

function indiaDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + offsetDays));
  return d.toISOString().slice(0, 10);
}
function formatKickoff(dateString) {
  return new Date(dateString).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit'
  });
}
function normalizeFixture(item) {
  const fixture = item.fixture || {};
  const apiLeagueId = item.league?.id;
  const league = leagueByApiId.get(apiLeagueId);
  if (!league) return null;

  const rawStatus = fixture.status?.short || '';
  const finished = FINISHED_STATUSES.has(rawStatus);
  const live = LIVE_STATUSES.has(rawStatus);
  const homeScore = item.goals?.home ?? null;
  const awayScore = item.goals?.away ?? null;
  let winner = '';
  if (finished) {
    if (item.teams?.home?.winner === true) winner = item.teams.home.name;
    else if (item.teams?.away?.winner === true) winner = item.teams.away.name;
    else if (homeScore != null && awayScore != null) {
      winner = homeScore === awayScore ? 'Draw' : homeScore > awayScore ? item.teams.home.name : item.teams.away.name;
    } else winner = 'Result unavailable';
  }
  return {
    id: String(fixture.id),
    league,
    home: item.teams?.home?.name || 'Home',
    away: item.teams?.away?.name || 'Away',
    homeScore,
    awayScore,
    status: finished ? 'FT' : live ? 'LIVE' : 'UPCOMING',
    time: live ? `${fixture.status?.elapsed ?? ''}′` : finished ? 'Full time' : formatKickoff(fixture.date),
    winner,
    kickoff: fixture.timestamp || 0,
    rawStatus
  };
}
function cacheRead() {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && Array.isArray(cached.matches)) return cached;
  } catch {}
  return null;
}
function cacheWrite(data) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch {}
}
function sortMatches(list) {
  const rank = { LIVE: 0, UPCOMING: 1, FT: 2 };
  return list.sort((a, b) => (rank[a.status] - rank[b.status]) || (a.kickoff - b.kickoff));
}
async function loadFixtures(force = false) {
  if (apiLoading) return;

  const cached = cacheRead();
  if (!force && cached) {
    matches = sortMatches(cached.matches);
    lastUpdated = cached.savedAt || null;
    apiError = '';
    if (Date.now() - cached.savedAt < CACHE_TTL) {
      if ($('#pageContent')) renderPage();
      return;
    }
  }

  apiLoading = true;
  apiError = '';

  try {
    const from = indiaDate(0);
    const to = indiaDate(6);

    const liveUrl = `${API_BASE}/fixtures?live=all`;
    const scheduledUrl = `${API_BASE}/fixtures?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&timezone=Asia%2FKolkata`;

    const fetchList = async url => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Request failed (${response.status}).`);
      const data = await response.json();
      if (data.errors && Object.keys(data.errors).length) throw new Error('Football API error.');
      return Array.isArray(data.response) ? data.response : [];
    };

    const [liveResult, scheduledResult] = await Promise.allSettled([
      fetchList(liveUrl),
      fetchList(scheduledUrl)
    ]);

    if (liveResult.status === 'rejected' && scheduledResult.status === 'rejected') {
      throw new Error('Both fixture requests failed.');
    }

    const fixtureMap = new Map();

    if (scheduledResult.status === 'fulfilled') {
      for (const item of scheduledResult.value) {
        if (item.fixture?.id != null) fixtureMap.set(item.fixture.id, item);
      }
    }

    if (liveResult.status === 'fulfilled') {
      for (const item of liveResult.value) {
        if (item.fixture?.id != null) fixtureMap.set(item.fixture.id, item);
      }
    }

    matches = sortMatches(
      [...fixtureMap.values()].map(normalizeFixture).filter(Boolean)
    );

    lastUpdated = Date.now();
    cacheWrite({ savedAt: lastUpdated, matches });

    if (liveResult.status === 'rejected') console.warn('Live request failed:', liveResult.reason);
    if (scheduledResult.status === 'rejected') console.warn('Scheduled request failed:', scheduledResult.reason);

  } catch (error) {
    console.error('Bet Bugs fixture feed:', error);
    apiError = 'Could not load match data. Please try again later.';
    if (!matches.length) matches = [];
  } finally {
    apiLoading = false;
    if ($('#pageContent')) renderPage();
  }
}
function dataNote() {
  if (apiLoading && !matches.length) return 'Loading fixtures from the football data feed…';
  if (apiError) return apiError;
  if (!matches.length) return 'No fixtures were returned for the selected competitions in the next seven days.';
  return lastUpdated ? `Football data · Updated ${new Date(lastUpdated).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} IST · Free API data may not update second by second.` : 'Football data feed';
}
function matchCard(m) {
  const l = leagues.find(x => x[0] === m.league);
  const finished = m.status === 'FT';
  return `<article class="match-card"><div class="match-meta"><span>${safe(l?.[1] || 'FOOTBALL')}</span><span class="status ${m.status === 'LIVE' ? 'live' : finished ? 'done' : ''}">${m.status === 'LIVE' ? '● LIVE' : finished ? 'FULL TIME' : safe(m.time)}</span></div><div class="teams"><div class="team-name"><span class="team-mark">${safe(m.home.slice(0, 1))}</span>${safe(m.home)}</div><div class="score">${m.homeScore == null ? '–' : m.homeScore}<i>:</i>${m.awayScore == null ? '–' : m.awayScore}</div><div class="team-name"><span class="team-mark">${safe(m.away.slice(0, 1))}</span>${safe(m.away)}</div></div>${finished ? `<div class="match-result"><span>WINNER <b>${safe(m.winner || 'Draw')}</b></span></div>` : `<div class="match-bottom">${m.status === 'LIVE' ? 'Live match' : 'Upcoming fixture'}</div>`}</article>`;
}
function renderPage() {
  const el = $('#pageContent');
  if (!el) return;
  const content = { home: homePage, matches: matchesPage, leagues: leaguesPage, predictions: predictionsPage, leaderboard: leaderboardPage, profile: profilePage }[activePage] || homePage;
  el.innerHTML = content();
  bindPage();
}
function homePage() {
  const visible = selectedLeague === 'all' ? matches : matches.filter(m => m.league === selectedLeague);
  return `<section class="hero"><div class="hero-copy"><div class="eyebrow">THE GAME NEVER STOPS</div><h1>READ THE GAME.<br><em>OWN THE MOMENT.</em></h1><p>Follow the competitions you love. Make your call. Climb the clubhouse table.</p><button class="btn btn-cream" data-go="predictions">MAKE A PREDICTION <span>↗</span></button></div><div class="hero-stamp">BB<br><small>EST. FOOTBALL</small></div><div class="hero-noise"></div></section><div class="section-head"><div><div class="eyebrow">MATCH CENTRE</div><h2>THE <em>FIXTURE BOARD</em></h2></div><button class="text-button" data-go="matches">ALL MATCHES ↗</button></div><div class="filter-row"><button class="filter ${selectedLeague === 'all' ? 'active' : ''}" data-filter="all">ALL</button>${leagues.map(l => `<button class="filter ${selectedLeague === l[0] ? 'active' : ''}" data-filter="${l[0]}">${l[3]}</button>`).join('')}</div><div class="match-grid">${visible.slice(0, 4).map(matchCard).join('') || `<p class="empty-state">${apiLoading ? 'Loading fixtures…' : 'No matches to display right now.'}</p>`}</div><p class="data-disclaimer">${safe(dataNote())}</p><div class="section-head lower"><div><div class="eyebrow">THE CREW</div><h2>PLAY <em>THE LONG GAME</em></h2></div></div><div class="feature-grid"><div class="feature-card"><span>01 / PREDICT</span><h3>TRUST YOUR<br>FOOTBALL BRAIN.</h3><p>Choose a home win, draw or away win before kick-off.</p></div><div class="feature-card"><span>02 / EARN</span><h3>POINTS, NOT<br>POCKET MONEY.</h3><p>Correct predictions earn virtual points. Points have no cash value.</p></div><div class="feature-card"><span>03 / CLIMB</span><h3>MAKE YOUR<br>NAME COUNT.</h3><p>Rise through the leaderboard and challenge the crew.</p></div></div>`;
}
function matchesPage() {
  const visible = selectedLeague === 'all' ? matches : matches.filter(m => m.league === selectedLeague);
  return `<div class="page-heading"><div class="eyebrow">NINE COMPETITIONS. ONE CLUBHOUSE.</div><h1>MATCH <em>CENTRE</em></h1><p>Upcoming fixtures, live scores and completed results across our selected competitions.</p></div><div class="filter-row wrap">${[['all', 'ALL'], ...leagues.map(l => [l[0], l[3]])].map(([id, label]) => `<button class="filter ${selectedLeague === id ? 'active' : ''}" data-filter="${id}">${label}</button>`).join('')}</div><div class="match-grid full-grid">${visible.map(matchCard).join('') || `<p class="empty-state">${apiLoading ? 'Loading fixtures…' : 'No matches available for this competition in the current date range.'}</p>`}</div><div class="section-head"><p class="data-disclaimer">${safe(dataNote())}</p><button class="text-button" data-refresh>REFRESH SCORES ↻</button></div>`;
}
function leaguesPage() {
  return `<div class="page-heading"><div class="eyebrow">NINE COMPETITIONS. ONE CLUBHOUSE.</div><h1>THE <em>LEAGUES</em></h1><p>Choose a competition to filter its fixtures and results.</p></div><div class="league-grid">${leagues.map((l, i) => `<button class="league-tile" data-filter="${l[0]}"><span class="league-index">${String(i + 1).padStart(2, '0')}</span><span class="league-code">${l[3]}</span><strong>${l[1]}</strong><small>${l[2]}</small><span class="tile-arrow">↗</span></button>`).join('')}</div>`;
}
function predictionsPage() {
  const upcoming = matches.filter(m => m.status === 'UPCOMING');
  return `<div class="page-heading"><div class="eyebrow">FREE-TO-PLAY PREDICTIONS</div><h1>CALL <em>THE RESULT</em></h1><p>Choose the result before kick-off. No deposits, cash stakes or withdrawals.</p></div><div class="notice-strip">✳ <span>Every new player starts with 1,000 virtual points. They have no monetary value and cannot be bought or withdrawn.</span></div><div class="prediction-list">${upcoming.map(m => `<article class="prediction-card" data-match="${m.id}"><div class="match-meta"><span>${leagues.find(l => l[0] === m.league)?.[1] || 'FOOTBALL'}</span><span>${safe(m.time)}</span></div><h3>${safe(m.home)} <small>VS</small> ${safe(m.away)}</h3><div class="pick-row"><button data-pick="home">${safe(m.home)} WIN</button><button data-pick="draw">DRAW</button><button data-pick="away">${safe(m.away)} WIN</button></div><p class="pick-status">Select your prediction. One pick per match.</p></article>`).join('') || `<p class="empty-state">${apiLoading ? 'Loading upcoming fixtures…' : 'No upcoming fixtures available for predictions right now.'}</p>`}</div>`;
}
function leaderboardPage() {
  return `<div class="page-heading"><div class="eyebrow">THE CLUBHOUSE TABLE</div><h1>TOP <em>BUGS</em></h1><p>Climb the rankings with correct predictions.</p></div><div class="leaderboard"><div class="leader-row header"><span>RANK</span><span>PLAYER</span><span>VIRTUAL POINTS</span></div><div class="leader-row"><b>01</b><span>THE SCOUT <small>Demo player</small></span><strong>2,450</strong></div><div class="leader-row"><b>02</b><span>TACTICAL FOX <small>Demo player</small></span><strong>2,180</strong></div><div class="leader-row"><b>03</b><span>${safe((currentUser?.displayName || 'YOUR NAME').toUpperCase())} <small>You</small></span><strong>1,000</strong></div><div class="leader-row"><b>04</b><span>LAST-MINUTE LEGEND <small>Demo player</small></span><strong>870</strong></div></div><p class="data-disclaimer">Demo leaderboard until cloud scoring is connected.</p>`;
}
function profilePage() {
  return `<div class="page-heading"><div class="eyebrow">YOUR PLAYER CARD</div><h1>THE <em>PROFILE</em></h1></div><div class="profile-card"><div class="avatar large">${safe((currentUser?.displayName || 'B').slice(0, 1).toUpperCase())}</div><h2>${safe(currentUser?.displayName || 'Player')}</h2><p>${safe(currentUser?.email || 'Demo account')}</p><div class="profile-stats"><div><strong>1,000</strong><small>VIRTUAL POINTS</small></div><div><strong>—</strong><small>PREDICTIONS</small></div><div><strong>—</strong><small>RANK</small></div></div>${currentUser?.demo ? '<p class="data-disclaimer">You are using preview mode. Connect Firebase to store your account securely in the cloud.</p>' : ''}</div>`;
}
function bindPage() {
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { activePage = b.dataset.go; renderApp(); });
  document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => {
    selectedLeague = b.dataset.filter;
    if (activePage === 'leagues') activePage = 'matches';
    renderPage();
  });
  document.querySelectorAll('[data-refresh]').forEach(b => b.onclick = () => loadFixtures(true));
  document.querySelectorAll('[data-pick]').forEach(b => b.onclick = async () => {
    const card = b.closest('[data-match]');
    card.querySelectorAll('[data-pick]').forEach(x => x.classList.remove('chosen'));
    b.classList.add('chosen');
    const match = matches.find(m => m.id === card.dataset.match);
    const status = card.querySelector('.pick-status');
    if (!firebaseReady || currentUser?.demo) {
      status.textContent = `Preview pick: ${b.textContent}. Connect Firebase to save predictions to your account.`;
      return;
    }
    try {
      await setDoc(doc(db, 'predictions', `${currentUser.uid}_${match.id}`), {
        uid: currentUser.uid, matchId: match.id, league: match.league,
        selection: b.dataset.pick, createdAt: serverTimestamp()
      });
      status.textContent = 'Prediction saved to your account.';
      toast('Prediction saved. Good luck!', 'success');
    } catch (e) {
      status.textContent = e.code === 'permission-denied'
        ? 'You have already predicted this match, or this action is not permitted.'
        : 'Could not save this prediction. Try again.';
    }
  });
}
if (firebaseReady) {
  onAuthStateChanged(auth, async user => {
    if (user) {
      currentUser = { uid: user.uid, displayName: user.displayName || user.email?.split('@')[0] || 'Player', email: user.email };
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          const p = snap.data();
          currentUser.displayName = p.name || currentUser.displayName;
          currentUser.username = p.username;
        }
      } catch {}
      renderApp();
    } else if (!currentUser?.demo) {
      currentUser = null;
      renderLogin();
    }
  });
} else {
  renderLogin();
}
