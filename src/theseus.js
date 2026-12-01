// ---------- 拼裝連戰（忒修斯之船，2026-12-01 試玩版）：規則，沒有畫面 ----------
// 流程：選對手 → 空投 → 打 → 收穫（換裝 / 放庫存）→ 剩下的拆成廢料 → 修理、補彈藥、升級庫存 → 下一場；一輪 RULES.stages 場
//   收穫：敵方王牌沒壞的部位都可以拿（mech.js onAceDestroyed）；晶片 1 要頭還在、晶片 2 和主動裝置要軀幹還在
//   廢料：壞掉的部位（junk）、沒拿的零件（keep）、雜魚；修理、補彈藥、升級庫存用同一種，可以留到下一場
//   自己壞掉的部位：可以修，但貴（revive 倍）而且一次要修到 reviveTo；軀幹壞掉這輪就結束了，不會碰到
//   庫存：只放武器、晶片、主動裝置（還沒壞的）；格數有限，放著不會自己修好
//   零件沒有老化；每個零件記得自己的耐久、彈藥、裝甲、顏色、是誰身上拆來的（from；原裝的 = null）
//   過半擊毀固定開，照出擊時的總耐久算（mech.js halfBase）
// 畫面在 theseusui.js、串起來在 main.js；電腦自動打整輪：tools/sim/theseus.mjs
import { ARMS, CORES, CQ_ACES, HEADS, HP_MUL, LEGS, WEAPONS, armorOf, backHp, gunSlot, limbOf, wpnHp } from './parts.js';
import { CHIPS, DEVICES } from './tech.js';

export const RULES = {
  stages: 5,
  // 沒壞的零件拆掉：耐久 × 這個比例 = 廢料（1 廢料 = 修 1 點耐久）→ 換零件一定比拆了修划算，所以不用老化
  //   自動打整輪（tools/sim/theseus.mjs）：35% / 20% 整備後幾乎全滿（受傷沒差）、10% 太少；15% 每場後面慢慢累積到 88% 左右
  keep: 0.15,
  junk: 0.04,       // 壞掉的零件：耐久上限 × 這個比例（沒壞的至少也值這麼多 → 保留零件一定不會比較虧）
  revive: 2, reviveTo: 0.5,   // 修自己壞掉的部位：價格 ×2、一次要修到一半（之後照一般價格）
  ammoFull: 40,     // 任何武器補滿彈藥（從 0 到滿）的廢料；拆掉還有彈藥的武器也照這個 × keep
  gear: 10,         // 拆掉一個晶片 / 主動裝置
  grunt: 8,         // 每台雜魚
  cap: 2, capCost: [60, 100],   // 庫存格數、每多一格的價格（最多 2 + 2 格）
  backupK: 0.35,    // 備用零件的耐久（真的沒有腳 / 沒有武器可用又付不起時才給）
};
export const PART_SLOTS = ['head', 'torso', 'armL', 'armR', 'legs', 'wpnL', 'wpnR', 'backL', 'backR'];
export const GEAR_SLOTS = ['chip0', 'chip1', 'device'];
export const ALL_SLOTS = [...PART_SLOTS, ...GEAR_SLOTS];
export const SLOT_LABEL = { head: '頭部', torso: '軀幹', armL: '左手臂', armR: '右手臂', legs: '腳部', wpnL: '左手武器', wpnR: '右手武器', backL: '左背', backR: '右背', chip0: '晶片（頭部）', chip1: '晶片（軀幹）', device: '主動裝置' };
export const kindOf = slot => slot.startsWith('chip') ? 'chip' : slot === 'device' || slot === 'head' || slot === 'torso' || slot === 'legs' ? slot : slot.slice(0, -1);
const KINDS = { head: HEADS, torso: CORES, legs: LEGS, arm: ARMS, wpn: WEAPONS, back: WEAPONS, chip: CHIPS, device: DEVICES };
export const KIND_LABEL = { head: '頭部', torso: '軀幹', legs: '腳部', arm: '手臂', wpn: '手持武器', back: '背部武器', chip: '晶片', device: '主動裝置' };
export const isGear = it => it.kind === 'chip' || it.kind === 'device';
export const isWeapon = it => it.kind === 'wpn' || it.kind === 'back';
export const stockable = it => (isGear(it) || isWeapon(it)) && it.k > 0;

