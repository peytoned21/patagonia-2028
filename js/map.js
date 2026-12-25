/* The relief map. Real elevation (ETOPO5 + Natural Earth), carved with a river-erosion pass; heights exaggerated about 3x.
   Two drawings share one set of labels and one route: the 3D map (boot) and, where WebGL is missing, a flat one on a 2D canvas (flat). */
import * as T from 'three';
import { Line2 } from './Line2.js';
import { LineGeometry } from './LineGeometry.js';
import { LineMaterial } from './LineMaterial.js';

const stage = document.getElementById('stage'), lab = document.getElementById('labels');
let cv = document.getElementById('gl');
const OY = -5500, ZX = 3.1, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const J = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
const wz = y => -(y - OY);
const FAR = [-1700, 4300, -6900, 1500]; // img/far.jpg: the whole continent, plain, under the detailed pieces
const SCL = [36.5, -3705];

/* ---------- shared by both drawings ---------- */
let W = 1, Hh = 1, data = null, labels = [], obst = [], P = () => [0, 0, false];
const pad = { t: 0, b: 0 };
const SIDE = new Set(['1', '2', '3', '4', '7', '10', '13']); // out-and-back days: drawn only on their own day once you are looking at one day
const DASH = { g: [9, 6], m: [2.5, 5], t: [4, 4.5], b: [4, 4.5] }; // screen pixels at the day's framing. Solid is paved, dashes gravel, dots a mix; t is a trail, b a boat
const WIDE = { t: 3, b: 3 };
const legKey = (n, variant) => variant && window.TRIP.split[n] ? window.TRIP.split[n].leg : String(n);
const stopsOf = (n, variant) => { const d = window.TRIP.days[n - 1], v = variant && window.TRIP.split[n] || {}; return v.pts || d.pts; };
const bbox = pts => { const b = [1e9, -1e9, 1e9, -1e9]; for (const [x, y] of pts) { b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y); } return b; };
const dayBox = (n, leg) => n === 5 ? [-330, 420, -5200, -2450] : n === 16 ? [-160, 330, -6120, -5700] : bbox(leg);
const NEAR = { 10: 64 }, LOW = { 10: .68, 13: .7 }; // the two walks: a tighter frame and a lower camera, so Fitz Roy and the towers stand up

/* One day's line, cut at its stops so each stretch can be drawn as its surface. Returns [{ pts, s }]. */
function parts(key, stops) {
  const leg = data.legs[key], R = window.TRIP.road, code = R.surf[key] || (R.path || {})[key];
  if (!leg) return [];
  if (!code || !stops || code.length !== stops.length - 1) return [{ pts: leg, s: 'p' }];
  let at = 0; const ix = stops.map(([k]) => { const p = data.pts[k]; let b = at, bd = 1e9; for (let i = at; i < leg.length; i++) { const d = Math.hypot(leg[i][0] - p[0], leg[i][1] - p[1]); if (d < bd - 1e-6) { bd = d; b = i; } } at = b; return b; });
  ix[0] = 0; const end = ix[ix.length - 1];
  // a tail that only walks back over the way out is left off, or its dashes would fill the gaps
  const back = leg.slice(end + 1).every(q => leg.slice(0, end + 1).some(p => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.5));
  if (!back) ix[ix.length - 1] = leg.length - 1;
  const out = [];
  for (let i = 0; i < code.length; i++) { if (ix[i + 1] <= ix[i]) continue; const pts = leg.slice(ix[i], ix[i + 1] + 1), last = out[out.length - 1]; if (last && last.s === code[i]) last.pts.push(...pts.slice(1)); else out.push({ pts, s: code[i] }); }
  return out.length ? out : [{ pts: leg, s: 'p' }];
}

