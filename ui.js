// Pocket NYC: controls, panels, labels, main loop
(async function (NY) {
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const canvas = $('#c'), V = NY.view;
  const prog = (p, m) => { $('#lbar').style.width = (p * 100).toFixed(0) + '%'; $('#lmsg').textContent = m; };
  NY.resize();
  let D;
  try {
    prog(0.02, 'Downloading Manhattan…');
    D = await (await fetch('city.json')).json();
    await NY.build(D, prog);
    NY.initLife(D);
  } catch (e) { $('#err').textContent = 'Something went wrong: ' + e.message; console.error(e); return; }
  prog(1, 'Ready');
  // intro: drop from high above the city through the clouds
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const home = { zoom: V.zoom, el: V.el, az: V.az };
  let intro = reduce ? null : { start: performance.now() + 500, z0: 7000, el0: 1.38, az0: V.az + 0.7 };
  if (intro) { V.zoom = intro.z0; V.el = intro.el0; V.az = intro.az0; NY.updateCam(); }
  setTimeout(() => { $('#load').classList.add('open'); setTimeout(() => $('#load').remove(), 3400); }, 350);
  NY.introStep = function (dt) {
    if (!intro) return;
    const t0 = (performance.now() - intro.start) / 4200; if (t0 < 0) return;
    const t = Math.min(1, t0), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    V.zoom = intro.z0 * Math.pow(home.zoom / intro.z0, e); V.el = intro.el0 + (home.el - intro.el0) * e; V.az = intro.az0 + (home.az - intro.az0) * e;
    if (t >= 1) intro = null;
  };
  NY.cancelIntro = () => { intro = null; };
  setTimeout(() => $('#hint').style.opacity = 0, 9000);

  // ---------------- camera controls ----------------
  let drag = null, moved = 0, follow = null, flyTo = null, tv = false;
  const stopAuto = () => { if (tv) setTV(false); flyTo = null; NY.cancelIntro && NY.cancelIntro(); };
  const clampV = () => { V.zoom = Math.max(90, Math.min(7000, V.zoom)); V.el = Math.max(0.35, Math.min(1.4, V.el)); };
  // keep the ground point under a screen pixel fixed while changing the view
  function anchored(px, py, fn) {
    const b = NY.ground(px, py); fn(); clampV(); NY.updateCam();
    if (follow) return;
    const a = NY.ground(px, py); V.x += b[0] - a[0]; V.y += b[1] - a[1]; NY.updateCam();
  }
  const ptrs = new Map();
  let pinch = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) { startPinch(); drag = null; moved = 99; return; }
    if (ptrs.size > 2) return;
    const rot = e.button === 2 || e.button === 1 || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey;
    drag = { x: e.clientX, y: e.clientY, b: rot ? 'rot' : 'pan', g: NY.ground(e.clientX, e.clientY) };
    moved = 0; canvas.classList.add('drag');
  });
  function startPinch() {
    const [a, b] = [...ptrs.values()];
    pinch = { g1: NY.ground(a.x, a.y), g2: NY.ground(b.x, b.y), my: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y) };
    stopAuto();
  }
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  function solvePinch() {
    const [f1, f2] = [...ptrs.values()];
    const fd = Math.hypot(f2.x - f1.x, f2.y - f1.y); if (fd < 10) return;
    const fa = Math.atan2(f2.y - f1.y, f2.x - f1.x), my = (f1.y + f2.y) / 2;
    // two fingers moving up/down together (distance steady) tilt the view
    if (Math.abs(fd - pinch.d) < 12 && Math.abs(my - pinch.my) > 2) { V.el += (my - pinch.my) * 0.004; clampV(); }
    pinch.my = my; pinch.d = fd;
    for (let k = 0; k < 3; k++) {
      NY.updateCam();
      const s1 = NY.screen(...pinch.g1), s2 = NY.screen(...pinch.g2);
      const pa = Math.atan2(s2[1] - s1[1], s2[0] - s1[0]), pd = Math.hypot(s2[0] - s1[0], s2[1] - s1[1]);
      V.az += 0.01; NY.updateCam();
      const t1 = NY.screen(...pinch.g1), t2 = NY.screen(...pinch.g2);
      const slope = wrap(Math.atan2(t2[1] - t1[1], t2[0] - t1[0]) - pa) / 0.01; V.az -= 0.01;
      if (Math.abs(slope) > 0.05) V.az += Math.max(-0.5, Math.min(0.5, wrap(fa - pa) / slope));
      V.zoom *= pd / fd; clampV(); NY.updateCam();
      const gm = NY.ground((f1.x + f2.x) / 2, (f1.y + f2.y) / 2);
      V.x += (pinch.g1[0] + pinch.g2[0]) / 2 - gm[0]; V.y += (pinch.g1[1] + pinch.g2[1]) / 2 - gm[1];
    }
    follow = null; NY.updateCam();
  }
  canvas.addEventListener('pointermove', e => {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size >= 2) { solvePinch(); return; }
    if (!drag) { if (e.pointerType === 'mouse') hover(e); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 4) { stopAuto(); if (drag.b === 'pan') follow = null; }
    if (drag.b === 'rot') { V.az -= dx * 0.006; V.el += dy * 0.004; clampV(); }
    else if (moved > 4) { NY.updateCam(); const g = NY.ground(e.clientX, e.clientY); V.x += drag.g[0] - g[0]; V.y += drag.g[1] - g[1]; }
    drag.x = e.clientX; drag.y = e.clientY;
    NY.updateCam();
  });
  const endPtr = e => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (ptrs.size === 1) { const [p] = [...ptrs.values()]; drag = { x: p.x, y: p.y, b: 'pan', g: NY.ground(p.x, p.y) }; return; }
    canvas.classList.remove('drag'); const d = drag; drag = null;
    if (d && moved < 5 && e.type === 'pointerup') click(e);
  };
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('dblclick', e => { stopAuto(); anchored(e.clientX, e.clientY, () => V.zoom /= 2); });
  // mouse wheel / trackpad: pinch (ctrl+wheel) zooms, sideways swipe or shift+wheel rotates
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); stopAuto();
    const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const dx = e.deltaX * k, dy = e.deltaY * k;
    if (e.ctrlKey) { anchored(e.clientX, e.clientY, () => V.zoom *= Math.exp(dy * 0.01)); return; }
    if (e.shiftKey && Math.abs(dx) < 1) { V.az += dy * 0.003; NY.updateCam(); return; }
    if (Math.abs(dx) > Math.abs(dy) * 1.2) { V.az += dx * 0.003; NY.updateCam(); return; }
    anchored(e.clientX, e.clientY, () => V.zoom *= Math.exp(dy * 0.0012));
  }, { passive: false });
  // Safari trackpad gestures: true pinch + rotate
  let gs = null;
  canvas.addEventListener('gesturestart', e => { e.preventDefault(); gs = { z: V.zoom, az: V.az }; stopAuto(); });
  canvas.addEventListener('gesturechange', e => { e.preventDefault(); if (!gs) return; anchored(e.clientX, e.clientY, () => { V.zoom = gs.z / e.scale; V.az = gs.az - e.rotation * Math.PI / 180; }); });
  canvas.addEventListener('gestureend', e => { e.preventDefault(); gs = null; });
  const keys = {};
  addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; keys[e.key.toLowerCase()] = true; if (e.key === 'Escape') closeAll(); });
  addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
  const ctr = (fn) => () => { stopAuto(); anchored(innerWidth / 2, innerHeight / 2, fn); };
  $('#zin').onclick = ctr(() => V.zoom /= 1.5);
  $('#zout').onclick = ctr(() => V.zoom *= 1.5);
  $('#rl').onclick = () => { stopAuto(); flyTo = { az: V.az + Math.PI / 4, el: V.el }; };
  $('#rr').onclick = () => { stopAuto(); flyTo = { az: V.az - Math.PI / 4, el: V.el }; };
  $('#tilt').onclick = () => { stopAuto(); flyTo = { az: V.az, el: V.el > 0.9 ? 0.62 : 1.25 }; };
  $('#compass').onclick = () => { flyTo = { az: 0, el: 0.62 }; };
  function keyPan(dt) {
    const sp = V.zoom * 1.2 * dt;
    let fx = 0, fy = 0;
    if (keys['w'] || keys['arrowup']) fy += 1; if (keys['s'] || keys['arrowdown']) fy -= 1;
    if (keys['a'] || keys['arrowleft']) fx -= 1; if (keys['d'] || keys['arrowright']) fx += 1;
    if (keys['q']) V.az += dt * 1.2; if (keys['e']) V.az -= dt * 1.2; if (keys['r']) V.el = Math.min(1.4, V.el + dt); if (keys['f']) V.el = Math.max(0.35, V.el - dt);
    if (keys['=']) V.zoom = Math.max(90, V.zoom * (1 - dt)); if (keys['-']) V.zoom = Math.min(7000, V.zoom * (1 + dt));
    if (fx || fy) { stopAuto(); follow = null; const ca = Math.cos(V.az), sa = Math.sin(V.az); V.x += (fx * ca - fy * sa) * sp; V.y += (fy * ca + fx * sa) * sp; }
    if (fx || fy || keys['q'] || keys['e'] || keys['='] || keys['-']) if (keys['r'] || keys['f']) NY.updateCam();
  }

  // ---------------- labels ----------------
  const lab = $('#labels');
  const L = [];
  const mk = (html, cls, x, y, h, minZ, maxZ, layer) => { const el = document.createElement('div'); el.className = 'lb ' + cls; el.innerHTML = html; lab.appendChild(el); L.push({ el, x, y, h, minZ, maxZ, layer }); };
  for (const [n, x, y] of D.hoods) mk(esc(n), 'h', x, y, 0, 700, 9000);
  for (const [n, x, y, h] of D.lm) if (!D.hoods.some(q => q[0] === n) && !/Bridge$/.test(n)) mk(esc(n), '', x, y, (h || 40) + 8, 0, h > 150 ? 2600 : 1300);
  for (const b of NY.bridges) { const p = b.pt(0.5, 0); mk(esc(b.name), '', p[0], -p[2], p[1] + 40, 0, 6000); }
  const seenCx = new Set();
  for (const s of NY.SUB.stations) { if (seenCx.has(s.cx)) continue; seenCx.add(s.cx); const rs = [...new Set(NY.SUB.stations.filter(q => q.cx === s.cx).flatMap(q => q.r))]; mk(`${esc(s.n)} ${rs.map(r => NY.bullet(esc(r), NY.routeColor(r))).join('')}`, 'st', s.x, s.y, 2, 0, 750, 'subway'); }
  NY.initStocks(); mk('New York Stock Exchange', 'ny', NY.nysePos[0], NY.nysePos[1], 44, 0, 3000);
  const nyLab = L[L.length - 1].el; nyLab.onclick = e => { e.stopPropagation(); NY.openMini(); };
  // small stock pop-up anchored above the NYSE building
  const mini = document.createElement('div'); mini.id = 'nyseMini'; document.body.appendChild(mini);
  NY.refreshMini = () => { if (mini.classList.contains('open')) mini.innerHTML = NY.miniStocksHTML(); };
  NY.openMini = () => { cardFor = null; $('#card').classList.remove('open'); mini.innerHTML = NY.miniStocksHTML(); mini.classList.add('open'); placeMini(); };
  NY.closeMini = () => mini.classList.remove('open');
  mini.onclick = e => { const b = e.target.closest('[data-mini]'); if (!b) return; if (b.dataset.mini === 'all') { NY.closeMini(); NY.showPanel('stocks'); } else NY.closeMini(); };
  mini.onpointerdown = e => e.stopPropagation();
  function placeMini() {
    if (!mini.classList.contains('open')) return;
    const narrow = innerWidth < 560;
    if (narrow || NY.chase) { mini.classList.add('dock'); mini.style.left = mini.style.top = ''; return; }
    mini.classList.remove('dock');
    const [sx, sy] = NY.screen(NY.nysePos[0], NY.nysePos[1], 40);
    const w = mini.offsetWidth, h = mini.offsetHeight;
    mini.style.left = Math.max(8, Math.min(innerWidth - w - 8, sx - w / 2)) + 'px';
    mini.style.top = Math.max(64, Math.min(innerHeight - h - 8, sy - h - 18)) + 'px';
  }
  setInterval(NY.refreshMini, 60000);
  const vlab = document.createElement('div'); vlab.className = 'lb v'; vlab.style.display = 'none'; lab.appendChild(vlab);
  function drawLabels() {
    placeMini();
    const show = NY.layers.labels && !NY.creator;
    for (const l of L) {
      const vis = show && V.zoom >= l.minZ && V.zoom <= l.maxZ && (!l.layer || NY.layers[l.layer]) && !NY.chase;
      if (!vis) { if (l.el.style.display !== 'none') l.el.style.display = 'none'; continue; }
      const [sx, sy] = NY.screen(l.x, l.y, l.h);
      if (sx < -100 || sy < -40 || sx > innerWidth + 100 || sy > innerHeight + 40) { l.el.style.display = 'none'; continue; }
      l.el.style.display = ''; l.el.style.left = sx + 'px'; l.el.style.top = sy + 'px';
    }
  }

  // ---------------- picking ----------------
  function nearestPick(px, py, rad = 22) {
    let best = null, bd = rad * rad;
    for (const p of NY.pickables) {
      if ((p.kind === 'car') && (!NY.layers.traffic || V.zoom > 3500)) continue;
      if (p.kind === 'bus' && !NY.layers.buses) continue; if ((p.kind === 'subway' || p.kind === 'station') && !NY.layers.subway) continue;
      if (p.kind === 'station' && V.zoom > 3500) continue; if (p.kind === 'nyse' && V.zoom > 3000) continue; if (p.kind === 'dock' && V.zoom > 1400) continue;
      if (p.kind === 'boat' && !NY.layers.ferries) continue; if ((p.kind === 'plane' || p.kind === 'heli') && !NY.layers.air) continue;
      const q = p.pos(); if (q[0] === undefined) continue;
      const [sx, sy] = NY.screen(q[0], q[1], q[2]);
      const d = (sx - px) ** 2 + (sy - py) ** 2 + (p.kind === 'car' ? 60 : p.kind === 'station' ? 30 : 0);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function hover(e) {
    if (NY.rideMode) { canvas.classList.add('pick'); return; } canvas.classList.remove('pick');
    const p = nearestPick(e.clientX, e.clientY, 16);
    if (p && p.kind !== 'car') { const i = p.info(); vlab.textContent = i.title; vlab.style.display = ''; vlab.style.left = e.clientX + 'px'; vlab.style.top = (e.clientY - 12) + 'px'; canvas.style.cursor = 'pointer'; }
    else { vlab.style.display = 'none'; canvas.style.cursor = ''; }
  }
  let cardFor = null;
  function click(e) {
    if (NY.creator) return;
    if (NY.rideMode) { rideClick(e); return; }
    let p = nearestPick(e.clientX, e.clientY, 30);
    // tapping anywhere on the NYSE building counts
    if (!p || p.kind === 'car') for (const hgt of [0, 15, 28]) { const g = NY.ground(e.clientX, e.clientY, hgt); if (Math.hypot(g[0] - NY.nysePos[0], g[1] - NY.nysePos[1]) < 45) { p = NY.pickables.find(q => q.kind === 'nyse'); break; } }
    if (p && p.kind === 'nyse') { NY.openMini(); return; }
    NY.closeMini();
    if (p) { cardFor = p; renderCard(); }
    else { cardFor = null; $('#card').classList.remove('open'); }
  }
  const bulletHTML = (b, c) => `<span class="bul" style="background:${esc(c)};${/fccc0a|ffd60a/i.test(c) ? 'color:#111' : ''}">${esc(b)}</span>`;
  function renderCard() {
    if (!cardFor) return;
    const i = cardFor.info();
    const fol = follow === cardFor, ch = NY.chase === cardFor;
    const moving = !['station', 'dock', 'nyse'].includes(cardFor.kind);
    $('#card').innerHTML = `<div class="hd">${bulletHTML(i.bullet, i.color)}<b>${esc(i.title)}</b></div>
      <div class="meta">${i.lines.filter(Boolean).map(esc).join('<br>')}</div>
      <div class="seg">${moving ? `<button class="chip ${fol ? 'on' : ''}" id="cFollow">${fol ? 'Following' : 'Follow'}</button><button class="chip ${ch ? 'on' : ''}" id="cChase">${ch ? 'Exit street view' : 'Street view'}</button>` : ''}
      ${cardFor.kind === 'station' ? '<button class="chip" id="cFrom">Ride from here</button><button class="chip" id="cTo">Ride to here</button>' : ''}${cardFor.kind === 'nyse' ? '<button class="chip on" id="cStocks">Open Stock Exchange</button>' : ''}<button class="chip" id="cClose">Close</button></div>`;
    $('#card').classList.add('open');
    const f = $('#cFollow'); if (f) f.onclick = () => { follow = fol ? null : cardFor; if (follow && V.zoom > 900) V.zoom = 500; NY.updateCam(); renderCard(); };
    const c = $('#cChase'); if (c) c.onclick = () => { if (ch) NY.setChase(null); else { NY.setChase(cardFor); follow = cardFor; } renderCard(); };
    const fr = $('#cFrom'); if (fr) fr.onclick = () => { subPick.a = cardFor.o; startRideMode('subway'); };
    const to = $('#cTo'); if (to) to.onclick = () => { subPick.b = cardFor.o; startRideMode('subway'); };
    const cs = $('#cStocks'); if (cs) cs.onclick = () => NY.showPanel('stocks');
    $('#cClose').onclick = () => { if (NY.chase === cardFor) NY.setChase(null); cardFor = null; follow = null; $('#card').classList.remove('open'); };
  }
  setInterval(() => { if (cardFor && $('#card').classList.contains('open')) { const m = $('#card .meta'); if (m) m.innerHTML = cardFor.info().lines.filter(Boolean).map(esc).join('<br>'); } }, 1000);

  // ---------------- side menu + panels ----------------
  const panels = ['search', 'places', 'layers', 'sky', 'events', 'stocks', 'creator', 'about', 'bug'];
  const TITLES = { search: 'Search', places: 'Places', layers: 'Layers', sky: 'Sky and weather', events: 'Events', stocks: 'Stock Exchange', creator: 'Creator mode', about: 'About', bug: 'Report a bug' };
  const drawer = $('#drawer');
  function openDrawer() { drawer.classList.add('open'); drawer.classList.remove('sub'); $('#dTitle').textContent = 'Menu'; panels.forEach(p => $('#p-' + p).classList.remove('open')); $('#menuBtn').setAttribute('aria-expanded', 'true'); }
  function closeAll() { drawer.classList.remove('open', 'sub'); panels.forEach(p => $('#p-' + p).classList.remove('open')); $('#menuBtn').setAttribute('aria-expanded', 'false'); }
  function showPanel(id) {
    drawer.classList.add('open', 'sub'); $('#dTitle').textContent = TITLES[id] || '';
    panels.forEach(p => $('#p-' + p).classList.toggle('open', p === id));
    if (id === 'search') setTimeout(() => $('#q').focus(), 250);
    if (id === 'events') renderEvents();
    if (id === 'stocks') NY.renderStocks();
    $('#dPanels').scrollTop = 0;
  }
  NY.showPanel = showPanel;
  $('#menuBtn').onclick = () => drawer.classList.contains('open') ? closeAll() : openDrawer();
  $('#dClose').onclick = closeAll;
  $('#dBack').onclick = openDrawer;
  document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => showPanel(b.dataset.p));
  // bug report: opens the visitor's email app with the details filled in
  const BUG_TO = 'partnerships@riccardoscarafia.com';
  function bugReport() {
    const v = NY.view;
    const p = NY.nycParts(NY.sky.nowMs);
    const lines = [($('#bugText').value || '').trim() || '(no description)', '', '---',
      'Reply to: ' + (($('#bugEmail').value || '').trim() || 'not given'),
      `Map view: x ${Math.round(v.x)}, y ${Math.round(v.y)}, zoom ${Math.round(v.zoom)}, rotation ${v.az.toFixed(2)}, tilt ${v.el.toFixed(2)}`,
      `Game clock: ${p.h}:${String(p.m).padStart(2, '0')} NYC, weather ${NY.sky.weather}`,
      'Mode: ' + (NY.chase ? 'street view' : NY.rideMode ? 'ride planner' : NY.creator ? 'creator' : 'map'),
      `Screen: ${innerWidth}x${innerHeight} @${devicePixelRatio}x`,
      'Browser: ' + navigator.userAgent,
      'Sent: ' + new Date().toISOString()];
    return lines.join('\n');
  }
  const bugLink = () => 'mailto:' + BUG_TO + '?subject=' + encodeURIComponent('Pocket NYC bug report') + '&body=' + encodeURIComponent(bugReport());
  $('#bugSend').onpointerdown = $('#bugSend').onfocus = () => { $('#bugSend').href = bugLink(); };
  $('#bugSend').onclick = () => { $('#bugSend').href = bugLink(); setTimeout(() => { $('#bugNote').textContent = 'If your email app didn\'t open, tap "Copy report" and email it to ' + BUG_TO + '.'; }, 1500); };
  $('#bugCopy').onclick = async () => { const t = 'To: ' + BUG_TO + '\nSubject: Pocket NYC bug report\n\n' + bugReport(); try { await navigator.clipboard.writeText(t); $('#bugNote').textContent = 'Copied. Paste it in an email to ' + BUG_TO + '.'; } catch (e) { $('#bugText').select(); $('#bugNote').textContent = 'Copy didn\'t work here. Email ' + BUG_TO + ' directly.'; } };
  function go(x, y, z = 450) { stopAuto(); follow = null; NY.setChase(null); flyTo = { x, y, zoom: z }; }
  // places
  const PL = [...D.lm.filter((v, i, a) => a.findIndex(w => w[0] === v[0]) === i).map(([n, x, y, h]) => ({ n, x, y, s: h ? Math.round(h * 3.281).toLocaleString() + ' ft' : 'Landmark', z: h > 200 ? 700 : 420 })), ...D.hoods.map(([n, x, y]) => ({ n, x, y, s: 'Neighborhood', z: 1100 }))];
  $('#plist').innerHTML = PL.slice(0, 70).map((p, i) => `<div class="row" data-i="${i}" tabindex="0"><div class="t">${esc(p.n)}<div class="s">${esc(p.s)}</div></div></div>`).join('');
  $('#plist').onclick = e => { const r = e.target.closest('.row'); if (!r) return; const p = PL[+r.dataset.i]; go(p.x, p.y, p.z); if (innerWidth < 900) closeAll(); };
  // search: places, subway stations, streets
  const streets = {};
  for (const r of D.roads) { if (!r[3] || r[0] > 4) continue; const n = r[3]; const a = r[4]; (streets[n] = streets[n] || []).push(a); }
  const STN = []; const seen2 = new Set(); for (const s of NY.SUB.stations) { const k = s.n + '|' + s.cx; if (seen2.has(s.cx)) continue; seen2.add(s.cx); STN.push({ n: s.n, x: s.x, y: s.y, s: 'Subway · ' + [...new Set(NY.SUB.stations.filter(q => q.cx === s.cx).flatMap(q => q.r))].join(' '), z: 350, st: s }); }
  const SI = [...PL, ...STN, ...Object.entries(streets).map(([n, ids]) => { const a = ids[Math.floor(ids.length / 2)]; return { n, x: D.nodes[a * 2] / 2, y: D.nodes[a * 2 + 1] / 2, s: 'Street', z: 600 }; })];
  $('#q').oninput = () => {
    const q = $('#q').value.trim().toLowerCase();
    const res = q ? SI.filter(p => p.n.toLowerCase().includes(q)).slice(0, 14) : [];
    $('#qres').innerHTML = res.length ? res.map((p, i) => `<div class="row" data-i="${SI.indexOf(p)}" tabindex="0"><div class="t">${esc(p.n)}<div class="s">${esc(p.s)}</div></div></div>`).join('') : (q ? '<p>No matches. Try “Broadway” or “Harlem”.</p>' : '<p>Try “Empire State”, “Union Sq”, “5th Avenue” or “SoHo”.</p>');
  };
  $('#q').oninput();
  $('#qres').onclick = e => { const r = e.target.closest('.row'); if (!r) return; const p = SI[+r.dataset.i]; if (p) { go(p.x, p.y, p.z); closeAll(); } };
  $('#q').onkeydown = e => { if (e.key === 'Enter') { const r = $('#qres .row'); r && r.click(); } };
  // layers
  NY.layers.people = true;
  const LY = [['traffic', 'Traffic and bikes', '#fccc0a', 'Cars, cabs, Citi Bike riders'], ['people', 'People', '#f08a5d', 'Pedestrians on the sidewalks'], ['buses', 'Buses', '#0039a6', 'Real MTA bus routes'], ['subway', 'Subway x-ray', '#ee352e', 'Real lines, stations and schedules'], ['ferries', 'Ferries and boats', '#1a8fa0', 'Ferries, tugs, sailboats'], ['air', 'Planes and helicopters', '#808183', 'LGA, EWR and Hudson traffic'], ['clouds', 'Clouds and weather', '#a7a9ac', 'Follows the real forecast'], ['labels', 'Labels', '#111', 'Places, neighborhoods, stations']];
  function renderLayers() { $('#llist').innerHTML = LY.map(([k, n, c, s]) => `<div class="row ${NY.layers[k] ? 'on' : ''}" data-k="${k}" tabindex="0" role="switch" aria-checked="${NY.layers[k]}"><span class="bul" style="background:${c}"></span><div class="t">${n}<div class="s">${s}</div></div><span class="sw"></span></div>`).join(''); }
  renderLayers();
  $('#llist').onclick = e => { const r = e.target.closest('.row'); if (!r) return; NY.layers[r.dataset.k] = !NY.layers[r.dataset.k]; renderLayers(); };
  // sky
  const SP = [['Live', 1], ['60×', 60], ['600×', 600]];
  function renderSky() {
    $('#speed').innerHTML = SP.map(([n, v]) => `<button class="chip ${NY.sky.speed === v ? 'on' : ''}" data-v="${v}">${n}</button>`).join('') + `<button class="chip" id="toNow">Back to now</button>`;
    $('#wx').innerHTML = (NY.realWx ? `<button class="chip ${!NY.sky.wxManual ? 'on' : ''}" data-w="real">Real forecast</button>` : '') + Object.entries(NY.WX).map(([k, w]) => `<button class="chip ${NY.sky.wxManual && NY.sky.weather === k ? 'on' : ''}" data-w="${k}">${w.n}</button>`).join('');
  }
  renderSky(); setTimeout(renderSky, 3000);
  $('#speed').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'toNow') { NY.sky.simMs = Date.now(); NY.sky.offsetMin = 0; NY.sky.speed = 1; NY.applyRealWx(true); } else NY.sky.speed = +b.dataset.v; renderSky(); };
  $('#wx').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.w === 'real') NY.applyRealWx(true); else { NY.sky.weather = b.dataset.w; NY.sky.wxManual = true; NY.sky.wind = false; NY.sky.heavy = false; } renderSky(); clock(); };
  $('#tod').oninput = () => { const p = NY.nycParts(NY.sky.nowMs); const cur = p.h * 60 + p.m; NY.sky.offsetMin += (+$('#tod').value) - cur; };
  function clock() {
    const p = NY.nycParts(NY.sky.nowMs);
    const h12 = ((p.h + 11) % 12) + 1, ap = p.h < 12 ? 'AM' : 'PM';
    const t = `${h12}:${String(p.m).padStart(2, '0')} ${ap}`;
    const S = NY.sky, w = NY.WX[S.weather];
    const real = !S.wxManual && S.wxSource;
    const f = real ? S.tempF : Math.round(S.tempC * 9 / 5 + 32);
    $('#clkT').textContent = t; $('#clkW').textContent = `${real && S.wxDesc ? S.wxDesc : w.n} · ${f}°F`;
    const live = S.speed === 1 && Math.abs(S.offsetMin) < 1 && Math.abs(S.simMs - Date.now()) < 5000;
    $('#skyNow').innerHTML = `New York · ${esc(p.label)} · ${t}${live ? ' (live)' : ''}. Sun ${S.alt > 0 ? Math.round(S.alt) + '° above' : Math.round(-S.alt) + '° below'} the horizon.` +
      (real ? `<br>Weather: ${esc(S.wxDesc)}, ${f}°F, from the ${esc(S.wxSource)} forecast (updated ${esc(new Date(S.wxUpdated).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} ET).` : S.wxManual ? '<br>Weather: set by you.' : '<br>Weather: seasonal simulation (no forecast for this time).');
    if (document.activeElement !== $('#tod')) $('#tod').value = p.h * 60 + p.m;
  }

  // ---------------- events ----------------
  const EVL = [
    ['parade', 'Thanksgiving Day Parade', 'Balloons on the real 2.5-mile route: Central Park West, Central Park South, Sixth Avenue, 34th Street. Live on Thanksgiving, 8:30 AM to noon.', '#c8102e'],
    ['ball', 'New Year’s Eve ball drop', 'The ball drops above One Times Square at midnight, then confetti and fireworks over Central Park. Live every Dec 31.', '#fccc0a'],
    ['fireworks', 'Fourth of July fireworks', 'Barges on the lower East River and Hudson with lasers from the Brooklyn Bridge, as in 2026. Live July 4 from 9:25 PM.', '#2850ad']];
  function renderEvents() {
    const st = NY.eventStatus();
    $('#evlist').innerHTML = EVL.map(([k, n, d, c]) => `<div class="evc"><div class="hd2">${bulletHTML(k === 'parade' ? 'P' : k === 'ball' ? 'NY' : '4', c)}<b>${n}</b>${st[k] ? '<span class="live">Live now</span>' : ''}</div><p>${d}</p><div class="seg">${NY.EV.active === k ? `<button class="chip" data-stop="1">Stop</button><button class="chip on" data-go="${k}">Go there</button>` : `<button class="chip on" data-ev="${k}">Watch now</button>`}</div></div>`).join('');
  }
  $('#evlist').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.stop) { NY.stopEvent(); renderEvents(); return; }
    const k = b.dataset.ev || b.dataset.go; if (b.dataset.ev) NY.startEvent(k);
    const P = k === 'parade' ? NY.ll(40.7612, -73.9790) : k === 'ball' ? NY.ll(40.7562, -73.9864) : NY.ll(40.7040, -74.0060);
    go(P[0], P[1], k === 'fireworks' ? 1500 : k === 'ball' ? 260 : 600); closeAll();
    if (k === 'parade') setTimeout(() => toast('The parade steps off from 77th St and Central Park West. Follow it down to Herald Square.'), 600);
  };

  // ---------------- rides: cab or subway ----------------
  const rideEl = $('#ride');
  NY.rideMode = false;
  let rideA = -1, rideKind = 'cab';
  const subPick = { a: null, b: null };
  const mins = s => Math.max(1, Math.round(s / 60));
  const legsHTML = legs => legs.map(l => `<div class="leg">${NY.bullet(esc(l.r), l.c)}<span>${esc(l.from)} → ${esc(l.to)}<small>${l.stops} stop${l.stops > 1 ? 's' : ''} · ${mins(l.sec)} min</small></span></div>`).join('');
  function stationOptions(sel) { return `<option value="">Choose a station…</option>` + STN.map((s, i) => `<option value="${i}" ${sel && sel.cx === s.st.cx ? 'selected' : ''}>${esc(s.n)} (${esc(s.s.replace('Subway · ', ''))})</option>`).join(''); }
  function rideUI() {
    const r = NY.ride, sr = NY.subRide;
    const tabs = `<div class="tabs"><button class="tab ${rideKind === 'cab' ? 'on' : ''}" data-k="cab">Yellow cab</button><button class="tab ${rideKind === 'subway' ? 'on' : ''}" data-k="subway">Subway</button></div>`;
    if (NY.rideMode && rideKind === 'cab') {
      rideEl.innerHTML = `<div class="sign"><span>NYC TAXI</span><span>${rideA < 0 ? 'Step 1 of 2' : 'Step 2 of 2'}</span></div><div class="bd">${tabs}<b>${rideA < 0 ? 'Click where to get picked up' : 'Now click your destination'}</b><p class="small">Or pick a place:</p>
        <select id="rSel" aria-label="Choose a place"><option value="">Choose a place…</option>${PL.slice(0, 70).map((p, i) => `<option value="${i}">${esc(p.n)}</option>`).join('')}</select>
        <p class="small">We'll race you against the subway for the same trip.</p><div class="seg"><button class="chip" id="rCancel">Cancel</button></div></div>`;
      $('#rSel').onchange = () => { const p = PL[+$('#rSel').value]; if (p) rideClickAt(p.x, p.y); };
    } else if (NY.rideMode && rideKind === 'subway') {
      const plan = subPick.a && subPick.b ? NY.subwayPlan(subPick.a.i, subPick.b.i) : null;
      rideEl.innerHTML = `<div class="sign sub"><span>MTA SUBWAY</span><span>$3.00</span></div><div class="bd">${tabs}
        <label class="small" for="sA">From</label><select id="sA">${stationOptions(subPick.a)}</select>
        <label class="small" for="sB">To</label><select id="sB">${stationOptions(subPick.b)}</select>
        <p class="small">Or click a station on the map (${subPick.a ? 'now pick where you are going' : 'start with where you are'}).</p>
        ${plan ? `<div class="legs">${legsHTML(plan.legs)}</div><p><b>${mins(plan.sec)} min</b> including about 4 min waiting for the train${plan.legs.length > 1 ? ' and each transfer' : ''}. Times from the MTA schedule.</p>` : subPick.a && subPick.b ? '<p>No subway route between those two stations.</p>' : ''}
        <div class="seg">${plan ? '<button class="chip on" id="sGo">Start ride</button>' : ''}<button class="chip" id="rCancel">Cancel</button></div></div>`;
      $('#sA').onchange = () => { const s = STN[+$('#sA').value]; subPick.a = s ? s.st : null; rideUI(); };
      $('#sB').onchange = () => { const s = STN[+$('#sB').value]; subPick.b = s ? s.st : null; rideUI(); };
      const g = $('#sGo'); if (g) g.onclick = () => { if (NY.startSubRide(subPick.a, subPick.b)) { NY.rideMode = false; follow = { pos: () => [NY.subRide.x, NY.subRide.y, 0] }; flyTo = { zoom: 420, az: V.az, el: 1.05 }; rideUI(); } };
    } else if (sr.state === 'riding' || sr.state === 'done') {
      const q = sr.q || {}; const left = Math.max(0, sr.alt.sec - sr.t);
      rideEl.innerHTML = `<div class="sign sub"><span>MTA SUBWAY · ${sr.state === 'done' ? 'Arrived' : esc(q.what || '')}</span><span>${sr.state === 'riding' ? mins(left) + ' min' : ''}</span></div><div class="bd">
        <div class="legs">${legsHTML(sr.plan.legs)}</div>
        ${q.leg ? `<p>Now: ${NY.bullet(esc(q.leg.r), q.leg.c)} toward ${esc(q.leg.to)}</p>` : ''}
        ${sr.state === 'done' ? `<p>You made it in <b>${mins(sr.alt.sec)} min</b> for <b>$3.00</b>. A cab would usually cost several times that.</p>` : ''}
        <div class="seg">${sr.state === 'riding' ? [4, 8, 20].map(s => `<button class="chip ${sr.speed === s ? 'on' : ''}" data-ss="${s}">${s}×</button>`).join('') : '<button class="chip on" id="rAgain">Ride again</button>'}<button class="chip" id="sEnd">${sr.state === 'done' ? 'Close' : 'End ride'}</button></div>
        <p class="small">Buildings fade so you can see the train underground. Fare: $3.00 OMNY base fare (2026).</p></div>`;
      rideEl.querySelectorAll('[data-ss]').forEach(b => b.onclick = () => { sr.speed = +b.dataset.ss; rideUI(); });
      $('#sEnd').onclick = () => { NY.endSubRide(); rideEl.classList.remove('open'); follow = null; flyTo = { az: V.az, el: 0.62 }; };
      const ag = $('#rAgain'); if (ag) ag.onclick = () => { NY.endSubRide(); startRideMode('subway'); };
    } else if (r.state === 'riding' || r.state === 'done') {
      const f = NY.rideFare(r);
      const alt = r.alt, gq = r.ghostQ;
      const cabMin = r.elapsed / 60;
      let race = '';
      if (alt && !alt.walkOnly) {
        const subMin = alt.sec / 60;
        race = `<div class="race"><div class="rr"><span class="bul" style="background:#fccc0a;color:#111">T</span><div class="bar"><i style="width:${Math.min(100, r.s / r.P.len * 100)}%;background:#fccc0a"></i></div><span>${cabMin.toFixed(0)}m</span></div>
          <div class="rr"><span class="bul" style="background:#00933c">S</span><div class="bar"><i style="width:${Math.min(100, r.elapsed / alt.sec * 100)}%;background:#00933c"></i></div><span>${Math.min(cabMin, subMin).toFixed(0)}m</span></div>
          <p class="small">Subway: ${alt.plan.legs.map(l => NY.bullet(esc(l.r), l.c)).join(' ')} ${esc(alt.s1.n)} → ${esc(alt.s2.n)} · ${mins(alt.sec)} min door to door · $3.00${gq ? ' · ' + esc(gq.what) : ''}</p></div>`;
      }
      let verdict = '';
      if (r.state === 'done') {
        const tip = f.meter * 0.2, tot = f.total + tip;
        if (alt && !alt.walkOnly) { const dt = Math.round(alt.sec / 60 - cabMin); verdict = `<p class="verdict">${dt > 0 ? `The cab beat the subway by <b>${dt} min</b>` : dt < 0 ? `The subway would have beaten you by <b>${-dt} min</b>` : 'It was a tie'}, but cost <b>$${(tot - 3).toFixed(2)} more</b> ($${tot.toFixed(2)} with a 20% tip vs $3.00).</p>`; }
        else verdict = `<p>You've arrived. With a 20% tip that's <b>$${tot.toFixed(2)}</b>.</p>`;
      }
      rideEl.innerHTML = `<div class="sign"><span>NYC TAXI · ${r.state === 'done' ? 'Arrived' : 'Hired'}</span><span>${cabMin.toFixed(0)} min</span></div><div class="bd">
        <div class="fare">$${f.total.toFixed(2)}</div>
        <dl class="kv"><dt>Meter</dt><dd>$${f.meter.toFixed(2)}</dd>${f.items.map(([n, v]) => `<dt>${esc(n)}</dt><dd>$${v.toFixed(2)}</dd>`).join('')}<dt>Distance</dt><dd>${f.miles.toFixed(2)} mi</dd><dt>Now on</dt><dd>${esc(r.street || '…')}</dd>${r.next && r.state === 'riding' ? `<dt>Next</dt><dd>${esc(r.next)}</dd>` : ''}</dl>
        ${race}${verdict}
        <div class="seg">${r.state === 'riding' ? [1, 4, 10].map(s => `<button class="chip ${r.speed === s ? 'on' : ''}" data-s="${s}">${s}×</button>`).join('') + `<button class="chip ${NY.chase ? 'on' : ''}" id="rChase">${NY.chase ? 'Map view' : 'Street view'}</button>` : '<button class="chip on" id="rAgain">Ride again</button>'}<button class="chip" id="rEnd">${r.state === 'done' ? 'Close' : 'End ride'}</button></div>
        <p class="small">TLC meter: $3 start, 70¢ per ⅕ mile above 12 mph or per minute when slow, plus the surcharges listed. The cab stops at real traffic lights.</p></div>`;
      rideEl.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { r.speed = +b.dataset.s; rideUI(); });
      const rc = $('#rChase'); if (rc) rc.onclick = () => { if (NY.chase) NY.setChase(null); else NY.setChase({ kind: 'cab', pos: () => [NY.ride.x, NY.ride.y, 0], heading: () => NY.rideHeading() }); rideUI(); };
      $('#rEnd').onclick = () => { NY.setChase(null); NY.clearRide(); rideEl.classList.remove('open'); follow = null; flyTo = { az: V.az, el: 0.62 }; };
      const ag = $('#rAgain'); if (ag) ag.onclick = () => { NY.setChase(null); NY.clearRide(); startRideMode('cab'); };
    }
    rideEl.querySelectorAll('.tab').forEach(t => t.onclick = () => { rideKind = t.dataset.k; NY.clearRide(); rideA = -1; rideUI(); });
    const c = $('#rCancel'); if (c) c.onclick = () => { NY.rideMode = false; NY.clearRide(); rideA = -1; rideEl.classList.remove('open'); follow = null; };
  }
  function startRideMode(kind) { closeAll(); stopAuto(); NY.setChase(null); NY.clearRide(); NY.endSubRide(); rideKind = kind || rideKind; NY.rideMode = true; rideA = -1; rideEl.classList.add('open'); rideUI(); $('#card').classList.remove('open'); }
  $('#rideBtn').onclick = () => { subPick.a = subPick.b = null; startRideMode('cab'); };
  function rideClick(e) {
    const [x, y] = NY.ground(e.clientX, e.clientY);
    if (rideKind === 'subway') { const n = NY.nearestStations(x, y, 1, 400)[0]; if (!n) { toast('Click closer to a station (white dots).'); return; } if (!subPick.a || subPick.b) { subPick.a = n[1]; subPick.b = null; } else subPick.b = n[1]; rideUI(); return; }
    rideClickAt(x, y);
  }
  function rideClickAt(x, y) {
    if (rideA < 0) { rideA = NY.setPin('A', x, y); if (rideA >= 0) toast('Pickup set on ' + (NY.streetAt(x, y) || 'the street') + '. Now pick a destination.'); rideUI(); return; }
    const b = NY.setPin('B', x, y);
    if (b < 0 || b === rideA) { toast('Pick a different spot on a street.'); return; }
    if (!NY.startRide(rideA, b)) { toast('No route there. Try another spot.'); return; }
    NY.rideMode = false; canvas.classList.remove('pick');
    follow = { pos: () => [NY.ride.x, NY.ride.y, 0], ride: true };
    flyTo = { zoom: 300, az: V.az, el: 1.12 };
    rideUI();
  }
  setInterval(() => { if (NY.ride.state === 'riding' || NY.subRide.state === 'riding') rideUI(); else if ((NY.ride.state === 'done' || NY.subRide.state === 'done') && !rideEl.dataset.shown) { rideUI(); } rideEl.dataset.shown = (NY.ride.state === 'done' || NY.subRide.state === 'done') ? '1' : ''; }, 500);
  let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', 3600); }

  // ---------------- TV mode ----------------
  let tvT = 0;
  function setTV(on) { tv = on; $('#tvBtn').classList.toggle('on', on); if (on) closeAll(); if (!on) { follow = null; NY.setChase(null); } else { closeAll(); tvT = 0; } }
  $('#tvBtn').onclick = () => setTV(!tv);
  function tvStep(dt) {
    if (!tv) return; tvT -= dt; if (!NY.chase) V.az += dt * 0.05;
    if (tvT > 0) return; tvT = 14; NY.setChase(null);
    const pool = NY.pickables.filter(p => !['car', 'station', 'dock'].includes(p.kind));
    const r = Math.random();
    if (r < 0.3 && pool.length) { const p = pool[Math.floor(Math.random() * pool.length)]; follow = p; NY.setChase(p); }
    else if (r < 0.6 && pool.length) { const p = pool[Math.floor(Math.random() * pool.length)]; follow = p; cardFor = p; if (!NY.creator) renderCard(); flyTo = { zoom: p.kind === 'plane' ? 1400 : 420 }; }
    else { const p = PL[Math.floor(Math.random() * PL.length)]; follow = null; flyTo = { x: p.x, y: p.y, zoom: p.z }; }
  }

  // ---------------- creator mode ----------------
  NY.creator = false;
  const CR = { frame: '916', shot: 'orbit', labels: false, lapse: false, speed: 1 };
  function renderCreator() {
    const opt = (k, v, n) => `<button class="chip ${CR[k] === v ? 'on' : ''}" data-k="${k}" data-v="${v}">${n}</button>`;
    $('#crbody').innerHTML = `<div class="sec">Frame</div><div class="seg">${opt('frame', '916', '9:16 Reels')}${opt('frame', '11', '1:1')}${opt('frame', '169', '16:9')}${opt('frame', 'full', 'Full')}</div>
      <div class="sec">Shot</div><div class="seg">${opt('shot', 'orbit', 'Orbit here')}${opt('shot', 'fly', 'Flyover')}${opt('shot', 'street', 'Street level')}${opt('shot', 'tv', 'Auto (TV)')}${opt('shot', 'still', 'Still')}</div>
      <div class="sec">Extras</div><div class="seg">${opt('labels', true, 'Labels on')}${opt('labels', false, 'No labels')}${opt('lapse', true, 'Time-lapse')}${opt('lapse', false, 'Real time')}</div>
      <div class="sec">Camera speed</div><input type="range" id="crSpeed" min="0.2" max="3" step="0.1" value="${CR.speed}" aria-label="Camera speed">
      <div class="seg"><button class="chip on" id="crGo">Start recording view</button></div>
      <p class="small">Everything else hides. Start your screen recorder, then press Esc (or tap the top-left corner) to come back.</p>`;
  }
  renderCreator();
  $('#crbody').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'crGo') return startCreator(); const k = b.dataset.k; let v = b.dataset.v; if (v === 'true') v = true; if (v === 'false') v = false; CR[k] = v; renderCreator(); };
  $('#crbody').oninput = e => { if (e.target.id === 'crSpeed') CR.speed = +e.target.value; };
  let crT = 0, crSaved = null;
  function startCreator() {
    closeAll(); NY.creator = true; document.body.classList.add('creator'); crSaved = { speed: NY.sky.speed, labels: NY.layers.labels };
    NY.layers.labels = CR.labels; NY.frame = CR.frame; NY.resize();
    if (CR.lapse) NY.sky.speed = 600;
    crT = 0; if (CR.shot === 'tv') setTV(true);
    if (CR.shot === 'street') { const pool = NY.pickables.filter(p => ['bus', 'boat', 'heli'].includes(p.kind)); const p = pool[Math.floor(Math.random() * pool.length)]; follow = p; NY.setChase(p); }
    if (CR.shot === 'fly') { V.el = 0.5; }
    toast('Recording view. Press Esc to exit.');
  }
  function stopCreator() {
    if (!NY.creator) return; NY.creator = false; document.body.classList.remove('creator'); NY.frame = 'full'; NY.resize();
    if (crSaved) { NY.sky.speed = crSaved.speed; NY.layers.labels = crSaved.labels; }
    setTV(false); NY.setChase(null); follow = null;
  }
  addEventListener('keydown', e => { if (e.key === 'Escape') { stopCreator(); if (NY.chase && !NY.creator) { NY.setChase(null); renderCard(); } } if (e.key === 'h' && NY.creator) document.body.classList.toggle('creator'); });
  $('#crExit').onclick = stopCreator;
  function creatorStep(dt) {
    if (!NY.creator) return;
    if (CR.shot === 'orbit') V.az += dt * 0.08 * CR.speed;
    if (CR.shot === 'fly') { const a = V.az; V.x += Math.sin(-a) * 0 + Math.sin(a) * -dt * 40 * CR.speed; V.y += Math.cos(a) * dt * 40 * CR.speed; V.az += dt * 0.01 * CR.speed; }
  }

  // ---------------- main loop ----------------
  let last = performance.now(), fpsT = 0;
  NY.rideHeading = () => { const r = NY.ride; const [, , a] = NY.at(r.P, r.s); return a; };
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    keyPan(dt); tvStep(dt); creatorStep(dt); NY.introStep(Math.min(dt, 0.05));
    if (flyTo) {
      const k = 1 - Math.exp(-dt * 3);
      if (flyTo.x !== undefined) { V.x += (flyTo.x - V.x) * k; V.y += (flyTo.y - V.y) * k; }
      if (flyTo.zoom) V.zoom *= Math.pow(flyTo.zoom / V.zoom, k);
      if (flyTo.az !== undefined) { V.az += (flyTo.az - V.az) * k; V.el += (flyTo.el - V.el) * k; }
      const done = (flyTo.x === undefined || Math.hypot(flyTo.x - V.x, flyTo.y - V.y) < 2) && (!flyTo.zoom || Math.abs(Math.log(flyTo.zoom / V.zoom)) < 0.01) && (flyTo.az === undefined || Math.abs(flyTo.az - V.az) < 0.002);
      if (done) flyTo = null;
    }
    if (follow) { const p = follow.pos(); if (p[0] !== undefined) { const k = 1 - Math.exp(-dt * 4); V.x += (p[0] - V.x) * k; V.y += (p[1] - V.y) * k; } }
    NY.U.uTime.value = now / 1000;
    NY.U.uWin.value = NY.chase ? 1 : Math.max(0, Math.min(1, (700 - V.zoom) / 350));
    NY.updateSky(dt);
    NY.updateLife(dt);
    const sh = NY.sun.shadow.camera, ext = (NY.chase ? 500 : V.zoom) * 1.9 * Math.max(1, innerWidth / innerHeight);
    NY.sun.castShadow = V.zoom < 5000 || !!NY.chase;
    sh.left = -ext; sh.right = ext; sh.top = ext; sh.bottom = -ext; sh.near = 10; sh.far = 7000; sh.updateProjectionMatrix();
    V.x = Math.max(-11000, Math.min(11000, V.x)); V.y = Math.max(-16000, Math.min(21000, V.y));
    NY.updateCam();
    $('#compass svg').style.transform = `rotate(${(V.az + 29 * Math.PI / 180) * 180 / Math.PI}deg)`;
    NY.render(NY.activeCam || NY.cam);
    drawLabels();
    if ((fpsT += dt) > 1) { fpsT = 0; clock(); }
    requestAnimationFrame(frame);
  }
  clock();
  requestAnimationFrame(frame);
  window.__ready = true;
})(window.NY);
