// ---------- 無頭對戰模擬 ----------
// 不開瀏覽器、不畫畫面，直接跑遊戲本身的戰鬥程式（src/*.js），固定 60 幀 / 秒、跑得比即時快很多
// 用法（在專案根目錄）：
//   node --import ./tools/sim/register.mjs tools/sim/duel.mjs --a 突擊型 --b 狙擊型 [--n 10] [--seed 1] [--diff hard] [--max 120] [--out tools/sim/out/xxx] [--quiet]
//   --a / --b：機體名字（parts.js 的 ENEMY_PRESETS、ELITES），或配裝 JSON 檔的路徑
//   --b squad:<小隊>[+<小隊>…]：B 方換成一群雜魚（parts.js 的 SQUADS，例如 squad:rush、squad:rush+ambush），用內建 AI；A 一對多，foe = 最近的那台
//   --diff：雙方的電腦難度（easy / normal / hard；大腦也吃它的傷害 / 鎖定倍率）
//   --teamA / --teamB：一邊多台（2v2 之類），參賽作品名字逗號分隔，例如 --teamA berserker,sniper --teamB knight,missileer；內建 AI 打最近的敵人，大腦可以用 act.target 自己選
//   --patch <檔.mjs>：平衡實驗（改 WEAPONS 數值、parts.js 的 BAL 開關），只影響這次模擬
//   --brainA / --brainB：大腦（src/brains/ 裡的名字，或 .js 檔路徑）；沒給 = 遊戲內建的 AI（default）
//   結果：每場一個 battle-N.jsonl（所有事件 + 每 0.25 秒的狀態）、summary.json（每場的整理 + 總結）
// 場地：預設對戰模式那張 64×48 對稱場地，A 在左（-26, 0）、B 在右（26, 0）；--arena big：新觀戰場地 96×72，±42
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { aggregate, summarize } from './analyze.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => { if (v.startsWith('--')) a.push([v.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? true : all[i + 1]]); return a; }, []));
const N = +(args.n ?? 1), SEED = +(args.seed ?? 1), MAX_T = +(args.max ?? (/heavy/.test(args.patch ?? '') && String(args.b ?? '').startsWith('squad:') ? 300 : 120)), DT = 1 / 60, SAMPLE = 0.25;   // MAX_T：新數值的雜魚包一次一隊，打得久（300 秒）

const { G } = await import('../../src/core.js');
const { arenaMap, loadMap } = await import('../../src/arena.js');
const { ARENA_LAYOUT, resetBuildings, setLayout, updateBuildings } = await import('../../src/buildings.js');
const { collideMechs, driveMech, mechs, removeMech } = await import('../../src/mech.js');
const { clearShots, updateShots } = await import('../../src/weapons.js');
const { AI, DIFFS, enemies, spawnEnemy, stepMech, updateEnemy } = await import('../../src/ai.js');
const { ARMORS, ARMS, CORES, ELITES, ENEMY_PRESETS, GRUNTS, GRUNTS_LOW, HEADS, LEGS, SQUADS, WEAPONS, gruntOf } = await import('../../src/parts.js');
const { updateStatus } = await import('../../src/status.js');
const { clearWrecks, updateWrecks } = await import('../../src/wreck.js');
const { updateParticles } = await import('../../src/fx.js');
const { CL, log, logStart, logStop } = await import('../../src/combatlog.js');
const { attachBrain, brainFoe } = await import('../../src/brainapi.js');
const loadBrain = async b => {
  if (!b || b === true || b === 'default') return null;
  const p = existsSync(b) ? resolve(b) : resolve('src', 'brains', b.endsWith('.js') ? b : b + '.js');
  return (await import(pathToFileURL(p).href)).default;
};
// --patch <檔.mjs>：平衡實驗，export default ({ WEAPONS, BAL, LEGS }) => { 直接改數值 / 開關 }（只影響這次模擬，不動遊戲檔）
let PATCH = null;
if (args.patch) { const P = await import('../../src/parts.js'); PATCH = await import(pathToFileURL(resolve(args.patch)).href); PATCH.default({ WEAPONS: P.WEAPONS, BAL: P.BAL, LEGS: P.LEGS, CORES: P.CORES }); }
const BA = await loadBrain(args.brainA), BB = await loadBrain(args.brainB);
const brainName = B => B?.name ?? 'default';