/* Stops carry what matters at the wheel: fuel, fuel that may be dry, a border post, the ferry. */
function kindOf(k) { const R = window.TRIP.road, m = R.mark[k], f = R.fuel[k]; return m === 'Ferry' ? 'ferry' : m === 'Border' ? 'border' : f ? (/dry|sometimes/i.test(f) ? 'fuel warn' : 'fuel') : ''; }
function setLabels(list, icons) {
  lab.textContent = '';
  labels = list.map(([k, t]) => { const p = data.pts[k] || k, e = document.createElement('div'), kind = icons && typeof k === 'string' ? kindOf(k) : ''; e.className = 'lb' + (kind ? ' k ' + kind.split(' ').map(c => 'k-' + c).join(' ') : ''); const s = document.createElement('span'); s.textContent = t; e.append(s); lab.append(e); return { x: p[0], y: p[1], e, s, w: 0, kind }; });
}
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
function place() {
  const used = [], on = [];
  for (const l of labels) {
    const [x, y, ok] = P(l.x, l.y), r = l.kind ? 12 : 7; if (!l.w) l.w = l.s.offsetWidth + 6;
    let vis = ok && x > -10 && x < W + 10 && y > pad.t + 8 && y < Hh - 4 - pad.b * .9;
    if (vis) for (const o of obst) if (x > o[0] && x < o[2] && y > o[1] && y < o[3]) { vis = false; break; }
    l.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; l.e.classList.toggle('off', !vis);
    if (vis) { on.push([l, x, y, r]); used.push([x - r, y - r, x + r, y + r, l]); }
  }
  // the name goes right of its stop, else left, above or below; if nothing is free the stop stays as a mark
  for (const [l, x, y, r] of on) {
    const w = l.w, g = r + 3; let pick = null;
    for (const [ox, oy] of [[g, -13], [-g - w, -13], [-w / 2, -r - 26], [-w / 2, r]]) {
      const b = [x + ox, y + oy + 2, x + ox + w, y + oy + 24, l]; if (b[0] < 2 || b[2] > W - 2 || b[1] < pad.t + 2) continue;
      if (obst.some(o => hit(b, o)) || used.some(u => u[4] !== l && hit(b, u))) continue; pick = [ox, oy, b]; break;
    }
    l.e.classList.toggle('dot', !pick); if (pick) { l.s.style.left = pick[0].toFixed(0) + 'px'; l.s.style.top = pick[1].toFixed(0) + 'px'; used.push(pick[2]); }
  }
}
/* While the trip plays, a caption covers the foot of the map and a photo its corner: keep the route and its names clear of both. */
function measure() {
  obst = []; pad.b = 0; if (!document.body.classList.contains('v-play')) return;
  const s = stage.getBoundingClientRect(), pt = document.querySelector('#play .pt'), pi = document.querySelector('#play .pi');
  if (pt) { const r = pt.getBoundingClientRect(); pad.b = Math.max(0, Math.min(Hh * .5, s.bottom - r.top + 14)); }
  if (pi) { const r = pi.getBoundingClientRect(); if (r.height > 4) obst.push([r.left - s.left - 8, r.top - s.top - 8, r.right - s.left + 8, r.bottom - s.top + 8]); }
}
const OVER = [['SPA', 'San Pedro de Atacama'], ['TRQ', 'Marble Caves'], ['CHA', 'El Chaltén'], ['BASE', 'The towers'], ['PDEL', 'Strait of Magellan'], ['USH', 'Ushuaia']];
const dayLabels = (n, variant) => n === 5 ? [['CJC', 'Calama'], [SCL, 'Santiago'], ['BBA', 'Balmaceda'], ['COY', 'Coyhaique']] : [...stopsOf(n, variant), ...((window.TRIP.road.pin || {})[legKey(n, variant)] || [])];
function sky(zone) { const s = window.TRIP.sky[zone]; stage.style.background = `linear-gradient(${s[0]},${s[1]} 45%,${s[1]})`; return s[1]; }

