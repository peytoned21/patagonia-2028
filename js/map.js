/* The 3D relief map. Real elevation (ETOPO5 + Natural Earth), carved with a river-erosion pass; heights exaggerated about 3x. */
import * as T from 'three';
import { Line2 } from './Line2.js';
import { LineGeometry } from './LineGeometry.js';
import { LineMaterial } from './LineMaterial.js';

const stage = document.getElementById('stage'), cv = document.getElementById('gl'), lab = document.getElementById('labels');
const OY = -5500, ZX = 3.1, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const J = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
const wz = y => -(y - OY);

async function boot() {
  const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  R.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, 2, 9000);
  scene.fog = new T.Fog('#cfe6e6', 600, 2400);
  const sea = new T.Mesh(new T.PlaneGeometry(16000, 16000), new T.MeshBasicMaterial({ color: '#143f52' }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -3; scene.add(sea);
  const grids = {}, mats = [], zoomU = { value: 0 };
  // Sun: direction and colour for the lit and shaded slopes. Set per day from the date, latitude and a chosen clock time.
  const LU = { uSun: { value: new T.Vector3(-.6, .5, -.62).normalize() }, uLit: { value: new T.Vector3(1.06, 1.03, .98) }, uShd: { value: new T.Vector3(.86, .9, .97) } };
  const LT = { sun: LU.uSun.value.clone(), lit: LU.uLit.value.clone(), shd: LU.uShd.value.clone(), on: false };
  const HOUR = { 1: 19.9, 2: 10, 3: 13, 4: 7.45, 5: 17.5, 6: 16, 7: 9.5, 8: 17, 9: 19.2, 10: 12, 11: 15, 12: 14, 13: 11.5, 14: 13.5, 15: 20.6, 16: 9 };
  const lit = document.getElementById('lit'), mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function light(n, lat) {
    let dir = [-.6, .5, -.62], s = .8;
    if (n) { const doy = 7 + n, dec = -23.44 * Math.cos(2 * Math.PI / 365 * (doy + 10)) * Math.PI / 180, phi = lat * Math.PI / 180, H = (HOUR[n] + 3 - 70 / 15 - .15 - 12) * 15 * Math.PI / 180;
      const e = -Math.cos(dec) * Math.sin(H), no = Math.cos(phi) * Math.sin(dec) - Math.sin(phi) * Math.cos(dec) * Math.cos(H), u = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H);
      const el = Math.asin(Math.max(-1, Math.min(1, u))) * 180 / Math.PI; s = Math.min(1, Math.max(0, (el - 3) / 27)); s = s * s * (3 - 2 * s); dir = [e, Math.max(.06, u), -no]; }
    LT.sun.set(...dir).normalize(); LT.lit.set(...mix3([1.3, .93, .64], [1.06, 1.03, .98], s)); LT.shd.set(...mix3([.48, .54, .8], [.86, .9, .97], s)); LT.on = true;
    if (lit) { const h = HOUR[n]; lit.textContent = n ? `Lit as at ${Math.floor((h + 11) % 12) + 1}:${String(Math.round(h % 1 * 60)).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` : ''; }
    need();
  }
  const loadTex = u => new Promise((ok, no) => new T.TextureLoader().load(u, t => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); ok(t); }, undefined, no));

  function build(name, g, tex, fade) {
    const top = name !== 'span';
    const raw = Uint8Array.from(atob(g.z), c => c.charCodeAt(0)), H = new Uint16Array(raw.buffer);
    const [x0, x1, y0, y1] = g.box, W = g.w, N = g.h, pos = new Float32Array(W * N * 3), uv = new Float32Array(W * N * 2), col = new Float32Array(W * N * 4);
    grids[name] = { ...g, H };
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < W; i++, k++) {
      const u = i / (W - 1), v = j / (N - 1), x = x0 + (x1 - x0) * u, y = y1 - (y1 - y0) * v;
      let h = H[k] / 1000 * ZX, a = 1;
      { const e = Math.min(x - x0, x1 - x, y - y0, y1 - y); a = Math.min(1, Math.max(0, e / fade)); a = a * a * (3 - 2 * a); }
      pos[k * 3] = x; pos[k * 3 + 1] = h - (top ? 0 : .8); pos[k * 3 + 2] = wz(y); uv[k * 2] = u; uv[k * 2 + 1] = 1 - v;
      col[k * 4] = col[k * 4 + 1] = col[k * 4 + 2] = 1; col[k * 4 + 3] = a;
    }
    const idx = new Uint32Array((W - 1) * (N - 1) * 6);
    for (let j = 0, k = 0; j < N - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('uv', new T.BufferAttribute(uv, 2)); geo.setAttribute('color', new T.BufferAttribute(col, 4)); geo.setIndex(new T.BufferAttribute(idx, 1)); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new T.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: top }); mats.push(m);
    m.onBeforeCompile = sh => { // sun on the slopes, plus fine grain that fades in up close
      sh.uniforms.uZ = zoomU; Object.assign(sh.uniforms, LU); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW; varying vec3 vN; uniform float uZ; uniform vec3 uSun; uniform vec3 uLit; uniform vec3 uShd;
float hs(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
float rg(vec2 p){float a=0.,w=.5;for(int i=0;i<4;i++){a+=w*(1.-abs(vn(p)*2.-1.));p=mat2(1.6,1.2,-1.2,1.6)*p;w*=.5;}return a;}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{ vec3 c0=diffuseColor.rgb; float water=smoothstep(.02,.10,min(c0.g,c0.b)-c0.r)*step(c0.r,.22); vec2 q=mod(vW.xz,512.); float n=rg(q*.55), m=rg(q*.55+vec2(.16,.16)); float k=clamp((n-m)*1.25,-.16,.16)+(vn(q*2.3)-.5)*.05; diffuseColor.rgb*=1.+k*uZ*(1.-water)*${top ? '1.' : '0.'}; float sf=dot(normalize(vN),uSun)-uSun.y; diffuseColor.rgb*=mix(uShd,uLit,smoothstep(-.2,.2,sf)); }`); };
    const mesh = new T.Mesh(geo, m); mesh.renderOrder = top ? 2 : 1; scene.add(mesh); need();
  }
  function hAt(x, y) {
    for (const n of ['south', 'north', 'span']) { const g = grids[n]; if (!g) continue; const [x0, x1, y0, y1] = g.box; if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const fx = (x - x0) / (x1 - x0) * (g.w - 1), fy = (y1 - y) / (y1 - y0) * (g.h - 1), i = Math.min(g.w - 2, fx | 0), j = Math.min(g.h - 2, fy | 0), u = fx - i, v = fy - j, k = j * g.w + i, H = g.H;
      return ((H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + g.w] * (1 - u) + H[k + g.w + 1] * u) * v) / 1000 * ZX; }
    return 0;
  }

  let W = 1, Hh = 1, dirty = 3, hero = false, day = 0, variant = false, tw = null, grow = 1, growT = 0, labels = [], tint = new T.Color('#fff'), tintTo = new T.Color('#fff');
  const S = { x: -30, z: 60, d: 1500, az: 0, p: .9 }, need = () => { dirty = Math.max(dirty, 2); };
  const route = {}, lines = new T.Group(); lines.renderOrder = 9; scene.add(lines);
  let data;
  function drape(pts, lift = .5) { const o = []; for (let i = 0; i < pts.length - 1; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2.2)); for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; o.push(x, hAt(x, y) + lift, wz(y)); } } const e = pts[pts.length - 1]; o.push(e[0], hAt(e[0], e[1]) + lift, wz(e[1])); return o; }
  function arc(a, b) { const o = [], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let i = 0; i <= 60; i++) { const t = i / 60, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; o.push(x, Math.sin(Math.PI * t) * L * .16 + 3, wz(y)); } return o; }
  function mk(arr, color, w, op, dash) { const g = new LineGeometry(); g.setPositions(arr); const m = new LineMaterial({ color, linewidth: w, transparent: true, opacity: op, depthTest: false, fog: false, dashed: !!dash, dashSize: 26, gapSize: 16 }); m.resolution.set(W, Hh); const l = new Line2(g, m); if (dash) l.computeLineDistances(); l.frustumCulled = false; return l; }
  function drawRoute() {
    for (const c of [...lines.children]) { c.geometry.dispose(); c.material.dispose(); lines.remove(c); }
    const sp = window.TRIP.split; grown = null;
    const SCL = [36.5, -3705], pt = k => data.pts[k];
    const add = (arr, active, dash) => { if (active) { lines.add(mk(arr, '#0c2a36', 7.5, .5, 0)); const l = mk(arr, '#ffffff', 4, 1, dash); lines.add(l); if (!dash) grown = [lines.children[lines.children.length - 2], l]; } else lines.add(mk(arr, '#ffffff', day ? 1.6 : 3, day ? .55 : .95, dash)); };
    const order = window.TRIP.days.map(d => d.n);
    for (const n of order) { if (n === day) continue; const key = variant && sp[n] ? sp[n].leg : String(n); if (data.legs[key]) add(drape(data.legs[key]), false); }
    if (!day || day === 5) { add(arc(pt('CJC'), SCL), day === 5, 1); add(arc(SCL, pt('BBA')), day === 5, 1); }
    if (day === 16) add(arc(pt('USH'), [560, -3900]), true, 1);
    if (day) { const key = variant && sp[day] ? sp[day].leg : String(day); if (data.legs[key]) add(drape(data.legs[key]), true); }
    need();
  }
  let grown = null;

  const proj = new T.Vector3();
  function setLabels(list) { lab.textContent = ''; labels = list.map(([k, t, big], i) => { const p = data.pts[k] || k, e = document.createElement('div'); e.className = 'lb'; const s = document.createElement('span'); s.textContent = t; e.append(s); lab.append(e); return { x: p[0], y: p[1], e, w: 0, t }; }); }
  function place() {
    const used = [];
    for (const l of labels) {
      proj.set(l.x, hAt(l.x, l.y) + 1, wz(l.y)).project(cam);
      const x = (proj.x + 1) / 2 * W, y = (1 - proj.y) / 2 * Hh; if (!l.w) l.w = l.e.firstChild.offsetWidth + 6;
      let vis = proj.z < 1 && x > -10 && x < W + 10 && y > pad.t + 8 && y < Hh - 4, flip = x + l.w + 16 > W;
      const bx = flip ? x - l.w - 12 : x + 8, box = [bx, y - 14, bx + l.w, y + 12];
      if (vis) { for (const u of used) if (box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1]) { vis = 'dot'; break; } }
      l.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; l.e.classList.toggle('off', !vis); l.e.classList.toggle('dot', vis === 'dot'); l.e.classList.toggle('flip', flip);
      if (vis === true) used.push(box);
    }
  }
  let pad = { t: 0 };
  function fit(b, p, margin = 1.22) { // box in km, pitch => camera distance
    const w = Math.max(b[1] - b[0], 95) * margin, h = Math.max(b[3] - b[2], 95) * margin, tn = Math.tan(cam.fov / 2 * Math.PI / 180), asp = W / Math.max(1, Hh - pad.t);
    return Math.max(w / (2 * tn * asp), h * Math.sin(p) / (2 * tn) + h * Math.cos(p) * .5) * Hh / Math.max(1, Hh - pad.t);
  }
  function view(b, p = .92, az = 0, m) { return { x: (b[0] + b[1]) / 2, z: wz((b[2] + b[3]) / 2), d: fit(b, p, m), az, p }; }
  function go(to, ms = 1700) {
    if (still || !ms) { Object.assign(S, to); tw = null; need(); return; }
    const f = { ...S }, far = Math.hypot(to.x - f.x, to.z - f.z); tw = { f, to, t0: performance.now(), ms: ms + Math.min(1600, far * .7), bump: Math.max(0, far * .75 - Math.max(f.d, to.d) * .4) }; need();
  }
  const bbox = pts => { const b = [1e9, -1e9, 1e9, -1e9]; for (const [x, y] of pts) { b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y); } return b; };
  const TINT = {}, AZ = { 3: -.25, 4: .15, 6: .3, 7: .35, 8: -.2, 9: .12, 10: .45, 11: -.12, 12: .4, 13: .5, 14: -.2, 15: .25, 16: 0 };
  function sky(zone) { const s = window.TRIP.sky[zone]; stage.style.background = `linear-gradient(${s[0]},${s[1]} 45%,${s[1]})`; fogTo.set(s[1]); need(); }
  const fogTo = new T.Color('#cfe6e6');

  const api = {
    ready: false,
    overview(ms) { light(0); hero = false; day = 0; api.cur = () => api.overview(0); sky('lake'); tintTo.set('#fff'); drawRoute(); setLabels([['SPA', 'San Pedro de Atacama', 1], ['TRQ', 'Marble Caves', 1], ['CHA', 'El Chaltén', 1], ['BASE', 'The towers', 1], ['PDEL', 'Strait of Magellan', 1], ['USH', 'Ushuaia', 1]]); go(view([-260, 420, -6130, -2450], 1.02, 0, 1.08), ms); },
    hero() { light(0); hero = true; day = 0; api.cur = () => api.hero(); sky('lake'); tintTo.set('#fff'); drawRoute(); setLabels(W > 700 ? [['TRQ', 'Marble Caves', 1], ['CHA', 'El Chaltén', 1], ['BASE', 'The towers', 1], ['PDEL', 'Strait of Magellan', 1], ['USH', 'Ushuaia', 1]] : [['TRQ', 'Marble Caves', 1], ['CHA', 'El Chaltén', 1], ['USH', 'Ushuaia', 1]]);
      const wide = W / Hh > 1.1; Object.assign(S, wide ? { x: 20, z: wz(-5640), d: 1230, az: -.42, p: .66 } : { x: 52, z: wz(-5665), d: 2020, az: -.2, p: .8 }); base = { ...S }; pad.t = W > 700 ? 200 : Hh * .4; tw = null; need(); },
    day(n, split, ms) {
      pad.t = 0; hero = false; day = n; variant = split; api.cur = () => api.day(n, split, 0); const d = window.TRIP.days[n - 1], v = split && window.TRIP.split[n] || {}; sky(v.zone || d.zone); tintTo.set(TINT[n] || '#fff'); drawRoute();
      setLabels((v.pts || d.pts).map(p => [...p, 1])); grow = still ? 1 : 0; growT = performance.now() + (still ? 0 : 900);
      const leg = data.legs[v.leg || n]; let b = n === 5 ? [-330, 420, -5200, -2450] : n === 16 ? [-160, 330, -6120, -5700] : bbox(leg);
      light(n, (n === 5 ? -45.6 : (b[2] + b[3]) / 2 / 111)); go(view(b, n === 5 ? 1.0 : (b[1] - b[0] + b[3] - b[2] > 500 ? .92 : .78), AZ[n] || 0, 1.3), ms); if (n === 5) setLabels([['CJC', 'Calama', 1], [[36.5, -3705], 'Santiago', 1], ['BBA', 'Balmaceda', 1], ['COY', 'Coyhaique', 0]]);
    },
    resize() { const r = stage.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return; if (Math.abs(r.width - W) < 1 && Math.abs(r.height - Hh) < 1) return; const wasW = W; W = r.width; Hh = r.height; R.setSize(W, Hh, false); cam.aspect = W / Hh; cam.updateProjectionMatrix(); lines.children.forEach(l => l.material.resolution.set(W, Hh)); if (api.cur && api.ready) { if (!hero || Math.abs(wasW - W) > 2) api.cur(); } need(); },
    zoom(k) { S.d = Math.min(3800, Math.max(90, S.d * k)); tw = null; need(); }
  };
  let base = { ...S };
  // own gestures: one finger pans, two pinch and turn, wheel zooms, right-drag turns
  const P = new Map(); let g0 = null;
  const pan = (dx, dy) => { const k = S.d * 2 * Math.tan(cam.fov / 2 * Math.PI / 180) / Hh, c = Math.cos(S.az), s = Math.sin(S.az), y = dy / Math.sin(S.p); S.x -= (dx * c + y * s) * k; S.z -= (-dx * s + y * c) * k; S.x = Math.min(700, Math.max(-600, S.x)); S.z = Math.min(900, Math.max(-3500, S.z)); };
  cv.addEventListener('pointerdown', e => { if (hero) return; cv.setPointerCapture(e.pointerId); P.set(e.pointerId, [e.clientX, e.clientY, e.button]); g0 = null; tw = null; });
  cv.addEventListener('pointermove', e => { const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
    if (P.size === 1) { if (p[2] === 2 || e.shiftKey) { S.az -= dx * .005; S.p = Math.min(1.45, Math.max(.4, S.p + dy * .004)); } else pan(dx, dy); }
    else { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), t = Math.atan2(a[1] - b[1], a[0] - b[0]), m = (a[1] + b[1]) / 2; if (g0) { S.d = Math.min(3800, Math.max(90, S.d * g0.d / d)); let q = t - g0.t; if (Math.abs(q) < 1) S.az += q; S.p = Math.min(1.45, Math.max(.4, S.p + (m - g0.m) * .002)); } g0 = { d, t, m }; }
    need(); });
  for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, e => { P.delete(e.pointerId); g0 = null; });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => { if (hero) return; e.preventDefault(); api.zoom(Math.exp(e.deltaY * .0012)); }, { passive: false });
  cv.addEventListener('keydown', e => { const k = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (k) { pan(...k); tw = null; need(); e.preventDefault(); } if (e.key === '+' || e.key === '=') api.zoom(.8); if (e.key === '-') api.zoom(1.25); });

  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || stage.offsetParent === null && getComputedStyle(stage).display === 'none') return;
    if (tw) { const t = Math.min(1, (now - tw.t0) / tw.ms), e = ease(t); for (const k of ['x', 'z', 'az', 'p']) S[k] = tw.f[k] + (tw.to[k] - tw.f[k]) * e; S.d = Math.exp(Math.log(tw.f.d) * (1 - e) + Math.log(tw.to.d) * e) + Math.sin(Math.PI * e) * tw.bump; if (t >= 1) tw = null; dirty = 2; }
    else if (hero && !still && scrollY < innerHeight && now - last > 32) { const t = now / 1000; S.az = base.az + Math.sin(t * .09) * .07; S.x = base.x + Math.sin(t * .07) * 14; S.d = base.d * (1 + Math.sin(t * .05) * .03); dirty = 1; }
    if (grow < 1 && now > growT) { grow = Math.min(1, (now - growT) / 1500); dirty = 2; }
    if (scene.fog.color.getHex() !== fogTo.getHex()) { scene.fog.color.lerp(fogTo, still ? 1 : .08); dirty = Math.max(dirty, 1); if (Math.abs(scene.fog.color.r - fogTo.r) + Math.abs(scene.fog.color.g - fogTo.g) + Math.abs(scene.fog.color.b - fogTo.b) < .01) scene.fog.color.copy(fogTo); }
    if (tint.getHex() !== tintTo.getHex()) { tint.lerp(tintTo, still ? 1 : .06); if (Math.abs(tint.g - tintTo.g) + Math.abs(tint.b - tintTo.b) < .01) tint.copy(tintTo); mats.forEach(m => m.color.copy(tint)); dirty = Math.max(dirty, 1); }
    if (LT.on) { const k = still ? 1 : .07, a = LU.uSun.value, b = LU.uLit.value, c = LU.uShd.value; a.lerp(LT.sun, k).normalize(); b.lerp(LT.lit, k); c.lerp(LT.shd, k); if (a.distanceTo(LT.sun) + b.distanceTo(LT.lit) + c.distanceTo(LT.shd) < .004) { a.copy(LT.sun); b.copy(LT.lit); c.copy(LT.shd); LT.on = false; } dirty = Math.max(dirty, 1); }
    if (dirty <= 0) return; dirty--; last = now;
    if (grown) for (const l of grown) { const n = l.geometry.attributes.instanceStart.count; l.geometry.instanceCount = Math.max(0, Math.round(n * (grow < 1 ? ease(grow) : 1))); }
    const cy = Math.sin(S.p) * S.d, r = Math.cos(S.p) * S.d; cam.position.set(S.x + Math.sin(S.az) * r, cy, S.z + Math.cos(S.az) * r); cam.lookAt(S.x, 0, S.z);
    cam.near = Math.max(1, S.d * .08); cam.far = S.d * 7 + 1200; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); scene.fog.near = S.d * 1.25; scene.fog.far = S.d * 3.6 + 200;
    zoomU.value = Math.min(1, Math.max(0, (900 - S.d) / 550)); R.render(scene, cam); place();
  }
  window.TripMap = api;
  api.debug = { S, render: () => { dirty = 2; } };
  // show the southern relief first, then the rest
  const [d, s, st] = await Promise.all([J('data/route.json'), J('data/south.json'), loadTex('img/south.jpg')]); data = d;
  build('south', s, st, 55); api.resize(); api.ready = true; stage.classList.add('on'); dispatchEvent(new Event('mapready')); requestAnimationFrame(frame);
  const [n, nt, p, pt] = await Promise.all([J('data/north.json'), loadTex('img/north.jpg'), J('data/span.json'), loadTex('img/span.jpg')]);
  build('north', n, nt, 22); build('span', p, pt, 160); if (api.cur) { const S0 = { ...S }, t0 = tw; drawRoute(); Object.assign(S, S0); tw = t0; } api.full = true; need();
  new ResizeObserver(() => api.resize()).observe(stage);
}
boot().catch(e => { console.warn('map', e); stage.classList.add('flat'); });
