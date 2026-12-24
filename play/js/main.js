import * as THREE from 'three';
import { River, SECTIONS, FINISH, DROPS, LEN } from './river.js';
import { Game, Bot } from './game.js';
import { U, PRESETS, makeTextures, makeSky, uploadRiver } from './gfx.js';
import { World } from './world.js';
import { Water } from './water.js';
import { Flora } from './flora.js';
import { RaftView } from './raft.js';
import { FX } from './fx.js';
import { Post } from './post.js';
import { Sound } from './audio.js';
import { clamp, lerp, damp, smooth } from './util.js';

const count = n => { try { window.goatcounter?.count?.({ path: n, title: n, event: true }); } catch { } }; // 방문 집계: 무엇을 했는지 이름만 보낸다
for (const a of document.querySelectorAll('.ask')) a.addEventListener('click', () => count('tester'));
const $ = id => document.getElementById(id), T = window.__TEST || {};
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('gyeokryu.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('gyeokryu.' + k, JSON.stringify(v)); } catch { } } };
const TIERS = {
  low: { name: '낮음', ssr: 0, msaa: 0, shadow: 1024, rays: 0, ao: 0, mb: 0, fx: 4200, px: 1.0e6 },
  medium: { name: '보통', ssr: 8, msaa: 2, shadow: 1024, rays: 7, ao: 0, mb: 4, fx: 4200, px: 1.6e6 },
  high: { name: '높음', ssr: 14, msaa: 4, shadow: 2048, rays: 12, ao: 1, mb: 6, fx: 4200, px: 2.3e6 },
  ultra: { name: '최고', ssr: 22, msaa: 4, shadow: 2048, rays: 20, ao: 1, mb: 9, fx: 4200, px: 4.2e6 },
};
const S = { mode: 'load', tier: T.tier || store.get('tier', 'auto'), time: T.time || store.get('time', 'gold'), best: store.get('best', null), scale: 1, shake: 0, wet: 0, fade: 1, slow: 1, cut: true };
const AUTO = matchMedia('(pointer:coarse)').matches ? 'medium' : 'high'; // 휴대폰은 보통에서 시작해야 달리는 중에 화질을 바꾸느라 멈추지 않는다
let cur = S.tier === 'auto' ? AUTO : S.tier;

// ---------- 준비 ----------
const canvas = $('view'); let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch { $('loadmsg').textContent = '이 브라우저에서는 WebGL2를 쓸 수 없습니다. 최신 크롬이나 엣지에서 열어 주세요.'; count('no-webgl'); throw new Error('webgl2'); }
renderer.setPixelRatio(1); renderer.autoClear = false; renderer.info.autoReset = false; renderer.shadowMap.enabled = false; if (!T.log) renderer.debug.checkShaderErrors = false;
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); $('loadmsg').textContent = '그래픽 장치 연결이 끊겼습니다. 페이지를 새로 고쳐 주세요.'; $('load').hidden = false; S.mode = 'dead'; });

const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(70, 1, .4, 14000), G3 = { opaque: new THREE.Group(), water: new THREE.Group(), fx: new THREE.Group(), scene }; scene.add(G3.opaque, G3.water, G3.fx);
const river = new River(), sound = new Sound(); let game, bot, world, water, flora, raft, fx, post, gates;
const tick = () => new Promise(r => T.fast ? setTimeout(r) : requestAnimationFrame(() => r()));
const prog = (k, m) => { $('bar').style.width = (k * 100).toFixed(0) + '%'; $('loadmsg').textContent = m; };
async function run(gen, a, b, m) { for (const k of gen) { prog(lerp(a, b, k), m); await tick(); } }

async function boot() {
  prog(.02, '물길을 여는 중'); await tick(); await run(river.build(), .02, .18, '물길을 여는 중');
  world = new World(river); await run(world.build(), .18, .45, '협곡을 깎는 중');
  uploadRiver(river, (s, t) => world.skyvis(s, t)); await tick();
  prog(.47, '바위 결을 새기는 중'); await tick(); makeTextures(renderer, T.tex || 1024);
  await run(makeSky(renderer, S.time, T.sky || (innerWidth * devicePixelRatio > 1500 ? 3072 : 2048)), .5, .68, '구름을 띄우는 중');
  flora = new Flora(river, world); await run(flora.build(renderer), .68, .84, '숲을 심는 중');
  try { await Promise.race([document.fonts.load('900 46px "Black Han Sans"', 'Raft Rush'), new Promise(r => setTimeout(r, 2500))]); } catch { }
  game = new Game(river); bot = new Bot(game, 1); raft = new RaftView(); await run(raft.build(), .84, .87, '승무원을 태우는 중'); fx = new FX(river, world, TIERS[cur]); fx.sprites(renderer); water = new Water(river, TIERS[cur]); gates = makeGates();
  G3.opaque.add(world.group, flora.group, raft.root, gates.group, ...raft.crew.map(c => c.me)); for (const m of world.fallM) G3.fx.add(m); G3.fx.add(fx.group); G3.water.add(water.group);
  makeBirds(); post = new Post(renderer, TIERS[cur]); resize(); prog(.88, '급류를 푸는 중'); await tick();
  attract(); step(1 / 60); draw(1 / 60); await tick(); prog(1, '준비 완료'); if (!T.fast) await new Promise(r => setTimeout(r, 250));
  $('load').hidden = true; title(); count('ready'); last = performance.now(); if (!T.manual) requestAnimationFrame(loop);
}

