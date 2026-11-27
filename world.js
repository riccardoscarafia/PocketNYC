// Pocket NYC: world setup and city geometry
window.NY = (function () {
  const NY = {};
  const T = THREE;
  const D2R = Math.PI / 180;
  // cartoon look: light snaps to three flat tones, shade side tinted cool
  T.ShaderChunk.lights_fragment_end += `
  {
    float base = max(dot(diffuseColor.rgb, vec3(0.299,0.587,0.114)), 1e-4);
    float li = dot(reflectedLight.directDiffuse, vec3(0.299,0.587,0.114)) / base;
    float q = 0.5 * smoothstep(0.04, 0.09, li) + 0.28 * smoothstep(0.36, 0.42, li);
    reflectedLight.directDiffuse *= q / max(li, 1e-3);
    reflectedLight.indirectDiffuse *= mix(vec3(0.82, 0.88, 1.08), vec3(1.0), clamp(q * 1.2, 0.0, 1.0));
  }`;
  const ROT = 29 * D2R, RC = Math.cos(ROT), RS = Math.sin(ROT);
  const LAT0 = 40.758, LON0 = -73.9855, KX = Math.cos(LAT0 * D2R) * 111320, KY = 110540;
  NY.ll = (lat, lon) => { const x = (lon - LON0) * KX, y = (lat - LAT0) * KY; return [x * RC - y * RS, x * RS + y * RC]; };
  // true-north ENU vector -> map frame
  NY.enu = (e, n) => [e * RC - n * RS, e * RS + n * RC];
  NY.v3 = (x, y, h = 0) => new T.Vector3(x, h, -y);
  NY.dec = (a, from = 0, to = a.length) => { const o = []; let x = 0, y = 0; for (let i = from; i < to; i += 2) { x += a[i]; y += a[i + 1]; o.push([x / 2, y / 2]); } return o; };

  // ---------- renderer / scene / camera ----------
  const canvas = document.getElementById('c');
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  scene.background = new T.Color('#5fb0d4');
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 80000);
  NY.renderer = renderer; NY.scene = scene; NY.cam = cam;
  NY.view = { x: -300, y: 300, zoom: 1100, az: -0.62, el: 0.62, tx: null };

  NY.updateCam = function () {
    const v = NY.view, w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    const a = w / h;
    cam.left = -v.zoom * a; cam.right = v.zoom * a; cam.top = v.zoom; cam.bottom = -v.zoom;
    const ce = Math.cos(v.el);
    cam.position.set(v.x + Math.sin(v.az) * ce * 30000, Math.sin(v.el) * 30000, -v.y + Math.cos(v.az) * ce * 30000);
    cam.up.set(0, 1, 0);
    cam.lookAt(v.x, 0, -v.y);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  };
  // ink outlines: depth-based edge pass (silhouettes and creases), like a cartoon
  const post = (() => {
    const rt = new T.WebGLRenderTarget(2, 2, { depthTexture: new T.DepthTexture(), samples: 4 });
    rt.depthTexture.type = T.UnsignedIntType;
    const mat = new T.ShaderMaterial({
      uniforms: { tC: { value: rt.texture }, tD: { value: rt.depthTexture }, res: { value: new T.Vector2(2, 2) }, near: { value: 1 }, far: { value: 80000 }, persp: { value: 0 }, mpp: { value: 1 }, amt: { value: 1 }, ink: { value: new T.Color('#2c2440') } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tC, tD; uniform vec2 res; uniform float near, far, persp, mpp, amt; uniform vec3 ink; varying vec2 vUv;
        float lin(vec2 uv){ float z = texture2D(tD, uv).x; if (persp > 0.5) return (2.0*near*far) / (far + near - (z*2.0-1.0)*(far-near)); return near + z*(far-near); }
        void main(){
          vec2 px = 1.0 / res; vec4 c = texture2D(tC, vUv);
          float d = lin(vUv), l = lin(vUv - vec2(px.x, 0.0)), r = lin(vUv + vec2(px.x, 0.0)), u = lin(vUv + vec2(0.0, px.y)), b = lin(vUv - vec2(0.0, px.y));
          float lap = abs(l + r - 2.0*d) + abs(u + b - 2.0*d);
          float sil = max(max(abs(l - d), abs(r - d)), max(abs(u - d), abs(b - d)));
          float sc = persp > 0.5 ? max(d * 0.003, 0.02) : mpp;
          float e = max(smoothstep(0.45, 1.1, lap / sc), smoothstep(3.0, 8.0, sil / sc));
          if (d > far * 0.97) e = 0.0;
          gl_FragColor = vec4(mix(c.rgb, ink, e * amt), 1.0);
        }`,
      depthTest: false, depthWrite: false
    });
    const sc = new T.Scene(); sc.add(new T.Mesh(new T.PlaneGeometry(2, 2), mat));
    return { rt, mat, sc, oc: new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), on: true };
  })();
  NY.post = post;
  NY.render = function (c) {
    if (!post.on) { renderer.setRenderTarget(null); renderer.render(scene, c); return; }
    renderer.setRenderTarget(post.rt); renderer.render(scene, c); renderer.setRenderTarget(null);
    const u = post.mat.uniforms, H = post.rt.height;
    u.near.value = c.near; u.far.value = c.far; u.persp.value = c.isPerspectiveCamera ? 1 : 0;
    u.mpp.value = 2 * NY.view.zoom / H;
    u.amt.value = c.isPerspectiveCamera ? 0.85 : Math.max(0.25, Math.min(1, 1.25 - NY.view.zoom / 5000));
    renderer.render(post.sc, post.oc);
  };
  NY.frame = 'full';
  NY.resize = function () {
    let W = innerWidth, H = innerHeight;
    const fr = { '916': 9 / 16, '169': 16 / 9, '11': 1 }[NY.frame];
    if (fr) { if (W / H > fr) W = Math.round(H * fr); else H = Math.round(W / fr); }
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; canvas.style.left = ((innerWidth - W) / 2) + 'px'; canvas.style.top = ((innerHeight - H) / 2) + 'px';
    renderer.setSize(W, H, false); NY._rect = null;
    const pr = renderer.getPixelRatio(); post.rt.setSize(Math.round(W * pr), Math.round(H * pr)); post.mat.uniforms.res.value.set(Math.round(W * pr), Math.round(H * pr));
    NY.updateCam();
  };
  addEventListener('resize', NY.resize);

  // screen px -> ground point (map frame)
  const _v = new T.Vector3(), _d = new T.Vector3();
  NY.ground = function (px, py, hgt = 0) {
    const r = canvas.getBoundingClientRect();
    const nx = ((px - r.left) / r.width) * 2 - 1, ny = -((py - r.top) / r.height) * 2 + 1;
    _v.set(nx, ny, -1).unproject(cam);
    cam.getWorldDirection(_d);
    const t = (hgt - _v.y) / _d.y;
    return [_v.x + _d.x * t, -(_v.z + _d.z * t)];
  };
  NY.activeCam = cam;
  NY.screen = function (x, y, h = 0) {
    const c = NY.activeCam || cam; _v.set(x, h, -y).project(c);
    const r = NY._rect || (NY._rect = canvas.getBoundingClientRect());
    return [r.left + (_v.x + 1) / 2 * r.width, r.top + (1 - _v.y) / 2 * r.height, _v.z];
  };

  // ---------- lights ----------
  const hemi = new T.HemisphereLight(0xe8f2ff, 0x9a8b6c, 0.6);
  scene.add(hemi);
  const sun = new T.DirectionalLight(0xffffff, 0.85);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun); scene.add(sun.target);
  const amb = new T.AmbientLight(0xffffff, 0.12);
  scene.add(amb);
  NY.hemi = hemi; NY.sun = sun; NY.amb = amb;

  // ---------- shared uniforms ----------
  NY.U = {
    uNight: { value: 0 }, uLit: { value: 0.35 }, uWin: { value: 1 }, uTime: { value: 0 },
    uRoof: { value: new T.Color('#e4ddd0') }, uGlass: { value: new T.Color('#5f8fc4') },
    uGlow: { value: new T.Color('#ffcf7a') }, uWater: { value: new T.Color('#4fa7d1') }
  };

  // building material with procedural windows + night glow
  NY.buildingMat = function (instanced) {
    const m = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, NY.U);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying float vSeed;' + (instanced ? '' : 'attribute float aSeed;'))
        .replace('#include <project_vertex>', '#include <project_vertex>\n' +
          (instanced ? 'vWP=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz;vSeed=fract(instanceMatrix[3].x*0.013+instanceMatrix[3].z*0.007);'
            : 'vWP=(modelMatrix*vec4(transformed,1.0)).xyz;vSeed=aSeed;'));
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying float vSeed;uniform float uNight,uLit,uWin;uniform vec3 uRoof,uGlass,uGlow;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float winGlow=0.0;
          vec3 fn=normalize(cross(dFdx(vWP),dFdy(vWP)));
          if(abs(fn.y)>0.6){ diffuseColor.rgb=mix(diffuseColor.rgb,uRoof,0.35); }
          else {
            vec3 tg=normalize(vec3(-fn.z,0.0,fn.x));
            float u=dot(vWP,tg); float fl=vWP.y;
            float wx=fract(u/4.4); float wy=fract(fl/4.6);
            float win=step(0.26,wx)*step(wx,0.74)*step(0.3,wy)*step(wy,0.8)*step(4.2,fl);
            vec2 cid=vec2(floor(u/4.4),floor(fl/4.6));
            float rnd=fract(sin(dot(cid,vec2(12.9898,78.233))+vSeed*91.7)*43758.5453);
            float store=step(fl,3.6)*step(0.6,fl)*step(0.08,fract(u/7.0));
            diffuseColor.rgb=mix(diffuseColor.rgb,uGlass,mix(0.06*step(4.2,fl),win*0.26,uWin)+store*0.3*uWin);
            winGlow=mix(uLit*0.42*step(4.2,fl),win*step(rnd,uLit),uWin)+store*0.8*uWin;
            diffuseColor.rgb*=0.95+0.05*smoothstep(0.0,30.0,fl);
          }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uGlow*winGlow*uNight*0.9;');
    };
    return m;
  };

  const lam = (c, o = {}) => new T.MeshLambertMaterial(Object.assign({ color: c }, o));
  NY.lam = lam;

  // geometry helpers
  NY.merge = function (geos) {
    let n = 0; const gs = geos.map(g => { const ng = g.index ? g.toNonIndexed() : g; ng.userData = g.userData; n += ng.attributes.position.count; return ng; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let o = 0;
    for (const g of gs) {
      pos.set(g.attributes.position.array, o * 3);
      if (!g.attributes.normal) g.computeVertexNormals();
      nor.set(g.attributes.normal.array, o * 3);
      const c = g.userData.col || [1, 1, 1];
      for (let i = 0; i < g.attributes.position.count; i++) col.set(c, (o + i) * 3);
      o += g.attributes.position.count;
    }
    const m = new T.BufferGeometry();
    m.setAttribute('position', new T.BufferAttribute(pos, 3));
    m.setAttribute('normal', new T.BufferAttribute(nor, 3));
    m.setAttribute('color', new T.BufferAttribute(col, 3));
    return m;
  };
  NY.part = function (g, col, tx = 0, ty = 0, tz = 0, ry = 0) {
    if (ry) g.rotateY(ry);
    g.translate(tx, ty, tz); g.userData.col = col; return g;
  };

  // polygon list -> flat mesh at height
  function flatPolys(list, h, mat) {
    const shapes = [];
    for (const p of list) {
      const outer = NY.dec(p[0]).map(([x, y]) => new T.Vector2(x, y));
      if (outer.length < 3) continue;
      const s = new T.Shape(outer);
      for (let k = 1; k < p.length; k++) s.holes.push(new T.Path(NY.dec(p[k]).map(([x, y]) => new T.Vector2(x, y))));
      shapes.push(s);
    }
    const g = new T.ShapeGeometry(shapes);
    g.rotateX(-Math.PI / 2); g.translate(0, h, 0);
    const m = new T.Mesh(g, mat); m.receiveShadow = true; return m;
  }

  const PAL = ['#8fd3f4', '#fbf7ef', '#f0b27a', '#8c9fd8', '#f6e2b3', '#cfdbe8', '#f28b76', '#dd9f80', '#fff0c8', '#ff7f6e', '#f4e7cf', '#e6eff7', '#ffc98b'];
  const FUN = ['#ffd65a', '#7ed6a5', '#78a6ff', '#ff9ec7', '#b79cff', '#5fd6d0'];
  NY.PAL = PAL;

  // ---------- build the city ----------
  NY.build = async function (D, progress) {
    NY.D = D;
    const tick = () => new Promise(r => setTimeout(r, 0));
    // water
    const water = new T.Mesh(new T.PlaneGeometry(90000, 90000), lam('#5cc6e6'));
    water.material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, NY.U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;uniform float uTime;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat w=sin(vWP.x*0.035+uTime*0.6)*sin(vWP.z*0.045-uTime*0.45)+sin((vWP.x+vWP.z)*0.012+uTime*0.3);diffuseColor.rgb*=0.95+0.07*smoothstep(0.6,1.6,w);');
    };
    water.rotation.x = -Math.PI / 2; water.position.y = -3; water.receiveShadow = true;
    scene.add(water); NY.water = water;
    progress(0.05, 'Laying down the five boroughs…'); await tick();
    // land slabs
    const topM = lam('#f6eedb'), sideM = lam('#d8bf8f'), topO = lam('#efe6d2');
    for (const L of D.land) {
      const shapes = [];
      for (const p of L.p) {
        const s = new T.Shape(NY.dec(p[0]).map(([x, y]) => new T.Vector2(x, y)));
        for (let k = 1; k < p.length; k++) s.holes.push(new T.Path(NY.dec(p[k]).map(([x, y]) => new T.Vector2(x, y))));
        shapes.push(s);
      }
      const g = new T.ExtrudeGeometry(shapes, { depth: 7, bevelEnabled: false, curveSegments: 1 });
      g.rotateX(-Math.PI / 2); g.translate(0, -7, 0);
      const m = new T.Mesh(g, [L.n === 'Manhattan' ? topM : topO, sideM]);
      m.receiveShadow = true; scene.add(m);
    }
    progress(0.12, 'Planting Central Park…'); await tick();
    // parks, water bodies, plazas
    const GC = { 0: '#93de6e', 1: '#7fd36a', 2: '#a8dc8c', 3: '#6cc457' };
    NY.parks = [];
    for (const k in D.g) { scene.add(flatPolys(D.g[k], 0.15 + k * 0.01, lam(GC[k]))); if (k == 0 || k == 3) NY.parks.push(...D.g[k]); }
    scene.add(flatPolys(D.w, 0.3, lam('#62cbea')));
    scene.add(flatPolys(D.pz, 0.2, lam('#ddd3bd')));
    // roads
    progress(0.2, 'Paving the grid…'); await tick();
    buildRoads(D);
    // buildings
    progress(0.3, 'Raising 52,000 buildings…'); await tick();
    await buildBuildings(D, progress, tick);
    progress(0.8, 'Adding the skyline…'); await tick();
    buildOverrides(D);
    buildFill(D);
    buildBridges(D);
    buildLiberty(D);
    buildAirports();
    progress(0.88, 'Growing trees…'); await tick();
    buildTrees(D);
    progress(0.95, 'Starting the traffic…'); await tick();
  };

  function buildRoads(D) {
    const N = D.nodes;
    const W = [20, 16, 13, 10, 8, 5.5, 7, 2.2];
    const Y = [0.42, 0.42, 0.4, 0.38, 0.41, 0.36, 0.3, 0.26];
    const C = ['#6c7384', '#717889', '#787f8f', '#828898', '#717889', '#8d93a1', '#eadfc4', '#e3cf9f'];
    const pos = [], col = [], line = [];
    const cc = C.map(c => new T.Color(c));
    for (const r of D.roads) {
      const c = r[0], w = W[c] / 2, y = Y[c] + (r[2] ? 0.05 : 0), co = cc[c];
      for (let i = 5; i < r.length; i++) {
        const a = r[i - 1], b = r[i];
        const ax = N[a * 2] / 2, ay = N[a * 2 + 1] / 2, bx = N[b * 2] / 2, by = N[b * 2 + 1] / 2;
        let dx = bx - ax, dy = by - ay; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const ex = dx * (c < 6 ? w * 0.5 : 0), ey = dy * (c < 6 ? w * 0.5 : 0);
        const nx = -dy * w, ny = dx * w;
        const p1 = [ax - ex + nx, ay - ey + ny], p2 = [ax - ex - nx, ay - ey - ny], p3 = [bx + ex - nx, by + ey - ny], p4 = [bx + ex + nx, by + ey + ny];
        for (const p of [p1, p2, p3, p1, p3, p4]) { pos.push(p[0], y, -p[1]); col.push(co.r, co.g, co.b); }
        if (c <= 1 && r[1] === 0) { // double yellow
          const q = 0.35;
          for (const s of [1, -1]) {
            const ox = -dy * 0.6 * s, oy = dx * 0.6 * s;
            const l1 = [ax + ox - dy * q, ay + oy + dx * q], l2 = [ax + ox + dy * q, ay + oy - dx * q], l3 = [bx + ox + dy * q, by + oy - dx * q], l4 = [bx + ox - dy * q, by + oy + dx * q];
            for (const p of [l1, l2, l3, l1, l3, l4]) line.push(p[0], y + 0.03, -p[1]);
          }
        }
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const rm = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
    const m = new T.Mesh(g, rm); m.receiveShadow = true; scene.add(m);
    const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(line, 3)); lg.computeVertexNormals();
    scene.add(new T.Mesh(lg, lam('#ffd84d', { side: T.DoubleSide })));
    // elevated rail
    const rp = [];
    for (const r of D.rails) {
      if (r[0]) continue;
      const pts = NY.dec(r[2]);
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; let dx = bx - ax, dy = by - ay; const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l * 3.5, ny = dx / l * 3.5;
        for (const p of [[ax + nx, ay + ny], [ax - nx, ay - ny], [bx - nx, by - ny], [ax + nx, ay + ny], [bx - nx, by - ny], [bx + nx, by + ny]]) rp.push(p[0], 0.5, -p[1]);
      }
    }
    const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.Float32BufferAttribute(rp, 3)); rg.computeVertexNormals();
    const rmesh = new T.Mesh(rg, lam('#8a7766', { side: T.DoubleSide })); rmesh.receiveShadow = true; scene.add(rmesh);
  }

  async function buildBuildings(D, progress, tick) {
    const B = D.b;
    const c3 = new T.Color();
    const pal = PAL.map(c => new T.Color(c)), fun = FUN.map(c => new T.Color(c));
    NY.roofs = []; NY.bmeshes = [];
    let rnd = 12345; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    // split the city into ~1.2 km tiles so the GPU only draws (and shadows) what is on screen
    const CH = 1200, buckets = new Map();
    for (let bi = 0; bi < B.length; bi++) { const b = B[bi]; const k = Math.floor(b[4] / 2 / CH) + ',' + Math.floor(b[5] / 2 / CH); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(bi); }
    const mat = NY.buildingMat(false); NY.bmat = mat;
    let done = 0;
    for (const list of buckets.values()) {
      let nv = 0, ni = 0;
      for (const bi of list) { const n = B[bi][3]; nv += n * 2; ni += n * 6 + (n - 2) * 3; }
      const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3), seed = new Float32Array(nv), idx = new Uint32Array(ni);
      let vo = 0, io = 0;
      for (const bi of list) {
        const b = B[bi], n = b[3], top = b[1] / 2, base = b[2] / 2;
        const pts = NY.dec(b, 4, 4 + n * 2);
        const r = R();
        c3.copy(b[0] <= 9 && top < 30 && r < 0.05 ? fun[(bi * 7) % fun.length] : pal[b[0]]);
        const k = 0.88 + R() * 0.2; c3.r *= k; c3.g *= k; c3.b *= k;
        const s = R();
        let cx = 0, cy = 0;
        for (let i = 0; i < n; i++) {
          const [x, y] = pts[i]; cx += x; cy += y;
          pos.set([x, base, -y], (vo + i) * 3); pos.set([x, top, -y], (vo + n + i) * 3);
          col.set([c3.r * 0.82, c3.g * 0.82, c3.b * 0.82], (vo + i) * 3); col.set([c3.r, c3.g, c3.b], (vo + n + i) * 3);
          seed[vo + i] = s; seed[vo + n + i] = s;
        }
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          idx[io++] = vo + i; idx[io++] = vo + j; idx[io++] = vo + n + j;
          idx[io++] = vo + i; idx[io++] = vo + n + j; idx[io++] = vo + n + i;
        }
        const tri = T.ShapeUtils.triangulateShape(pts.map(([x, y]) => new T.Vector2(x, y)), []);
        for (const t of tri) { idx[io++] = vo + n + t[0]; idx[io++] = vo + n + t[1]; idx[io++] = vo + n + t[2]; }
        const want = (n - 2) * 3, got = tri.length * 3;
        for (let q = got; q < want; q++) idx[io++] = vo + n;
        cx /= n; cy /= n;
        if (top > 16 && top < 75 && b[0] >= 4 && R() < 0.14) NY.roofs.push([cx, cy, top]);
        vo += 2 * n;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      g.setAttribute('aSeed', new T.BufferAttribute(seed, 1));
      g.setIndex(new T.BufferAttribute(idx, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new T.Mesh(g, mat);
      m.castShadow = true; m.receiveShadow = true;
      scene.add(m); NY.bmeshes.push(m);
      done += list.length;
      progress(0.3 + 0.5 * done / B.length, 'Raising buildings… ' + done.toLocaleString()); await tick();
    }
    // water towers
    const wt = NY.roofs;
    const body = new T.CylinderGeometry(2.3, 2.3, 4.6, 10); body.translate(0, 4.3, 0);
    const roof = new T.ConeGeometry(2.6, 2.2, 10); roof.translate(0, 7.7, 0);
    const legs = new T.CylinderGeometry(1.6, 1.8, 2, 6); legs.translate(0, 1, 0);
    const tg = NY.merge([NY.part(body, [0.55, 0.36, 0.25]), NY.part(roof, [0.32, 0.25, 0.22]), NY.part(legs, [0.3, 0.3, 0.3])]);
    const im = new T.InstancedMesh(tg, lam('#ffffff', { vertexColors: true }), wt.length);
    const mm = new T.Matrix4();
    wt.forEach((r, i) => { mm.makeTranslation(r[0], r[2], -r[1]); im.setMatrixAt(i, mm); });
    im.castShadow = true; scene.add(im);
  }

  function boxPrism(x, y, w, d, h0, h1, topScale, rot45) {
    // returns geometry of a (tapered) box between h0..h1
    const g = new T.BufferGeometry();
    const hw = w / 2, hd = d / 2;
    const b = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    let t;
    if (rot45) { const s = topScale; t = [[0, -hd * s * 1.25], [hw * s * 1.25, 0], [0, hd * s * 1.25], [-hw * s * 1.25, 0]]; }
    else t = b.map(([a, c]) => [a * topScale, c * topScale]);
    const P = [];
    const V = (p, h) => P.push(x + p[0], h, -(y + p[1]));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if (rot45) {
        V(b[i], h0); V(b[j], h0); V(t[j], h1);
        V(b[i], h0); V(t[j], h1); V(t[i], h1);
      } else {
        V(b[i], h0); V(b[j], h0); V(t[j], h1);
        V(b[i], h0); V(t[j], h1); V(t[i], h1);
      }
    }
    V(t[0], h1); V(t[1], h1); V(t[2], h1); V(t[0], h1); V(t[2], h1); V(t[3], h1);
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    return g;
  }
  NY.boxPrism = boxPrism;

  function buildOverrides(D) {
    const pal = PAL.map(c => new T.Color(c));
    const geos = [];
    const add = (g, c, sd) => { g.userData.col = [c.r, c.g, c.b]; g.userData.seed = sd; geos.push(g); };
    const spires = [];
    for (const o of D.ov) {
      const c = pal[o.pal];
      if (o.tp === -1) { // One WTC: square base, rotated square top
        add(boxPrism(o.x, o.y, o.w, o.d, 0, 57, 1, false), new T.Color('#9aa7b2'), 0.3);
        add(boxPrism(o.x, o.y, o.w, o.d, 57, o.h, 0.56, true), c, 0.5);
        spires.push([o.x, o.y, o.h, o.h + o.sp, 1.3]);
      } else if (o.tp === -2) { // Chrysler
        const st = new T.Color('#cfd6dc');
        add(boxPrism(o.x, o.y, o.w, o.d, 0, 70, 1, false), new T.Color('#d9d2c4'), 0.2);
        add(boxPrism(o.x, o.y, o.w * 0.7, o.d * 0.7, 70, 210, 1, false), new T.Color('#e4ddcf'), 0.6);
        add(boxPrism(o.x, o.y, o.w * 0.5, o.d * 0.5, 210, 240, 0.85, false), st, 0.7);
        add(boxPrism(o.x, o.y, o.w * 0.42, o.d * 0.42, 240, 282, 0.2, false), st, 0.8);
        spires.push([o.x, o.y, 282, 319, 0.8]);
      } else {
        const tp = o.tp;
        if (tp > 0.3) { // stepped setbacks
          add(boxPrism(o.x, o.y, o.w, o.d, 0, o.h * 0.55, 1, false), c, o.h % 1);
          add(boxPrism(o.x, o.y, o.w * 0.85, o.d * 0.85, o.h * 0.55, o.h * 0.85, 1, false), c, 0.4);
          add(boxPrism(o.x, o.y, o.w * 0.7, o.d * 0.7, o.h * 0.85, o.h, 1 - tp * 0.5, false), c, 0.6);
        } else add(boxPrism(o.x, o.y, o.w, o.d, 0, o.h, 1 - tp, false), c, 0.5);
        if (o.sp) spires.push([o.x, o.y, o.h, o.h + o.sp, 1.2]);
      }
    }
    // ESB antenna: find tallest top near ESB
    const esb = NY.ll(40.74844, -73.98566);
    spires.push([esb[0], esb[1], 372, 443, 1.4]);
    // merge into one geometry with aSeed
    let n = 0; geos.forEach(g => n += g.attributes.position.count);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), sd = new Float32Array(n);
    let o2 = 0;
    for (const g of geos) {
      const c = g.attributes.position.count; pos.set(g.attributes.position.array, o2 * 3);
      for (let i = 0; i < c; i++) { col.set(g.userData.col, (o2 + i) * 3); sd[o2 + i] = g.userData.seed; }
      o2 += c;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('aSeed', new T.BufferAttribute(sd, 1));
    const m = new T.Mesh(g, NY.buildingMat(false)); m.castShadow = m.receiveShadow = true; scene.add(m); NY.ovMesh = m;
    const sm = lam('#d7dde2');
    NY.beacons = [];
    for (const [x, y, h0, h1, r] of spires) {
      const sg = new T.CylinderGeometry(r * 0.35, r, h1 - h0, 6); sg.translate(x, (h0 + h1) / 2, -y);
      const s = new T.Mesh(sg, sm); s.castShadow = true; scene.add(s);
      const bm = new T.Mesh(new T.SphereGeometry(2.2, 8, 6), new T.MeshBasicMaterial({ color: '#ff3b30' }));
      bm.position.set(x, h1, -y); scene.add(bm); NY.beacons.push(bm);
    }
    // Vessel
    const vs = NY.ll(40.75370, -74.00220);
    const vg = new T.CylinderGeometry(25, 8, 46, 12, 1, true); vg.translate(vs[0], 23, -vs[1]);
    const vm = new T.Mesh(vg, lam('#c4774a', { side: T.DoubleSide })); vm.castShadow = true; scene.add(vm);
  }

  function buildFill(D) {
    const F = D.fill, n = F.length / 5;
    const g = new T.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0);
    const pos = g.attributes.position.count;
    g.setAttribute('color', new T.Float32BufferAttribute(new Array(pos * 3).fill(1), 3));
    const m = new T.InstancedMesh(g, NY.buildingMat(true), n);
    const mm = new T.Matrix4(), q = new T.Quaternion(), s = new T.Vector3(), p = new T.Vector3(), c = new T.Color();
    const cols = ['#c8735d', '#b9876a', '#d8c7a3', '#e6dcc4', '#a56d57', '#cfb995', '#9fb3c4', '#ddd'].map(x => new T.Color(x));
    for (let i = 0; i < n; i++) {
      const x = F[i * 5], y = F[i * 5 + 1], w = F[i * 5 + 2], d = F[i * 5 + 3], h = F[i * 5 + 4];
      p.set(x, 0, -y); s.set(w, h, d); mm.compose(p, q, s); m.setMatrixAt(i, mm);
      c.copy(h > 45 ? cols[6 + (i % 2)] : cols[i % 6]); m.setColorAt(i, c);
    }
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); NY.fillMesh = m;
  }

  function buildBridges(D) {
    NY.bridges = [];
    const COL = { stone: '#c9b48e', blue: '#6f9bc9', red: '#c8553d', steel: '#a9b4bd', grey: '#9aa3ab' };
    for (const b of D.br) {
      const [ax, ay] = b.a, [bx, by] = b.b, L = Math.hypot(bx - ax, by - ay);
      const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy, ny = ux;
      const hAt = t => { const w0 = Math.max(0.02, b.w0 - 0.02), w1 = Math.min(0.98, b.w1 + 0.02); if (t < w0) return b.h * smooth(t / w0); if (t > w1) return b.h * smooth((1 - t) / (1 - w1)); return b.h; };
      const smooth = x => x * x * (3 - 2 * x);
      const N = 80, hw = b.w / 2; const P = [];
      const pt = (t, s, dh = 0) => [ax + ux * L * t + nx * s, hAt(t) + dh, -(ay + uy * L * t + ny * s)];
      for (let i = 0; i < N; i++) {
        const t0 = i / N, t1 = (i + 1) / N;
        const a1 = pt(t0, hw), a2 = pt(t0, -hw), b1 = pt(t1, hw), b2 = pt(t1, -hw);
        const a3 = pt(t0, hw, -3), a4 = pt(t0, -hw, -3), b3 = pt(t1, hw, -3), b4 = pt(t1, -hw, -3);
        P.push(...a1, ...a2, ...b2, ...a1, ...b2, ...b1); // deck top
        P.push(...a1, ...b1, ...b3, ...a1, ...b3, ...a3); // side
        P.push(...a2, ...a4, ...b4, ...a2, ...b4, ...b2);
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
      const deck = new T.Mesh(g, lam('#6b6e75', { side: T.DoubleSide })); deck.castShadow = deck.receiveShadow = true; scene.add(deck);
      const tc = COL[b.st] || '#aaa', tm = lam(tc);
      const isCant = b.n.startsWith('Queens');
      const th = b.h + (b.n.startsWith('George') ? 120 : isCant ? 30 : 50);
      const towers = isCant ? [b.t[0], (b.t[0] + b.t[1]) / 2 - 0.06, (b.t[0] + b.t[1]) / 2 + 0.06, b.t[1]] : b.t;
      for (const t of towers) {
        for (const s of [hw + 2, -hw - 2]) {
          const [x, , z] = pt(t, s);
          const tg = new T.BoxGeometry(b.n.startsWith('Brook') ? 8 : 5, th, b.n.startsWith('Brook') ? 10 : 5);
          tg.translate(0, th / 2 - 3, 0);
          const tw = new T.Mesh(tg, tm); tw.position.set(x, 0, z); tw.rotation.y = Math.atan2(ux, uy) * -1 + Math.PI / 2 * 0; tw.castShadow = true; scene.add(tw);
        }
        const [x, , z] = pt(t, 0);
        const cg = new T.BoxGeometry(b.w + 8, 6, 6); const cb = new T.Mesh(cg, tm);
        cb.position.set(x, th - 6, z); cb.rotation.y = Math.atan2(uy, ux); cb.castShadow = true; scene.add(cb);
      }
      if (!isCant) {
        const cm = new T.LineBasicMaterial({ color: tc });
        for (const s of [hw + 2, -hw - 2]) {
          const pts = []; const [t0, t1] = b.t;
          const topH = th - 3;
          for (let i = 0; i <= 60; i++) {
            const t = i / 60;
            let tt, h;
            const sa = Math.max(0, b.w0 - 0.03), sb = Math.min(1, b.w1 + 0.03);
            if (t < 0.2) { tt = sa + (t0 - sa) * (t / 0.2); h = hAt(sa) + 2 + (topH - hAt(sa) - 2) * (t / 0.2) ** 1.6; }
            else if (t > 0.8) { tt = t1 + (sb - t1) * ((t - 0.8) / 0.2); h = topH - (topH - hAt(sb) - 2) * ((t - 0.8) / 0.2) ** 0.6; }
            else { const u = (t - 0.2) / 0.6; tt = t0 + (t1 - t0) * u; h = b.h + 3 + (topH - b.h - 3) * (2 * u - 1) ** 2; }
            const [x, , z] = pt(tt, s); pts.push(new T.Vector3(x, h, z));
          }
          scene.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), cm));
        }
      }
      NY.bridges.push({ name: b.n, len: L, pt, hAt });
    }
    // Roosevelt Island tram towers + cable
    const [a, b2] = D.tram;
    const tm = lam('#7d8a96');
    for (const p of [a, b2]) { const g = new T.BoxGeometry(5, 76, 5); g.translate(p[0], 38, -p[1]); const m = new T.Mesh(g, tm); m.castShadow = true; scene.add(m); }
    scene.add(new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(a[0], 74, -a[1]), new T.Vector3(b2[0], 74, -b2[1])]), new T.LineBasicMaterial({ color: '#555' })));
  }

  function buildLiberty(D) {
    const [x, y] = D.liberty;
    const g = [];
    const fort = new T.CylinderGeometry(42, 46, 9, 11); fort.translate(0, 4.5, 0); g.push(NY.part(fort, [0.82, 0.76, 0.64]));
    const ped = new T.BoxGeometry(20, 38, 20); ped.translate(0, 9 + 19, 0); g.push(NY.part(ped, [0.86, 0.8, 0.68]));
    const body = new T.CylinderGeometry(3.5, 7, 34, 10); body.translate(0, 47 + 17, 0); g.push(NY.part(body, [0.44, 0.72, 0.62]));
    const head = new T.SphereGeometry(3.6, 10, 8); head.translate(0, 84, 0); g.push(NY.part(head, [0.44, 0.72, 0.62]));
    const crown = new T.ConeGeometry(4.5, 3, 7); crown.translate(0, 87.5, 0); g.push(NY.part(crown, [0.44, 0.72, 0.62]));
    const arm = new T.CylinderGeometry(1.2, 1.4, 14, 6); arm.translate(4.5, 86, 0); g.push(NY.part(arm, [0.44, 0.72, 0.62]));
    const torch = new T.ConeGeometry(2.2, 4, 8); torch.rotateX(Math.PI); torch.translate(4.5, 95, 0); g.push(NY.part(torch, [0.98, 0.78, 0.25]));
    const m = new T.Mesh(NY.merge(g), lam('#fff', { vertexColors: true }));
    m.position.set(x, 0, -y); m.castShadow = true; scene.add(m);
    const isl = new T.CylinderGeometry(120, 130, 8, 24); isl.translate(x, -4, -y);
    const im = new T.Mesh(isl, lam('#86c56a')); im.receiveShadow = true; scene.add(im);
  }

  function buildAirports() {
    const rw = (a, b, w) => {
      const A = NY.ll(...a), B = NY.ll(...b); const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const g = new T.BoxGeometry(L, 0.6, w); const m = new T.Mesh(g, lam('#55585f'));
      m.position.set((A[0] + B[0]) / 2, 0.3, -(A[1] + B[1]) / 2); m.rotation.y = Math.atan2(B[1] - A[1], B[0] - A[0]); m.receiveShadow = true; scene.add(m);
    };
    rw([40.7693, -73.8846], [40.7857, -73.8698], 45); // LGA 4/22
    rw([40.7823, -73.8786], [40.7707, -73.8577], 45); // LGA 13/31
  }

  function inPoly(x, y, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  NY.inPoly = inPoly;

  function buildTrees(D) {
    const month = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric' }).format(new Date()) - 1;
    const autumn = month >= 9 && month <= 10, winter = month === 11 || month <= 1;
    const pal = autumn ? ['#ff9f43', '#ff6b5b', '#ffd04f', '#8fd46a', '#6cc457', '#f7884a'] : winter ? ['#c7b59a', '#b8a58a', '#5fae6e', '#d2c3a8'] : ['#6cc457', '#83d66a', '#58b85a', '#9be27a'];
    let rnd = 777; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    const TR = D.tr, pts = [];
    for (let i = 0; i < TR.length; i += 3) pts.push([TR[i] / 2, TR[i + 1] / 2, TR[i + 2] / 20]);
    const trunk = new T.CylinderGeometry(0.5, 0.7, 4, 4, 1, true); trunk.translate(0, 2, 0);
    const crown = new T.DodecahedronGeometry(3.7, 0); crown.translate(0, 6.3, 0);
    const tg = NY.merge([NY.part(trunk, [0.45, 0.33, 0.25]), NY.part(crown, [1, 1, 1])]);
    const mm = new T.Matrix4(), q = new T.Quaternion(), s = new T.Vector3(), p = new T.Vector3(), c = new T.Color(), e = new T.Euler();
    const pc = pal.map(x => new T.Color(x));
    const tmat = lam('#fff', { vertexColors: true });
    const CH = 800, buckets = new Map();
    for (const t of pts) { const k = Math.floor(t[0] / CH) + ',' + Math.floor(t[1] / CH); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(t); }
    NY.treeMeshes = [];
    for (const [k, list] of buckets) {
      const [cx, cy] = k.split(',').map(v => (+v + 0.5) * CH);
      const geo = tg.clone(); geo.boundingSphere = new T.Sphere(new T.Vector3(cx, 5, -cy), CH * 0.75);
      const im = new T.InstancedMesh(geo, tmat, list.length);
      list.forEach((t, i) => {
        p.set(t[0], 0, -t[1]); s.setScalar(t[2] * 1.15); e.set(0, R() * 6, 0); q.setFromEuler(e); mm.compose(p, q, s); im.setMatrixAt(i, mm);
        c.copy(pc[Math.floor(R() * pc.length)]); im.setColorAt(i, c);
      });
      im.castShadow = true; scene.add(im); NY.treeMeshes.push(im);
    }
    NY.treeCount = pts.length;
  }

  return NY;
})();
