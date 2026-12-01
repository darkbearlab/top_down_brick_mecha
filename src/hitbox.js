// ---------- 命中判定照模型（BAL.geoHit，2026-12-01）----------
// 每台機體的判定 = 零件外型的方塊（shapes.js / parts.js 的資料，跟畫出來的模型同一份；無頭模式也有）
//   上半身（軀幹、頭、手臂、手上的武器、背部）跟著 torsoYaw、腳跟著 legYaw；架起來的背部武器會往上往前移；走路 / 揮手的動作不算
//   部位被打掉 → 那些方塊就沒有了（子彈穿過去）；腳打壞了還拖著 → 照樣擋子彈，傷害算在軀幹（mech.js hitMech）
// 蟲子、蟲群、旋停機的模型是另外做的 → hasBoxes = false，照舊用圓和機率表
// 沒有彈道的攻擊（火焰、光束劍、飛彈…）：samplePart 從攻擊的方向隨機打一條射線進去，碰到哪裡算哪裡
//   高度照武器的 hit（parts.js HIT_PROF）：at = low 腳 / mid 軀幹 / high 頭，s = 上下散布倍率，w = 左右散布（格）
import { getShape, pointOf, shapeKeys, shellBox, slotLayout, V } from './model.js';
import { CORES } from './parts.js';

const F = V / 2;   // 外型方塊的單位（1/32）
const SLOTS = ['armL', 'armR', 'backL', 'backR'];
const READY = [0, 3 / 16, 7 / 16];   // 背部武器架起來往上、往前多少（跟 mech.js 的 READY_OFF 一樣）
const PAD = 0.05;                    // 子彈有粗細：每個方塊往外多算一點
const MID_S = 0.45;                  // 上下散布的標準差 = 軀幹高度 × 0.45（標準雙足：腳 15%、軀幹 / 手臂 73%、頭 11%）

export const hasBoxes = m => !m.bug && !m.swarm && !m.quad;
export const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(Math.PI * 2 * Math.random());

// 一台機體的方塊：{ legs: [...], torso: [...] }，每塊 { p: 部位, a: 最小角, b: 最大角 }（公尺、還沒乘體型；y 從腳底算）
function build(m) {
  const lo = m.loadout, K = shapeKeys(lo), hip = m.model.hipY;
  const torsoS = getShape(K.torso), headS = getShape(K.head), armS = getShape(K.arm), pelvis = getShape(K.legs), leg = getShape(K.leg);
  const out = { legs: [], torso: [] };
  const add = (list, p, boxes, [ox, oy, oz], flip = false) => {
    for (const [x0, y, z, w, h, d] of boxes) {
      const x = flip ? -x0 - w : x0;
      list.push({ p, a: [x * F + ox, y * F + oy, z * F + oz], b: [(x + w) * F + ox, (y + h) * F + oy, (z + d) * F + oz] });
    }
  };
  const shell = k => lo.cores?.[k] ? [shellBox(lo.cores[k].box).slice(0, 6).map(v => v * 2)] : [];
  add(out.torso, 'torso', [...shell('torso'), ...torsoS.boxes], [0, hip, 0]);
  const hp = pointOf(torsoS, 'head') ?? [0, CORES[lo.core].top, 0];
  add(out.torso, 'head', [...shell('head'), ...headS.boxes], [hp[0] * V, hip + hp[1] * V, hp[2] * V]);
  for (const slot of SLOTS) {
    if (!m.parts[slot]) continue;
    const L = slotLayout(lo, slot, torsoS, armS), at = [L.mount[0] * V, hip + L.mount[1] * V, L.mount[2] * V];
    if (L.arm) add(out.torso, slot, armS.boxes, at, L.R);
    if (L.WS) add(out.torso, L.arm && m.parts['wpn' + slot[3]] ? 'wpn' + slot[3] : slot, L.WS.boxes.map(([x, y, z, w, h, d]) => [x + L.off[0] * 2, y + L.off[1] * 2, z + L.off[2] * 2, w, h, d]), at, L.R);
  }
  if (pelvis) add(out.legs, 'legs', pelvis.boxes, [0, 0, 0]);
  if (leg && pelvis && pointOf(pelvis, 'legL')) for (const side of ['L', 'R']) {
    const [x, y, z] = pointOf(pelvis, 'leg' + side);
    add(out.legs, 'legs', leg.boxes, [x * V, y * V, z * V], side === 'R');
  }
  // 高度（上下散布用）和最遠伸到多遠（粗篩用）
  const range = p => { let a = Infinity, b = -Infinity; for (const q of out.torso) if (q.p === p) { a = Math.min(a, q.a[1]); b = Math.max(b, q.b[1]); } return a < b ? [a, b] : null; };
  const t = range('torso') ?? [hip, hip + 0.7], h = range('head') ?? [t[1], t[1] + 0.3];
  out.lo = t[0]; out.hi = t[1]; out.top = Math.max(h[1], t[1]);
  let R2 = 0;
  for (const q of [...out.legs, ...out.torso]) {
    const x = Math.max(Math.abs(q.a[0]), Math.abs(q.b[0])), z = Math.max(Math.abs(q.a[2]), Math.abs(q.b[2]));
    R2 = Math.max(R2, x * x + z * z);
  }
  out.R = Math.sqrt(R2) + READY[2] + PAD * 2;
  return out;
}
export const boxesOf = m => m.hitB ??= build(m);
export const hitR = m => boxesOf(m).R * (m.k ?? 1);

