// Pocket NYC: sky, weather, traffic, transit, ferries, planes, taxi rides
(function (NY) {
  const T = THREE, D2R = Math.PI / 180;
  const scene = NY.scene;
  const lam = NY.lam;
  let rnd = 4242; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(R() * a.length)];
  NY.pickables = [];
  NY.layers = { traffic: true, buses: true, subway: true, ferries: true, air: true, labels: true, clouds: true };

  // ================= SKY =================
  NY.sky = { offsetMin: 0, speed: 1, weather: null, simMs: Date.now(), nowMs: Date.now(), alt: 0 };
  function sunPos(date, lat, lon) { // SunCalc
    const rad = D2R, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545;
    const d = date.valueOf() / dayMs - 0.5 + J1970 - J2000;
    const M = rad * (357.5291 + 0.98560028 * d);
    const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    const L = M + C + rad * 102.9372 + Math.PI;
    const e = rad * 23.4397;
    const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
    const lw = rad * -lon, phi = rad * lat;
    const th = rad * (280.16 + 360.9856235 * d) - lw, H = th - ra;
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
    const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
    return { az, alt };
  }
  NY.nycParts = function (ms) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: false, month: 'short', day: 'numeric', weekday: 'short' });
    const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
    return { h: +p.hour % 24, m: +p.minute, label: `${p.weekday} ${p.month} ${p.day}` };
  };
  const WX = {
    clear: { n: 'Clear', cloud: 6, grey: 0, rain: 0, snow: 0, haze: 0 },
    partly: { n: 'Partly cloudy', cloud: 26, grey: 0.05, rain: 0, snow: 0, haze: 0 },
    cloudy: { n: 'Overcast', cloud: 70, grey: 0.35, rain: 0, snow: 0, haze: 0.08 },
    rain: { n: 'Rain', cloud: 80, grey: 0.55, rain: 1, snow: 0, haze: 0.12 },
    snow: { n: 'Snow', cloud: 70, grey: 0.4, rain: 0, snow: 1, haze: 0.15 },
    fog: { n: 'Fog', cloud: 10, grey: 0.3, rain: 0, snow: 0, haze: 0.45 }
  };
  NY.WX = WX;
  // seasonal simulated weather, stable for the day
  (function () {
    const now = new Date(); const doy = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
    let s = (doy * 9301 + 49297) % 233280 / 233280;
    const winter = doy < 75 || doy > 320;
    const opts = winter ? ['clear', 'partly', 'partly', 'cloudy', 'snow', 'rain'] : ['clear', 'clear', 'partly', 'partly', 'cloudy', 'rain'];
    NY.sky.weather = opts[Math.floor(s * opts.length)];
    const base = [0, 2, 4, 9, 16, 22, 26, 29, 28, 24, 18, 10, 4];
    const m = now.getMonth() + 1;
    NY.sky.tempC = Math.round(base[m] * 0.6 + base[m - 1] * 0.4 + (s - 0.5) * 6);
  })();

  // clouds
  const cloudGeo = (() => {
    const parts = [];
    for (let i = 0; i < 6; i++) { const g = new T.IcosahedronGeometry(40 + R() * 40, 1); g.translate((R() - 0.5) * 160, R() * 30, (R() - 0.5) * 90); g.scale(1, 0.55, 1); parts.push(NY.part(g, [1, 1, 1])); }
    return NY.merge(parts);
  })();
  const cloudMat = new T.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, flatShading: true, depthWrite: false });
  const MAXC = 90;
  const clouds = new T.InstancedMesh(cloudGeo, cloudMat, MAXC);
  clouds.castShadow = true; scene.add(clouds);
  const cl = []; for (let i = 0; i < MAXC; i++) cl.push({ x: -9000 + R() * 18000, y: -15000 + R() * 34000, h: 650 + R() * 350, s: 0.7 + R() * 1.4, r: R() * 6 });
  // rain/snow
  const PN = 9000;
  const pp = new Float32Array(PN * 6);
  const precip = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(pp, 3)), new T.LineBasicMaterial({ color: '#cfe3f5', transparent: true, opacity: 0.55, depthWrite: false }));
  precip.frustumCulled = false; scene.add(precip);
  const sp = new Float32Array(PN * 3);
  const snow = new T.Points(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(sp, 3)), new T.PointsMaterial({ color: '#fff', size: 3, sizeAttenuation: false, transparent: true, depthWrite: false }));
  snow.frustumCulled = false; scene.add(snow);
  for (let i = 0; i < PN; i++) { sp[i * 3] = R(); sp[i * 3 + 1] = R(); sp[i * 3 + 2] = R(); }
  const pseed = new Float32Array(PN * 3); for (let i = 0; i < PN * 3; i++) pseed[i] = R();

  const cA = new T.Color(), cB = new T.Color();
  const KEY = [ // alt (deg), sky, sun color, sun int, hemi int
    [-18, '#0b1530', '#3a4a7a', 0.0, 0.16], [-6, '#25305a', '#6a5a9a', 0.0, 0.26], [-1, '#e48a5a', '#ff9a5a', 0.2, 0.42],
    [6, '#f3b37a', '#ffc58a', 0.55, 0.52], [18, '#8ec9ee', '#fff1d6', 0.8, 0.6], [45, '#6fb6e6', '#ffffff', 0.9, 0.62]];
  function lerpKey(alt) {
    let i = 0; while (i < KEY.length - 2 && alt > KEY[i + 1][0]) i++;
    const a = KEY[i], b = KEY[i + 1]; const t = Math.max(0, Math.min(1, (alt - a[0]) / (b[0] - a[0])));
    return { sky: cA.set(a[1]).lerp(cB.set(b[1]), t).clone(), sun: new T.Color(a[2]).lerp(new T.Color(b[2]), t), si: a[3] + (b[3] - a[3]) * t, hi: a[4] + (b[4] - a[4]) * t };
  }
  NY.updateSky = function (dt) {
    const S = NY.sky;
    S.simMs += dt * 1000 * S.speed;
    const ms = S.simMs + S.offsetMin * 60000;
    S.nowMs = ms;
    const { az, alt } = sunPos(new Date(ms), 40.758, -73.9855);
    const ce = Math.cos(alt);
    const e = -Math.sin(az) * ce, n = -Math.cos(az) * ce, up = Math.sin(alt);
    const [mx, my] = NY.enu(e, n);
    const altDeg = alt / D2R; S.alt = altDeg;
    const k = lerpKey(altDeg), w = WX[S.weather];
    const v = NY.view;
    const dir = altDeg > -4 ? new T.Vector3(mx, Math.max(up, 0.12), -my).normalize() : new T.Vector3(0.3, 0.8, 0.4).normalize(); // moon
    NY.sun.position.set(v.x + dir.x * 6000, dir.y * 6000, -v.y + dir.z * 6000);
    NY.sun.target.position.set(v.x, 0, -v.y);
    NY.sun.color.copy(altDeg > -4 ? k.sun : new T.Color('#8fa6d8'));
    NY.sun.intensity = (altDeg > -4 ? k.si : 0.18) * (1 - w.grey * 0.6);
    NY.hemi.intensity = (k.hi * (1 - w.grey * 0.15) + w.grey * 0.12) * 0.92;
    NY.hemi.color.copy(k.sky).lerp(new T.Color('#ffffff'), 0.55);
    const night = Math.max(0, Math.min(1, (2 - altDeg) / 8));
    NY.U.uNight.value = night;
    NY.U.uLit.value = 0.2 + 0.45 * night;
    const sky = k.sky.clone().lerp(new T.Color('#9aa3ad'), w.grey * 0.7);
    NY.scene.background = sky;
    const water = new T.Color('#4fa7d1').lerp(new T.Color('#1d3a5a'), night * 0.8).lerp(new T.Color('#7a8f9c'), w.grey * 0.5);
    NY.water.material.color.copy(water);
    document.body.classList.toggle('night', night > 0.5);
    // haze overlay via CSS
    const hz = document.getElementById('haze');
    if (hz) hz.style.opacity = w.haze;
    NY.beacons && NY.beacons.forEach(b => b.visible = Math.floor(S.nowMs / 900) % 2 === 0);
    // clouds
    const want = Math.round(w.cloud * MAXC / 90);
    const fade = Math.max(0, Math.min(1, (v.zoom - 500) / 900));
    cloudMat.opacity = 0.8 * fade; clouds.visible = NY.layers.clouds && fade > 0.02 && want > 0;
    cloudMat.color.set(w.grey > 0.3 ? '#dfe3e7' : '#ffffff').lerp(new T.Color('#5a6584'), night * 0.6);
    const mm = new T.Matrix4(), q = new T.Quaternion(), s = new T.Vector3(), p = new T.Vector3(), eu = new T.Euler();
    clouds.count = want;
    for (let i = 0; i < want; i++) {
      const c = cl[i]; c.x += dt * (S.wind ? 22 : 6) * S.speed ** 0.5; if (c.x > 11000) c.x = -11000;
      p.set(c.x, c.h, -c.y); s.setScalar(c.s * (1 + w.grey)); eu.set(0, c.r, 0); q.setFromEuler(eu); mm.compose(p, q, s); clouds.setMatrixAt(i, mm);
    }
    clouds.instanceMatrix.needsUpdate = true;
    // precipitation around view
    const span = v.zoom * 3.2, top = v.zoom * 1.2;
    precip.visible = w.rain > 0; snow.visible = w.snow > 0;
    const t = performance.now() / 1000;
    if (w.rain) {
      const nR = S.heavy ? PN : Math.floor(PN * 0.55);
      for (let i = 0; i < PN; i++) {
        if (i >= nR) { pp.fill(0, i * 6, i * 6 + 6); continue; }
        const x = v.x + (pseed[i * 3] - 0.5) * span, y = v.y + (pseed[i * 3 + 1] - 0.5) * span;
        const h = top * (1 - ((pseed[i * 3 + 2] + t * 0.9) % 1));
        const len = v.zoom * 0.012;
        pp.set([x, h, -y, x + len * (S.wind ? 0.6 : 0.15), h - len, -y], i * 6);
      }
      precip.geometry.attributes.position.needsUpdate = true;
    }
    if (w.snow) {
      for (let i = 0; i < PN; i++) {
        const x = v.x + (pseed[i * 3] - 0.5) * span + Math.sin(t + i) * v.zoom * 0.01, y = v.y + (pseed[i * 3 + 1] - 0.5) * span;
        const h = top * (1 - ((pseed[i * 3 + 2] + t * 0.12) % 1));
        sp.set([x, h, -y], i * 3);
      }
      snow.geometry.attributes.position.needsUpdate = true;
    }
  };

  // ================= ROAD GRAPH =================
  const G = { nx: [], ny: [], out: [], edges: [] };
  NY.G = G;
  function buildGraph(D) {
    const N = D.nodes, nn = N.length / 2;
    for (let i = 0; i < nn; i++) { G.nx.push(N[i * 2] / 2); G.ny.push(N[i * 2 + 1] / 2); G.out.push([]); }
    const W = [20, 16, 13, 10, 8, 5.5];
    for (const r of D.roads) {
      const c = r[0]; if (c > 4) continue;
      const ow = r[1];
      for (let i = 5; i < r.length; i++) {
        const a = r[i - 1], b = r[i];
        const len = Math.hypot(G.nx[b] - G.nx[a], G.ny[b] - G.ny[a]); if (len < 0.01) continue;
        const add = (u, v) => { const id = G.edges.length; G.edges.push({ a: u, b: v, len, name: r[3], c, ow: ow !== 0, w: W[c] }); G.out[u].push(id); };
        if (ow >= 0) add(a, b);
        if (ow <= 0) add(b, a);
      }
    }
    for (const E of G.edges) { const dx = G.nx[E.b] - G.nx[E.a], dy = G.ny[E.b] - G.ny[E.a]; E.axis = Math.abs(dy) > Math.abs(dx) ? 0 : 1; }
    G.sig = new Uint8Array(nn); (D.sig || []).forEach(i => G.sig[i] = 1);
    // progressive timing on one-way avenues and streets (a "green wave" at about 25 mph), like NYC's signal plans
    G.sigOff = new Float32Array(nn * 2);
    for (let n = 0; n < nn; n++) G.sigOff[n * 2] = G.sigOff[n * 2 + 1] = ((n * 37) % 90);
    for (const E of G.edges) {
      if (!E.ow || !G.sig[E.b]) continue;
      const dx = G.nx[E.b] - G.nx[E.a], dy = G.ny[E.b] - G.ny[E.a];
      if (E.axis === 0) G.sigOff[E.b * 2] = -(dy > 0 ? 1 : -1) * G.ny[E.b] / 11.2;
      else G.sigOff[E.b * 2 + 1] = -(dx > 0 ? 1 : -1) * G.nx[E.b] / 11.2;
    }
    // largest strongly connected component, so every pickup can reach every drop-off
    (function () {
      const inn = G.nx.map(() => []); G.edges.forEach((E, i) => inn[E.b].push(E.a));
      const seen = new Uint8Array(nn), order = [];
      for (let s = 0; s < nn; s++) { if (seen[s] || !G.out[s].length) continue; const st = [[s, 0]]; seen[s] = 1; while (st.length) { const top = st[st.length - 1]; const o = G.out[top[0]]; if (top[1] < o.length) { const v = G.edges[o[top[1]++]].b; if (!seen[v]) { seen[v] = 1; st.push([v, 0]); } } else { order.push(top[0]); st.pop(); } } }
      const comp = new Int32Array(nn).fill(-1); let c = 0, best = -1, bs = 0;
      for (let i = order.length - 1; i >= 0; i--) { const s = order[i]; if (comp[s] >= 0) continue; let sz = 0; const st = [s]; comp[s] = c; while (st.length) { const u = st.pop(); sz++; for (const v of inn[u]) if (comp[v] < 0) { comp[v] = c; st.push(v); } } if (sz > bs) { bs = sz; best = c; } c++; }
      G.main = new Uint8Array(nn); for (let i = 0; i < nn; i++) G.main[i] = comp[i] === best ? 1 : 0;
    })();
    // spatial hash of nodes in the main network
    G.hash = new Map();
    for (let i = 0; i < nn; i++) if (G.out[i].length && G.main[i]) { const k = Math.floor(G.nx[i] / 80) + ',' + Math.floor(G.ny[i] / 80); if (!G.hash.has(k)) G.hash.set(k, []); G.hash.get(k).push(i); }
  }
  // NYC-style signal plan: 90 s cycle, avenues then cross streets, offsets give a green wave
  NY.simT = 0;
  NY.sigState = function (n, axis) {
    const ph = (((NY.simT + G.sigOff[n * 2 + axis]) % 90) + 90) % 90;
    // each direction: 50 s green (avenues) / 35 s green (streets), 3 s yellow, the rest red
    if (axis === 0) return ph < 50 ? 0 : ph < 53 ? 1 : 2;
    const q = (ph + 35) % 90; return q < 35 ? 0 : q < 38 ? 1 : 2;
  };
  NY.nearestNode = function (x, y) {
    let best = -1, bd = 1e18;
    for (let r = 0; r < 6 && best < 0; r++) {
      const cx = Math.floor(x / 80), cy = Math.floor(y / 80);
      for (let i = -r - 1; i <= r + 1; i++) for (let j = -r - 1; j <= r + 1; j++) {
        const L = G.hash.get((cx + i) + ',' + (cy + j)); if (!L) continue;
        for (const n of L) { const d = (G.nx[n] - x) ** 2 + (G.ny[n] - y) ** 2; if (d < bd) { bd = d; best = n; } }
      }
    }
    return best;
  };
  NY.route = function (s, t) { // A*
    const nn = G.nx.length; const gS = new Float64Array(nn).fill(Infinity), came = new Int32Array(nn).fill(-1), closed = new Uint8Array(nn);
    const heap = []; const push = (n, f) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break;[heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (; ;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break;[heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const h = n => Math.hypot(G.nx[n] - G.nx[t], G.ny[n] - G.ny[t]);
    gS[s] = 0; push(s, h(s));
    while (heap.length) {
      const [, u] = pop(); if (closed[u]) continue; closed[u] = 1;
      if (u === t) break;
      for (const e of G.out[u]) {
        const E = G.edges[e]; const pen = E.c >= 3 ? 1.25 : 1; const g = gS[u] + E.len * pen;
        if (g < gS[E.b]) { gS[E.b] = g; came[E.b] = e; push(E.b, g + h(E.b)); }
      }
    }
    if (came[t] < 0) return null;
    const path = []; let n = t; while (n !== s) { const e = came[n]; path.push(e); n = G.edges[e].a; }
    return path.reverse();
  };

  // ================= VEHICLE MODELS =================
  function carGeo() {
    const body = new T.BoxGeometry(4.6, 1.2, 1.9); body.translate(0, 1.0, 0);
    const cab = new T.BoxGeometry(2.4, 0.9, 1.7); cab.translate(-0.2, 2.05, 0);
    return NY.merge([NY.part(body, [1, 1, 1]), NY.part(cab, [0.35, 0.4, 0.45])]);
  }
  function taxiGeo() {
    const body = new T.BoxGeometry(4.8, 1.2, 1.9); body.translate(0, 1.0, 0);
    const cab = new T.BoxGeometry(2.4, 0.9, 1.7); cab.translate(-0.2, 2.05, 0);
    const sign = new T.BoxGeometry(0.6, 0.45, 1.1); sign.translate(-0.2, 2.75, 0);
    return NY.merge([NY.part(body, [1, 0.8, 0.1]), NY.part(cab, [0.3, 0.32, 0.36]), NY.part(sign, [1, 1, 0.92])]);
  }
  function busGeo() {
    const body = new T.BoxGeometry(12.5, 2.9, 2.6); body.translate(0, 1.85, 0);
    const stripe = new T.BoxGeometry(12.6, 0.7, 2.65); stripe.translate(0, 1.0, 0);
    const win = new T.BoxGeometry(10.5, 0.9, 2.65); win.translate(0.6, 2.4, 0);
    return NY.merge([NY.part(body, [0.96, 0.96, 0.96]), NY.part(stripe, [0.1, 0.35, 0.85]), NY.part(win, [0.18, 0.22, 0.3])]);
  }
  function trainGeo() {
    const b = new T.BoxGeometry(17.5, 3.2, 3); b.translate(0, 1.8, 0);
    const w = new T.BoxGeometry(15, 0.8, 3.05); w.translate(0, 2.3, 0);
    return NY.merge([NY.part(b, [0.78, 0.8, 0.84]), NY.part(w, [0.2, 0.22, 0.28])]);
  }
  function boatGeo(kind) {
    const C = { si: [[0.96, 0.49, 0.13], [0.98, 0.98, 0.96]], nyw: [[0.96, 0.96, 0.96], [0.15, 0.3, 0.65]], nycf: [[0.97, 0.97, 0.97], [0.12, 0.55, 0.65]], circle: [[0.96, 0.96, 0.96], [0.12, 0.2, 0.5]], tug: [[0.75, 0.15, 0.12], [0.15, 0.15, 0.15]], taxi: [[0.98, 0.82, 0.12], [0.1, 0.1, 0.1]], sail: [[0.97, 0.97, 0.97], [0.9, 0.9, 0.9]], statue: [[0.96, 0.96, 0.96], [0.15, 0.3, 0.6]] }[kind];
    const L = { si: 95, nyw: 30, nycf: 26, circle: 50, tug: 20, taxi: 22, sail: 12, statue: 45 }[kind];
    const hull = new T.BoxGeometry(L, 3.5, L * 0.28); hull.translate(0, 1.2, 0);
    const bow = new T.ConeGeometry(L * 0.14, L * 0.18, 4); bow.rotateZ(-Math.PI / 2); bow.rotateX(Math.PI / 4); bow.scale(1, 0.25 * 3.5 / (L * 0.14) * 4, 1); bow.translate(L / 2 + L * 0.09, 1.2, 0);
    const parts = [NY.part(hull, C[0]), NY.part(bow, C[0])];
    if (kind === 'sail') {
      const mast = new T.CylinderGeometry(0.2, 0.2, 14, 4); mast.translate(0, 9, 0); parts.push(NY.part(mast, [0.5, 0.5, 0.5]));
      const sail = new T.ConeGeometry(4, 12, 3); sail.scale(1, 1, 0.12); sail.translate(-1.5, 9, 0); parts.push(NY.part(sail, [1, 1, 1]));
    } else {
      const deck = new T.BoxGeometry(L * 0.62, 3, L * 0.24); deck.translate(-L * 0.06, 4.3, 0); parts.push(NY.part(deck, C[1]));
      if (kind === 'si' || kind === 'circle' || kind === 'statue') { const d2 = new T.BoxGeometry(L * 0.45, 2.6, L * 0.22); d2.translate(-L * 0.04, 7, 0); parts.push(NY.part(d2, C[0])); }
      if (kind === 'tug') { const st = new T.CylinderGeometry(1, 1, 4, 6); st.translate(-2, 7.5, 0); parts.push(NY.part(st, [0.1, 0.1, 0.1])); }
    }
    return NY.merge(parts);
  }
  function planeGeo(tail) {
    const f = new T.CylinderGeometry(2, 2, 38, 8); f.rotateZ(Math.PI / 2);
    const nose = new T.ConeGeometry(2, 5, 8); nose.rotateZ(-Math.PI / 2); nose.translate(21.5, 0, 0);
    const w = new T.BoxGeometry(9, 0.6, 36); w.translate(1, -0.5, 0);
    const ts = new T.BoxGeometry(5, 0.5, 13); ts.translate(-17, 0.5, 0);
    const tf = new T.BoxGeometry(6, 8, 0.6); tf.translate(-16, 4.5, 0);
    const e1 = new T.CylinderGeometry(1.1, 1.1, 4, 8); e1.rotateZ(Math.PI / 2); e1.translate(3, -2, 6);
    const e2 = e1.clone(); e2.translate(0, 0, -12);
    return NY.merge([NY.part(f, [0.97, 0.97, 0.97]), NY.part(nose, [0.97, 0.97, 0.97]), NY.part(w, [0.85, 0.87, 0.9]), NY.part(ts, [0.85, 0.87, 0.9]), NY.part(tf, tail), NY.part(e1, [0.6, 0.6, 0.65]), NY.part(e2, [0.6, 0.6, 0.65])]);
  }
  function heliGeo() {
    const b = new T.SphereGeometry(2.4, 10, 8); b.scale(1.6, 1, 1);
    const tail = new T.BoxGeometry(8, 0.8, 0.6); tail.translate(-6, 0.5, 0);
    const sk = new T.BoxGeometry(6, 0.3, 3.2); sk.translate(0, -2.4, 0);
    return NY.merge([NY.part(b, [0.95, 0.3, 0.2]), NY.part(tail, [0.95, 0.3, 0.2]), NY.part(sk, [0.2, 0.2, 0.2])]);
  }

  const vmat = () => new T.MeshLambertMaterial({ vertexColors: true });
  const tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpS = new T.Vector3(), tmpP = new T.Vector3(), tmpE = new T.Euler(), upV = new T.Vector3(0, 1, 0);
  function place(mesh, i, x, y, h, yaw, sc = 1, pitch = 0, roll = 0) {
    tmpP.set(x, h, -y); tmpE.set(roll, yaw, pitch, 'YXZ'); tmpQ.setFromEuler(tmpE); tmpS.setScalar(sc); tmpM.compose(tmpP, tmpQ, tmpS); mesh.setMatrixAt(i, tmpM);
  }
  NY.place = place;

  // ================= CARS =================
  const NCAR = 9000;
  let cars = [], carMesh, taxiMesh, bridgeCars = [];
  const CARC = ['#d9d9d9', '#2b2b2b', '#f5f5f5', '#8a1c1c', '#1f3f7a', '#6b6f74', '#a9b0b7', '#30553a', '#c25a12', '#0e0e10'].map(c => new T.Color(c));
  function initCars() {
    const E = G.edges;
    const cum = []; let tot = 0;
    E.forEach((e) => { tot += e.len * (e.c <= 1 ? 4 : e.c === 2 ? 2.5 : e.c === 4 ? 1.5 : 0.8); cum.push(tot); });
    const wpick = () => { const r = R() * tot; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; } return lo; };
    NY._wpick = wpick;
    carMesh = new T.InstancedMesh(carGeo(), vmat(), NCAR); taxiMesh = new T.InstancedMesh(taxiGeo(), vmat(), NCAR);
    carMesh.castShadow = taxiMesh.castShadow = true;
    let ci = 0, ti = 0;
    for (let i = 0; i < NCAR; i++) {
      const taxi = R() < 0.33;
      const e = wpick();
      const car = { e, s: R() * E[e].len, v: 6 + R() * 6, taxi, idx: taxi ? ti++ : ci++, lane: R(), id: (1000 + Math.floor(R() * 9000)).toString(16).toUpperCase() };
      if (!taxi) carMesh.setColorAt(car.idx, pick(CARC));
      cars.push(car);
    }
    carMesh.count = ci; taxiMesh.count = ti;
    carMesh.frustumCulled = taxiMesh.frustumCulled = false;
    scene.add(carMesh, taxiMesh);
    // bridge traffic
    const bc = NY.bridges.length * 60;
    NY.bridgeMesh = new T.InstancedMesh(carGeo(), vmat(), bc); NY.bridgeMesh.frustumCulled = false; NY.bridgeMesh.castShadow = true;
    let k = 0;
    for (const b of NY.bridges) for (let i = 0; i < 60; i++) { bridgeCars.push({ b, t: R(), dir: i % 2 ? 1 : -1, v: 12 + R() * 5, lane: (i % 4 < 2 ? 1 : 2), idx: k }); NY.bridgeMesh.setColorAt(k, R() < 0.25 ? new T.Color('#f6c21a') : pick(CARC)); k++; }
    scene.add(NY.bridgeMesh);
  }
  function nextEdge(cur) {
    const E = G.edges, e = E[cur], outs = G.out[e.b];
    if (!outs.length) return -1;
    const opts = outs.filter(o => E[o].b !== e.a);
    const L = opts.length ? opts : outs;
    // prefer going straight-ish on the same street
    if (R() < 0.55) { const same = L.filter(o => E[o].name && E[o].name === e.name); if (same.length) return same[0]; }
    return pick(L);
  }
  function edgePos(e, s, laneOff) {
    const E = G.edges[e]; const ax = G.nx[E.a], ay = G.ny[E.a], bx = G.nx[E.b], by = G.ny[E.b];
    const t = s / E.len, dx = (bx - ax) / E.len, dy = (by - ay) / E.len;
    return [ax + (bx - ax) * t + dy * laneOff, ay + (by - ay) * t - dx * laneOff, Math.atan2(dy, dx)];
  }
  NY.edgePos = edgePos;
  function laneOf(car) { const E = G.edges[car.e]; return E.ow ? (car.lane - 0.5) * E.w * 0.55 : E.w * (0.15 + car.lane * 0.17); }
  const weightedSpawn = () => NY._wpick();
  function updateCars(dt, sc) {
    const vis = NY.layers.traffic && NY.view.zoom < 3500;
    carMesh.visible = taxiMesh.visible = NY.bridgeMesh.visible = vis;
    if (!vis) return;
    const E = G.edges, vx = NY.view.x, vy = NY.view.y, rad = NY.view.zoom * 3 + 300;
    const ng = NY.U.uNight.value; carMesh.material.emissive.setRGB(0.35 * ng, 0.32 * ng, 0.22 * ng); taxiMesh.material.emissive.setRGB(0.45 * ng, 0.38 * ng, 0.05 * ng); NY.bridgeMesh.material.emissive.setRGB(0.35 * ng, 0.32 * ng, 0.22 * ng);
    const near = [], queue = new Map();
    for (const c of cars) {
      const E0 = G.edges[c.e];
      if (Math.abs(G.nx[E0.a] - vx) < rad && Math.abs(G.ny[E0.a] - vy) < rad && G.sig[E0.b] && c.s > E0.len - 45) near.push(c);
    }
    near.sort((a, b) => (b.s - G.edges[b.e].len) - (a.s - G.edges[a.e].len));
    const held = new Set();
    for (const c of near) {
      const E0 = G.edges[c.e]; const st = NY.sigState(E0.b, E0.axis);
      if (st === 0) continue;
      if (st === 1 && c.s > E0.len - 9) continue; // too close to stop on yellow
      const q = queue.get(c.e) || 0, stop = E0.len - 6 - q * 7.5;
      if (c.s <= stop + 0.3) { c.s = Math.min(c.s + c.v * dt, stop); queue.set(c.e, q + 1); held.add(c); }
    }
    for (const c of cars) {
      if (!held.has(c)) c.s += c.v * dt;
      let guard = 0;
      while (c.s > E[c.e].len && guard++ < 20) {
        c.s -= E[c.e].len; const n = nextEdge(c.e);
        if (n < 0) { c.e = weightedSpawn(); c.s = 0; } else c.e = n;
      }
      const E0 = G.edges[c.e];
      if (Math.abs(G.nx[E0.a] - vx) > rad || Math.abs(G.ny[E0.a] - vy) > rad) { c.x = undefined; continue; }
      const [x, y, a] = edgePos(c.e, c.s, laneOf(c));
      place(c.taxi ? taxiMesh : carMesh, c.idx, x, y, 0.4, a, sc);
      c.x = x; c.y = y; c.a = a;
    }
    carMesh.instanceMatrix.needsUpdate = taxiMesh.instanceMatrix.needsUpdate = true;
    for (const c of bridgeCars) {
      c.t += c.dir * c.v * dt / c.b.len; if (c.t > 1) c.t -= 1; if (c.t < 0) c.t += 1;
      const p = c.b.pt(c.t, c.dir * c.lane * 3.4), p2 = c.b.pt(Math.min(1, c.t + 0.001), 0);
      const p1 = c.b.pt(c.t, 0);
      const a = Math.atan2(-(p2[2] - p1[2]), p2[0] - p1[0]) + (c.dir < 0 ? Math.PI : 0);
      place(NY.bridgeMesh, c.idx, p[0], -p[2], p[1] + 0.2, a, sc);
    }
    NY.bridgeMesh.instanceMatrix.needsUpdate = true;
  }

  // ================= PATH FOLLOWERS (bus, subway, boats) =================
  function mkPath(pts) {
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, len: cum[cum.length - 1] };
  }
  function at(P, s) {
    s = Math.max(0, Math.min(P.len, s));
    let lo = 0, hi = P.cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.cum[m] <= s) lo = m; else hi = m; }
    const a = P.pts[lo], b = P.pts[hi], seg = P.cum[hi] - P.cum[lo] || 1, t = (s - P.cum[lo]) / seg;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[1] - a[1], b[0] - a[0])];
  }
  NY.mkPath = mkPath; NY.at = at;

  // buses
  let buses = [], busMesh;
  function initBuses(D) {
    const n = D.bus.length * 4;
    busMesh = new T.InstancedMesh(busGeo(), vmat(), n); busMesh.castShadow = true; busMesh.frustumCulled = false; scene.add(busMesh);
    let i = 0;
    for (const [ref, name, enc] of D.bus) {
      const P = mkPath(NY.dec(enc));
      for (let k = 0; k < 4; k++) {
        const b = { kind: 'bus', ref, name, P, s: R() * P.len, dir: k % 2 ? 1 : -1, v: 6 + R() * 2, dwell: 0, next: 200 + R() * 200, idx: i++ };
        buses.push(b);
        NY.pickables.push({ kind: 'bus', o: b, pos: () => [b.x, b.y, 3], info: () => busInfo(b) });
      }
    }
    busMesh.count = i;
  }
  function busInfo(b) {
    const sbs = /SBS|Select/i.test(b.name);
    let dirs = (b.name.split(':')[1] || '').trim().replace(/^Bus\s*/i, '');
    if (!dirs || /NYCB|^M\d/.test(dirs)) dirs = 'MTA New York City Transit local bus';
    const st = NY.streetAt(b.x, b.y);
    return { bullet: b.ref, color: sbs ? '#c8102e' : '#0039a6', title: `${b.ref} bus${sbs ? ' · Select Bus Service' : ''}`, lines: [dirs, `${st ? 'On ' + st + ' · ' : ''}${b.dwell > 0 ? 'boarding at a stop' : Math.round(b.v * 2.237) + ' mph'}`, 'Fare $2.90 with OMNY'] };
  }
  function updateBuses(dt, sc) {
    busMesh.visible = NY.layers.buses && NY.view.zoom < 4000;
    for (const b of buses) {
      if (b.dwell > 0) b.dwell -= dt;
      else {
        b.s += b.dir * b.v * dt; b.next -= b.v * dt;
        if (b.next < 0) { b.dwell = 6 + R() * 8; b.next = 230 + R() * 150; }
        if (b.s > b.P.len) { b.s = b.P.len; b.dir = -1; } if (b.s < 0) { b.s = 0; b.dir = 1; }
      }
      const [x, y, a] = at(b.P, b.s); const ang = a + (b.dir < 0 ? Math.PI : 0);
      const off = 4.2; const ox = Math.sin(ang) * off, oy = -Math.cos(ang) * off;
      b.x = x + ox; b.y = y + oy; b.a = ang;
      place(busMesh, b.idx, b.x, b.y, 0.4, ang, sc);
    }
    busMesh.instanceMatrix.needsUpdate = true;
  }
  NY.streetAt = function (x, y) { const n = NY.nearestNode(x, y); if (n < 0) return ''; for (const e of G.out[n]) if (G.edges[e].name) return G.edges[e].name; return ''; };

  // subway
  let trains = [], trainMesh, subwayGroup;
  function initSubway(D) {
    subwayGroup = new T.Group(); scene.add(subwayGroup);
    const lines = [];
    const byRef = {};
    for (const [ref, col, name, segs] of D.sub) {
      if (ref === 'PATH' || ref === 'S' && segs.length === 0) continue;
      const ps = segs.map(s => NY.dec(s)).filter(p => p.length > 1);
      if (!ps.length) continue;
      const main = ps.map(mkPath).sort((a, b) => b.len - a.len)[0];
      if (!byRef[ref]) byRef[ref] = { ref, col, name, P: main };
      // ribbon
      for (const p of ps) {
        const pos = [];
        for (let i = 1; i < p.length; i++) {
          const [ax, ay] = p[i - 1], [bx, by] = p[i]; const l = Math.hypot(bx - ax, by - ay) || 1; const nx = -(by - ay) / l * 2.6, ny = (bx - ax) / l * 2.6;
          for (const q of [[ax + nx, ay + ny], [ax - nx, ay - ny], [bx - nx, by - ny], [ax + nx, ay + ny], [bx - nx, by - ny], [bx + nx, by + ny]]) pos.push(q[0], 0.7, -q[1]);
        }
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        subwayGroup.add(new T.Mesh(g, new T.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false })));
      }
    }
    const R_ = Object.values(byRef);
    const CARS = 5;
    trainMesh = new T.InstancedMesh(trainGeo(), new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.92 }), R_.length * 3 * CARS);
    trainMesh.frustumCulled = false; scene.add(trainMesh);
    let i = 0, ti = 0;
    for (const r of R_) {
      for (let k = 0; k < 3; k++) {
        const tr = { kind: 'subway', ref: r.ref, col: r.col, name: r.name, P: r.P, s: R() * r.P.len, dir: k % 2 ? 1 : -1, v: 13 + R() * 4, dwell: 0, next: 600 + R() * 400, idx: i, n: CARS };
        for (let c = 0; c < CARS; c++) trainMesh.setColorAt(i + c, new T.Color('#ffffff').lerp(new T.Color(r.col), 0.35));
        i += CARS; trains.push(tr);
        NY.pickables.push({ kind: 'subway', o: tr, pos: () => [tr.x, tr.y, 3], info: () => ({ bullet: tr.ref, color: tr.col, title: `${tr.ref} train`, lines: [tr.name.replace('NYCS - ', ''), tr.dwell > 0 ? 'Doors open at a station' : `Running underground · ${Math.round(tr.v * 2.237)} mph`, 'Shown in x-ray: the real line runs below the street.'] }) });
      }
    }
    trainMesh.count = i;
  }
  function updateSubway(dt, sc) {
    const vis = NY.layers.subway; subwayGroup.visible = vis; trainMesh.visible = vis && NY.view.zoom < 5000;
    for (const t of trains) {
      if (t.dwell > 0) t.dwell -= dt;
      else { t.s += t.dir * t.v * dt; t.next -= t.v * dt; if (t.next < 0) { t.dwell = 15 + R() * 10; t.next = 700 + R() * 400; } if (t.s > t.P.len) { t.s = t.P.len; t.dir = -1; } if (t.s < 0) { t.s = 0; t.dir = 1; } }
      for (let c = 0; c < t.n; c++) {
        const [x, y, a] = at(t.P, t.s - t.dir * c * 18.5);
        if (c === 0) { t.x = x; t.y = y; }
        place(trainMesh, t.idx + c, x, y, 0.9, a, 1);
      }
    }
    trainMesh.instanceMatrix.needsUpdate = true;
  }

  // ferries / boats
  let boats = [], wake;
  const WAKEN = 1800; let wakeI = 0;
  function initBoats(D) {
    const kinds = {};
    for (const f of D.fer) {
      if (!kinds[f.k]) { const m = new T.InstancedMesh(boatGeo(f.k), vmat(), 6); m.count = 0; m.castShadow = true; m.frustumCulled = false; scene.add(m); kinds[f.k] = m; }
      const P = mkPath(f.p);
      const stopS = f.st.map(i => P.cum[i]);
      const loop = Math.hypot(f.p[0][0] - f.p[f.p.length - 1][0], f.p[0][1] - f.p[f.p.length - 1][1]) < 50;
      const copies = f.k === 'si' ? 2 : f.k === 'sail' ? 1 : (f.k === 'nycf' || f.k === 'nyw') ? 2 : 1;
      for (let c = 0; c < copies; c++) {
        const m = kinds[f.k];
        const b = { kind: 'boat', k: f.k, name: f.n, P, stopS, loop, s: c ? P.len * 0.5 : R() * P.len * 0.3, dir: c ? -1 : 1, v: { si: 8, sail: 3, tug: 4, circle: 6 }[f.k] || 10, dwell: 0, mesh: m, idx: m.count++ };
        boats.push(b);
        NY.pickables.push({ kind: 'boat', o: b, pos: () => [b.x, b.y, 4], info: () => boatInfo(b) });
      }
    }
    wake = new T.InstancedMesh(new T.CircleGeometry(1, 10).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.55, depthWrite: false }), WAKEN);
    wake.frustumCulled = false; scene.add(wake);
    for (let i = 0; i < WAKEN; i++) place(wake, i, 0, 0, -50, 0, 0.001);
    NY._wake = new Float32Array(WAKEN * 4);
  }
  function boatInfo(b) {
    const D = { si: ['Free, 24/7 · 25 minutes to St. George', '#f47c20', 'SI'], nyw: ['Commuter ferry across the Hudson', '#1f4da0', 'NY'], nycf: ['$4.50 a ride · same as the subway', '#1a8fa0', 'NF'], circle: ['Sightseeing cruise around the harbor', '#1f2f80', 'CL'], tug: ['Working the harbor', '#b0281e', 'TB'], taxi: ['Hop-on hop-off water taxi', '#f2c010', 'WT'], sail: ['Out for a sail', '#6a7a8a', '⛵'], statue: ['Battery Park → Liberty Island → Ellis Island', '#2a5d9a', 'SL'] }[b.k];
    return { bullet: D[2], color: D[1], title: b.name, lines: [D[0], b.dwell > 0 ? 'Docked, boarding now' : `Cruising at ${Math.round(b.v * 1.94)} knots`] };
  }
  function updateBoats(dt, sc) {
    const vis = NY.layers.ferries;
    for (const b of boats) {
      b.mesh.visible = vis;
      if (b.dwell > 0) { b.dwell -= dt; }
      else {
        const prev = b.s; b.s += b.dir * b.v * dt;
        for (const st of b.stopS) if ((prev < st && b.s >= st) || (prev > st && b.s <= st)) { if (st > 1 && st < b.P.len - 1 || !b.loop) { b.dwell = b.k === 'sail' ? 0 : 25 + R() * 15; b.s = st; } }
        if (b.loop) { if (b.s > b.P.len) b.s -= b.P.len; }
        else { if (b.s >= b.P.len) { b.s = b.P.len; b.dir = -1; b.dwell = 30; } if (b.s <= 0) { b.s = 0; b.dir = 1; b.dwell = 30; } }
      }
      const [x, y, a] = at(b.P, b.s); const ang = a + (b.dir < 0 ? Math.PI : 0);
      b.x = x; b.y = y;
      place(b.mesh, b.idx, x, y, -2.6 + Math.sin(performance.now() / 700 + b.idx) * 0.2, ang, sc, 0, Math.sin(performance.now() / 900 + b.idx) * 0.03);
      b.mesh.instanceMatrix.needsUpdate = true;
      if (b.dwell <= 0 && vis && b.k !== 'sail' && R() < dt * 8) { const W = NY._wake; W[wakeI * 4] = x - Math.cos(ang) * 10; W[wakeI * 4 + 1] = y - Math.sin(ang) * 10; W[wakeI * 4 + 2] = 0; W[wakeI * 4 + 3] = b.k === 'si' ? 2 : 1; wakeI = (wakeI + 1) % WAKEN; }
    }
    const W = NY._wake;
    for (let i = 0; i < WAKEN; i++) {
      if (W[i * 4 + 3] <= 0) continue;
      W[i * 4 + 2] += dt;
      const age = W[i * 4 + 2];
      if (age > 14) { W[i * 4 + 3] = 0; place(wake, i, 0, 0, -50, 0, 0.001); continue; }
      place(wake, i, W[i * 4], W[i * 4 + 1], -2.7, 0, (4 + age * 2.5) * W[i * 4 + 3] * (1 - age / 14) ** 0.3);
    }
    wake.visible = vis; wake.instanceMatrix.needsUpdate = true;
  }

  // planes & helicopters
  let planes = [], helis = [];
  const AIR = ['Delta', 'American', 'United', 'JetBlue', 'Southwest', 'Spirit', 'Air Canada', 'Republic'];
  const CODE = { Delta: 'DAL', American: 'AAL', United: 'UAL', JetBlue: 'JBU', Southwest: 'SWA', Spirit: 'NKS', 'Air Canada': 'ACA', Republic: 'RPA' };
  const TAIL = { Delta: [0.75, 0.1, 0.15], American: [0.6, 0.65, 0.7], United: [0.1, 0.2, 0.5], JetBlue: [0.1, 0.25, 0.55], Southwest: [0.95, 0.65, 0.1], Spirit: [0.98, 0.9, 0.1], 'Air Canada': [0.85, 0.1, 0.1], Republic: [0.2, 0.3, 0.6] };
  const CITIES = ['Chicago O\'Hare', 'Atlanta', 'Boston', 'Miami', 'Charlotte', 'Washington DCA', 'Toronto', 'Detroit', 'Denver', 'Nashville', 'Orlando', 'Dallas'];
  const planeMeshes = {};
  function trueVec(bearing) { const b = bearing * D2R; return NY.enu(Math.sin(b), Math.cos(b)); }
  function spawnPlane(kind) {
    const D = NY.D.air; const al = pick(AIR);
    if (!planeMeshes[al]) { const m = new T.InstancedMesh(planeGeo(TAIL[al]), vmat(), 6); m.count = 6; m.castShadow = true; m.frustumCulled = false; for (let i = 0; i < 6; i++) place(m, i, 0, 0, -500, 0, 0.001); scene.add(m); planeMeshes[al] = m; m.used = []; }
    const m = planeMeshes[al]; let idx = -1; for (let i = 0; i < 6; i++) if (!m.used[i]) { idx = i; break; } if (idx < 0) return;
    m.used[idx] = true;
    let A, B, h0, h1, route;
    const city = pick(CITIES);
    if (kind === 'lgaArr') { const v = trueVec(44); const L = D.LGA; A = [L[0] - v[0] * 26000, L[1] - v[1] * 26000]; B = L; h0 = 1500; h1 = 0; route = `${city} → LaGuardia`; }
    else if (kind === 'lgaDep') { const v = trueVec(134 - 360 * 0 + 0); const L = D.LGA; const v2 = trueVec(290); A = L; B = [L[0] + v2[0] * 26000, L[1] + v2[1] * 26000]; h0 = 0; h1 = 2400; route = `LaGuardia → ${city}`; }
    else if (kind === 'ewrDep') { const v = trueVec(40); const L = D.EWR; A = L; B = [L[0] + v[0] * 30000, L[1] + v[1] * 30000]; h0 = 0; h1 = 3000; route = `Newark → ${city}`; }
    else { const h = D.hudson; const n = R() < 0.5; A = n ? h[0] : h[2]; B = n ? h[2] : h[0]; A = [A[0] - 6000 * (n ? 1 : -1) * 0, A[1] + (n ? -4000 : 4000)]; h0 = h1 = 330; route = 'Hudson River VFR corridor'; }
    const ac = kind === 'vfr' ? 'Cessna 172' : pick(['A320', 'A321', 'B737-800', 'E175', 'A220']);
    const p = { kind: 'plane', mesh: m, idx, A, B, h0, h1, t: 0, len: Math.hypot(B[0] - A[0], B[1] - A[1]), v: kind === 'vfr' ? 50 : 75, airline: kind === 'vfr' ? 'Private' : al, call: kind === 'vfr' ? 'N' + Math.floor(100 + R() * 899) + 'SP' : CODE[al] + Math.floor(100 + R() * 2800), route, ac, sc: kind === 'vfr' ? 0.35 : 1 };
    planes.push(p);
    p.pick = { kind: 'plane', o: p, pos: () => [p.x, p.y, p.h], info: () => ({ bullet: '✈', color: '#333', title: `${p.call} · ${p.ac}`, lines: [p.airline === 'Private' ? 'Sightseeing flight' : p.airline, p.route, `${Math.round(p.h * 3.281).toLocaleString()} ft · ${Math.round(p.v * 1.94)} knots`] }) };
    NY.pickables.push(p.pick);
  }
  let planeTimer = 0;
  function updatePlanes(dt) {
    planeTimer -= dt;
    if (planeTimer < 0) { planeTimer = 18 + R() * 22; spawnPlane(pick(['lgaArr', 'lgaArr', 'lgaDep', 'ewrDep', 'vfr'])); }
    for (const p of planes.slice()) {
      p.t += p.v * dt / p.len;
      if (p.t >= 1) { p.mesh.used[p.idx] = false; place(p.mesh, p.idx, 0, 0, -500, 0, 0.001); p.mesh.instanceMatrix.needsUpdate = true; planes.splice(planes.indexOf(p), 1); NY.pickables.splice(NY.pickables.indexOf(p.pick), 1); continue; }
      const x = p.A[0] + (p.B[0] - p.A[0]) * p.t, y = p.A[1] + (p.B[1] - p.A[1]) * p.t;
      const tt = p.h1 > p.h0 ? Math.min(1, p.t * 3) : p.t; const h = p.h0 + (p.h1 - p.h0) * (p.h1 > p.h0 ? Math.sqrt(tt) : tt);
      p.x = x; p.y = y; p.h = h;
      place(p.mesh, p.idx, x, y, h + 3, Math.atan2(p.B[1] - p.A[1], p.B[0] - p.A[0]), 2.2 * p.sc, p.h1 > p.h0 ? 0.12 : -0.05);
      p.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const m of Object.values(planeMeshes)) m.visible = NY.layers.air;
  }
  function initHelis(D) {
    const hm = new T.InstancedMesh(heliGeo(), vmat(), 3); hm.castShadow = true; hm.frustumCulled = false; scene.add(hm);
    const rot = new T.InstancedMesh(new T.BoxGeometry(16, 0.2, 0.8), lam('#333'), 3); rot.frustumCulled = false; scene.add(rot);
    const hp = D.heli[0], up = NY.ll(40.795, -73.995), mid = NY.ll(40.75, -74.016);
    const pts = [hp, NY.ll(40.705, -74.024), mid, up, NY.ll(40.80, -74.005), NY.ll(40.75, -74.024), NY.ll(40.70, -74.030), NY.ll(40.69, -74.044), hp];
    const P = mkPath(pts);
    for (let i = 0; i < 3; i++) { const h = { kind: 'heli', P, s: i * P.len / 3, v: 32, idx: i, mesh: hm, rot }; helis.push(h); NY.pickables.push({ kind: 'heli', o: h, pos: () => [h.x, h.y, h.h], info: () => ({ bullet: 'H', color: '#d63a2a', title: 'Tour helicopter', lines: ['Downtown Manhattan Heliport loop', 'Up the Hudson and around Lady Liberty', `${Math.round(h.h * 3.281)} ft`] }) }); }
  }
  function updateHelis(dt) {
    const t = performance.now() / 1000;
    for (const h of helis) {
      h.s = (h.s + h.v * dt) % h.P.len;
      const [x, y, a] = at(h.P, h.s); const climb = Math.min(1, Math.min(h.s, h.P.len - h.s) / 600);
      h.x = x; h.y = y; h.h = 6 + 300 * climb;
      place(h.mesh, h.idx, x, y, h.h, a, 2.2, -0.08);
      place(h.rot, h.idx, x, y, h.h + 6.5, t * 25 + h.idx, 2.2);
      h.mesh.visible = h.rot.visible = NY.layers.air;
    }
    if (helis.length) { helis[0].mesh.instanceMatrix.needsUpdate = true; helis[0].rot.instanceMatrix.needsUpdate = true; }
  }
  // tram
  let tram;
  function initTram(D) {
    const g = new T.BoxGeometry(9, 5, 5); g.translate(0, -3, 0);
    tram = new T.Mesh(g, lam('#d32f2f')); tram.castShadow = true; scene.add(tram);
    tram.u = 0; tram.dir = 1; tram.dw = 0;
    const [a, b] = D.tram; tram.a = a; tram.b = b;
    NY.pickables.push({ kind: 'tram', o: tram, pos: () => [tram.position.x, -tram.position.z, tram.position.y], info: () => ({ bullet: 'RI', color: '#d32f2f', title: 'Roosevelt Island Tramway', lines: ['Aerial tram over the East River since 1976', 'Same fare as the subway · about 3 minutes'] }) });
  }
  function updateTram(dt) {
    if (tram.dw > 0) tram.dw -= dt; else { tram.u += tram.dir * dt / 180; if (tram.u > 1) { tram.u = 1; tram.dir = -1; tram.dw = 40; } if (tram.u < 0) { tram.u = 0; tram.dir = 1; tram.dw = 40; } }
    const { a, b } = tram; const x = a[0] + (b[0] - a[0]) * tram.u, y = a[1] + (b[1] - a[1]) * tram.u;
    tram.position.set(x, 74 - Math.sin(tram.u * Math.PI) * 10, -y); tram.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
  }

  // ================= TAXI RIDE =================
  const rideCab = new T.Group();
  (function () {
    const m = new T.Mesh(taxiGeo(), vmat()); m.castShadow = true; rideCab.add(m);
    const ring = new T.Mesh(new T.RingGeometry(7, 10, 32).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.95, depthWrite: false, depthTest: false })); ring.renderOrder = 11; ring.position.y = 0.7; rideCab.add(ring); rideCab.ring = ring;
    rideCab.visible = false; scene.add(rideCab);
  })();
  const pinA = mkPin('#00933c'), pinB = mkPin('#ee352e');
  function mkPin(c) { const g = new T.Group(); const s = new T.Mesh(new T.CylinderGeometry(0.8, 0.8, 26, 6), lam('#333')); s.position.y = 13; const h = new T.Mesh(new T.SphereGeometry(6, 14, 10), new T.MeshBasicMaterial({ color: c, depthTest: false })); h.renderOrder = 12; h.position.y = 30; g.add(s, h); g.visible = false; scene.add(g); return g; }
  let routeLine = null;
  NY.ride = { state: 'idle' };
  NY.setPin = function (which, x, y) { const n = NY.nearestNode(x, y); if (n < 0) return -1; const p = which === 'A' ? pinA : pinB; p.position.set(G.nx[n], 0, -G.ny[n]); p.visible = true; return n; };
  NY.clearRide = function () { pinA.visible = pinB.visible = rideCab.visible = false; if (routeLine) { scene.remove(routeLine); routeLine = null; } NY.ride = { state: 'idle' }; };
  NY.startRide = function (a, b) {
    const path = NY.route(a, b);
    if (!path || !path.length) return false;
    const pts = [[G.nx[G.edges[path[0]].a], G.ny[G.edges[path[0]].a]]];
    const segNames = [];
    for (const e of path) { const E = G.edges[e]; pts.push([G.nx[E.b], G.ny[E.b]]); segNames.push(E.name || ''); }
    const P = mkPath(pts);
    if (routeLine) scene.remove(routeLine);
    const pos = [];
    for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; const l = Math.hypot(bx - ax, by - ay) || 1; const nx = -(by - ay) / l * 2.2, ny = (bx - ax) / l * 2.2; for (const q of [[ax + nx, ay + ny], [ax - nx, ay - ny], [bx - nx, by - ny], [ax + nx, ay + ny], [bx - nx, by - ny], [bx + nx, by + ny]]) pos.push(q[0], 1.0, -q[1]); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    routeLine = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#fccc0a', side: T.DoubleSide, depthTest: false, transparent: true, opacity: 0.85 })); routeLine.renderOrder = 10; scene.add(routeLine);
    const y96 = NY.ll(40.7856, -73.9572)[1], y60 = NY.ll(40.7644, -73.9734)[1];
    const ends = []; let acc = 0; for (const e of path) { acc += G.edges[e].len; ends.push(acc); }
    NY.ride = { state: 'riding', P, s: 0, names: segNames, path, ends, speed: 1, elapsed: 0, units: 0, slowSec: 0, fastDist: 0, cong: false, cbd: false, y96, y60, startMs: NY.sky.nowMs, v: 0 };
    const A0 = pts[0], B0 = pts[pts.length - 1];
    NY.ride.alt = NY.subwayAlt ? NY.subwayAlt(A0[0], A0[1], B0[0], B0[1]) : null;
    rideCab.visible = true;
    return true;
  };
  // NYC TLC standard metered fare (rate code 1), as published by the TLC / NYC 311
  NY.isHoliday = function (ms) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' });
    const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
    const m = +p.month, d = +p.day, wd = p.weekday, nth = Math.ceil(d / 7);
    return (m === 1 && d === 1) || (m === 7 && d === 4) || (m === 12 && d === 25) || (m === 11 && wd === 'Thu' && nth === 4) || (m === 9 && wd === 'Mon' && nth === 1) || (m === 5 && wd === 'Mon' && d > 24) || (m === 1 && wd === 'Mon' && nth === 3);
  };
  NY.rideFare = function (r) {
    const miles = r.s / 1609.34;
    const meter = 3 + 0.7 * (Math.floor(r.fastDist / 321.87) + Math.floor(r.slowSec / 60));
    const p = NY.nycParts(r.startMs);
    const wkday = !/Sat|Sun/.test(new Date(r.startMs).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }));
    const night = (p.h >= 20 || p.h < 6) ? 1 : 0;
    const rush = (wkday && p.h >= 16 && p.h < 20 && !NY.isHoliday(r.startMs)) ? 2.5 : 0;
    const items = [['Improvement surcharge', 1], ['MTA State surcharge', 0.5]];
    if (r.cong) items.push(['NYS congestion surcharge', 2.5]);
    if (r.cbd) items.push(['Congestion pricing toll', 0.75]);
    if (night) items.push(['Overnight surcharge', 1]);
    if (rush) items.push(['Rush hour surcharge', 2.5]);
    const sur = items.reduce((a, b) => a + b[1], 0);
    return { miles, meter, sur, items, total: meter + sur };
  };
  function updateRide(dt) {
    const r = NY.ride; if (r.state !== 'riding') { rideCab.visible = r.state === 'done'; return; }
    const sdt = dt * r.speed; // simulated seconds this frame
    let idx = 0; while (idx < r.ends.length - 1 && r.ends[idx] < r.s) idx++;
    const E = G.edges[r.path[idx]];
    // 25 mph limit, slower on side streets, and slower again in busy hours (Manhattan cabs average roughly 8 to 12 mph by day)
    const hr = NY.nycParts(NY.sky.nowMs).h, busy = (hr >= 7 && hr < 20) ? 0.55 : (hr >= 20 && hr < 23) ? 0.75 : 1;
    const vmax = (E.c <= 1 ? 11.2 : E.c === 2 ? 10 : 8) * busy;
    let stopAt = Infinity;
    if (idx < r.path.length - 1 && G.sig[E.b]) { const st = NY.sigState(E.b, E.axis); if (st === 2 || (st === 1 && r.ends[idx] - r.s > 9)) stopAt = r.ends[idx] - 6; }
    const target = Math.min(vmax, Math.max(0, (stopAt - r.s) * 0.9));
    r.v += Math.max(-6 * sdt, Math.min(2.5 * sdt, target - r.v));
    r.s = Math.min(r.s + r.v * sdt, stopAt === Infinity ? Infinity : Math.max(r.s, stopAt));
    r.elapsed += sdt;
    if (r.v > 5.36) r.fastDist += r.v * sdt; else r.slowSec += sdt;  // 12 mph threshold
    const [x, y, a] = at(r.P, r.s);
    // right-lane offset
    rideCab.position.set(x + Math.sin(a) * 3, 0.4, -(y - Math.cos(a) * 3)); rideCab.rotation.y = a;
    rideCab.ring.scale.setScalar(1 + 0.15 * Math.sin(performance.now() / 200));
    if (y < r.y96) r.cong = true; if (y < r.y60) r.cbd = true;
    // current street
    r.street = r.names[Math.min(idx, r.names.length - 1)] || r.street || 'a side street';
    let nxt = ''; for (let k = idx + 1; k < r.names.length; k++) if (r.names[k] && r.names[k] !== r.street) { nxt = r.names[k]; break; }
    r.next = nxt; r.x = x; r.y = y;
    if (r.s >= r.P.len) { r.state = 'done'; r.s = r.P.len; }
  }

  // ================= INIT / UPDATE =================
  NY.initLife = function (D) {
    buildGraph(D); initCars(); initBuses(D); initBoats(D); initHelis(D); initTram(D);
    for (let i = 0; i < 4; i++) { spawnPlane(pick(['lgaArr', 'lgaDep', 'vfr', 'ewrDep'])); planes[planes.length - 1] && (planes[planes.length - 1].t = R() * 0.8); }
    // pickable cars (a sample)
    NY.initExtras(D);
    for (const c of cars) NY.pickables.push({ kind: 'car', o: c, pos: () => [c.x, c.y, 1.5], info: () => c.taxi ? { bullet: 'T', color: '#fccc0a', title: `Yellow cab ${c.id}`, lines: [`Cruising on ${G.edges[c.e].name || 'a side street'}`, 'Want your own ride? Hit "Ride a cab".'] } : { bullet: '🚗', color: '#555', title: 'Car', lines: [`On ${G.edges[c.e].name || 'a side street'}`, `${Math.round(c.v * 2.237)} mph`] } });
  };
  NY.updateLife = function (dt) {
    NY.simT += dt * (NY.ride && NY.ride.state === 'riding' ? NY.ride.speed : 1);
    NY.updateExtras(dt);
    const sc = NY.chase ? 1 : Math.max(1.3, Math.min(3, NY.view.zoom / 500));
    updateCars(dt, sc); updateBuses(dt, Math.min(sc, 2.2)); updateBoats(dt, Math.min(2.6, sc)); updatePlanes(dt); updateHelis(dt); updateTram(dt); updateRide(dt);
  };
})(window.NY);