// ---------- 零件 ----------
// { uid, kind, id, k（耐久剩幾成，0 = 壞掉）, a（彈藥剩幾成；不吃彈藥 = null）, armor, skin, from: null 原裝 / { name, stage } }
let UID = 0;
export const defOf = it => KINDS[it.kind][it.id];
const usesAmmo = (kind, id) => (kind === 'wpn' || kind === 'back') && WEAPONS[id].ammo > 0;
export function makeItem(kind, id, o = {}) {
  return { uid: ++UID, kind, id, k: 1, armor: 'composite', skin: null, from: null, ...o, a: usesAmmo(kind, id) ? o.a ?? 1 : null };
}
// 耐久上限（跟 parts.js computeSpec 一樣；晶片、裝置沒有耐久）
export function itemMax(it) {
  if (isGear(it)) return 0;
  return it.kind === 'arm' ? Math.round(ARMS[it.id].hp * HP_MUL) : it.kind === 'wpn' ? wpnHp(it.id) : it.kind === 'back' ? backHp(it.id) : defOf(it).hp * HP_MUL;
}
// 拆掉換多少廢料
export function scrapOf(it) {
  if (isGear(it)) return RULES.gear;
  if (it.k <= 0) return itemMax(it) * RULES.junk;
  return Math.max(itemMax(it) * RULES.junk, itemMax(it) * it.k * RULES.keep) + (it.a ?? 0) * RULES.ammoFull * RULES.keep;
}

// ---------- 一輪 ----------
const START = { head: 'std', core: 'std', limbL: 'std', limbR: 'std', legs: 'biped', armL: 'mg', armR: 'autocannon', backL: 'missile', backR: null, chips: [null, null], device: null,
  armor: { head: 'composite', torso: 'composite', arms: 'composite', legs: 'composite' } };
const idIn = (lo, slot) => slot === 'torso' ? lo.core : slot === 'head' || slot === 'legs' ? lo[slot] : slot.startsWith('arm') ? limbOf(lo, slot[3]) : slot.startsWith('chip') ? lo.chips?.[+slot[4]] ?? null : slot === 'device' ? lo.device ?? null : lo[gunSlot(slot)] ?? null;
export function newRun(lo = START) {
  const R = { stage: 1, scrap: 0, cap: RULES.cap, stock: [], pool: [], open: false, slots: {}, used: [], swaps: 0, backups: 0, kills: 0 };
  for (const s of ALL_SLOTS) { const id = idIn(lo, s); R.slots[s] = id ? makeItem(kindOf(s), id, { armor: PART_SLOTS.includes(s) ? armorOf(lo, s) : null }) : null; }
  R.originals = PART_SLOTS.filter(s => R.slots[s]).length;
  return R;
}
// 還裝在身上的原裝零件有幾個
export const originalsLeft = R => PART_SLOTS.filter(s => R.slots[s] && !R.slots[s].from).length;

// 這台現在的配裝（parts.js 的 armor / skin / cond / ammo 都照部位記）
export function loadoutOf(R) {
  const S = R.slots, id = s => S[s]?.id ?? null;
  const lo = { name: '拼裝機', head: id('head'), core: id('torso'), limbL: id('armL'), limbR: id('armR'), legs: id('legs'), armL: id('wpnL'), armR: id('wpnR'), backL: id('backL'), backR: id('backR'),
    chips: [id('chip0'), id('chip1')], device: id('device'), armor: { head: S.head.armor, torso: S.torso.armor, arms: S.armL.armor, legs: S.legs.armor }, skin: {}, cond: {}, ammo: {} };
  for (const s of PART_SLOTS) {
    const it = S[s];
    if (!it) continue;
    lo.armor[s] = it.armor;
    if (it.skin) lo.skin[s] = it.skin;
    if (it.k < 1) lo.cond[s] = it.k;
    if (it.a != null) lo.ammo[gunSlot(s)] = it.a;
  }
  return lo;
}
const shieldOf = (m, slot) => m.shield && !m.shield.front && m.shield.slot === gunSlot(slot) && slot !== gunSlot(slot) ? m.shield : null;
// 打完：把機體現在的狀態寫回零件
export function readBack(R, m) {
  for (const s of PART_SLOTS) {
    const it = R.slots[s], p = m.parts[s];
    if (!it || !p) continue;
    const sh = shieldOf(m, s), g = m.guns?.[gunSlot(s)];
    it.k = p.broken || !(p.hp > 0) ? 0 : Math.min(1, p.hp / p.max, sh ? sh.hp / sh.max : 1);
    if (it.a != null && g && Number.isFinite(g.max) && g.max > 0 && !s.startsWith('arm')) it.a = it.k > 0 ? Math.max(0, Math.min(1, g.ammo / g.max)) : 0;
  }
}