/* ---------- the 3D map ---------- */
async function boot() {
  const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  R.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, 2, 9000);
  scene.fog = new T.Fog('#cfe6e6', 600, 2400);
  const DEEP = new T.Color('#103547'), sea = new T.Mesh(new T.PlaneGeometry(16000, 16000), new T.MeshBasicMaterial({ color: DEEP })); // open ocean, the colour the map pictures fade to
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
      pos[k * 3] = x; pos[k * 3 + 1] = top ? h : h * a - .8; /* the wide piece sinks into the flat continent as it fades */ pos[k * 3 + 2] = wz(y); uv[k * 2] = u; uv[k * 2 + 1] = 1 - v;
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
  // The rest of South America, flat and plain, so the detailed strip never ends in a straight edge
  let farM = null; const flatLit = new T.Color();
  function underlay(tex) { const m = farM = new T.MeshBasicMaterial({ map: tex }); const p = new T.Mesh(new T.PlaneGeometry(FAR[1] - FAR[0], FAR[3] - FAR[2]), m); p.rotation.x = -Math.PI / 2; p.position.set((FAR[0] + FAR[1]) / 2, -1.9, wz((FAR[2] + FAR[3]) / 2)); p.renderOrder = 0; scene.add(p); need(); }
  function hAt(x, y) {
    for (const n of ['south', 'north', 'span']) { const g = grids[n]; if (!g) continue; const [x0, x1, y0, y1] = g.box; if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const fx = (x - x0) / (x1 - x0) * (g.w - 1), fy = (y1 - y) / (y1 - y0) * (g.h - 1), i = Math.min(g.w - 2, fx | 0), j = Math.min(g.h - 2, fy | 0), u = fx - i, v = fy - j, k = j * g.w + i, H = g.H;
      return ((H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + g.w] * (1 - u) + H[k + g.w + 1] * u) * v) / 1000 * ZX; }
    return 0;
  }

  let dirty = 3, hero = false, day = 0, variant = false, tw = null, grow = 1, growT = 0, tint = new T.Color('#fff'), tintTo = new T.Color('#fff'), dashK = 1;
  const S = { x: -30, z: 60, d: 1500, az: 0, p: .9 }, need = () => { dirty = Math.max(dirty, 2); };
  const lines = new T.Group(); lines.renderOrder = 9; scene.add(lines);
  const tanF = () => Math.tan(cam.fov / 2 * Math.PI / 180), kpp = d => d * 2 * tanF() / Hh; // km across one screen pixel at the point looked at
  function drape(pts, lift = .5) { const o = []; for (let i = 0; i < pts.length - 1; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2.2)); for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; o.push(x, hAt(x, y) + lift, wz(y)); } } const e = pts[pts.length - 1]; o.push(e[0], hAt(e[0], e[1]) + lift, wz(e[1])); return o; }
  function arc(a, b) { const o = [], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let i = 0; i <= 60; i++) { const t = i / 60, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; o.push(x, Math.sin(Math.PI * t) * L * .16 + 3, wz(y)); } return o; }
  // dash: 0 solid, 1 the long dashes of a flight (in km), or [dash, gap] in screen pixels for a road surface
  function mk(arr, color, w, op, dash) { const g = new LineGeometry(); g.setPositions(arr); const px = Array.isArray(dash), m = new LineMaterial({ color, linewidth: w, transparent: true, opacity: op, depthTest: false, fog: false, dashed: !!dash, dashSize: px ? dash[0] : 26, gapSize: px ? dash[1] : 16 }); if (px) m.dashScale = dashK; m.resolution.set(W, Hh); const l = new Line2(g, m); l.userData.px = px; if (dash) l.computeLineDistances(); l.frustumCulled = false; return l; }
  let grown = null;
  function drawRoute() {
    for (const c of [...lines.children]) { c.geometry.dispose(); c.material.dispose(); lines.remove(c); }
    grown = null; const pt = k => data.pts[k];
    const thin = (arr, dash) => lines.add(mk(arr, '#ffffff', day ? 1.6 : 3, day ? .55 : .95, dash));
    const bold = (arr, dash, w = 4) => { const a = mk(arr, '#0c2a36', w + 3.5, .5, 0), b = mk(arr, '#ffffff', w, 1, dash); lines.add(a); lines.add(b); return [a, b]; };
    for (const d of window.TRIP.days) { if (d.n === day) continue; const key = legKey(d.n, variant); if (day && SIDE.has(key)) continue; if (data.legs[key]) thin(drape(data.legs[key])); }
    if (!day || day === 5) { for (const [a, b] of [[pt('CJC'), SCL], [SCL, pt('BBA')]]) day === 5 ? bold(arc(a, b), 1) : thin(arc(a, b), 1); }
    if (day === 16) bold(arc(pt('USH'), [560, -3900]), 1);
    if (day) { const under = [], over = []; for (const p of parts(legKey(day, variant), stopsOf(day, variant))) { const [a, b] = bold(drape(p.pts), DASH[p.s] || 0, WIDE[p.s] || 4); under.push(a); over.push(b); } if (over.length) grown = [under, over]; }
    need();
  }

  const proj = new T.Vector3();
  P = (x, y) => { proj.set(x, hAt(x, y) + 1, wz(y)).project(cam); return [(proj.x + 1) / 2 * W, (1 - proj.y) / 2 * Hh, proj.z < 1]; };
  function fit(b, p, margin = 1.22, least = 95) { // box in km, pitch => camera distance
    const free = Math.max(1, Hh - pad.t - pad.b), w = Math.max(b[1] - b[0], least) * margin, h = Math.max(b[3] - b[2], least) * margin, tn = tanF(), asp = W / free;
    return Math.max(w / (2 * tn * asp), h * Math.sin(p) / (2 * tn) + h * Math.cos(p) * .5) * Hh / free;
  }
  function view(b, p = .92, az = 0, m, least) {
    const v = { x: (b[0] + b[1]) / 2, z: wz((b[2] + b[3]) / 2), d: fit(b, p, m, least), az, p };
    if (pad.b) { const y = -pad.b / 2 / Math.sin(p) * kpp(v.d); v.x -= y * Math.sin(az); v.z -= y * Math.cos(az); } // lift the route clear of the caption
    return v;
  }
  function go(to, ms = 1700) {
    if (still || !ms) { Object.assign(S, to); tw = null; need(); return; }
    const f = { ...S }, far = Math.hypot(to.x - f.x, to.z - f.z); tw = { f, to, t0: performance.now(), ms: ms + Math.min(1600, far * .7), bump: Math.max(0, far * .75 - Math.max(f.d, to.d) * .4) }; need();
  }
  const TINT = {}, AZ = { 3: -.25, 4: .15, 6: .3, 7: .35, 8: -.2, 9: .12, 10: .45, 11: -.12, 12: .4, 13: .5, 14: -.2, 15: .25, 16: 0 };
  const fogTo = new T.Color('#cfe6e6'), sky3 = zone => { fogTo.set(sky(zone)); need(); };

  const api = {
    ready: false,
    overview(ms) { light(0); hero = false; day = 0; api.cur = () => api.overview(0); measure(); sky3('lake'); tintTo.set('#fff'); drawRoute(); setLabels(OVER); go(view([-260, 420, -6130, -2450], 1.02, 0, 1.08), ms); },
    hero() { light(0); hero = true; day = 0; api.cur = () => api.hero(); measure(); sky3('lake'); tintTo.set('#fff'); drawRoute(); setLabels(W > 700 ? OVER.slice(1) : [OVER[1], OVER[2], OVER[5]]);
      const wide = W / Hh > 1.1; Object.assign(S, wide ? { x: 20, z: wz(-5640), d: 1230, az: -.42, p: .66 } : { x: 52, z: wz(-5665), d: 2020, az: -.2, p: .8 }); base = { ...S }; pad.t = W > 700 ? 200 : Hh * .4; tw = null; need(); },
    day(n, split, ms) {
      pad.t = 0; hero = false; day = n; variant = split; api.cur = () => api.day(n, split, 0); measure(); const d = window.TRIP.days[n - 1], v = split && window.TRIP.split[n] || {}; sky3(v.zone || d.zone); tintTo.set(TINT[n] || '#fff');
      const b = dayBox(n, data.legs[legKey(n, split)]), to = view(b, LOW[n] || (n === 5 ? 1.0 : (b[1] - b[0] + b[3] - b[2] > 500 ? .92 : .78)), AZ[n] || 0, 1.3, NEAR[n]);
      dashK = 1 / kpp(to.d); drawRoute(); setLabels(dayLabels(n, split), true); grow = still ? 1 : 0; growT = performance.now() + (still ? 0 : 900);
      light(n, (n === 5 ? -45.6 : (b[2] + b[3]) / 2 / 111)); go(to, ms);
    },
    resize() { const r = stage.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return; if (Math.abs(r.width - W) < 1 && Math.abs(r.height - Hh) < 1) return; const wasW = W; W = r.width; Hh = r.height; R.setSize(W, Hh, false); cam.aspect = W / Hh; cam.updateProjectionMatrix(); lines.children.forEach(l => l.material.resolution.set(W, Hh)); labels.forEach(l => { l.w = 0; }); if (api.cur && api.ready) { if (!hero || Math.abs(wasW - W) > 2) api.cur(); } need(); },
    zoom(k) { S.d = Math.min(3800, Math.max(90, S.d * k)); tw = null; need(); }
  };
  let base = { ...S };
  // own gestures: one finger pans, two pinch and turn, wheel zooms, right-drag turns
  const Pt = new Map(); let g0 = null;
  const pan = (dx, dy) => { const k = kpp(S.d), c = Math.cos(S.az), s = Math.sin(S.az), y = dy / Math.sin(S.p); S.x -= (dx * c + y * s) * k; S.z -= (-dx * s + y * c) * k; S.x = Math.min(700, Math.max(-600, S.x)); S.z = Math.min(900, Math.max(-3500, S.z)); };
  cv.addEventListener('pointerdown', e => { if (hero) return; cv.setPointerCapture(e.pointerId); Pt.set(e.pointerId, [e.clientX, e.clientY, e.button]); g0 = null; tw = null; });
  cv.addEventListener('pointermove', e => { const p = Pt.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
    if (Pt.size === 1) { if (p[2] === 2 || e.shiftKey) { S.az -= dx * .005; S.p = Math.min(1.45, Math.max(.4, S.p + dy * .004)); } else pan(dx, dy); }
    else { const [a, b] = [...Pt.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), t = Math.atan2(a[1] - b[1], a[0] - b[0]), m = (a[1] + b[1]) / 2; if (g0) { S.d = Math.min(3800, Math.max(90, S.d * g0.d / d)); let q = t - g0.t; if (Math.abs(q) < 1) S.az += q; S.p = Math.min(1.45, Math.max(.4, S.p + (m - g0.m) * .002)); } g0 = { d, t, m }; }
    need(); });
  for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, e => { Pt.delete(e.pointerId); g0 = null; });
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
    // the day's line draws itself from its first stop to its last, across however many surfaces it is cut into
    if (grown) for (const set of grown) { const ns = set.map(l => l.geometry.attributes.instanceStart.count), all = ns.reduce((a, b) => a + b, 0); let left = Math.round(all * (grow < 1 ? ease(grow) : 1)); set.forEach((l, i) => { const c = Math.max(0, Math.min(ns[i], left)); l.geometry.instanceCount = c; left -= c; }); }
    const cy = Math.sin(S.p) * S.d, r = Math.cos(S.p) * S.d; cam.position.set(S.x + Math.sin(S.az) * r, cy, S.z + Math.cos(S.az) * r); cam.lookAt(S.x, 0, S.z);
    cam.near = Math.max(1, S.d * .08); cam.far = S.d * 7 + 1200; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); scene.fog.near = S.d * 1.25; scene.fog.far = S.d * 3.6 + 200;
    { const a = LU.uLit.value, b = LU.uShd.value; flatLit.setRGB((a.x + b.x) / 2 * tint.r, (a.y + b.y) / 2 * tint.g, (a.z + b.z) / 2 * tint.b); sea.material.color.copy(DEEP).multiply(flatLit); if (farM) farM.color.copy(flatLit); } // flat ground and open sea take the same sun as the relief, so no seam shows
    zoomU.value = Math.min(1, Math.max(0, (900 - S.d) / 550)); R.render(scene, cam); place();
  }
  window.TripMap = api;
  api.debug = { S, render: () => { dirty = 2; } };
  // show the southern relief first, then the rest
  const [d, s, st] = await Promise.all([J('data/route.json'), J('data/south.json'), loadTex('img/south.jpg')]); data = d;
  build('south', s, st, 55); api.resize(); api.ready = true; stage.classList.add('on'); dispatchEvent(new Event('mapready')); requestAnimationFrame(frame);
  try { // if the wider pieces fail to load, the southern map still works
    const [n, nt, p, pt, ft] = await Promise.all([J('data/north.json'), loadTex('img/north.jpg'), J('data/span.json'), loadTex('img/span.jpg'), loadTex('img/far.jpg').catch(() => null)]);
    build('north', n, nt, 22); build('span', p, pt, 300); if (ft) underlay(ft); if (api.cur) { const S0 = { ...S }, t0 = tw; drawRoute(); Object.assign(S, S0); tw = t0; } api.full = true; need();
  } catch (e) { console.warn('map', e); }
  new ResizeObserver(() => api.resize()).observe(stage);
}