// ---------- 게이트와 새 ----------
import { mat } from './gfx.js';
function makeGates() {
  const group = new THREE.Group(), list = [], uT = () => mat({ uniforms: { uC: { value: new THREE.Vector3(.95, .16, .03) }, uG: { value: .2 } }, side: THREE.DoubleSide, vs: 'in vec3 aC;out vec3 vW,vN,vC;void main(){vec4 w=modelMatrix*vec4(position,1.);if(aC.x<.2&&position.y>1.){w.x+=sin(uT*3.+position.y*2.+w.z)*.05;}vW=w.xyz;vN=mat3(modelMatrix)*normal;vC=aC;gl_Position=projectionMatrix*viewMatrix*w;}', fs: 'in vec3 vW,vN,vC;uniform vec3 uC;uniform float uG;void main(){vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;vec3 a=vC.x<.2?uC:vC;vec3 c=lit(a,n,normalize(uCamP-vW),.5,.6,.8,shadow(vW,n,gl_FragCoord.xy));c+=a*uG;O=vec4(fog(c,vW),1.);}' }), sm = mat({ side: THREE.DoubleSide, vs: 'void main(){gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}', fs: 'void main(){O=vec4(1.);}' });
  for (const g of river.gates) {
    const w = g.w + .5, parts = [], col = []; const add = (geo, c) => { const q = geo.toNonIndexed(); q.computeVertexNormals(); parts.push(q); for (let i = 0; i < q.attributes.position.count; i++) col.push(...c); };
    for (const s of [-1, 1]) { const p = new THREE.CylinderGeometry(.05, .06, 4.6, 8); p.translate(s * w, 1.9, 0); add(p, [.85, .82, .74]); for (let k = 0; k < 3; k++) { const r = new THREE.CylinderGeometry(.064, .064, .42, 8); r.translate(s * w, .9 + k * 1.15, 0); add(r, [.1, 0, 0]); } const f = new THREE.SphereGeometry(.36, 16, 10); f.scale(1, .72, 1); f.translate(s * w, .06, 0); add(f, [.1, 0, 0]); }
    const n = 15; for (let i = 0; i < n; i++) { const k = (i + .5) / n * 2 - 1, y = 4.05 - .62 * (1 - k * k), h = .52, a = new THREE.BufferGeometry(); a.setAttribute('position', new THREE.Float32BufferAttribute([k * w - .21, y, 0, k * w + .21, y, 0, k * w, y - h, .03], 3)); a.computeVertexNormals(); parts.push(a); const c = i % 2 ? [.92, .88, .78] : [.1, 0, 0]; for (let q = 0; q < 3; q++) col.push(...c); }
    { const pts = []; for (let i = 0; i <= 20; i++) { const k = i / 10 - 1; pts.push(new THREE.Vector3(k * w, 4.05 - .62 * (1 - k * k), 0)); } add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, .018, 4), [.8, .78, .7]); }
    const pos = [], nor = []; for (const p of parts) { pos.push(...p.attributes.position.array); nor.push(...p.attributes.normal.array); } const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('aC', new THREE.Float32BufferAttribute(col, 3)); geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, uT()); m.userData.sm = sm; m.userData.s = g.s; const th = Math.atan2(river.at(river.tx, g.s), river.at(river.tz, g.s)); m.rotation.y = th; m.position.set(g.x, g.y, g.z); group.add(m); list.push({ g, m });
  }
  return { group, update() { for (const { g, m } of list) { m.visible = g.s > game.s - 40 && g.s < game.s + 330; if (!m.visible) continue; m.position.y = river.height(g.s, g.t, game.T) - .05; m.rotation.z = Math.sin(game.T * 1.7 + g.s) * .035; const c = m.material.uniforms.uC.value; g.done === 1 ? c.set(.04, .72, .50) : g.done === -1 ? c.set(.28, .26, .25) : c.set(.95, .16, .03); m.material.uniforms.uG.value = g.done === 1 ? .8 : g.done ? 0 : .22; } } };
}
let birds;
function makeBirds() {
  const g = new THREE.BufferGeometry(), p = [], a = []; for (let i = 0; i < 16; i++) { const q = [[0, 0, .35], [-.95, 0, -.05], [0, 0, -.22], [0, 0, .35], [0, 0, -.22], [.95, 0, -.05], [-.95, 0, -.05], [-1.9, 0, -.32], [-.6, 0, -.2], [.95, 0, -.05], [.6, 0, -.2], [1.9, 0, -.32], [0, 0, -.2], [-.16, 0, -.62], [.16, 0, -.62]]; for (const v of q) { p.push(...v); a.push(i, Math.abs(v[0])); } } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(a, 2));
  birds = new THREE.Mesh(g, mat({ side: THREE.DoubleSide, uniforms: { uO: { value: new THREE.Vector3() } }, vs: 'in vec2 aB;uniform vec3 uO;out vec3 vW;void main(){float i=aB.x,r=26.+mod(i*7.3,30.),w=.10+.02*mod(i,3.),a=uT*w*(mod(i,2.)*2.-1.)+i*2.1;vec3 c=uO+vec3(cos(a)*r+mod(i*13.,40.)-20.,30.+mod(i*5.7,22.),sin(a)*r-70.-mod(i*17.,60.));vec3 f=vec3(-sin(a),0.,cos(a))*(mod(i,2.)*2.-1.),s=vec3(f.z,0.,-f.x);float fl=sin(uT*(5.+mod(i,3.))+i*2.)*smoothstep(-.2,.7,sin(uT*.5+i*1.7));vec3 p=position*1.15;p.y=aB.y*(.18+.42*fl)-aB.y*aB.y*.06;vW=c+s*p.x+vec3(0,p.y,0)+f*p.z;gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}', fs: 'in vec3 vW;void main(){O=vec4(fog(vec3(.05,.045,.04)+uAmbU*.03,vW),1.);}' })); birds.frustumCulled = false; G3.opaque.add(birds);
}