// ---------- 收穫 ----------
// infos = 這場擊毀的王牌（onAceDestroyed 的 info）、grunts = 擊毀幾台雜魚；可以拿的放進 R.pool，壞掉的和雜魚直接變廢料
export function harvest(R, infos, grunts = 0) {
  const got = { junk: 0, grunts: grunts * RULES.grunt, items: 0 };
  R.pool = []; R.open = true;
  for (const I of infos) {
    const lo = I.mech.loadout, from = { name: I.name, stage: R.stage }, alive = new Set(I.parts.map(p => p.slot));
    for (const p of I.parts) if (p.id && PART_SLOTS.includes(p.slot)) R.pool.push(makeItem(kindOf(p.slot), p.id, { k: Math.min(1, p.k), a: p.ammoMax ? p.ammo / p.ammoMax : null, armor: p.armor, skin: p.skin, from }));
    for (const s of I.lost) { const id = idIn(lo, s); if (id && PART_SLOTS.includes(s)) got.junk += scrapOf(makeItem(kindOf(s), id, { k: 0 })); }
    if (alive.has('head') && CHIPS[lo.chips?.[0]]) R.pool.push(makeItem('chip', lo.chips[0], { from }));
    if (alive.has('torso')) {
      if (CHIPS[lo.chips?.[1]]) R.pool.push(makeItem('chip', lo.chips[1], { from }));
      if (DEVICES[lo.device]) R.pool.push(makeItem('device', lo.device, { from }));
    }
    R.kills++;
  }
  got.items = R.pool.length;
  R.scrap += got.junk + got.grunts;
  return got;
}
const take = (R, it) => { for (const L of [R.pool, R.stock]) { const i = L.indexOf(it); if (i >= 0) return { L, i }; } return null; };
// 能不能裝在這裡（同類；同一種晶片不能插兩片）
export const fits = (R, slot, it) => it.kind === kindOf(slot) && !(it.kind === 'chip' && R.slots[slot === 'chip0' ? 'chip1' : 'chip0']?.id === it.id);
// 裝上：從收穫拿 → 換下來的回到收穫區；從庫存拿 → 換下來的放進那一格（壞掉的放不進庫存 → 收穫區還開著就放那裡，不然直接拆掉）
export function equip(R, slot, it) {
  const at = take(R, it);
  if (!at || !fits(R, slot, it)) return false;
  const old = R.slots[slot];
  at.L.splice(at.i, 1);
  R.slots[slot] = it;
  R.swaps++;
  if (old) {
    if (at.L === R.stock && stockable(old)) R.stock.splice(at.i, 0, old);
    else if (R.open) R.pool.push(old);
    else R.scrap += scrapOf(old);
  }
  return true;
}
// 拆下武器 / 晶片 / 裝置（不裝東西，例如太重）：收穫區還開著就放那裡，不然要有庫存
export function unequip(R, slot) {
  const it = R.slots[slot];
  if (!it || !(isWeapon(it) || isGear(it))) return false;
  if (R.open) R.pool.push(it); else if (stockable(it) && R.stock.length < R.cap) R.stock.push(it); else return false;
  R.slots[slot] = null;
  return true;
}
export function toStock(R, it) {
  const at = take(R, it);
  if (!at || at.L !== R.pool || !stockable(it) || R.stock.length >= R.cap) return false;
  at.L.splice(at.i, 1); R.stock.push(it);
  return true;
}
// 拆掉庫存裡的一個
export function scrapStock(R, it) {
  const i = R.stock.indexOf(it);
  if (i < 0) return 0;
  const v = scrapOf(it);
  R.stock.splice(i, 1); R.scrap += v;
  return v;
}
export const poolScrap = R => R.pool.reduce((a, it) => a + scrapOf(it), 0);
// 收穫結束：沒拿的全部拆掉
export function closePool(R) { const v = poolScrap(R); R.scrap += v; R.pool = []; R.open = false; return v; }