// 射線 (x, y, z) + t · (dx, dy, dz)，t0 ≤ t ≤ t1：最先碰到哪個部位 → { t, part }；沒碰到 → null
export function rayParts(m, x, y, z, dx, dy, dz, t0, t1, pad = PAD) {
  const B = boxesOf(m), k = m.k ?? 1;
  let best = null, bt = t1;
  for (const key of ['torso', 'legs']) {
    const yaw = key === 'legs' ? m.legYaw : m.torsoYaw, s = Math.sin(yaw), c = Math.cos(yaw), X = x - m.x, Z = z - m.z;
    // 換成機體本地座標（除以體型；t 不變）
    const ox = (X * c - Z * s) / k, oy = (y - (m.flyH ?? 0)) / k, oz = (X * s + Z * c) / k;
    const ux = (dx * c - dz * s) / k, uy = dy / k, uz = (dx * s + dz * c) / k;
    for (const q of B[key]) {
      const P = m.parts[q.p];
      if (!P || P.broken && q.p !== 'legs' || q.p.startsWith('wpn') && m.parts['arm' + q.p[3]]?.broken) continue;   // 手臂沒了，手上的武器也不在那裡了
      let sy = 0, sz = 0;
      if (q.p === 'backL' || q.p === 'backR') { const r = m.readyK?.[q.p[4]] ?? 0; sy = READY[1] * r; sz = READY[2] * r; }
      let lo = t0, hi = bt;
      if (Math.abs(ux) < 1e-9) { if (ox < q.a[0] - pad || ox > q.b[0] + pad) continue; }
      else { const a = (q.a[0] - pad - ox) / ux, b = (q.b[0] + pad - ox) / ux; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); if (lo > hi) continue; }
      if (Math.abs(uy) < 1e-9) { if (oy < q.a[1] + sy - pad || oy > q.b[1] + sy + pad) continue; }
      else { const a = (q.a[1] + sy - pad - oy) / uy, b = (q.b[1] + sy + pad - oy) / uy; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); if (lo > hi) continue; }
      if (Math.abs(uz) < 1e-9) { if (oz < q.a[2] + sz - pad || oz > q.b[2] + sz + pad) continue; }
      else { const a = (q.a[2] + sz - pad - oz) / uz, b = (q.b[2] + sz + pad - oz) / uz; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); if (lo > hi) continue; }
      if (!best || lo < best.t) { bt = lo; best = { t: lo, part: q.p }; }
    }
  }
  return best;
}

// 武器打在這台身上的高度（世界座標）：g = 常態亂數（0 = 正中間）
const DEF = { at: 'mid', s: 1 };
export function aimHeight(m, prof = DEF, g = 0) {
  const k = m.k ?? 1, base = m.flyH ?? 0;
  if (!hasBoxes(m)) return base + (m.quad ? m.model.hipY * k + 0.15 : m.swarm || m.bug ? 0.4 * k : 1);
  const B = boxesOf(m), at = prof.at ?? 'mid', H = B.hi - B.lo;
  const [c, s] = at === 'low' ? [B.lo * 0.5, B.lo * 0.4] : at === 'high' ? [(B.hi + B.top) / 2, H * 0.3] : [(B.lo + B.hi) / 2, H * MID_S];
  return base + Math.max(0.05, c + g * s * (prof.s ?? 1)) * k;
}

// 沒有彈道的攻擊：從 (dx, dz) 的方向打進去，隨機選一條射線
export function samplePart(m, dx, dz, prof = DEF) {
  const l = Math.hypot(dx, dz), k = m.k ?? 1, D = hitR(m) + 0.5;
  const ux = l > 1e-6 ? dx / l : 0, uz = l > 1e-6 ? dz / l : 1;
  for (let i = 0; i < 8; i++) {
    const w = gauss() * (prof.w ?? 0.35) * k;
    const r = rayParts(m, m.x - ux * D - uz * w, aimHeight(m, prof, gauss()), m.z - uz * D + ux * w, ux, 0, uz, 0, D * 2);
    if (r) return r.part;
  }
  return 'torso';
}
// 從正上方砸下來（垂直飛彈）：在機體中心附近隨機一點往下找最上面的東西
export function samplePartTop(m, w = 0.28) {
  const k = m.k ?? 1, top = (m.flyH ?? 0) + (boxesOf(m).top + 1.5) * k;
  for (let i = 0; i < 8; i++) {
    const r = rayParts(m, m.x + gauss() * w * k, top, m.z + gauss() * w * k, 0, -1, 0, 0, top + 1);
    if (r) return r.part;
  }
  return 'torso';
}