/* ---------- the flat map, for a device that cannot draw the 3D one ----------
   The same pictures seen from straight above, with the same route, stops and names, framed day by day. */
async function flat(why) {
  console.warn('map', why); stage.classList.add('flat');
  const c = document.createElement('canvas'); c.id = 'gl'; c.tabIndex = 0; c.setAttribute('aria-label', 'Map of the route. Drag to move, scroll to zoom.'); cv.replaceWith(c); cv = c;
  const g = c.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
  const BOX = { far: FAR, span: [-600, 820, -6330, -2190], north: [95, 430, -2700, -2395], south: [-385, 335, -6170, -4972] }; // as in data/*.json
  const pic = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(u)); i.src = u; });
  const soft = (im, box, f) => { // fade a picture's edges over f km so it sits on the one beneath
    const o = document.createElement('canvas'); o.width = im.naturalWidth; o.height = im.naturalHeight; const x = o.getContext('2d'); x.drawImage(im, 0, 0); x.globalCompositeOperation = 'destination-in';
    for (const [a, e, q] of [[f / (box[1] - box[0]), o.width, 0], [f / (box[3] - box[2]), 0, o.height]]) { const gr = x.createLinearGradient(0, 0, e, q); gr.addColorStop(0, '#0000'); gr.addColorStop(a, '#000'); gr.addColorStop(1 - a, '#000'); gr.addColorStop(1, '#0000'); x.fillStyle = gr; x.fillRect(0, 0, o.width, o.height); }
    return o; };
  const layers = [];
  const V = { x: 0, y: -5600, k: .5 }; let tw = null, hero = false, day = 0, variant = false, raf = 0, grow = 1, growT = 0;
  const cy = () => Hh / 2 + (pad.t - pad.b) / 2, sx = x => (x - V.x) * V.k + W / 2, sy = y => (V.y - y) * V.k + cy();
  P = (x, y) => [sx(x), sy(y), true];
  const need = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function fit(b, m = 1.3, least = 95) { const free = Math.max(1, Hh - pad.t - pad.b), w = Math.max(b[1] - b[0], least) * m, h = Math.max(b[3] - b[2], least) * m; return { x: (b[0] + b[1]) / 2, y: (b[2] + b[3]) / 2, k: Math.min(W / w, free / h) }; }
  function go(to, ms = 1200) { if (still || !ms) { Object.assign(V, to); tw = null; } else tw = { f: { ...V }, to, t0: performance.now(), ms }; need(); }
  const path = pts => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); };
  const hop = (a, b) => { const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]); g.beginPath(); g.moveTo(sx(a[0]), sy(a[1])); g.quadraticCurveTo(sx(mx + L * .12), sy(my), sx(b[0]), sy(b[1])); };
  const stroke = (w, col, op, dash) => { g.lineWidth = w; g.strokeStyle = col; g.globalAlpha = op; g.setLineDash(dash || []); g.stroke(); g.globalAlpha = 1; g.setLineDash([]); };
  const cut = (pts, f) => { if (f >= 1) return pts; const n = Math.max(2, Math.ceil(pts.length * f)); return pts.slice(0, n); };
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#103547'; g.fillRect(0, 0, W, Hh); g.imageSmoothingQuality = 'high';
    for (const [im, b] of layers) g.drawImage(im, sx(b[0]), sy(b[3]), (b[1] - b[0]) * V.k, (b[3] - b[2]) * V.k);
    if (!data) return; g.lineJoin = g.lineCap = 'round'; const pt = k => data.pts[k], fly = [10, 8];
    for (const d of window.TRIP.days) { if (d.n === day) continue; const key = legKey(d.n, variant); if (day && SIDE.has(key) || !data.legs[key]) continue; path(data.legs[key]); stroke(day ? 1.6 : 3, '#fff', day ? .6 : .95); }
    if (!day || day === 5) for (const [a, b] of [[pt('CJC'), SCL], [SCL, pt('BBA')]]) { hop(a, b); if (day === 5) stroke(7.5, '#0c2a36', .5); stroke(day === 5 ? 4 : 3, '#fff', day === 5 ? 1 : .95, fly); }
    if (day === 16) { hop(pt('USH'), [560, -3900]); stroke(7.5, '#0c2a36', .5); stroke(4, '#fff', 1, fly); }
    if (day) { const ps = parts(legKey(day, variant), stopsOf(day, variant)), all = ps.reduce((a, p) => a + p.pts.length, 0); let left = all * grow;
      for (const p of ps) { if (left <= 1) break; const pts = cut(p.pts, left / p.pts.length); left -= p.pts.length; const w = WIDE[p.s] || 4; path(pts); stroke(w + 3.5, '#0c2a36', .5); path(pts); g.lineCap = DASH[p.s] ? 'butt' : 'round'; stroke(w, '#fff', 1, DASH[p.s]); g.lineCap = 'round'; } }
  }
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  function frame(now) {
    raf = 0; let more = false;
    if (tw) { const t = Math.min(1, (now - tw.t0) / tw.ms), e = ease(t); V.x = tw.f.x + (tw.to.x - tw.f.x) * e; V.y = tw.f.y + (tw.to.y - tw.f.y) * e; V.k = Math.exp(Math.log(tw.f.k) * (1 - e) + Math.log(tw.to.k) * e); if (t >= 1) tw = null; else more = true; }
    if (grow < 1) { if (now > growT) grow = Math.min(1, (now - growT) / 1500); more = true; }
    draw(); place(); if (more) need();
  }
  const api = {
    ready: false, flat: true,
    overview(ms) { hero = false; day = 0; pad.t = 0; api.cur = () => api.overview(0); measure(); sky('lake'); setLabels(OVER); go(fit([-260, 420, -6130, -2450], 1.08), ms); },
    hero() { hero = true; day = 0; api.cur = () => api.hero(); measure(); sky('lake'); pad.t = W > 700 ? 200 : Hh * .4; setLabels(W > 700 ? OVER.slice(1) : [OVER[1], OVER[2], OVER[5]]); go(fit([-330, 330, -6150, -5000], 1.05), 0); },
    day(n, split, ms) { pad.t = 0; hero = false; day = n; variant = split; api.cur = () => api.day(n, split, 0); measure(); const d = window.TRIP.days[n - 1], v = split && window.TRIP.split[n] || {}; sky(v.zone || d.zone);
      setLabels(dayLabels(n, split), true); grow = still ? 1 : 0; growT = performance.now() + (still ? 0 : 700); go(fit(dayBox(n, data.legs[legKey(n, split)]), 1.3, NEAR[n]), ms); },
    resize() { const r = stage.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return; if (Math.abs(r.width - W) < 1 && Math.abs(r.height - Hh) < 1) return; W = r.width; Hh = r.height; c.width = Math.round(W * dpr); c.height = Math.round(Hh * dpr); labels.forEach(l => { l.w = 0; }); if (api.cur && api.ready) api.cur(); need(); },
    zoom(k) { V.k = Math.min(40, Math.max(.08, V.k / k)); tw = null; need(); }
  };
  const Pt = new Map(); let p0 = 0;
  c.addEventListener('pointerdown', e => { if (hero) return; c.setPointerCapture(e.pointerId); Pt.set(e.pointerId, [e.clientX, e.clientY]); p0 = 0; tw = null; });
  c.addEventListener('pointermove', e => { const p = Pt.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
    if (Pt.size === 1) { V.x = Math.min(900, Math.max(-700, V.x - dx / V.k)); V.y = Math.min(-2100, Math.max(-6400, V.y + dy / V.k)); }
    else { const [a, b] = [...Pt.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (p0) api.zoom(p0 / d); p0 = d; }
    need(); });
  for (const n of ['pointerup', 'pointercancel']) c.addEventListener(n, e => { Pt.delete(e.pointerId); p0 = 0; });
  c.addEventListener('wheel', e => { if (hero) return; e.preventDefault(); api.zoom(Math.exp(e.deltaY * .0012)); }, { passive: false });
  c.addEventListener('keydown', e => { const k = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (k) { V.x += k[0] / V.k; V.y += k[1] / V.k; tw = null; need(); e.preventDefault(); } if (e.key === '+' || e.key === '=') api.zoom(.8); if (e.key === '-') api.zoom(1.25); });

  window.TripMap = api;
  const [d, far, south] = await Promise.all([J('data/route.json'), pic('img/far.jpg').catch(() => null), pic('img/south.jpg')]); data = d;
  if (far) layers.push([far, BOX.far]); layers.push([soft(south, BOX.south, 55), BOX.south]);
  api.resize(); api.ready = true; stage.classList.add('on'); dispatchEvent(new Event('mapready')); need();
  const [span, north] = await Promise.all([pic('img/span.jpg'), pic('img/north.jpg')]);
  layers.splice(far ? 1 : 0, 0, [soft(span, BOX.span, 300), BOX.span]); layers.push([soft(north, BOX.north, 22), BOX.north]); api.full = true; need();
  new ResizeObserver(() => api.resize()).observe(stage);
}
boot().catch(e => flat(e)).catch(e => { console.warn('map', e); stage.classList.add('flat'); });
