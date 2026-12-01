// ---------- 靶場（無頭）：每把武器打靜止的機體，打中幾成、打在哪個部位 ----------
// 用來看命中判定（BAL.geoHit：照模型 / 舊的圓 + 機率表）和武器的部位特性（parts.js HIT_PROF）
// 用法：node --import ./tools/sim/register.mjs tools/sim/hitrange.mjs [--headless] [--target 配裝名字] [--w 武器,武器] [--dist 4,10,18] [--shots 400] [--heavy]
//   靶：很厚、不會壞、不會動；射手站在靶的正面 / 側面 / 背面，上半身剛好對準中心（不考慮預判）
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => { if (v.startsWith('--')) a.push([v.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? true : all[i + 1]]); return a; }, []));
const { G } = await import('../../src/core.js');
const { loadMap } = await import('../../src/arena.js');
const { resetBuildings, setLayout } = await import('../../src/buildings.js');
const { makeMech, mechs, removeMech } = await import('../../src/mech.js');
const { clearShots, makeGuns, shots, updateGuns, updateShots } = await import('../../src/weapons.js');
const { BAL, CQ_ACES, ENEMY_PRESETS, WEAPONS } = await import('../../src/parts.js');
const { clearStatus } = await import('../../src/status.js');
const { CL, logStart, logStop } = await import('../../src/combatlog.js');
if (args.heavy) (await import('../../src/heavy.js')).applyHeavy();

const W = 64, H = 48;
loadMap({ id: 'range', W, H, grid: Array.from({ length: H }, (_, r) => Array.from({ length: W }, (_, c) => r === 0 || c === 0 || r === H - 1 || c === W - 1 ? '#' : '.')) });
setLayout([]); resetBuildings();
let seed = 1;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

const pool = [...CQ_ACES, ...ENEMY_PRESETS], T = pool.find(p => p.name === args.target) ?? CQ_ACES.find(p => p.name === '爆破工兵');
const LIST = args.w ? args.w.split(',') : ['mg', 'autocannon', 'shotgun', 'sniper', 'beam', 'cannon', 'pulse', 'saber', 'flamer', 'fuel', 'napalm', 'glauncher', 'rocket', 'missile', 'vmissile'];
const DIST = String(args.dist ?? '4,10,18').split(',').map(Number), SHOTS = +(args.shots ?? 400), DIRS = { 正面: 0, 側面: Math.PI / 2, 背面: Math.PI };
const PARTS = ['torso', 'head', 'arm', 'back', 'legs'], group = p => p.startsWith('arm') ? 'arm' : p.startsWith('back') ? 'back' : p;

function run(id, dist, yaw, geoHit) {
  BAL.geoHit = geoHit; seed = 12345;
  for (const m of mechs.slice()) removeMech(m);
  clearShots(); G.now = 0;
  const d = WEAPONS[id], slot = d.mount === 'arm' ? 'armR' : 'backR';
  const base = { head: 'std', core: 'std', legs: 'biped', armL: null, armR: null, backL: null, backR: null, armor: { head: 'composite', torso: 'composite', arms: 'composite', legs: 'composite' }, chips: [], device: null };
  const s = makeMech({ team: 'a', colors: { accent: 0, glow: 0 }, loadout: { ...base, [slot]: id }, x: 0, z: -dist / 2, yaw: 0 });
  const t = makeMech({ team: 'b', colors: { accent: 0, glow: 0 }, loadout: T, x: 0, z: dist / 2, yaw: Math.PI + yaw, hpMul: 1e6 });
  t.shield = null; t.guns = makeGuns(T); s.guns = makeGuns(s.loadout); s.deployT.R = 0;
  if (slot === 'backR') { s.ready.R = true; s.readyK.R = 1; }
  const count = Object.fromEntries(PARTS.map(p => [p, 0])); let fired = 0, hits = 0;
  logStart();
  const per = d.pellets ?? 1;
  let fire = true;
  for (let f = 0; f < 60 * 400 && (fire || shots.length); f++) {
    G.now += 1 / 60;
    for (const m of [s, t]) { m.vx = m.vz = 0; m.staggerT = 0; }
    s.x = 0; s.z = -dist / 2; t.x = 0; t.z = dist / 2; s.energy = 100; clearStatus(t);
    for (const g of Object.values(s.guns)) if (g.ammo !== Infinity) g.ammo = 999;
    updateGuns(s, { L: false, R: fire }, 1 / 60, [t], { x: t.x, z: t.z });
    updateShots(1 / 60);
    if (fire) fire = CL.events.reduce((n, e) => n + (e.type === 'fire' ? e.n * per : 0), 0) < SHOTS;
  }
  for (const e of logStop()) {
    if (e.type === 'fire') fired += e.n * per;
    else if (e.type === 'hit' && e.tgt === t.id) { count[group(e.part)]++; hits++; }
  }
  return { fired, hits, count };
}
console.log(`靶：${T.name}（${T.legs}）　每格 = 打中次數 / 發射數（近戰、火焰、爆風的「發射數」只供參考）`);
for (const id of LIST) {
  const melee = ['saber', 'flame'].includes(WEAPONS[id].kind);
  console.log(`\n${WEAPONS[id].name}（${id}）`);
  for (const dist of melee ? [2.2] : WEAPONS[id].kind === 'stream' ? [3, 6, 9] : DIST) for (const [dn, yaw] of Object.entries(DIRS)) {
    const row = [false, true].map(g => { const r = run(id, dist, yaw, g); return `${String(Math.round(100 * r.hits / Math.max(1, r.fired))).padStart(4)}% [${PARTS.map(p => `${p} ${String(Math.round(100 * r.count[p] / Math.max(1, r.hits))).padStart(2)}`).join('  ')}]`; });
    console.log(`  ${String(dist).padStart(4)} 格 ${dn}  舊 ${row[0]}　新 ${row[1]}`);
  }
}
process.exit(0);
