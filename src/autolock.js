// ---------- 自動鎖定（試玩，2026-12-01；只有本地玩家，線上模式不用）----------
// 鎖住一台看得見的敵人，上半身照自己的轉速轉過去，所有武器都打它（weapons.js 看 m.autoAim）
//   鎖誰：滑鼠轉向 = 最靠近畫面中間的；固定鏡頭 = 最靠近游標的（手把 = 最靠近右搖桿方向的）；分數由 main.js 給
//   距離 = 頭的鎖定距離；被牆擋住的不鎖。現在鎖的那台有優先權（別台要明顯更靠近才換，不會在兩台之間跳）
//   目標躲到牆後：LOST 秒內繼續瞄最後看到的位置，之後放掉
// 跟飛彈鎖定（sensors.js）是兩回事：飛彈照樣要在扇形裡慢慢鎖上（上半身對著目標，自然比較好鎖）
// 預判（lead，0～1）：補幾成的提前量。目標速度取最近約 VEL_T 秒的平均 → 突然轉向、推進還是閃得掉
// 按住 C（手把：按下左搖桿）暫時解除，自己瞄（打牆、打建築）
import * as THREE from 'three';
import { HEADLESS, addMat, scene } from './core.js';
import { rayBlock } from './arena.js';
import { activeSlot, slotBroken } from './mech.js';
import { headStats } from './sensors.js';
import { aimHeight } from './hitbox.js';
import { flightTime, leadBy } from './weapons.js';

const KEY = 'brickmecha.auto', LOST = 0.6, VEL_T = 0.2, KEEP = 0.7;
export const autoCfg = { on: true, lead: 0.6 };
if (!HEADLESS) try { const s = JSON.parse(localStorage.getItem(KEY)) ?? {}; if (typeof s.on === 'boolean') autoCfg.on = s.on; if (Number.isFinite(s.lead)) autoCfg.lead = Math.max(0, Math.min(1, s.lead)); } catch { /* 用預設 */ }
export function setAuto(k, v) { autoCfg[k] = v; try { localStorage.setItem(KEY, JSON.stringify(autoCfg)); } catch { /* 存不了就算了 */ } }

// 目前鎖的：o = 目標、x / z = 瞄的位置（看不到時停在最後看到的地方）、vx / vz = 平滑過的速度、lostT = 看不到多久
const A = { o: null, x: 0, z: 0, vx: 0, vz: 0, lostT: 0, lead: 0 };
export const autoTarget = () => A.o;

export function clearAuto(p = null) { A.o = null; if (p) p.autoAim = null; drawMark(); }

// 每幀：targets = 可能的目標、score(e) = 離「中間」多遠（越小越好，null = 不能鎖）、dt = 遊戲時間
// 有目標 → 設好 p.autoAim，回傳 { x, z, yaw }（目標位置、上半身要轉去的方向）；沒有 → null
export function updateAuto(p, targets, score, dt, firing = null) {
  const range = headStats(p).lockRange;
  const sees = e => {
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    if (d > range + (e === A.o ? 3 : 0)) return false;
    return d < 0.1 || rayBlock(p.x, p.z, dx / d, dz / d, d) >= d - e.r;
  };
  const ok = e => e !== p && e.alive && !e.drop && e.fogVis !== false && e.team !== p.team && e.team !== 'none';
  let best = null, bs = Infinity, cur = false;
  for (const e of targets) {
    if (!ok(e) || !sees(e)) continue;
    if (e === A.o) cur = true;
    let s = score(e);
    if (s == null) continue;
    if (e === A.o) s *= KEEP;
    if (s < bs) { bs = s; best = e; }
  }
  // 看不到現在這台了（還活著、還在場上）：先留一下
  const gone = !A.o || !targets.includes(A.o) || !A.o.alive || A.o.drop || A.o.team === p.team;
  if (!gone && !cur && (A.lostT += dt) < LOST) best = A.o;
  else if (best !== A.o) { A.o = best; A.lostT = 0; if (best) { A.vx = best.vx ?? 0; A.vz = best.vz ?? 0; } }
  if (!A.o) { p.autoAim = null; drawMark(); return null; }
  if (cur || A.lostT === 0) {
    A.lostT = 0; A.x = A.o.x; A.z = A.o.z;
    const k = 1 - Math.exp(-dt / VEL_T);
    A.vx += ((A.o.vx ?? 0) - A.vx) * k; A.vz += ((A.o.vz ?? 0) - A.vz) * k;
  } else A.vx = A.vz = 0;   // 看不到：瞄最後看到的位置，不預判
  A.lead = autoCfg.lead;
  p.autoAim = A;
  drawMark();
  const P = leadBy(A, p, torsoTime(p, firing));
  return { x: A.x, z: A.z, yaw: Math.atan2(P.x - p.x, P.z - p.z) };
}
// 上半身要抓的提前量：正在開火的武器（都沒開火 = 左右準備中的）平均要飛多久；會自己追蹤的、拋射的不算
function torsoTime(p, firing) {
  const d = Math.hypot(A.x - p.x, A.z - p.z), ts = { L: null, R: null };
  for (const side of ['L', 'R']) {
    const slot = activeSlot(p, side), g = p.guns?.[slot];
    if (!g || slotBroken(p, slot) || g.ammo <= 0 || ['missile', 'split', 'vmissile', 'napalm', 'module', 'shield'].includes(g.def.kind)) continue;
    ts[side] = flightTime(g.def, d);
  }
  const all = ['L', 'R'].filter(s => ts[s] != null), on = all.filter(s => firing?.[s]), use = on.length ? on : all;
  return use.length ? use.reduce((a, s) => a + ts[s], 0) / use.length : 0;
}

// ---------- 標記：腳下一圈青色的三段弧（慢慢轉）+ 頭上一個往下指的箭頭；看不到目標時變淡 ----------
let mark = null;
function makeMark() {
  const g = new THREE.Group(), mat = addMat(0x60f0ff, 0.8), ring = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = new THREE.Mesh(new THREE.RingGeometry(1.22, 1.34, 20, 1, i * Math.PI * 2 / 3, 1.4), mat);
    a.rotation.x = -Math.PI / 2; ring.add(a);
  }
  ring.position.y = 0.08;
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.36, 4), mat);
  arrow.rotation.x = Math.PI;
  g.add(ring, arrow); scene.add(g);
  return { g, ring, arrow, mat };
}
function drawMark() {
  if (HEADLESS) return;
  if (!A.o) { if (mark) mark.g.visible = false; return; }
  mark ??= makeMark();
  const t = performance.now() / 1000, o = A.o;
  mark.g.visible = true;
  mark.g.position.set(A.x, 0, A.z);
  mark.ring.scale.setScalar(o.r / 0.85); mark.ring.rotation.y = t * 1.2;
  mark.arrow.position.y = aimHeight(o, { at: 'high' }) + 0.75 * (o.k ?? 1) + Math.sin(t * 5) * 0.06;
  mark.arrow.rotation.y = t * 2;
  mark.mat.opacity = A.lostT > 0 ? 0.25 : 0.8;
}