// ---------- 카메라 ----------
const C = { yaw: 0, p: new THREE.Vector3(), look: new THREE.Vector3(), y: 0, fov: 70, roll: 0, a: 0 }, tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const angD = (a, b) => { let d = (b - a) % 6.28318; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; return d; };
function camera(dt) {
  const g = game, sp = g.speed, ts = clamp(g.s + 9, 0, LEN - 2), tan = Math.atan2(river.at(river.tx, ts), river.at(river.tz, ts)), vel = sp > 1 ? Math.atan2(g.v.x, g.v.z) : tan; const want = tan + angD(tan, vel) * .55;
  if (S.cut) { C.yaw = want; C.y = g.p.y; C.vy = 0; } C.yaw += angD(C.yaw, want) * (1 - Math.exp(-dt * 3.2)); const drop = g.air ? 5.2 : 6.5; C.y = lerp(g.p.y, C.y, Math.exp(-dt * drop));
  const k = clamp(sp / 26), fx_ = Math.sin(C.yaw), fz = Math.cos(C.yaw), airK = C.air = damp(C.air || 0, g.air ? 1 : 0, 3, dt);
  if (S.mode === 'title') { const a = C.a += dt * .10, d = 7.4 + 1.6 * Math.sin(a * .7), th = C.yaw + Math.PI * .80 + .55 * Math.sin(a), q = clamp(cam.aspect / 1.7, .5, 1); C.p.set(g.p.x - Math.sin(th) * d / q, 0, g.p.z - Math.cos(th) * d / q); C.p.y = C.y + 1.55 + .5 * Math.sin(a * 1.3); C.look.set(g.p.x + fz * -1.4 * q, C.y + 1.25, g.p.z + fx_ * 1.4 * q); C.fov = damp(C.fov, 50, 3, dt); }
  else if (S.mode === 'result') { const a = C.a += dt * .14, d = 11; C.p.set(g.p.x - Math.sin(C.yaw + a) * d, C.y + 3.2, g.p.z - Math.cos(C.yaw + a) * d); C.look.set(g.p.x + fx_ * 3, C.y + 1.8, g.p.z + fz * 3); C.fov = damp(C.fov, 58, 2, dt); }
  else { const d = 8.7 + 2.2 * k + 1.7 * airK, h = 2.35 + .5 * k + .75 * airK; C.p.set(g.p.x - fx_ * d, C.y + h, g.p.z - fz * d); C.look.set(g.p.x + fx_ * 7, lerp(C.y, g.p.y, .45) + .55 - .9 * airK, g.p.z + fz * 7); C.fov = damp(C.fov, 66 + 17 * k + 7 * g.boostK, 3.5, dt); }
  const l = river.locate(C.p.x, C.p.z, g.s), hw = river.at(river.hw, l.s) - .9; if (Math.abs(l.t) > hw) { const w = river.pos(l.s, clamp(l.t, -hw, hw), {}); C.p.x = w.x; C.p.z = w.z; l.t = clamp(l.t, -hw, hw); }
  let fl = river.height(l.s, l.t, g.T); for (const e of [2, 4]) fl = Math.max(fl, river.height(l.s + e, l.t, g.T) - .25 * e + .2); C.fl = S.cut ? fl : Math.max(fl, damp(C.fl, fl, 5, dt)); C.p.y = Math.max(C.p.y, C.fl + .95);
  for (const o of g.rocks) { if (o.s < l.s - 9 || o.s > l.s + 9) continue; const dx = C.p.x - o.x, dz = C.p.z - o.z, D = Math.hypot(dx, dz), m = o.r + .9; if (D < m && C.p.y < o.y + o.top + .8) { if (o.kind) { C.p.x = o.x + dx / D * m; C.p.z = o.z + dz / D * m; } else C.p.y = Math.max(C.p.y, o.y + o.top + .8); } }
  S.shake = damp(S.shake, 0, 4, dt); const sh = S.shake * .32 + (g.air ? 0 : k * k * .018), q = g.T * 31; cam.position.copy(C.p).add(tmp.set(Math.sin(q * 1.1) * sh, Math.sin(q * 1.37 + 1) * sh, Math.sin(q * .93 + 2) * sh)); cam.up.set(0, 1, 0); cam.lookAt(C.look); C.roll = damp(C.roll, S.mode === 'run' ? -g.lean * .055 * k - g.w.y * .012 : 0, 4, dt); cam.rotateZ(C.roll); cam.fov = C.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
}