// ---------- 整備 ----------
// 修理：{ cost 要多少、to 修到幾成 }；壞掉的一次要修到 reviveTo（廢料不夠就不能修）；其他的有多少修多少
export function repairQuote(R, slot) {
  const it = R.slots[slot];
  if (!it || isGear(it) || it.k >= 1) return null;
  const max = itemMax(it);
  if (it.k <= 0) { const cost = max * RULES.reviveTo * RULES.revive; return { cost, full: cost, to: RULES.reviveTo, revive: true, ok: R.scrap >= cost }; }
  const full = max * (1 - it.k), cost = Math.min(full, R.scrap);
  return { cost, full, to: Math.min(1, it.k + cost / max), revive: false, ok: cost > 0.5 || full <= 0.5 };
}
export function repair(R, slot, limit = Infinity) {
  const q = repairQuote(R, slot);
  if (!q?.ok) return false;
  const it = R.slots[slot], max = itemMax(it);
  if (q.revive) { R.scrap -= q.cost; it.k = q.to; return true; }
  const pay = Math.min(q.cost, limit);
  R.scrap = Math.max(0, R.scrap - pay); it.k = Math.min(1, it.k + pay / max);
  if (it.k > 0.999) it.k = 1;
  return true;
}
export function refillQuote(R, slot) {
  const it = R.slots[slot];
  if (!it || it.a == null || it.a >= 1 || it.k <= 0) return null;
  const full = (1 - it.a) * RULES.ammoFull, cost = Math.min(full, R.scrap);
  return { cost, full, to: Math.min(1, it.a + cost / RULES.ammoFull), ok: cost > 0.2 || full <= 0.2 };
}
export function refill(R, slot, limit = Infinity) {
  const q = refillQuote(R, slot);
  if (!q?.ok) return false;
  const it = R.slots[slot], pay = Math.min(q.cost, limit);
  R.scrap = Math.max(0, R.scrap - pay); it.a = Math.min(1, it.a + pay / RULES.ammoFull);
  if (it.a > 0.999) it.a = 1;
  return true;
}
export const capCost = R => RULES.capCost[R.cap - RULES.cap] ?? null;
export function upgradeCap(R) {
  const c = capCost(R);
  if (c == null || R.scrap < c) return false;
  R.scrap -= c; R.cap++;
  return true;
}
// 自動整備：壞掉的腳先修；然後一直補「剩最少」的那一項（部位耐久或彈藥），每次補 10%；都滿了還有剩才修其他壞掉的
export function autoFix(R) {
  if (R.slots.legs.k <= 0) repair(R, 'legs');
  for (let n = 0; n < 400 && R.scrap > 0.5; n++) {
    let best = null;
    for (const s of PART_SLOTS) {
      const it = R.slots[s];
      if (!it || it.k <= 0) continue;
      if (it.k < 1 && (!best || it.k < best.v)) best = { v: it.k, s, hp: true };
      if (it.a != null && it.a < 1 && (!best || it.a < best.v)) best = { v: it.a, s, hp: false };
    }
    if (!best) { const b = PART_SLOTS.filter(s => R.slots[s]?.k <= 0 && repairQuote(R, s)?.ok).sort((x, y) => repairQuote(R, x).cost - repairQuote(R, y).cost)[0]; if (!b) break; repair(R, b); continue; }
    if (!(best.hp ? repair(R, best.s, itemMax(R.slots[best.s]) * 0.1) : refill(R, best.s, RULES.ammoFull * 0.1))) break;
  }
}

