// ---------- 王牌機擊毀鉤子的測試（無頭）：src/mech.js onAceDestroyed ----------
// 用法：node --import ./tools/sim/register.mjs tools/sim/hooktest.mjs [--headless]；全部通過 = 結束碼 0
await import('../../src/core.js');
await import('../../src/arena.js');
const { damagePart, hitMech, makeMech, onAceDestroyed, reportDestroyed, survivingParts } = await import('../../src/mech.js');
const { makeGuns } = await import('../../src/weapons.js');
const { spawnEnemy } = await import('../../src/ai.js');
const { BAL, CQ_ACES, ELITES, GRUNTS } = await import('../../src/parts.js');
const { att } = await import('../../src/combatlog.js');

const C = { accent: 0, glow: 0 }, LO = CQ_ACES.find(p => p.name === '爆破工兵');   // 打樁拳 + 機砲 + 爆破炸藥 + 火箭莢艙
let fail = 0;
const check = (name, ok, extra = '') => { if (!ok) fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? `　${extra}` : ''}`); };
const mk = (o = {}) => { const m = makeMech({ team: 'player', colors: C, loadout: LO, ...o }); m.guns = makeGuns(LO); return m; };
const slots = i => i.parts.map(p => p.slot).sort().join(',');
const got = [];
const off = onAceDestroyed(i => got.push(i));
const last = () => got.at(-1);

{ // 玩家：先打掉左手和頭，再打爆軀幹
  const m = mk(), foe = mk({ team: 'enemy' }); m.isPlayer = true; m.guns.armR.ammo = 123;
  damagePart(m, 'armL', 1e5); damagePart(m, 'head', 1e5); damagePart(m, 'legs', 10);
  att(foe, 'mg', () => hitMech(m, 1, 0, 1, 0, 'kinetic', 'legs'));
  check('還沒擊毀不通知', got.length === 0 && m.destroyed === undefined);
  damagePart(m, 'torso', 1e5);
  const i = last();
  check('軀幹打爆', got.length === 1 && i.cause === 'torso' && i.isPlayer && i.team === 'player', slots(i));
  check('　還在的部位', slots(i) === 'armR,backL,backR,legs,wpnL,wpnR' && i.lost.sort().join() === 'armL,head,torso', `lost ${i.lost}`);
  const by = k => i.parts.find(p => p.slot === k), a = by('wpnR'), l = i.parts.find(p => p.slot === 'legs');
  check('　武器 id、彈藥', a.id === 'autocannon' && a.ammo === 123 && a.ammoMax > 123, JSON.stringify({ id: a.id, name: a.name, ammo: a.ammo, max: a.ammoMax }));
  check('　左手臂打掉了，左手的武器還拿得到；手臂本身是 ARMS 的 id', by('wpnL').id === 'pile' && by('armR').id === 'std' && by('armR').ammo === null, `${by('wpnL').name}、${by('armR').name}`);
  check('　受損的部位照剩下的比例', l.id === 'biped' && l.k < 1 && l.k > 0.8, `${l.name} ${l.k.toFixed(2)}`);
  check('　誰打的、機體.destroyed', i.by === foe && m.destroyed === i);
  damagePart(m, 'torso', 1e5); reportDestroyed(m, 'fall');
  check('　只通知一次', got.length === 1);
}
{ // 敵人：總耐久過半擊毀，軀幹還在
  BAL.halfKill = true;
  const e = spawnEnemy({ x: 30, z: 30 }, LO, { x: 0, z: 0 }, { team: 'enemy', noDrop: true }), n = got.length;
  for (const k of ['legs', 'armL', 'armR', 'backL', 'backR', 'head']) damagePart(e, k, 1e5);
  BAL.halfKill = false;
  const i = last();
  check('敵機過半擊毀，軀幹還在', got.length === n + 1 && i.mech === e && i.team === 'enemy' && i.cause === 'half' && !i.isPlayer && i.parts.some(p => p.slot === 'torso' && p.id === LO.core) && i.total <= 0.5, `${slots(i)}　total ${i.total.toFixed(2)}`);
}
{ // 彈藥架殉爆打死（在打壞部位的途中擊毀）：彈藥架那一格要算壞掉
  const lo = CQ_ACES.find(p => Object.values(p).includes('ammorack')), m = makeMech({ team: 'enemy', colors: C, loadout: lo }), n = got.length;
  m.guns = makeGuns(lo); m.parts.torso.hp = 1;
  const slot = lo.backL === 'ammorack' ? 'backL' : 'backR';
  damagePart(m, slot, 1e5);
  check('殉爆打死：彈藥架算壞掉', got.length === n + 1 && last().lost.includes(slot) && last().lost.includes('torso'), `lost ${last().lost}`);
}
{ // 菁英（頭目）
  const E = ELITES[0], n = got.length, e = spawnEnemy({ x: 30, z: 30 }, E, { x: 4, z: 4 }, { team: 'enemy', noDrop: true });
  damagePart(e, 'torso', 1e9);
  check('菁英會通知，標 elite', got.length === n + 1 && last().elite === true && last().parts.length > 0, `${last().name}：${slots(last())}`);
}
{ // 掉進坑裡
  const m = mk({ team: 'enemy' }), n = got.length;
  reportDestroyed(m, 'fall');
  check('掉坑：全部部位都在', got.length === n + 1 && last().cause === 'fall' && last().lost.length === 0);
}
{ // 不該通知的
  const n = got.length, G = GRUNTS.rifle;
  const g = makeMech({ team: 'enemy', colors: C, loadout: { ...G, armor: LO.armor }, grunt: { hp: 50 } });
  damagePart(g, 'torso', 1e5); reportDestroyed(g, 'fall');
  const d = mk({ ace: false }); reportDestroyed(d, 'torso');
  check('雜魚、誘餌不通知', got.length === n && !g.alive && !g.destroyed && !d.destroyed);
}
{ // 鉤子出錯不影響擊毀和其他鉤子；取消後不再通知
  const err = console.error; let logged = 0; console.error = () => logged++;
  const bad = onAceDestroyed(() => { throw new Error('test'); }); let after = 0; const o2 = onAceDestroyed(() => after++);
  const n = got.length, m = mk(); damagePart(m, 'torso', 1e5);
  console.error = err;
  check('鉤子出錯不會擋住擊毀和其他鉤子', !m.alive && got.length === n + 1 && after === 1 && logged === 1);
  bad(); o2(); off();
  const m2 = mk(); damagePart(m2, 'torso', 1e5);
  check('取消後不再通知，但 機體.destroyed 還是有', got.length === n + 1 && after === 1 && m2.destroyed?.parts.length === 8);
}
{ // 空手、盾牌
  const m = makeMech({ team: 'player', colors: C, loadout: { ...LO, armL: null, backL: null, armR: 'shield' } }); m.guns = makeGuns(m.loadout);
  const P = survivingParts(m), by = s => P.find(p => p.slot === s);
  check('手臂和武器分開列、盾牌有剩餘量、空的掛點沒有', by('armL').id === 'std' && !by('wpnL') && by('wpnR').id === 'shield' && by('wpnR').shield > 0 && by('wpnR').ammo === null && by('armR').shield === null && !by('backL'), P.map(p => `${p.slot}:${p.id}`).join(' '));
}
console.log(fail ? `\n${fail} 項失敗` : '\n全部通過');
process.exit(fail ? 1 : 0);