// ---------- 게임 진행 ----------
const keys = new Set(), tilt = { l: 0, r: 0, j: 0, b: 0 }; let last = 0, evs = [];
function attract() { game.reset(); game.place(1062, river.line(1062)); game.state = 'run'; game.time = 0; S.cut = true; }
function begin() { count('start'); game.reset(); game.place(14, 0, 6); game.start(); S.mode = 'run'; S.cut = true; S.fade = 1; S.wet = 0; S.slow = 1; C.a = 0; sound.start(); hud(true); show(null); $('pop').replaceChildren(); $('hint').hidden = true; hintI = -2; canvas.focus?.(); }
function title() { S.mode = 'title'; hud(false); show('title'); $('best').textContent = S.best ? `최고 기록 ${S.best.total.toLocaleString()}점 · ${fmt(S.best.time)}` : ''; }
function pause(on) { if (on && S.mode === 'run') { S.mode = 'pause'; show('pause'); sound.c?.suspend?.(); } else if (!on && S.mode === 'pause') { S.mode = 'run'; show(null); sound.c?.resume?.(); last = performance.now(); } }

let pad = {}, strokeP = 0;
function input() {
  const I = game.input, k = (...a) => a.some(x => keys.has(x)); let st = (k('KeyD', 'ArrowRight') || tilt.r ? 1 : 0) - (k('KeyA', 'ArrowLeft') || tilt.l ? 1 : 0), dr = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0), j = k('Space') || tilt.j, b = k('ShiftLeft', 'ShiftRight') || tilt.b; if (touch && !dr) dr = 1;
  const gp = [...(navigator.getGamepads?.() || [])].find(Boolean); if (gp) { const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, bt = i => gp.buttons[i]?.pressed; if (Math.abs(ax) > .16) st = clamp(ax * 1.15, -1, 1); if (Math.abs(ay) > .3) dr = clamp(-ay * 1.2, -1, 1); if (bt(7)) dr = 1; if (bt(6)) dr = -1; j ||= bt(0); b ||= bt(2) || bt(5); if (bt(9) && !pad.st) S.mode === 'run' ? pause(true) : S.mode === 'pause' ? pause(false) : begin(); if (bt(0) && !pad.a && (S.mode === 'title' || S.mode === 'result')) begin(); pad = { st: bt(9), a: bt(0) }; }
  I.steer = damp(I.steer, st, 13, 1 / 60); if (Math.abs(I.steer) < .02) I.steer = 0; I.drive = dr; I.jump = !!j; I.boost = !!b;
}
function step(dt) {
  const g = game; if (S.mode === 'title' || T.bot) { bot.update(dt); if (S.mode === 'title') { g.swimmers = []; g.crew.fill(true); g.flow = Math.min(g.flow, .5); if (g.s > 1325) { attract(); S.fade = 1; } } } else if (S.mode === 'run') input(); else if (S.mode === 'result') { g.input.steer = 0; g.input.drive = 0; g.input.jump = g.input.boost = false; }
  const slowW = S.mode === 'title' ? .8 : S.slowT > 0 ? .42 : 1; S.slowT = Math.max(0, (S.slowT || 0) - dt); S.slow = damp(S.slow, slowW, 9, dt); const gd = dt * S.slow; g.update(gd); S.gd = gd; U.uT.value += gd; U.uWT.value = g.T;
  evs = g.events.splice(0); for (const e of evs) react(e);
  // 물결과 물보라
  const f = g.fwd, s = g.s, t = g.t, rx = river.at(river.tx, s), rz = river.at(river.tz, s), fs = f.x * rx + f.z * rz, ft = -f.x * rz + f.z * rx, Uw = river.sample(river.U, s, t), Vw = river.sample(river.V, s, t), relS = (g.v.x * rx + g.v.z * rz) - Uw, relT = (-g.v.x * rz + g.v.z * rx) - Vw, rel = Math.hypot(relS, relT), wet = g.contact;
  if (wet > .05) { const m = clamp(rel / 9) * wet; water.splat(s + fs * 2.1, t + ft * 2.1, .10 + .22 * m, .05 * m + .012, fs, ft, .9, 1.2); water.splat(s - fs * 1.9, t - ft * 1.9, .16 + .34 * m, -.05 * m - .012, fs, ft, 1.1, .95); water.splat(s, t, .02, -.03 * wet, fs, ft, 2.4, 1.2);
    const n = m * 2.6 + (g.boostK > .3 ? 1.4 : 0) + clamp((-g.v.y - 1.2) * .5, 0, 3) * wet; for (let i = 0; i < n; i++) if (Math.random() < (n - i)) { const sd = Math.random() < .5 ? -1 : 1, q = Math.random() * .9 + .35; tmp.copy(g.p).addScaledVector(f, 2.3 * q).addScaledVector(g.right, sd * 1.45); fx.spawn(U.uT.value, tmp.x, tmp.y - .28, tmp.z, g.v.x * .72 + g.right.x * sd * (2 + 3 * Math.random()), .7 + 2.3 * Math.random() * (1 + m), g.v.z * .72 + g.right.z * sd * (2 + 3 * Math.random()), .22, .85 + m * .6, Math.random() < .66 ? 1 : 2, .6, .42 + .4 * Math.random()); } }
  raft.vis.value = damp(raft.vis.value, world.skyvis(s, t), 4, dt); raft.update(g, gd, U.uT.value);
  for (const c of raft.crew) { if (!c.on || c.guide) continue; const w = c.pull > .35 && wet > .1; if (w && !c.wet) { const l = river.locate(c.blade.x, c.blade.z, s); water.splat(l.s, l.t, .5, -.07, 1, 0, .4, .4); for (let i = 0; i < 2; i++) fx.spawn(U.uT.value, c.blade.x, river.height(l.s, l.t, g.T) + .05, c.blade.z, g.v.x * .5 + (Math.random() - .5) * 2, 1.4 + Math.random() * 1.5, g.v.z * .5 + (Math.random() - .5) * 2, .16, .55, i ? 2 : 1, .7, .4); if (S.mode === 'run' && c.i < 2) sound.event({ type: 'stroke', pan: c.side * -.4 }); } c.wet = w; }
  for (const w of g.swimmers) water.splat(w.s, w.t, .3, .03 * Math.sin(g.T * 9), 1, 0, .5, .5);
  for (const w of world.fallSpots) if (Math.abs(w.s - s) < 4 && Math.abs(w.t - t) < 4.5) { S.wet = 1; if (Math.random() < .5) fx.burst(U.uT.value, g.p, g.v, 3, 3, 1.6); }
  S.wet = damp(S.wet, 0, .55, dt); S.fade = damp(S.fade, 0, 3.2, dt); camera(dt);
  const near = DROPS.reduce((m, d) => Math.max(m, Math.exp(-Math.abs(s - d.s - d.len) / 34) * Math.sqrt(d.h) / 4), 0), foam = clamp(river.sample(river.F, s, clamp(t, -31, 31)) * .7 + river.at(river.rgh, s) * .3); sound.update({ speed: g.speed, foam, air: !!g.air, fall: clamp(near), play: S.mode === 'run', energy: clamp(river.at(river.rgh, s) * .62 + g.speed / 60 + (g.combo > 3 ? .15 : 0)) });
  if (S.mode === 'run') hudTick(dt);
}
function crown(k) { // 큰 낙차 착지: 왕관 모양 물기둥과 퍼지는 물안개
  const TT = U.uT.value, g = game, R = Math.random; for (let i = 0; i < 70 + 90 * k; i++) { const a = R() * 6.283, q = 3 + 6.5 * k * (.4 + R()), up = (5 + 9 * k) * (.45 + .75 * R()), c = Math.cos(a), s = Math.sin(a), ty = i % 5 < 2 ? 1 : i % 5 < 4 ? 2 : 0; fx.spawn(TT, g.p.x + c * 1.7, g.p.y - .3, g.p.z + s * 1.7, g.v.x * .55 + c * q, ty ? up : up * .4, g.v.z * .55 + s * q, .5, ty ? 1.9 + 1.7 * k : 4 + 4 * k, ty, ty ? .85 : .4, ty ? .9 + .8 * R() * (.6 + k) : 1.8 + R()); }
  for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; water.splat(g.s + Math.cos(a) * 3.6, g.t + Math.sin(a) * 3.6, 1.1 * k, .22 * k, Math.cos(a), Math.sin(a), 1.8, 1.8); }
}
function react(e) {
  const g = game, live = S.mode === 'run', TT = U.uT.value; if (live) sound.event(e);
  switch (e.type) {
    case 'land': { const v = clamp(e.hit / 12); if (e.hit > 1.6) { fx.burst(TT, g.p, g.v, Math.round(8 + 74 * v), 2.2 + 6.2 * v, 1.9); for (const k of [-1, 1]) water.splat(g.s + k, g.t, .9 * v + .2, -.35 * v, 1, 0, 2.2, 1.9); if (e.hit > 9) crown(clamp((e.hit - 7) / 9)); S.shake = Math.max(S.shake, v * .9); if (v > .35) S.wet = Math.max(S.wet, v * .95); } break; }
    case 'hit': { const v = clamp(e.v / 11); tmp.set(e.x, e.y, e.z); fx.burst(TT, tmp, g.v, Math.round(6 + 26 * v), 1.6 + 3.2 * v, .7); S.shake = Math.max(S.shake, v); if (live && e.v > 5.5) flash(); break; }
    case 'drop': if (e.h > 8 && live) { S.slowT = e.h > 15 ? 1.15 : .7; } break; case 'overboard': fx.burst(TT, g.p, g.v, 30, 4, 1.4); if (live) toast('승무원이 물에 빠졌다! 가까이 가서 구하세요', 'bad'); break;
    case 'wipeout': fx.burst(TT, g.p, g.v, 70, 6, 2); S.wet = 1; if (live) toast('뒤집혔다!', 'bad'); break; case 'respawn': S.cut = true; S.fade = 1; break; case 'score': if (live) pop(e); break; case 'section': if (live) { section(e.i); if (e.i) count('section-' + (e.i + 1)); } break; case 'comboLost': break; case 'left': if (live) toast('놓친 승무원은 강가에서 기다립니다', 'bad'); break;
    case 'gate': if (e.ok && live) $('gates').textContent = `${g.gatesHit}/${river.gates.length}`; break; case 'finish': if (live) setTimeout(() => S.mode === 'run' && result(e), T.fast ? 0 : 1500); break;
  }
}
function draw(dt) {
  const g = game; world.update(g.s); flora.update(g.s, cam.position); fx.update(g.s); gates.update(); birds.material.uniforms.uO.value.set(g.p.x, g.p.y, g.p.z); U.uRivY.value = river.elevAt(clamp(g.s + 10, 0, LEN - 2)); U.uRivG.value.copy(g.p); water.simulate(renderer, g.s, Math.max(S.gd || dt, .004));
  tmp2.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0).normalize(); renderer.info.reset(); const nr = S.mode === 'title' ? 0 : 1;
  post.render(G3, cam, { s: g.s, focus: g.p, fwd: tmp2, cut: S.cut, exp: PRESETS[S.time].exp * lerp(1.28, 1.0, clamp(world.skyvis(g.s, g.t) * 1.25)), wet: S.wet * nr, fade: S.fade, blur: clamp(.5 * (1 / 60) / Math.max(dt, .004) * 1.1, .15, .8), radial: nr * (.05 * smooth(13, 27, g.speed) + .05 * g.boostK), waterFrame: rt => water.frame(cam, g.s, rt), fxFrame: rt => { fx.uni.tDep.value = rt.depthTexture; fx.uni.uRes.value.set(rt.width, rt.height); fx.uni.uNF.value.set(cam.near, cam.far); } }); S.cut = false;
}