// ---------- 出擊前：要能走、要有一把能用的武器 ----------
const isGun = it => it && isWeapon(it) && !['shield', 'module'].includes(WEAPONS[it.id].kind);
const armOk = (R, slot) => !slot.startsWith('wpn') || R.slots['arm' + slot[3]]?.k > 0;
export const usable = (R, slot) => { const it = R.slots[slot]; return !!isGun(it) && it.k > 0 && (it.a == null || it.a > 0) && armOk(R, slot); };
const GUN_SLOTS = ['wpnL', 'wpnR', 'backL', 'backR'];
export const armed = R => GUN_SLOTS.some(s => usable(R, s));
const reviveCost = it => itemMax(it) * RULES.reviveTo * RULES.revive;
// 讓哪一把能用最便宜、要多少廢料（庫存裡有能用的 = 0）
function cheapestGun(R) {
  if (R.stock.some(it => isGun(it) && (it.a == null || it.a > 0) && (it.kind === 'back' || ['L', 'R'].some(s => R.slots['arm' + s].k > 0)))) return 0;
  let best = Infinity;
  for (const s of GUN_SLOTS) {
    const it = R.slots[s];
    if (!isGun(it)) continue;
    let c = it.k <= 0 ? reviveCost(it) : 0;
    if (!armOk(R, s)) c += reviveCost(R.slots['arm' + s[3]]);
    if (it.a != null && (it.a <= 0 || it.k <= 0)) c += RULES.ammoFull * 0.1;
    best = Math.min(best, c);
  }
  return best;
}
// 缺什麼又付不起（'legs' / 'gun'）→ 可以領備用零件；收穫區還開著時先不給（可能換得到）
export function needBackup(R) {
  if (R.open) return [];
  const out = [];
  if (R.slots.legs.k <= 0 && R.scrap < reviveCost(R.slots.legs)) out.push('legs');
  if (!armed(R) && cheapestGun(R) > R.scrap) out.push('gun');
  return out;
}
export function giveBackup(R) {
  const from = { name: '備用零件', stage: R.stage }, k = RULES.backupK, put = (slot, it) => { const old = R.slots[slot]; if (old) R.scrap += scrapOf(old); R.slots[slot] = it; };
  for (const n of needBackup(R)) {
    R.backups++;
    if (n === 'legs') { put('legs', makeItem('legs', 'biped', { k, from })); continue; }
    const side = ['R', 'L'].find(s => R.slots['arm' + s].k > 0) ?? 'R';
    if (R.slots['arm' + side].k <= 0) put('arm' + side, makeItem('arm', 'light', { k, from }));
    put('wpn' + side, makeItem('wpn', 'mg', { k, a: 0.5, from }));
  }
}
export const canLaunch = R => !R.open && armed(R);

// ---------- 對手：每場兩組選一組 ----------
// tiers = 從哪幾階的王牌挑（parts.js CQ_ACES 的 tier）、aces = 幾台、diff = 難度、grunts = 幾台雜魚
export const STAGES = [
  { tiers: [1], aces: 1, diff: 'easy', grunts: 2 },
  { tiers: [1, 2], aces: 1, diff: 'easy', grunts: 3 },
  { tiers: [1, 2], aces: 1, diff: 'normal', grunts: 2 },
  { tiers: [2, 3], aces: 1, diff: 'normal', grunts: 2 },
  { tiers: [1, 2], aces: 2, diff: 'normal', grunts: 1 },
];
const GRUNT_POOL = ['scout', 'trooper', 'brawler', 'marksman'];
export function choices(R, rand = Math.random) {
  const S = STAGES[Math.min(R.stage, STAGES.length) - 1], out = [], seen = new Set(R.used);
  const draw = list => list[Math.floor(rand() * list.length)];
  for (let n = 0; n < 2; n++) {
    const aces = [];
    for (let i = 0; i < S.aces; i++) {
      const all = CQ_ACES.filter(p => S.tiers.includes(p.tier) && !aces.includes(p)), fresh = all.filter(p => !seen.has(p.name));
      const P = draw(fresh.length ? fresh : all);
      seen.add(P.name); aces.push(P);
    }
    out.push({ aces, diff: S.diff, grunts: Array.from({ length: S.grunts }, () => draw(GRUNT_POOL)) });
  }
  return out;
}
export function choose(R, c) { for (const P of c.aces) R.used.push(P.name); }