const presetOf = s => {
  if (typeof s !== 'string') throw new Error('需要 --a 和 --b');
  if (existsSync(s)) {
    // 配裝檔：只能用整備裡選得到的零件（雜魚用的低階武器、菁英專用武器不行）；name 沒寫就用檔名
    const L = JSON.parse(readFileSync(s, 'utf8'));
    const bad = [];
    if (!HEADS[L.head]) bad.push(`head ${L.head}`); if (!CORES[L.core]) bad.push(`core ${L.core}`); if (!LEGS[L.legs]) bad.push(`legs ${L.legs}`);
    for (const k of ['limbL', 'limbR']) if (L[k] != null && !ARMS[L[k]]) bad.push(`${k} ${L[k]}`);
    for (const k of ['armL', 'armR', 'backL', 'backR']) { const w = L[k]; if (w == null) continue; const W = WEAPONS[w]; if (!W || W.low || W.mount !== k.slice(0, -1)) bad.push(`${k} ${w}`); }
    for (const k of ['head', 'torso', 'arms', 'legs']) if (!ARMORS[L.armor?.[k]]) bad.push(`armor.${k} ${L.armor?.[k]}`);
    if (bad.length) throw new Error(`配裝檔 ${s} 不合法：${bad.join('、')}`);
    return { ...L, name: L.name ?? s.split(/[\/]/).slice(-2).join('/'), chips: [], device: null };
  }
  const P = [...ENEMY_PRESETS, ...ELITES].find(p => p.name === s);
  if (!P) throw new Error(`找不到機體「${s}」；可用：${[...ENEMY_PRESETS, ...ELITES].map(p => p.name).join('、')}`);
  return P;
};
const { packUnits, heavyOn } = await import('../../src/heavy.js');
const { spreadPack } = await import('../../src/arena.js');
const PACK_G = typeof args.b === 'string' && args.b.startsWith('squad:') ? args.b.slice(6).split('+').map(k => { if (!SQUADS[k]) throw new Error(`沒有小隊「${k}」；可用：${Object.keys(SQUADS).join('、')}`); return packUnits(SQUADS, k); }) : null;   // 新數值（heavy.mjs）每隊最多 3 台（HEAVY.packSquadMax）
const PACK = PACK_G ? PACK_G.flat() : null;
const gruntDef = k => gruntOf(k);   // 跟遊戲一樣：裝甲每台隨機
const PA = args.teamA ? null : presetOf(args.a), PB = PACK ? { name: args.b } : args.teamB ? null : presetOf(args.b);
const diff = DIFFS[args.diff ?? 'hard'];
// 可重現：每場用自己的種子取代 Math.random
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// --arena old（預設，64×48 競技場）/ big（新數值的觀戰場地，96×72 街區）；patch 檔可以 export const arena 指定（heavy.mjs 是 big）
const ARENA_KIND = args.arena ?? PATCH?.arena ?? 'old';
const ARENA = ARENA_KIND === 'big' ? (await import('../../src/blockgen.js')).bigArena() : arenaMap();
loadMap(ARENA); setLayout(ARENA_KIND === 'big' ? ARENA.buildings : ARENA_LAYOUT);
const SIDE = ARENA.side ?? 26;
const out = args.out ?? join('tools', 'sim', 'out', `${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(out, { recursive: true });

const parts = m => Object.fromEntries(Object.entries(m.parts).map(([k, p]) => [k, Math.round(p.hp)]));
const ammo = m => Object.fromEntries(Object.entries(m.guns ?? {}).map(([k, g]) => [k, g.ammo === Infinity ? -1 : g.ammo]));
const r2 = v => Math.round(v * 100) / 100;

// 每一邊的成員：{ P 配裝, B 大腦 }；--teamA / --teamB 用參賽作品名字（tools/sim/entries/<名字>/loadout.json + src/brains/<名字>.js），逗號分隔
const entryUnit = async n => ({ P: presetOf(join('tools', 'sim', 'entries', n, 'loadout.json')), B: await loadBrain(n), entry: n });
const UA = args.teamA ? await Promise.all(String(args.teamA).split(',').map(entryUnit)) : [{ P: PA, B: BA }];
const UB = PACK ? null : args.teamB ? await Promise.all(String(args.teamB).split(',').map(entryUnit)) : [{ P: PB, B: BB }];
const nameOf = u => u.entry ?? u.P.name;

function battle(i) {
  Math.random = mulberry(SEED * 7919 + i);
  // 清場
  for (const m of mechs.slice()) removeMech(m);
  enemies.length = 0;
  clearShots(); clearWrecks(); resetBuildings();
  G.now = 0; G.paused = false; G.slowMo = 0; G.hitStop = 0;
  AI.passive = false; AI.sandbox = false; AI.diff = diff;
  const dummy = { x: SIDE, z: 0, alive: true, team: 'none' };
  // A 在左、B 在右；多台的話上下排開
  const spawnSide = (units, x, team, side, yaw) => units.map((u, j) => {
    const m = spawnEnemy(dummy, u.P, { x, z: (j - (units.length - 1) / 2) * 4 }, { team, diff, noDrop: true });
    if (u.B) attachBrain(m, u.B);
    m.side = side; m.unitName = nameOf(u); m.brainName = brainName(u.B);
    m.torsoYaw = m.legYaw = m.aimYaw = yaw;
    return m;
  });
  const blues = spawnSide(UA, -SIDE, 'blue', 'A', Math.PI / 2);
  // 雜魚小隊：在右邊散開站
  // 新數值：每個小隊各自的集結點沿著右側整個高度散開（跟觀戰一樣，arena.js spreadPack）
  const spots = PACK && heavyOn() ? spreadPack(PACK_G, SIDE) : null;
  // 新數值：一次只投入一個小隊，這隊全滅才換下一隊（跟觀戰一樣）；第一隊先上，其他排隊
  const mkG = (k, j) => { const g = spawnEnemy(dummy, gruntDef(k), spots[j], { team: 'red', diff, noDrop: true, grunt: true }); g.ai.flank = spots[j].flank; g.side = 'B'; g.unitName = g.preset.name; g.brainName = 'default'; g.torsoYaw = g.legYaw = g.aimYaw = -Math.PI / 2; return g; };
  const waveQ = spots ? (() => { let j = 0; return PACK_G.map(G => G.map(k => [k, j++])); })() : null;
  const reds = spots ? waveQ.shift().map(([k, j]) => mkG(k, j)) : PACK ? PACK.map((k, j) => { const g = spawnEnemy(dummy, gruntDef(k), spots ? spots[j] : { x: SIDE - 2 + (j % 2) * 3, z: (j - (PACK.length - 1) / 2) * 3 }, { team: 'red', diff, noDrop: true, grunt: true }); if (spots) g.ai.flank = spots[j].flank; g.side = 'B'; g.unitName = g.preset.name; g.brainName = 'default'; g.torsoYaw = g.legYaw = g.aimYaw = -Math.PI / 2; return g; })
    : spawnSide(UB, SIDE, 'red', 'B', -Math.PI / 2);
  const all = [...blues, ...reds];
  // 每台都打最近的敵人（每幀重新挑）
  // 目標：內建 AI 打最近的；有大腦的照大腦自己選的（act.target），沒選或目標死了才退回最近的
  const retarget = () => { for (const m of all) { if (!m.alive) continue; let bd = Infinity, near = null; for (const o of all) if (o.alive && o.team !== m.team) { const d = Math.hypot(o.x - m.x, o.z - m.z); if (d < bd) { bd = d; near = o; } } m.foe = m.brain ? brainFoe(m, near) : near; } };
  retarget();
  logStart();
  let t = 0, sampleT = 0, winner = null;
  while (t < MAX_T) {
    G.now += DT; t += DT; CL.t = t;
    retarget();
    for (const e of all) {
      if (!e.alive || !e.foe) continue;
      stepMech(e, DT, e.foe, null, false);   // 控制器 → 執行器（control.js）；這個模擬原本沒有卡點迴避
    }
    collideMechs();
    updateShots(DT);
    for (const m of mechs.slice()) updateStatus(m, DT);
    updateWrecks(DT, DT);
    updateBuildings(DT);
    updateParticles(DT);
    if ((sampleT += DT) >= SAMPLE) {
      sampleT -= SAMPLE;
      log('state', { dt: SAMPLE, mechs: all.filter(m => m.alive || !m.grunt).map(m => ({ m: m.id, x: r2(m.x), z: r2(m.z), yaw: r2(m.torsoYaw), v: r2(Math.hypot(m.vx, m.vz)), e: Math.round(m.energy), hp: parts(m), ammo: ammo(m), dist: m.foe ? r2(Math.hypot(m.x - m.foe.x, m.z - m.foe.z)) : null, alive: m.alive })) });
    }
    const aAlive = blues.some(m => m.alive);
    let bAlive = reds.some(m => m.alive);
    if (aAlive && !bAlive && waveQ?.length) { for (const [k, j] of waveQ.shift()) { const g = mkG(k, j); reds.push(g); all.push(g); } bAlive = true; }   // 下一隊投入
    if (!aAlive || !bAlive) { winner = aAlive ? 'A' : bAlive ? 'B' : null; break; }
  }
  // 時間到：比兩邊剩下的耐久比例（平均每台）
  let timeout = false;
  if (blues.some(m => m.alive) && reds.some(m => m.alive)) {
    timeout = true;
    const k = m => m.alive ? Object.values(m.parts).reduce((s, p) => s + p.hp / p.max, 0) / Object.keys(m.parts).length : 0;
    const ka = blues.reduce((s, m) => s + k(m), 0) / blues.length, kb = reds.reduce((s, m) => s + k(m), 0) / reds.length;
    winner = Math.abs(ka - kb) < 0.03 ? null : ka > kb ? 'A' : 'B';
  }
  const events = logStop();
  writeFileSync(join(out, `battle-${i}.jsonl`), events.map(e => JSON.stringify(e)).join('\n'));
  return summarize(events, { battle: i, seed: SEED * 7919 + i, time: r2(t), winner, timeout, diff: args.diff ?? 'hard',
    mechs: all.map(m => ({ id: m.id, side: m.side, name: m.unitName, brain: m.brainName })) });
}

const t0 = Date.now(), list = [];
for (let i = 0; i < N; i++) {
  const s = battle(i);
  list.push(s);
  if (!args.quiet) console.log(`#${i} ${s.winner ? `${s.winner} 勝` : '平手'}  ${s.time}s${s.timeout ? '（時間到）' : ''}  ` + s.mechs.map(m => `${m.side} ${m.name}：輸出 ${m.dealt} / 承受 ${m.taken}`).join('  '));
}
const agg = aggregate(list);
writeFileSync(join(out, 'summary.json'), JSON.stringify({ args, battles: list, aggregate: agg }, null, 1));
console.log(`\n${N} 場，${((Date.now() - t0) / 1000).toFixed(1)} 秒 → ${out}`);
if (args.teamA || args.teamB) { const w = k => list.filter(b => b.winner === k).length; console.log(`隊伍：A [${UA.map(nameOf).join(' + ')}] ${w('A')} 勝・B [${UB ? UB.map(nameOf).join(' + ') : args.b}] ${w('B')} 勝・平手 ${list.filter(b => !b.winner).length}`); }
for (const A of agg) console.log(`${A.side} ${A.name}（${A.brain}）：勝率 ${A.winRate}（${A.wins}/${A.n}，平手 ${A.draws}）・平均擊殺 ${A.avgKillT ?? '-'}s・平均輸出 ${A.dealt}・承受 ${A.taken}・武器 ${Object.entries(A.dealtBy).map(([k, v]) => `${k} ${v}`).join(' / ')}`);