// ---------- 화면 크기와 품질 ----------
function resize() { const w = Math.max(320, innerWidth), h = Math.max(240, innerHeight), dpr = T.dpr || Math.min(devicePixelRatio || 1, 2), q = TIERS[cur]; const k = Math.min(dpr, Math.sqrt(q.px / (w * h))) * S.scale, W = Math.round(w * k), H = Math.round(h * k); renderer.setSize(W, H, false); cam.aspect = w / h; cam.updateProjectionMatrix(); post.resize(W, H); S.cut = true; }
function setTier(t) { S.tier = t; cur = t === 'auto' ? AUTO : t; S.scale = 1; store.set('tier', t); if (!post) return; applyTier(); }
function applyTier() { post.srt.dispose(); post = new Post(renderer, TIERS[cur]); water.mat.defines.SSR = TIERS[cur].ssr; water.mat.needsUpdate = true; resize(); fps.t = 0; fps.n = 0; fps.skip = 40; }
const fps = { t: 0, n: 0, skip: 60 };
function adapt(ms) { // 프레임이 밀리면 해상도 -> 품질 순서로 낮춘다
  if (S.tier !== 'auto' || document.hidden) return; if (fps.skip-- > 0) return; fps.t += Math.min(ms, 120); if (++fps.n < 50) return; const a = fps.t / fps.n; fps.t = fps.n = 0;
  if (a > 21.5) { if (S.scale > .72) { S.scale = Math.max(.7, S.scale * clamp(17 / a, .78, .94)); resize(); fps.skip = 12; } else if (cur !== 'low') { cur = cur === 'high' ? 'medium' : 'low'; S.scale = 1; applyTier(); } fps.up = 0; } else if (a < 17.6 && S.scale < 1 && ++fps.up > 9) { S.scale = Math.min(1, S.scale * 1.06); resize(); fps.up = 0; }
}
addEventListener('resize', () => post && resize());
function loop(t) { if (S.mode === 'dead') return; requestAnimationFrame(loop); const ms = t - last; if (ms < 3) return; last = t; const dt = clamp(ms / 1000, .001, .05); if (S.mode === 'pause') { padPause(); return; } if (document.hidden) return; step(dt); draw(dt); adapt(ms); }
function padPause() { const gp = [...(navigator.getGamepads?.() || [])].find(Boolean); if (gp) { const st = gp.buttons[9]?.pressed; if (st && !pad.st) pause(false); pad.st = st; } }

