// Pocket NYC: subway (MTA GTFS), signals, pedestrians, Citi Bike, Times Square screens,
// events (parade, ball drop, fireworks), chase camera, x-ray and real weather
(function (NY) {
  const T = THREE, scene = NY.scene, lam = NY.lam;
  let rnd = 2027; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(R() * a.length)];
  const place = (...a) => NY.place(...a);
  const vmat = (o = {}) => new T.MeshLambertMaterial(Object.assign({ vertexColors: true }, o));

  // ======================= SUBWAY =======================
  const SUB = { routes: [], stations: [], byCx: new Map() };
  NY.SUB = SUB;
  function trainGeo() {
    const b = new T.BoxGeometry(17.5, 3.3, 3); b.translate(0, 1.9, 0);
    const w = new T.BoxGeometry(15, 0.8, 3.05); w.translate(0, 2.4, 0);
    const s = new T.BoxGeometry(17.6, 0.45, 3.06); s.translate(0, 1.1, 0);
    return NY.merge([NY.part(b, [0.8, 0.82, 0.86]), NY.part(w, [0.2, 0.22, 0.28]), NY.part(s, [1, 1, 1])]);
  }
  function hAt(rt, s) {
    const P = rt.P; s = Math.max(0, Math.min(P.len, s));
    let lo = 0, hi = P.cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.cum[m] <= s) lo = m; else hi = m; }
    const t = (s - P.cum[lo]) / ((P.cum[hi] - P.cum[lo]) || 1); return rt.H[lo] + (rt.H[hi] - rt.H[lo]) * t;
  }
  let xrayMesh, solidMesh, xrayGroup, stationMesh;
  function initSubway(D) {
    SUB.stations = D.stations.map((s, i) => Object.assign({ i, routes: [] }, s));
    for (const s of SUB.stations) { if (!SUB.byCx.has(s.cx)) SUB.byCx.set(s.cx, []); SUB.byCx.get(s.cx).push(s.i); }
    xrayGroup = new T.Group(); scene.add(xrayGroup);
    const viaduct = [];
    for (const r of D.subway) {
      const pts = NY.dec(r.p); const P = NY.mkPath(pts);
      const rt = { r: r.r, c: r.c, n: r.n, P, H: r.h, st: r.s, sd: r.sd.map(i => P.cum[i]), tt: r.tt, i: SUB.routes.length };
      SUB.routes.push(rt);
      r.s.forEach((si, k) => SUB.stations[si].routes.push([rt.i, k]));
      // x-ray ribbon (underground) and viaduct (elevated, on land)
      const pos = [];
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; const l = Math.hypot(bx - ax, by - ay) || 1; const nx = -(by - ay) / l * 2.4, ny = (bx - ax) / l * 2.4;
        const ha = r.h[i - 1], hb = r.h[i];
        if (ha < 1 || hb < 1) { for (const q of [[ax + nx, ay + ny], [ax - nx, ay - ny], [bx - nx, by - ny], [ax + nx, ay + ny], [bx - nx, by - ny], [bx + nx, by + ny]]) pos.push(q[0], 0.75, -q[1]); }
        else if (ha > 2 && hb > 2 && ha < 20 && hb < 20) viaduct.push([ax, ay, ha, bx, by, hb]);
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      xrayGroup.add(new T.Mesh(g, new T.MeshBasicMaterial({ color: r.c, transparent: true, opacity: 0.5, side: T.DoubleSide, depthWrite: false })));
    }
    // elevated structure
    const vg = []; const vm = lam('#6d5a4c');
    for (const [ax, ay, ha, bx, by, hb] of viaduct) {
      const L = Math.hypot(bx - ax, by - ay); if (L < 1) continue;
      const g = new T.BoxGeometry(L, 1.6, 9); g.rotateY(-Math.atan2(by - ay, bx - ax)); g.translate((ax + bx) / 2, (ha + hb) / 2 - 1, -(ay + by) / 2); vg.push(NY.part(g, [1, 1, 1]));
      for (let s = 0; s < L; s += 25) { const t = s / L; const c = new T.BoxGeometry(1.2, (ha + (hb - ha) * t) - 1.5, 1.2); c.translate(ax + (bx - ax) * t, ((ha + (hb - ha) * t) - 1.5) / 2, -(ay + (by - ay) * t)); vg.push(NY.part(c, [1, 1, 1])); }
    }
    if (vg.length) { const m = new T.Mesh(NY.merge(vg), lam('#6d5a4c', { vertexColors: true })); m.castShadow = m.receiveShadow = true; scene.add(m); }
    // trains: realistic headways from the schedule (about every 6 minutes each way)
    SUB.trains = [];
    for (const rt of SUB.routes) {
      const total = rt.tt[rt.tt.length - 1] || 600;
      const n = Math.max(2, Math.min(14, Math.round(total * 2 / 360)));
      for (let k = 0; k < n; k++) {
        const tr = { rt, dir: k % 2 ? -1 : 1, seg: 0, t: 0, dwell: 0, cars: rt.r === 'S' ? 4 : 6 };
        const kk = Math.floor(R() * (rt.st.length - 1)); tr.seg = kk; tr.t = R() * segDur(rt, kk);
        SUB.trains.push(tr);
        NY.pickables.push({ kind: 'subway', o: tr, pos: () => [tr.x, tr.y, tr.h || 1], info: () => trainInfo(tr) });
      }
    }
    const NC = SUB.trains.reduce((a, t) => a + t.cars, 0);
    xrayMesh = new T.InstancedMesh(trainGeo(), new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthTest: false }), NC);
    xrayMesh.renderOrder = 5; xrayMesh.frustumCulled = false; scene.add(xrayMesh);
    solidMesh = new T.InstancedMesh(trainGeo(), vmat(), NC); solidMesh.castShadow = true; solidMesh.frustumCulled = false; scene.add(solidMesh);
    let ci = 0; const c = new T.Color();
    for (const tr of SUB.trains) { tr.ci = ci; for (let k = 0; k < tr.cars; k++) { c.set('#ffffff').lerp(new T.Color(tr.rt.c), 0.45); xrayMesh.setColorAt(ci + k, c); solidMesh.setColorAt(ci + k, new T.Color('#ffffff').lerp(new T.Color(tr.rt.c), 0.25)); } ci += tr.cars; }
    // stations: discs on the x-ray layer
    const sg = new T.CylinderGeometry(5, 5, 0.6, 18); sg.translate(0, 1.1, 0);
    stationMesh = new T.InstancedMesh(sg, new T.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }), SUB.stations.length);
    stationMesh.renderOrder = 6; stationMesh.frustumCulled = false;
    SUB.stations.forEach((s, i) => { place(stationMesh, i, s.x, s.y, 0, 0, 1); NY.pickables.push({ kind: 'station', o: s, pos: () => [s.x, s.y, 2], info: () => stationInfo(s) }); });
    scene.add(stationMesh);
    // street entrances with the classic green globes (OSM)
    const E = D.ent, ne = E.length / 2;
    const pole = new T.CylinderGeometry(0.18, 0.22, 3.4, 6); pole.translate(0, 1.7, 0);
    const globe = new T.SphereGeometry(0.55, 10, 8); globe.translate(0, 3.6, 0);
    const em = new T.InstancedMesh(NY.merge([NY.part(pole, [0.15, 0.2, 0.17]), NY.part(globe, [0.25, 0.85, 0.4])]), vmat(), ne);
    for (let i = 0; i < ne; i++) place(em, i, E[i * 2], E[i * 2 + 1], 0, 0, 1.6);
    scene.add(em); SUB.entMesh = em;
    buildPlanner();
  }
  function segDur(rt, k) { return Math.max(45, Math.abs(rt.tt[k + 1] - rt.tt[k]) - 20); }
  const ROUTE_TXT = c => (['N', 'Q', 'R', 'W'].includes(c) ? '#111' : '#fff');
  NY.bullet = (r, col, big) => `<span class="bul${big ? ' big' : ''}" style="background:${col};color:${ROUTE_TXT(r)}">${r}</span>`;
  function routeColor(r) { const rt = SUB.routes.find(x => x.r === r); return rt ? rt.c : '#808183'; }
  NY.routeColor = routeColor;
  function trainInfo(tr) {
    const rt = tr.rt, k = tr.dir > 0 ? Math.min(rt.st.length - 1, tr.seg + 1) : tr.seg;
    const nxt = SUB.stations[rt.st[tr.dwell > 0 ? tr.at : k]];
    return { bullet: rt.r, color: rt.c, title: `${rt.r} train`, lines: [rt.n, `${tr.dwell > 0 ? 'Doors open at' : 'Next stop:'} ${nxt ? nxt.n : ''}`, tr.h > 1 ? 'Running on the elevated line' : 'Underground (shown in x-ray)'] };
  }
  function stationInfo(s) {
    const routes = [...new Set(s.r)].join(' ');
    return { bullet: 'M', color: '#0b6e3b', title: s.n, lines: [routes ? 'Trains: ' + routes : '', `${s.st} station`, 'Fare $3.00 with OMNY'], station: s };
  }
  function updateTrains(dt) {
    const vis = NY.layers.subway;
    xrayGroup.visible = vis; stationMesh.visible = vis && NY.view.zoom < 3500;
    const close = NY.xrayOn ? 1 : Math.max(0.15, Math.min(1, (NY.view.zoom - 150) / 400));
    xrayGroup.children.forEach(m => m.material.opacity = 0.5 * close); xrayMesh.material.opacity = 0.85 * close;
    let ci = 0;
    for (const tr of SUB.trains) {
      const rt = tr.rt, last = rt.st.length - 1;
      if (tr.dwell > 0) { tr.dwell -= dt; if (tr.dwell <= 0) { tr.t = 0; if (tr.dir > 0 && tr.seg >= last) { tr.dir = -1; tr.seg = last - 1; } else if (tr.dir < 0 && tr.seg < 0) { tr.dir = 1; tr.seg = 0; } } }
      else {
        tr.t += dt; const dur = segDur(rt, Math.max(0, Math.min(last - 1, tr.seg)));
        if (tr.t >= dur) { tr.at = tr.dir > 0 ? tr.seg + 1 : tr.seg; tr.dwell = 22; tr.seg += tr.dir > 0 ? 1 : -1; }
      }
      const seg = Math.max(0, Math.min(last - 1, tr.seg));
      let s;
      if (tr.dwell > 0) s = rt.sd[tr.at];
      else { const dur = segDur(rt, seg); const f = Math.min(1, tr.t / dur); const e = f * f * (3 - 2 * f) * 0.5 + f * 0.5; s = tr.dir > 0 ? rt.sd[seg] + (rt.sd[seg + 1] - rt.sd[seg]) * e : rt.sd[seg + 1] - (rt.sd[seg + 1] - rt.sd[seg]) * e; }
      for (let k = 0; k < tr.cars; k++) {
        const sk = s - tr.dir * k * 18.6;
        const [x, y, a] = NY.at(rt.P, sk); const h = hAt(rt, sk);
        if (k === 0) { tr.x = x; tr.y = y; tr.h = h; }
        if (h > 1.5) { place(solidMesh, ci + k, x, y, h + 0.3, a, 1); place(xrayMesh, ci + k, 0, 0, -999, 0, 0.001); }
        else { place(xrayMesh, ci + k, x, y, 0.9, a, vis ? 1 : 0.001); place(solidMesh, ci + k, 0, 0, -999, 0, 0.001); }
      }
      ci += tr.cars;
    }
    xrayMesh.instanceMatrix.needsUpdate = solidMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- trip planner (Dijkstra over route stops, schedule times from MTA GTFS) ----------
  let PN = [], PADJ = [];
  function buildPlanner() {
    PN = []; const idx = new Map();
    SUB.routes.forEach((rt, ri) => rt.st.forEach((si, k) => { idx.set(ri + ':' + k, PN.length); PN.push({ ri, k, si }); }));
    PADJ = PN.map(() => []);
    SUB.routes.forEach((rt, ri) => { for (let k = 0; k + 1 < rt.st.length; k++) { const a = idx.get(ri + ':' + k), b = idx.get(ri + ':' + (k + 1)); const w = Math.abs(rt.tt[k + 1] - rt.tt[k]) || 90; PADJ[a].push([b, w, 'ride']); PADJ[b].push([a, w, 'ride']); } });
    // transfers inside a station complex: ~4 min average wait, +1 min to walk between platforms
    const byCx = new Map(); PN.forEach((n, i) => { const cx = SUB.stations[n.si].cx; if (!byCx.has(cx)) byCx.set(cx, []); byCx.get(cx).push(i); });
    for (const L of byCx.values()) for (const a of L) for (const b of L) if (a !== b && PN[a].ri !== PN[b].ri) PADJ[a].push([b, PN[a].si === PN[b].si ? 240 : 300, 'xfer']);
    SUB.PN = PN;
  }
  NY.subwayPlan = function (fromSi, toSi) {
    const fromCx = SUB.stations[fromSi].cx, toCx = SUB.stations[toSi].cx;
    const dist = new Float64Array(PN.length).fill(Infinity), prev = new Int32Array(PN.length).fill(-1), done = new Uint8Array(PN.length);
    PN.forEach((n, i) => { if (SUB.stations[n.si].cx === fromCx) dist[i] = 240; });
    for (; ;) {
      let u = -1, bd = Infinity; for (let i = 0; i < PN.length; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
      if (u < 0 || SUB.stations[PN[u].si].cx === toCx) { if (u < 0) return null; break; }
      done[u] = 1;
      for (const [v, w] of PADJ[u]) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
    }
    let end = -1, be = Infinity; PN.forEach((n, i) => { if (SUB.stations[n.si].cx === toCx && dist[i] < be) { be = dist[i]; end = i; } });
    const chain = []; for (let u = end; u >= 0; u = prev[u]) chain.push(u); chain.reverse();
    const legs = [];
    for (const u of chain) { const n = PN[u]; const L = legs[legs.length - 1]; if (L && L.ri === n.ri) L.k1 = n.k; else legs.push({ ri: n.ri, k0: n.k, k1: n.k }); }
    const out = legs.filter(l => l.k0 !== l.k1).map(l => { const rt = SUB.routes[l.ri]; return { ri: l.ri, r: rt.r, c: rt.c, k0: l.k0, k1: l.k1, from: SUB.stations[rt.st[l.k0]].n, to: SUB.stations[rt.st[l.k1]].n, stops: Math.abs(l.k1 - l.k0), sec: Math.abs(rt.tt[l.k1] - rt.tt[l.k0]) }; });
    if (!out.length) return null;
    return { legs: out, sec: be, fare: 3.0 };
  };
  NY.nearestStations = function (x, y, n = 4, maxD = 1400) {
    return SUB.stations.map(s => [Math.hypot(s.x - x, s.y - y), s]).filter(a => a[0] < maxD).sort((a, b) => a[0] - b[0]).filter((a, i, arr) => arr.findIndex(b => b[1].cx === a[1].cx) === i).slice(0, n);
  };
  // best subway alternative door to door (walk at 1.3 m/s with a 1.3x street-grid detour factor)
  NY.subwayAlt = function (x1, y1, x2, y2) {
    let best = null;
    for (const [d1, s1] of NY.nearestStations(x1, y1)) for (const [d2, s2] of NY.nearestStations(x2, y2)) {
      if (s1.cx === s2.cx) continue;
      const p = NY.subwayPlan(s1.i, s2.i); if (!p) continue;
      const w1 = d1 * 1.3 / 1.3, w2 = d2 * 1.3 / 1.3;
      const tot = w1 + p.sec + w2;
      if (!best || tot < best.sec) best = { plan: p, s1, s2, w1, w2, sec: tot, a: [x1, y1], b: [x2, y2] };
    }
    const walk = Math.hypot(x2 - x1, y2 - y1) * 1.3 / 1.3;
    if (!best || walk < best.sec) return { walkOnly: true, sec: walk, a: [x1, y1], b: [x2, y2] };
    return best;
  };
  // where is the subway rider at time t (seconds) on an itinerary?
  NY.altPos = function (alt, t) {
    const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    if (alt.walkOnly) { const f = Math.min(1, t / alt.sec); return { p: lerp(alt.a, alt.b, f), what: 'Walking', done: f >= 1 }; }
    if (t < alt.w1) return { p: lerp(alt.a, [alt.s1.x, alt.s1.y], t / alt.w1), what: 'Walking to ' + alt.s1.n };
    t -= alt.w1;
    if (t < 240) return { p: [alt.s1.x, alt.s1.y], what: 'Waiting on the platform' };
    t -= 240;
    for (let i = 0; i < alt.plan.legs.length; i++) {
      const L = alt.plan.legs[i], rt = SUB.routes[L.ri];
      if (t < L.sec) {
        const dir = L.k1 > L.k0 ? 1 : -1; let k = L.k0; const t0 = rt.tt[L.k0];
        while (k !== L.k1 && Math.abs(rt.tt[k + dir] - t0) < t) k += dir;
        const ka = k, kb = k === L.k1 ? k : k + dir; const ta = Math.abs(rt.tt[ka] - t0), tb = Math.abs(rt.tt[kb] - t0);
        const f = tb > ta ? (t - ta) / (tb - ta) : 1; const s = rt.sd[ka] + (rt.sd[kb] - rt.sd[ka]) * Math.min(1, f);
        const [x, y] = NY.at(rt.P, s); return { p: [x, y], what: `On the ${L.r} train`, leg: L };
      }
      t -= L.sec;
      if (i < alt.plan.legs.length - 1) { if (t < 240) { const st = SUB.stations[SUB.routes[L.ri].st[L.k1]]; return { p: [st.x, st.y], what: 'Transferring at ' + st.n }; } t -= 240; }
    }
    if (t < alt.w2) return { p: lerp([alt.s2.x, alt.s2.y], alt.b, t / alt.w2), what: 'Walking from ' + alt.s2.n };
    return { p: alt.b, what: 'Arrived', done: true };
  };
  // ghost marker for the subway rider in a cab-vs-subway race
  const ghost = new T.Group();
  (function () { const s = new T.Mesh(new T.SphereGeometry(7, 16, 12), new T.MeshBasicMaterial({ color: '#00933c', depthTest: false })); s.renderOrder = 13; s.position.y = 6; const r = new T.Mesh(new T.RingGeometry(9, 12, 28).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#00933c', depthTest: false, transparent: true, opacity: 0.8 })); r.renderOrder = 13; r.position.y = 1; ghost.add(s, r); ghost.visible = false; scene.add(ghost); })();
  NY.ghost = ghost;

  // ---------- x-ray: fade buildings while riding underground ----------
  NY.setXray = function (on) {
    for (const mt of [NY.bmat, NY.ovMesh && NY.ovMesh.material, NY.fillMesh && NY.fillMesh.material]) { if (!mt) continue; mt.transparent = on; mt.opacity = on ? 0.22 : 1; mt.depthWrite = !on; mt.needsUpdate = true; }
    for (const m of [...(NY.bmeshes || []), NY.ovMesh]) if (m) m.castShadow = !on;
    NY.xrayOn = on;
  };

  // ---------- your own subway ride ----------
  const myTrain = new T.Group();
  (function () { for (let k = 0; k < 6; k++) { const m = new T.Mesh(trainGeo(), new T.MeshBasicMaterial({ vertexColors: true, depthTest: false })); m.renderOrder = 14; myTrain.add(m); } const ring = new T.Mesh(new T.RingGeometry(14, 18, 32).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#fccc0a', depthTest: false, transparent: true })); ring.renderOrder = 14; ring.position.y = 1.2; myTrain.ring = ring; scene.add(ring); myTrain.visible = false; ring.visible = false; scene.add(myTrain); })();
  NY.subRide = { state: 'idle' };
  NY.startSubRide = function (s1, s2) {
    const plan = NY.subwayPlan(s1.i, s2.i); if (!plan) return false;
    NY.subRide = { state: 'riding', plan, alt: { plan, s1, s2, w1: 0, w2: 0, sec: plan.sec, a: [s1.x, s1.y], b: [s2.x, s2.y] }, t: 0, speed: 8 };
    NY.setXray(true); myTrain.visible = true; myTrain.ring.visible = true; return true;
  };
  NY.endSubRide = function () { NY.subRide = { state: 'idle' }; NY.setXray(false); myTrain.visible = false; myTrain.ring.visible = false; };
  function updateSubRide(dt) {
    const r = NY.subRide; if (r.state !== 'riding') return;
    r.t += dt * r.speed;
    const q = NY.altPos(r.alt, r.t); r.q = q; r.x = q.p[0]; r.y = q.p[1];
    if (q.leg) {
      const rt = SUB.routes[q.leg.ri]; const dir = q.leg.k1 > q.leg.k0 ? 1 : -1;
      // find s near point
      let best = 0, bd = 1e9; for (let i = 0; i < rt.P.pts.length; i++) { const d = (rt.P.pts[i][0] - r.x) ** 2 + (rt.P.pts[i][1] - r.y) ** 2; if (d < bd) { bd = d; best = rt.P.cum[i]; } }
      myTrain.children.forEach((m, k) => { const [x, y, a] = NY.at(rt.P, best - dir * k * 18.6); const h = Math.max(0.9, hAt(rt, best) + 0.3); m.position.set(x, h, -y); m.rotation.y = a; m.material.color.set('#ffffff'); });
      myTrain.children.forEach(m => m.visible = true);
    } else myTrain.children.forEach(m => m.visible = false);
    myTrain.ring.position.set(r.x, 1.2, -r.y); myTrain.ring.scale.setScalar(1 + 0.12 * Math.sin(performance.now() / 180));
    if (q.done || r.t >= r.alt.sec) r.state = 'done';
  }

  // ======================= TRAFFIC SIGNALS (real OSM signal locations) =======================
  let sigNodes = [], bulbs, sigT = 0;
  function initSignals(D) {
    const G = NY.G; sigNodes = (D.sig || []).filter(n => G.out[n] && G.out[n].length);
    const n = sigNodes.length;
    const pole = new T.CylinderGeometry(0.16, 0.2, 5.2, 5); pole.translate(0, 2.6, 0);
    const head = new T.BoxGeometry(0.7, 2.1, 0.7); head.translate(0, 5.6, 0);
    const pm = new T.InstancedMesh(NY.merge([NY.part(pole, [0.25, 0.27, 0.25]), NY.part(head, [0.12, 0.13, 0.12])]), vmat(), n * 2);
    bulbs = new T.InstancedMesh(new T.SphereGeometry(0.33, 8, 6), new T.MeshBasicMaterial({ color: '#fff' }), n * 2);
    sigNodes.forEach((nd, i) => {
      const x = G.nx[nd], y = G.ny[nd];
      place(pm, i * 2, x + 9, y + 9, 0, 0, 1.4); place(pm, i * 2 + 1, x - 9, y - 9, 0, 0, 1.4);
      bulbs.setColorAt(i * 2, new T.Color('#3f3')); bulbs.setColorAt(i * 2 + 1, new T.Color('#f33'));
    });
    pm.frustumCulled = bulbs.frustumCulled = false;
    scene.add(pm, bulbs); NY.sigPoles = pm;
  }
  const CG = new T.Color('#2bff6a'), CY = new T.Color('#ffc400'), CR = new T.Color('#ff2a2a');
  function updateSignals(dt) {
    const vis = NY.view.zoom < 1100; NY.sigPoles.visible = bulbs.visible = vis;
    if (!vis) return; sigT -= dt; if (sigT > 0) return; sigT = 0.25;
    const G = NY.G, vx = NY.view.x, vy = NY.view.y, rad = NY.view.zoom * 2.6 + 200;
    sigNodes.forEach((nd, i) => {
      const x = G.nx[nd], y = G.ny[nd]; if (Math.abs(x - vx) > rad || Math.abs(y - vy) > rad) return;
      for (const ax of [0, 1]) {
        const st = NY.sigState(nd, ax); const hy = st === 2 ? 1.0 : st === 1 ? 0.6 : 0.2; // red top, yellow middle, green bottom
        const ox = ax === 0 ? 9 : -9;
        place(bulbs, i * 2 + ax, x + ox + (ax === 0 ? 0.55 : -0.55), y + ox, (4.9 + hy * 1.4) * 1.4, 0, 1.4);
        bulbs.setColorAt(i * 2 + ax, st === 0 ? CG : st === 1 ? CY : CR);
      }
    });
    bulbs.instanceMatrix.needsUpdate = true; bulbs.instanceColor.needsUpdate = true;
  }

  // ======================= PEDESTRIANS =======================
  const NP = 2600; let peds = [], pedBody, pedHead, padj;
  function initPeds() {
    const G = NY.G; padj = G.nx.map(() => []);
    G.edges.forEach((E, i) => { padj[E.a].push(i); });
    const legs = new T.BoxGeometry(0.42, 0.85, 0.3); legs.translate(0, 0.43, 0);
    const torso = new T.BoxGeometry(0.55, 0.75, 0.34); torso.translate(0, 1.22, 0);
    pedBody = new T.InstancedMesh(NY.merge([NY.part(legs, [0.35, 0.35, 0.4]), NY.part(torso, [1, 1, 1])]), vmat(), NP);
    const head = new T.SphereGeometry(0.24, 8, 6); head.translate(0, 1.8, 0);
    pedHead = new T.InstancedMesh(head, lam('#fff'), NP);
    const shirts = ['#d64933', '#3b82c4', '#f4c430', '#2b2b2b', '#efefef', '#5bb974', '#8e6cc0', '#f08a5d', '#1f3f7a', '#c25a12'].map(c => new T.Color(c));
    const skins = ['#f1c9a5', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'].map(c => new T.Color(c));
    for (let i = 0; i < NP; i++) { pedBody.setColorAt(i, pick(shirts)); pedHead.setColorAt(i, pick(skins)); peds.push({ e: -1 }); }
    pedBody.frustumCulled = pedHead.frustumCulled = false; pedBody.castShadow = true;
    scene.add(pedBody, pedHead);
  }
  function spawnPed(p) {
    const G = NY.G, V = NY.view, sp = V.zoom * 2;
    const n = NY.nearestNode(V.x + (R() - 0.5) * sp * 2, V.y + (R() - 0.5) * sp * 2); if (n < 0) return;
    const L = padj[n]; if (!L.length) return;
    p.e = pick(L); p.s = R() * G.edges[p.e].len; p.side = R() < 0.5 ? 1 : -1; p.v = 1.1 + R() * 0.6; p.fw = R() < 0.5;
  }
  function updatePeds(dt) {
    const vis = NY.layers.people !== false && NY.view.zoom < 700 && !NY.EV.hidePeds; pedBody.visible = pedHead.visible = vis; if (!vis) return;
    const G = NY.G, V = NY.view, rad = V.zoom * 2.4 + 100, sc = Math.max(1.4, Math.min(2.6, V.zoom / 230));
    for (let i = 0; i < NP; i++) {
      const p = peds[i];
      if (p.e < 0) { spawnPed(p); if (p.e < 0) continue; }
      const E = G.edges[p.e];
      p.s += (p.fw ? 1 : -1) * p.v * dt;
      if (p.s > E.len || p.s < 0) {
        const nd = p.s > E.len ? E.b : E.a; const L = padj[nd];
        if (!L || !L.length) { p.e = -1; continue; }
        p.e = pick(L); p.fw = true; p.s = 0;
      }
      const E2 = G.edges[p.e]; const off = (E2.w / 2 + 2.6) * p.side;
      const [x, y, a] = NY.edgePos(p.e, Math.max(0, Math.min(E2.len, p.s)), off);
      if (Math.abs(x - V.x) > rad || Math.abs(y - V.y) > rad) { p.e = -1; continue; }
      const bob = Math.abs(Math.sin(performance.now() / 160 + i)) * 0.08;
      place(pedBody, i, x, y, 0.3 + bob, a + (p.fw ? 0 : Math.PI), sc); place(pedHead, i, x, y, 0.3 + bob, a, sc);
    }
    pedBody.instanceMatrix.needsUpdate = pedHead.instanceMatrix.needsUpdate = true;
  }

  // ======================= CITI BIKE =======================
  let riders = [], riderMesh, lanes = [];
  function bikeGeo() {
    const f = new T.BoxGeometry(1.5, 0.12, 0.1); f.translate(0, 0.75, 0);
    const w1 = new T.CylinderGeometry(0.36, 0.36, 0.08, 10); w1.rotateX(Math.PI / 2); w1.translate(0.62, 0.36, 0);
    const w2 = w1.clone(); w2.translate(-1.24, 0, 0);
    const fork = new T.BoxGeometry(0.08, 0.8, 0.08); fork.translate(0.62, 0.7, 0);
    const bask = new T.BoxGeometry(0.35, 0.25, 0.4); bask.translate(0.85, 1.05, 0);
    return [NY.part(f, [0.05, 0.45, 0.78]), NY.part(w1, [0.12, 0.12, 0.12]), NY.part(w2, [0.12, 0.12, 0.12]), NY.part(fork, [0.05, 0.45, 0.78]), NY.part(bask, [0.05, 0.45, 0.78])];
  }
  function initBikes(D) {
    lanes = D.bk.map(([n, cw, e]) => ({ n, cw, P: NY.mkPath(NY.dec(e)) })).filter(l => l.P.len > 120);
    const tot = lanes.reduce((a, l) => a + l.P.len, 0);
    const parts = bikeGeo(); const body = new T.BoxGeometry(0.4, 0.75, 0.38); body.translate(-0.15, 1.45, 0); const head = new T.SphereGeometry(0.22, 8, 6); head.translate(-0.05, 2.0, 0);
    riderMesh = new T.InstancedMesh(NY.merge([...parts, NY.part(body, [0.9, 0.9, 0.9]), NY.part(head, [0.85, 0.7, 0.55])]), vmat(), 420);
    riderMesh.frustumCulled = false; riderMesh.castShadow = true; scene.add(riderMesh);
    for (let i = 0; i < 420; i++) {
      let r = R() * tot, L = lanes[0]; for (const l of lanes) { r -= l.P.len; if (r <= 0) { L = l; break; } }
      riders.push({ L, s: R() * L.P.len, dir: R() < 0.5 ? 1 : -1, v: 3.5 + R() * 2.5, i });
    }
    // docks: racks of blue bikes (OSM, 2015 mapping)
    const rack = []; for (let k = 0; k < 6; k++) for (const p of bikeGeo()) { const g = p.clone(); g.userData = p.userData; g.rotateY(Math.PI / 2); g.translate(0, 0, (k - 2.5) * 0.9); rack.push(g); }
    const base = new T.BoxGeometry(1.2, 0.15, 6.2); base.translate(0, 0.08, 0); rack.push(NY.part(base, [0.55, 0.57, 0.6]));
    const dm = new T.InstancedMesh(NY.merge(rack), vmat(), D.dock.length);
    D.dock.forEach(([x, y, n, cap], i) => {
      const nd = NY.nearestNode(x, y); let a = 0; if (nd >= 0 && NY.G.out[nd][0] !== undefined) { const E = NY.G.edges[NY.G.out[nd][0]]; a = Math.atan2(NY.G.ny[E.b] - NY.G.ny[E.a], NY.G.nx[E.b] - NY.G.nx[E.a]) + Math.PI / 2; }
      place(dm, i, x, y, 0.3, a, 1.3);
      NY.pickables.push({ kind: 'dock', o: D.dock[i], pos: () => [x, y, 1], info: () => ({ bullet: 'CB', color: '#0072bc', title: 'Citi Bike dock', lines: [n, cap ? cap + ' docks' : 'Bike share station', 'Dock locations from 2015 OpenStreetMap'] }) });
    });
    scene.add(dm); NY.dockMesh = dm;
  }
  function updateBikes(dt) {
    const vis = NY.layers.traffic && NY.view.zoom < 1400; riderMesh.visible = vis; if (!vis) return;
    const sc = Math.max(1.4, Math.min(2.6, NY.view.zoom / 230));
    for (const r of riders) {
      r.s += r.dir * r.v * dt; if (r.s > r.L.P.len) { r.s = r.L.P.len; r.dir = -1; } if (r.s < 0) { r.s = 0; r.dir = 1; }
      const [x, y, a] = NY.at(r.L.P, r.s); const ang = a + (r.dir < 0 ? Math.PI : 0); const off = r.L.cw ? 1.2 : 4.5;
      place(riderMesh, r.i, x + Math.sin(ang) * off, y - Math.cos(ang) * off, 0.4, ang, sc);
    }
    riderMesh.instanceMatrix.needsUpdate = true;
  }

  // ======================= TIMES SQUARE SCREENS =======================
  const ADS = [
    ['#ff2d55', '#ffcc00', 'BROADWAY', 'TONIGHT 8PM'], ['#0a84ff', '#ffffff', 'NEW YORK', 'MINUTE'], ['#111111', '#fccc0a', 'FOLLOW', '@heyitsrickyy_'], ['#34c759', '#ffffff', 'HOT', 'PRETZELS'],
    ['#ff9500', '#111', 'SALE', '50% OFF'], ['#5e5ce6', '#fff', 'POCKET', 'NYC'], ['#ff3b30', '#fff', 'BREAKING', 'NEWS 24/7'], ['#00c7be', '#111', 'SEE THE', 'SKYLINE'],
    ['#111', '#ff2d55', 'LIVE', 'MUSIC'], ['#ffd60a', '#111', 'PIZZA', '$1.50 SLICE'], ['#0b6e3b', '#fff', 'MONEY', 'TIPS DAILY'], ['#bf5af2', '#fff', 'NOW', 'SHOWING']];
  let screens = [], scrT = 0;
  function initBillboards(D) {
    const texs = [];
    for (let i = 0; i < 8; i++) { const c = document.createElement('canvas'); c.width = 256; c.height = 384; const t = new T.CanvasTexture(c); t.encoding = T.LinearEncoding; texs.push({ c, t, ad: i % ADS.length, ph: R() * 10 }); }
    const mats = texs.map(x => new T.MeshBasicMaterial({ map: x.t, toneMapped: false }));
    for (const [x, y, ang, w, bot, top] of D.tsq) {
      const g = new T.PlaneGeometry(w, top - bot); const m = new T.Mesh(g, pick(mats));
      const nx = Math.cos(ang), ny = Math.sin(ang);
      m.position.set(x, (bot + top) / 2, -y); m.rotation.y = Math.atan2(nx, -ny); scene.add(m);
    }
    screens = texs; drawScreens(0);
  }
  function drawScreens(t) {
    for (const s of screens) {
      const g = s.c.getContext('2d'), [bg, fg, a, b] = ADS[s.ad];
      const k = (t + s.ph) % 6;
      const grd = g.createLinearGradient(0, 0, 0, 384); grd.addColorStop(0, bg); grd.addColorStop(1, '#000'); g.fillStyle = grd; g.fillRect(0, 0, 256, 384);
      g.fillStyle = fg; g.textAlign = 'center'; g.font = '800 54px "Barlow Condensed", Barlow, sans-serif';
      g.fillText(a, 128, 150 + Math.sin(k * 2) * 6); g.font = '700 34px "Barlow Condensed", Barlow, sans-serif'; g.fillText(b, 128, 215);
      g.globalAlpha = 0.25; for (let y = (k * 40) % 16; y < 384; y += 16) g.fillRect(0, y, 256, 2); g.globalAlpha = 1;
      s.t.needsUpdate = true;
    }
  }
  function updateBillboards(dt) {
    if (NY.view.zoom > 1500) return;
    scrT += dt; if (scrT < 0.12) return;
    const t = performance.now() / 1000; for (const s of screens) if (((t + s.ph) % 6) < 0.15) s.ad = (s.ad + 3) % ADS.length;
    drawScreens(t); scrT = 0;
  }

  // ======================= EVENTS =======================
  const EV = { active: null };
  NY.EV = EV;
  let paradeObjs = null, crowd = null, ballObj = null, confetti = null, fw = null;
  function balloon(kind) {
    const g = new T.Group(); const M = c => new T.MeshLambertMaterial({ color: c, flatShading: true });
    const sph = (r, c, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new T.Mesh(new T.IcosahedronGeometry(r, 1), M(c)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; g.add(m); return m; };
    const cone = (r, h, c, x, y, z, rx = 0, rz = 0) => { const m = new T.Mesh(new T.ConeGeometry(r, h, 10), M(c)); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true; g.add(m); return m; };
    if (kind === 'turkey') { sph(9, '#8b5a2b', 0, 0, 0, 1.2, 1, 1); sph(4.5, '#8b5a2b', 9, 7, 0); sph(1.6, '#ff3b30', 12, 5, 0); cone(1.4, 3, '#f4c430', 13, 7, 0, 0, -Math.PI / 2); for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; sph(4, ['#d64933', '#f4c430', '#f08a5d', '#8b5a2b'][i % 4], -9 - Math.cos(a) * 4, 6 + Math.sin(a) * 8 + 4, (i - 3) * 2.2, 0.5, 1.6, 0.6); } }
    else if (kind === 'star') { sph(8, '#ffd60a', 0, 0, 0); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; cone(4, 9, '#ffd60a', Math.cos(a) * 10, Math.sin(a) * 10, 0, 0, a - Math.PI / 2); } sph(1.2, '#111', -2.5, 2, 7.5); sph(1.2, '#111', 2.5, 2, 7.5); }
    else if (kind === 'astronaut') { sph(7, '#f2f2f2', 0, 0, 0, 1, 1.3, 1); sph(5.5, '#f2f2f2', 0, 11, 0); sph(3.6, '#1c3d6e', 0, 11, 3.2, 1, 0.8, 0.5); sph(2.5, '#f2f2f2', 8, 2, 0, 2.2, 0.8, 0.8); sph(2.5, '#f2f2f2', -8, 2, 0, 2.2, 0.8, 0.8); sph(2.5, '#d64933', 0, -10, 0, 1.6, 1.2, 1); }
    else if (kind === 'dog') { sph(8, '#c68642', 0, 0, 0, 1.6, 0.9, 0.9); sph(6, '#c68642', 11, 5, 0); sph(2.5, '#5a3a1e', 11, 11, 3); sph(2.5, '#5a3a1e', 11, 11, -3); sph(1.4, '#111', 16.5, 5, 0); for (const [x, z] of [[6, 4], [6, -4], [-6, 4], [-6, -4]]) sph(2, '#c68642', x, -7, z, 0.8, 1.6, 0.8); }
    else if (kind === 'rocket') { const b = new T.Mesh(new T.CylinderGeometry(5, 5, 22, 12), M('#f2f2f2')); g.add(b); cone(5, 9, '#ff3b30', 0, 15.5, 0); for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; const f = new T.Mesh(new T.BoxGeometry(1, 7, 6), M('#ff3b30')); f.position.set(Math.cos(a) * 5, -9, Math.sin(a) * 5); f.rotation.y = -a; g.add(f); } sph(2.4, '#3b82c4', 0, 4, 4.6, 1, 1, 0.4); g.rotation.z = -0.35; }
    else if (kind === 'snowman') { sph(8, '#fff', 0, 0, 0); sph(6, '#fff', 0, 11, 0); sph(4.5, '#fff', 0, 19, 0); cone(1, 4, '#ff9500', 0, 19, 5.5, Math.PI / 2); const h = new T.Mesh(new T.CylinderGeometry(3.4, 3.4, 5, 12), M('#222')); h.position.y = 25; g.add(h); }
    else if (kind === 'pie') { const b = new T.Mesh(new T.CylinderGeometry(11, 9, 5, 18), M('#d9822b')); g.add(b); const t = new T.Mesh(new T.CylinderGeometry(11.5, 11.5, 1.6, 18), M('#f2e2bb')); t.position.y = 3; g.add(t); sph(3, '#fff', 0, 5.5, 0); }
    else if (kind === 'heart') { sph(7, '#ff2d55', -4.5, 3, 0); sph(7, '#ff2d55', 4.5, 3, 0); cone(9, 12, '#ff2d55', 0, -5, 0, Math.PI); }
    return g;
  }
  function float(kind) {
    const g = new T.Group(); const M = c => new T.MeshLambertMaterial({ color: c, flatShading: true });
    const base = new T.Mesh(new T.BoxGeometry(14, 3, 6.5), M(kind === 'santa' ? '#c8102e' : '#3b82c4')); base.position.y = 1.8; base.castShadow = true; g.add(base);
    if (kind === 'santa') { const sl = new T.Mesh(new T.BoxGeometry(6, 3, 4), M('#7a1020')); sl.position.set(-2, 4.8, 0); g.add(sl); const s = new T.Mesh(new T.IcosahedronGeometry(1.6, 1), M('#ff3b30')); s.position.set(-2, 7.4, 0); g.add(s); const b = new T.Mesh(new T.IcosahedronGeometry(1, 1), M('#fff')); b.position.set(-2, 8.6, 0); g.add(b); for (let i = 0; i < 4; i++) { const r = new T.Mesh(new T.BoxGeometry(1.6, 1.4, 0.9), M('#8b5a2b')); r.position.set(2.5 + i * 2, 4.2, (i % 2 ? 1 : -1) * 1.2); g.add(r); } }
    else { const t = new T.Mesh(new T.ConeGeometry(3, 8, 8), M('#5bb974')); t.position.set(-3, 7, 0); g.add(t); const st = new T.Mesh(new T.IcosahedronGeometry(1.8, 0), M('#ffd60a')); st.position.set(4, 6, 0); g.add(st); }
    return g;
  }
  const UNITS = ['turkey:balloon', 'band', 'star:balloon', 'float', 'astronaut:balloon', 'band', 'dog:balloon', 'heart:balloon', 'float', 'rocket:balloon', 'snowman:balloon', 'band', 'pie:balloon', 'santa:float'];
  function buildParade(D) {
    const P = NY.mkPath(NY.dec(D.parade)); const units = [];
    const handlerGeo = (() => { const b = new T.BoxGeometry(0.55, 1.6, 0.35); b.translate(0, 0.8, 0); return b; })();
    for (const u of UNITS) {
      const [k, type] = u.split(':');
      let obj, people = 0;
      if (type === 'balloon') { obj = balloon(k); people = 24; }
      else if (u === 'band') { obj = new T.Group(); people = 36; }
      else { obj = float(k === 'santa' ? 'santa' : 'x'); people = 8; }
      obj.visible = false; scene.add(obj);
      const ppl = new T.InstancedMesh(handlerGeo, lam(u === 'band' ? '#c8102e' : '#f2f2f2'), people); ppl.visible = false; ppl.frustumCulled = false; scene.add(ppl);
      units.push({ obj, ppl, people, type: type || 'band', k });
    }
    const cg = handlerGeo.clone();
    const pts = []; const step = 2.4;
    for (let s = 0; s < P.len; s += step) for (const side of [1, -1]) for (const row of [0, 1]) if (R() < 0.8) pts.push([s, side, row]);
    crowd = new T.InstancedMesh(cg, lam('#fff'), pts.length); crowd.frustumCulled = false;
    const cols = ['#d64933', '#3b82c4', '#f4c430', '#2b2b2b', '#efefef', '#5bb974', '#8e6cc0', '#1f3f7a'].map(c => new T.Color(c));
    pts.forEach(([s, side, row], i) => { const [x, y, a] = NY.at(P, s); const off = (13 + row * 1.3) * side; place(crowd, i, x + Math.sin(a) * off, y - Math.cos(a) * off, 0.3, a + Math.PI / 2 * side, 1.4); crowd.setColorAt(i, pick(cols)); });
    crowd.visible = false; scene.add(crowd);
    paradeObjs = { P, units };
  }
  function updateParade(lead, spacing) {
    const { P, units } = paradeObjs; const t = performance.now() / 1000;
    units.forEach((u, i) => {
      const s = lead - i * spacing; const on = s > 0 && s < P.len;
      u.obj.visible = on; u.ppl.visible = on; if (!on) return;
      const [x, y, a] = NY.at(P, s);
      if (u.type === 'balloon') { u.obj.position.set(x, 26 + Math.sin(t + i) * 1.5, -y); u.obj.rotation.y = a + Math.sin(t * 0.6 + i) * 0.15; }
      else u.obj.position.set(x, 0.3, -y), u.obj.rotation.y = a;
      for (let k = 0; k < u.people; k++) {
        const row = u.type === 'band' ? Math.floor(k / 6) : Math.floor(k / 4), col = u.type === 'band' ? k % 6 : k % 4;
        const back = u.type === 'band' ? row * 2.2 : row * 2.5 - 6, side = u.type === 'band' ? (col - 2.5) * 2 : (col - 1.5) * 3.5;
        const px = x - Math.cos(a) * back + Math.sin(a) * side, py = y - Math.sin(a) * back - Math.cos(a) * side;
        place(u.ppl, k, px, py, 0.3 + (u.type === 'band' ? Math.abs(Math.sin(t * 4 + k)) * 0.15 : 0), a, 1.4);
      }
      u.ppl.instanceMatrix.needsUpdate = true;
    });
  }
  function buildBall(D) {
    const [x, y, h0] = D.ots; const h = Math.max(h0, 110); // One Times Square roof is about 363 ft (110 m)
    const g = new T.Group();
    const pole = new T.Mesh(new T.CylinderGeometry(0.8, 1.2, 48, 8), lam('#b8c2cc')); pole.position.y = h + 24; g.add(pole);
    const ball = new T.Mesh(new T.IcosahedronGeometry(3.7, 2), new T.MeshBasicMaterial({ color: '#fff' }));
    g.add(ball); g.ball = ball; g.top = h + 46; g.bot = h + 3; g.position.set(x, 0, -y);
    ball.position.y = g.top; g.visible = false; scene.add(g); ballObj = g;
    const N = 3000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), vel = [];
    const cc = ['#ff2d55', '#ffd60a', '#0a84ff', '#34c759', '#ffffff', '#bf5af2'].map(c => new T.Color(c));
    for (let i = 0; i < N; i++) { const c = pick(cc); col.set([c.r, c.g, c.b], i * 3); vel.push([R(), R(), R()]); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
    confetti = new T.Points(geo, new T.PointsMaterial({ size: 3, vertexColors: true, sizeAttenuation: false })); confetti.frustumCulled = false; confetti.visible = false; confetti.vel = vel; confetti.c = [x, y]; scene.add(confetti);
  }
  // fireworks particle system
  function buildFireworks() {
    const N = 14000, pos = new Float32Array(N * 3).fill(-9999), col = new Float32Array(N * 3);
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
    const pts = new T.Points(geo, new T.PointsMaterial({ size: 2.6, vertexColors: true, sizeAttenuation: false, transparent: true, depthWrite: false }));
    pts.frustumCulled = false; scene.add(pts);
    fw = { pts, N, p: [], shells: [], i: 0 };
    for (let i = 0; i < N; i++) fw.p.push({ life: 0 });
    fw.lasers = new T.Group(); scene.add(fw.lasers);
  }
  const FWC = ['#ff2d55', '#ffd60a', '#0a84ff', '#34c759', '#ffffff', '#bf5af2', '#ff9500', '#64d2ff'];
  function launch(x, y, h) { fw.shells.push({ x, y, z: 2, vz: 90 + R() * 30, top: h + R() * 120, big: 75 + R() * 55, c: new T.Color(pick(FWC)), c2: new T.Color(pick(FWC)) }); }
  function burst(s) {
    const n = 170;
    for (let k = 0; k < n; k++) {
      const p = fw.p[fw.i]; fw.i = (fw.i + 1) % fw.N;
      const th = R() * Math.PI * 2, ph = Math.acos(2 * R() - 1), sp = s.big * (0.85 + R() * 0.15);
      Object.assign(p, { x: s.x, y: s.y, z: s.z, vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.sin(ph) * Math.sin(th) * sp, vz: Math.cos(ph) * sp, life: 2.6 + R(), c: k % 3 ? s.c : s.c2 });
    }
  }
  function updateFireworks(dt, sites, rate) {
    if (!fw) buildFireworks();
    if (sites) for (const [x, y] of sites) if (R() < rate * dt) launch(x, y, 220);
    const pos = fw.pts.geometry.attributes.position.array, col = fw.pts.geometry.attributes.color.array;
    for (const s of fw.shells.slice()) { s.z += s.vz * dt; if (s.z >= s.top) { burst(s); fw.shells.splice(fw.shells.indexOf(s), 1); } }
    for (let i = 0; i < fw.N; i++) {
      const p = fw.p[i];
      if (p.life <= 0) { pos[i * 3 + 1] = -9999; continue; }
      p.life -= dt; p.vz -= 9.8 * dt * 0.8; const dr = Math.pow(0.45, dt); p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.life < 0.5) { pos[i * 3 + 1] = -9999; continue; } pos.set([p.x, p.z, -p.y], i * 3); const f = 0.65 + 0.35 * Math.min(1, p.life / 2); col.set([p.c.r * f, p.c.g * f, p.c.b * f], i * 3);
    }
    fw.pts.geometry.attributes.position.needsUpdate = fw.pts.geometry.attributes.color.needsUpdate = true;
  }
  // event clock: real dates, or a replay that sets the scene's clock
  const nycNow = () => { const ms = NY.sky.simMs + NY.sky.offsetMin * 60000; const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hour12: false, weekday: 'short' }); const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value; return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, wd: p.weekday }; };
  NY.nycNow = nycNow;
  const isThanksgiving = n => n.mo === 11 && n.wd === 'Thu' && n.d >= 22 && n.d <= 28;
  NY.eventStatus = function () {
    const n = nycNow(), m = n.h * 60 + n.mi;
    return {
      parade: isThanksgiving(n) && m >= 510 && m < 720,
      ball: (n.mo === 12 && n.d === 31 && m >= 1438) || (n.mo === 1 && n.d === 1 && m < 6),
      fireworks: n.mo === 7 && n.d === 4 && m >= 1285 && m < 1320
    };
  };
  function setClockTo(h, mi, s = 0) { const n = nycNow(); const cur = n.h * 3600 + n.mi * 60 + n.s; NY.sky.offsetMin += ((h * 3600 + mi * 60 + s) - cur) / 60; }
  NY.startEvent = function (name) {
    NY.stopEvent();
    EV.saved = NY.sky.offsetMin; EV.savedWx = { w: NY.sky.weather, m: NY.sky.wxManual }; EV.replay = { name, t: 0 };
    NY.sky.weather = 'clear'; NY.sky.wxManual = true; // replays use a clear sky
    if (name === 'parade') { setClockTo(9, 0); EV.active = 'parade'; }
    if (name === 'ball') { setClockTo(23, 58, 50); EV.active = 'ball'; }
    if (name === 'fireworks') { setClockTo(21, 24, 0); EV.active = 'fireworks'; }
  };
  NY.stopEvent = function () {
    if (EV.replay && EV.saved !== undefined) { NY.sky.offsetMin = EV.saved; if (EV.savedWx) { NY.sky.weather = EV.savedWx.w; NY.sky.wxManual = EV.savedWx.m; if (!EV.savedWx.m) NY.applyRealWx(true); } }
    EV.replay = null; EV.active = null; hideEvents();
  };
  function hideEvents() {
    if (paradeObjs) { paradeObjs.units.forEach(u => { u.obj.visible = u.ppl.visible = false; }); crowd.visible = false; }
    if (ballObj) { ballObj.visible = false; confetti.visible = false; }
    if (fw) fw.lasers.clear();
    const o = document.getElementById('countdown'); if (o) o.style.display = 'none';
  }
  const PARADE_V = 9;
  let evCheck = 0;
  function updateEvents(dt) {
    evCheck -= dt;
    if (!EV.replay && evCheck <= 0) { evCheck = 5; const st = NY.eventStatus(); const want = st.parade ? 'parade' : st.ball ? 'ball' : st.fireworks ? 'fireworks' : null; if (want !== EV.active) { hideEvents(); EV.active = want; } }
    const ev = EV.active; if (!ev) { if (fw) updateFireworks(dt, null, 0); return; }
    if (EV.replay) EV.replay.t += dt;
    if (ev === 'parade') {
      if (!paradeObjs) buildParade(NY.D);
      crowd.visible = NY.view.zoom < 2500;
      let lead, spacing;
      if (EV.replay) { lead = EV.replay.t * PARADE_V; spacing = 75; if (lead - UNITS.length * spacing > paradeObjs.P.len + 50) NY.stopEvent(); }
      else { const n = nycNow(); const sec = (n.h * 3600 + n.mi * 60 + n.s) - 8.5 * 3600; spacing = 330; lead = sec * 0.75; }
      if (EV.active) updateParade(lead, spacing);
    } else if (ev === 'ball') {
      if (!ballObj) buildBall(NY.D);
      ballObj.visible = true;
      const n = nycNow(); const sec = (n.h * 3600 + n.mi * 60 + n.s) - (n.h >= 12 ? 86400 : 0); // seconds relative to midnight
      const f = Math.max(0, Math.min(1, (sec + 60) / 60));
      ballObj.ball.position.y = ballObj.top + (ballObj.bot - ballObj.top) * f;
      ballObj.ball.material.color.setHSL((performance.now() / 3000) % 1, 0.7, 0.65);
      const o = document.getElementById('countdown');
      if (o) { if (sec >= -10 && sec < 0) { o.style.display = 'grid'; o.textContent = String(Math.ceil(-sec)); } else if (sec >= 0 && sec < 40) { o.style.display = 'grid'; o.textContent = 'Happy New Year ' + (n.mo === 1 ? n.y : n.y + 1) + '!'; } else o.style.display = 'none'; }
      if (sec >= 0) {
        confetti.visible = true; const pos = confetti.geometry.attributes.position.array; const [cx, cy] = confetti.c;
        for (let i = 0; i < confetti.vel.length; i++) { const v = confetti.vel[i]; const tt = (sec * 0.08 + v[2]) % 1; pos.set([cx + (v[0] - 0.5) * 260 + Math.sin(sec + i) * 4, 130 * (1 - tt), -(cy + (v[1] - 0.5) * 260)], i * 3); }
        confetti.geometry.attributes.position.needsUpdate = true;
        const cp = NY.ll(40.7712, -73.9741); updateFireworks(dt, [cp], sec < 300 ? 2.5 : 0);
      } else updateFireworks(dt, null, 0);
      if (EV.replay && EV.replay.t > 70) NY.stopEvent();
    } else if (ev === 'fireworks') {
      // 2026: four barges on the lower East River (Pier 17 to the Downtown heliport), two on the lower Hudson, lasers from the Brooklyn Bridge
      const sites = [[40.7048, -73.9990], [40.7030, -74.0020], [40.7012, -74.0048], [40.6995, -74.0075], [40.7080, -74.0228], [40.7135, -74.0220]].map(([a, b]) => NY.ll(a, b));
      updateFireworks(dt, sites, 2.2);
      if (fw.lasers.children.length === 0) { const bb = NY.bridges.find(b => b.name.startsWith('Brooklyn')); if (bb) for (const t of [0.37, 0.66]) for (let k = 0; k < 4; k++) { const p = bb.pt(t, 0); const l = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(p[0], 95, p[2]), new T.Vector3(p[0], 900, p[2])]), new T.LineBasicMaterial({ color: k % 2 ? '#34c759' : '#64d2ff', transparent: true, opacity: 0.8 })); l.base = [p[0], p[2]]; l.k = k; fw.lasers.add(l); } }
      const t = performance.now() / 1000; fw.lasers.children.forEach(l => { const a = t * 0.7 + l.k * 1.6; const arr = l.geometry.attributes.position.array; arr[3] = l.base[0] + Math.sin(a) * 500; arr[5] = l.base[1] + Math.cos(a * 1.3) * 500; l.geometry.attributes.position.needsUpdate = true; });
      if (EV.replay && EV.replay.t > 150) NY.stopEvent();
    }
  }

  // ======================= CHASE CAMERA =======================
  const pcam = new T.PerspectiveCamera(52, innerWidth / innerHeight, 0.5, 60000);
  NY.pcam = pcam; NY.chase = null;
  let chPrev = null, chHead = 0;
  NY.setChase = function (target) { NY.chase = target; chPrev = null; NY.activeCam = target ? pcam : NY.cam; if (target) { const p = target.pos(); pcam.position.set(p[0] - 40, (p[2] || 0) + 25, -p[1] + 40); } };
  function updateChase(dt) {
    const c = NY.chase; if (!c) return;
    const p = c.pos(); if (p[0] === undefined) return;
    if (c.heading) chHead = c.heading();
    else if (chPrev) { const dx = p[0] - chPrev[0], dy = p[1] - chPrev[1]; if (dx * dx + dy * dy > 0.01) { const h = Math.atan2(dy, dx); let d = h - chHead; d = Math.atan2(Math.sin(d), Math.cos(d)); chHead += d * Math.min(1, dt * 3); } }
    chPrev = p;
    const big = c.kind === 'plane' ? 4 : c.kind === 'boat' ? 2.2 : c.kind === 'heli' ? 2 : 1;
    const back = 32 * big, up = 13 * big, h = Math.max(0, p[2] || 0);
    const tx = p[0] - Math.cos(chHead) * back, ty = p[1] - Math.sin(chHead) * back;
    const k = 1 - Math.exp(-dt * 4);
    pcam.position.x += (tx - pcam.position.x) * k; pcam.position.y += (h + up - pcam.position.y) * k; pcam.position.z += (-ty - pcam.position.z) * k;
    pcam.lookAt(p[0] + Math.cos(chHead) * 20 * big, h + 4 * big, -(p[1] + Math.sin(chHead) * 20 * big));
    const cv = document.getElementById('c'); pcam.aspect = cv.clientWidth / cv.clientHeight; pcam.updateProjectionMatrix(); pcam.updateMatrixWorld(true);
  }

  // ======================= REAL WEATHER (NWS forecast for Central Park) =======================
  NY.realWx = null;
  // Live weather: National Weather Service hourly forecast for Central Park, falling back to weather.json
  const wxOf = d => { d = (d || '').toLowerCase();
    if (/snow|flurr|sleet|ice/.test(d)) return 'snow'; if (/rain|shower|drizzle|thunder/.test(d)) return 'rain'; if (/fog|haze|mist/.test(d)) return 'fog';
    if (/mostly cloudy|^cloudy|overcast/.test(d)) return 'cloudy'; if (/partly|mostly sunny|mostly clear/.test(d)) return 'partly'; return 'clear'; };
  async function nwsLive() {
    const h = {};
    const pt = await (await fetch('https://api.weather.gov/points/40.7829,-73.9654', h)).json();
    const url = pt.properties && pt.properties.forecastHourly; if (!url) throw 0;
    const f = await (await fetch(url, h)).json();
    const periods = (f.properties.periods || []).map(p => { const mph = parseInt(String(p.windSpeed).match(/\d+/g)?.pop() || '0');
      return { name: '', desc: p.shortForecast, t: p.temperature, wx: wxOf(p.shortForecast), wind: mph >= 18, heavy: /heavy/i.test(p.shortForecast), start: p.startTime, end: p.endTime }; });
    if (!periods.length) throw 0;
    return { updated: f.properties.updateTime || f.properties.generatedAt, source: 'National Weather Service (live)', station: 'New York City, Central Park', periods };
  }
  NY.loadWeather = async function () {
    let w = null;
    try { const r = await fetch('/api/weather', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (j.periods && j.periods.length) w = j; } } catch (e) { }
    if (!w) try { w = await nwsLive(); } catch (e) { }
    if (!w) try { const r = await fetch('weather.json', { cache: 'no-store' }); if (r.ok) w = await r.json(); } catch (e) { }
    if (!w || !w.periods) return;
    w.periods.forEach(p => { p.s = Date.parse(p.start); p.e = Date.parse(p.end); });
    const first = !NY.realWx; NY.realWx = w; NY.applyRealWx(first);
  };
  setInterval(() => NY.loadWeather(), 30 * 60000);
  NY.applyRealWx = function (force) {
    const w = NY.realWx; if (!w || (NY.sky.wxManual && !force)) return false;
    const t = NY.sky.nowMs; const p = w.periods.find(p => t >= p.s && t < p.e);
    if (!p) { NY.sky.wxSource = null; return false; }
    NY.sky.weather = p.wx; NY.sky.tempF = p.t; NY.sky.wind = !!p.wind; NY.sky.heavy = !!p.heavy; NY.sky.wxDesc = p.desc; NY.sky.wxSource = w.source; NY.sky.wxUpdated = w.updated;
    if (force) NY.sky.wxManual = false;
    return true;
  };
  let wxT = 0;

  // ======================= INIT / UPDATE =======================
  NY.initExtras = function (D) {
    initSubway(D); initSignals(D); initPeds(); initBikes(D); initBillboards(D);
    NY.loadWeather();
  };
  NY.updateExtras = function (dt) {
    updateTrains(dt); updateSubRide(dt); updateSignals(dt); updatePeds(dt); updateBikes(dt); updateBillboards(dt); updateEvents(dt); updateChase(dt);
    wxT -= dt; if (wxT < 0) { wxT = 20; NY.applyRealWx(false); }
    // race ghost
    const r = NY.ride;
    if (r && r.alt && (r.state === 'riding' || r.state === 'done') && !r.alt.walkOnly) { const q = NY.altPos(r.alt, r.elapsed); r.ghostQ = q; ghost.visible = true; ghost.position.set(q.p[0], 0, -q.p[1]); }
    else ghost.visible = false;
  };
})(window.NY);