// ---------- UI ----------
const fmt = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; const hud = on => $('hud').hidden = !on, show = id => { for (const k of ['title', 'pause', 'result', 'help']) $(k).hidden = k !== id; if (id) $(id).querySelector('.go')?.focus({ preventScroll: true }); };
const HINTS = [[0, 'W로 전진, A와 D로 방향을 잡으세요', 9], [9.5, '붉은 게이트 사이를 지나면 점수와 콤보가 쌓입니다', 7], [19, 'Space를 누르고 있다가 파도를 오를 때 놓으면 높이 뜁니다', 8], [28, '공중에서 A, D로 회전, Space와 방향키로 공중돌기', 8], [37, '물살 게이지가 차면 Shift로 전력 질주', 7]]; const HT = ['화면 아래 화살표로 방향을 잡으세요', null, '점프를 누르고 있다가 파도를 오를 때 놓으세요', '공중에서 화살표로 회전, 점프와 함께 누르면 옆돌기', '물살 게이지가 차면 질주를 누르세요']; let hintI = -1;
function hudTick(dt) {
  const g = game; $('time').textContent = fmt(g.time); $('score').textContent = g.score.toLocaleString(); $('kmh').textContent = Math.round(g.speed * 3.6); $('flow').style.transform = `scaleX(${g.flow.toFixed(3)})`; $('flowbox').classList.toggle('full', g.flow > .5); $('dot').style.left = clamp(g.s / FINISH) * 100 + '%'; $('charge').style.opacity = g.charge > .03 ? 1 : 0; $('charge').firstElementChild.style.transform = `scaleX(${g.charge})`; const m = Math.min(8, 1 + Math.floor((g.combo - 1) / 2) * .5); $('combo').style.opacity = m > 1 ? 1 : 0; if (g.combo > 1) { $('combo').firstElementChild.textContent = `x${m}`; $('combo').lastElementChild.textContent = `${g.combo} 콤보`; } g.crew.forEach((c, i) => $('crew').children[i].classList.toggle('off', !c)); $('speed').style.opacity = smooth(15, 26, g.speed);
  const i = HINTS.findIndex(h => g.time >= h[0] && g.time < h[0] + h[2]); if (i !== hintI) { hintI = i; const el = $('hint'); el.style.opacity = i >= 0 ? 1 : 0; el.hidden = i < 0; if (i >= 0) el.textContent = touch && HT[i] || HINTS[i][1]; }
  const sw = g.swimmers[0]; const a = $('sos'); if (sw) { tmp.set(sw.x, sw.y + 1.6, sw.z).project(cam); const beh = tmp.z > 1; a.hidden = false; a.style.left = clamp(beh ? .5 : tmp.x * .5 + .5, .06, .94) * 100 + '%'; a.style.top = clamp(beh ? .88 : .5 - tmp.y * .5, .14, .86) * 100 + '%'; a.lastElementChild.textContent = Math.round(Math.hypot(sw.x - g.p.x, sw.z - g.p.z)) + 'm'; } else a.hidden = true;
}
function anim(el, kf, o) { return el.animate(kf, { easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both', ...o }); }
function pop(e) { const d = document.createElement('div'); d.className = e.big ? 'big' : ''; const a = document.createElement('b'), b = document.createElement('span'); a.textContent = e.label; b.textContent = '+' + e.points.toLocaleString(); d.append(a, b); const P = $('pop'); P.prepend(d); while (P.children.length > 4) P.lastChild.remove(); anim(d, [{ opacity: 0, transform: 'scale(1.35)' }, { opacity: 1, transform: 'none' }], { duration: 240 }); setTimeout(() => anim(d, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-14px)' }], { duration: 320 }).onfinish = () => d.remove(), e.big ? 1900 : 1200); }
function toast(m, c) { const t = $('toast'); t.textContent = m; t.className = c; t.getAnimations().forEach(a => a.cancel()); anim(t, [{ opacity: 0, transform: 'translate(-50%,10px)' }, { opacity: 1, transform: 'translate(-50%,0)', offset: .08 }, { opacity: 1, transform: 'translate(-50%,0)', offset: .85 }, { opacity: 0, transform: 'translate(-50%,0)' }], { duration: 2800, easing: 'ease-out' }); }
function section(i) { const s = SECTIONS[i], b = $('sec'); b.firstElementChild.textContent = s.name; b.lastElementChild.textContent = s.sub; b.getAnimations().forEach(a => a.cancel()); anim(b, [{ opacity: 0, transform: 'translateX(-26px)' }, { opacity: 1, transform: 'none', offset: .12 }, { opacity: 1, transform: 'none', offset: .82 }, { opacity: 0, transform: 'none' }], { duration: 3600 }); }
function flash() { anim($('hurt'), [{ opacity: .75 }, { opacity: 0 }], { duration: 480, easing: 'ease-out' }); }
function result(e) {
  count('finish'); S.mode = 'result'; C.a = 0; hud(false); const nb = !S.best || e.total > S.best.total; if (nb) { S.best = { total: e.total, time: e.time }; store.set('best', S.best); } $('grade').textContent = e.grade; $('rtitle').textContent = nb ? '최고 기록 경신' : '협곡 완주'; $('total').textContent = e.total.toLocaleString(); const g = game;
  $('rows').replaceChildren(...[['기록', fmt(e.time)], ['주행 점수', e.base.toLocaleString()], ['시간 보너스', '+' + e.timeBonus.toLocaleString()], [`생존 승무원 ${g.crewCount}명`, '+' + e.crew.toLocaleString()], ['게이트', `${g.gatesHit}/${river.gates.length}`], ['공중 묘기', g.tricks + '회'], ['가장 긴 체공', g.maxAir.toFixed(1) + '초'], ['최고 속도', Math.round(g.topSpeed * 3.6) + 'km/h'], ['최대 콤보', g.bestCombo]].map(([a, b]) => { const d = document.createElement('div'), x = document.createElement('dt'), y = document.createElement('dd'); x.textContent = a; y.textContent = b; d.append(x, y); return d; })); show('result');
}
const touch = matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches; if (touch) { document.body.classList.add('touch'); for (const [id, k] of [['tl', 'l'], ['tr', 'r'], ['tj', 'j'], ['tb', 'b']]) { const e = $(id); e.addEventListener('pointerdown', x => { x.preventDefault(); e.setPointerCapture(x.pointerId); tilt[k] = 1; }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) e.addEventListener(n, () => tilt[k] = 0); } }
addEventListener('keydown', e => { if (e.repeat && S.mode === 'run') { if (/Space|Arrow/.test(e.code)) e.preventDefault(); return; } if (S.mode === 'run') { if (/Space|Arrow|Shift/.test(e.code)) e.preventDefault(); keys.add(e.code); if (e.code === 'Escape' || e.code === 'KeyP') pause(true); if (e.code === 'KeyR' && game.state === 'run' && game.wipe <= 0) game.respawn(); if (e.code === 'KeyM') mute(); } else if (S.mode === 'pause' && (e.code === 'Escape' || e.code === 'KeyP')) pause(false); else if (!$('help').hidden && e.code === 'Escape') title(); });
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); if (!T.manual) pause(true); }); document.addEventListener('visibilitychange', () => document.hidden && pause(true));
function mute() { sound.set('on', !sound.on); syncOpts(); }
async function setTime(t) { if (t === S.time || S.busy) return; S.busy = true; S.time = t; store.set('time', t); syncOpts(); S.fade = 1; for (const _ of makeSky(renderer, t, T.sky || 2048)) { S.fade = 1; await tick(); } S.busy = false; }
const seg = (id, items, get, set) => { const b = $(id); b.replaceChildren(...items.map(([v, n]) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = n; x.dataset.v = v; x.onclick = () => { set(v); sound.event({ type: 'ui' }); syncOpts(); }; return x; })); b._get = get; };
function syncOpts() { for (const b of document.querySelectorAll('.seg')) for (const x of b.children) x.setAttribute('aria-pressed', String(x.dataset.v === String(b._get()))); }
for (const n of ['1', '2']) seg('time' + n, Object.entries(PRESETS).map(([k, v]) => [k, v.name]), () => S.time, setTime);
for (const n of ['1', '2']) seg('tier' + n, [['auto', '자동'], ...Object.entries(TIERS).map(([k, v]) => [k, v.name])], () => S.tier, setTier);
seg('snd', [['true', '켬'], ['false', '끔']], () => sound.on, v => sound.set('on', v === 'true')); seg('mus', [['true', '켬'], ['false', '끔']], () => sound.music, v => sound.set('music', v === 'true')); syncOpts();
for (const [id, f] of [['go', begin], ['again', begin], ['restart', begin], ['resume', () => pause(false)], ['home', () => { sound.c?.resume?.(); attract(); title(); }], ['home2', () => { attract(); title(); }], ['how', () => show('help')], ['back', title], ['pbtn', () => pause(true)]]) $(id).addEventListener('click', f);
if (T.manual) window.__g = { S, C, U, river, sound, get game() { return game; }, get world() { return world; }, get post() { return post; }, get raft() { return raft; }, get fx() { return fx; }, get water() { return water; }, get flora() { return flora; }, cam, G3, renderer, begin, step, draw, camera, setTime, resize, result, THREE, bot: () => bot, tick: hudTick };
boot().then(() => window.__ready = true, e => { console.error(e); $('loadmsg').textContent = '불러오는 중 문제가 생겼습니다. 새로 고쳐 주세요.'; window.__err = String(e.stack || e); });
