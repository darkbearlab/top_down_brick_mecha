// ---------- 手臂、手上的武器、軀幹分開的測試（無頭或有模型都能跑）----------
// 用法：node --import ./tools/sim/register.mjs tools/sim/parttest.mjs [--headless]；全部通過 = 結束碼 0
await import('../../src/core.js');
await import('../../src/arena.js');
const { damagePart, hitMech, makeMech, partGone, removeMech, setPart, slotBroken, survivingParts, syncWear, totalHp } = await import('../../src/mech.js');
const { makeGuns } = await import('../../src/weapons.js');
const { boxesOf, rayParts, samplePart } = await import('../../src/hitbox.js');
const { spawnEnemy } = await import('../../src/ai.js');
const { applyStatus, updateStatus, burnSpreadK } = await import('../../src/status.js');
const { BAL, CQ_ACES, DEFAULT_LOADOUT, ELITES, ENEMY_PRESETS, GRUNTS, GRUNTS_LOW, WEAPONS, computeSpec, wpnHp } = await import('../../src/parts.js');
const C = { accent: 0x2255ff, glow: 0x88aaff };
let fail = 0;
const check = (name, ok, extra = '') => { if (!ok) fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? `　${extra}` : ''}`); };
const mk = (o = {}, p = {}) => { const lo = { ...structuredClone(DEFAULT_LOADOUT), ...o }, m = makeMech({ team: 'a', colors: C, loadout: lo, ...p }); m.guns = makeGuns(lo); return m; };

{ // 耐久各自獨立
  const a = computeSpec({ ...DEFAULT_LOADOUT, core: 'heavy' }).hp, b = computeSpec(DEFAULT_LOADOUT).hp;
  check('換軀幹不會改變手臂和武器的耐久', a.armL === b.armL && a.wpnL === b.wpnL && a.torso !== b.torso, `手臂 ${b.armL}、機槍 ${b.wpnL}`);
  const h = computeSpec({ ...DEFAULT_LOADOUT, limbL: 'heavy', limbR: 'light' }).hp;
  check('左右手臂可以不一樣', h.armL === 164 && h.armR === 97);
}
{ // 武器壞了：手臂還在
  const m = mk(), t0 = totalHp(m);
  damagePart(m, 'wpnL', 1e5);
  check('打壞武器：手臂還在、那把不能用、另一邊正常', !m.parts.armL.broken && m.parts.wpnL.broken && slotBroken(m, 'armL') && !slotBroken(m, 'armR') && m.alive && totalHp(m) < t0);
  const P = survivingParts(m).map(p => p.slot);
  check('　打完拿不到那把武器，但拿得到手臂', !P.includes('wpnL') && P.includes('armL'));
}
{ // 手臂壞了：武器不能用、打不到，但沒壞
  const m = mk(); damagePart(m, 'armL', 1e5);
  const hp = m.parts.wpnL.hp; damagePart(m, 'wpnL', 20);
  check('打壞手臂：武器不能用也不會再受傷，但沒有壞', slotBroken(m, 'armL') && !m.parts.wpnL.broken && m.parts.wpnL.hp === hp && partGone(m, 'wpnL'));
  let hit = 0;
  for (let i = 0; i < 3000; i++) if (/^(armL|wpnL)$/.test(samplePart(m, 0, -1, { s: 1, w: 0.5 }))) hit++;
  check('　子彈會穿過那一邊', hit === 0);
}
{ // 判定：武器和手臂是不同的方塊
  const m = mk({ armL: 'sniper' }, { yaw: 0 }), W = boxesOf(m).torso.filter(q => q.p === 'wpnL');
  const q = W.reduce((a, b) => (b.b[2] > a.b[2] ? b : a));
  const r = rayParts(m, m.x + (q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2, m.z + 5, 0, 0, -1, 0, 8);
  check('從正面對著槍管打 → 打中武器', W.length > 0 && r?.part === 'wpnL', `${W.length} 塊，打中 ${r?.part}`);
}
{ // 盾牌
  const m = mk({ armL: 'shield' }, { yaw: 0 }), g = m.shield.hp;
  hitMech(m, 100, 0, -1, 0, 'chemical');
  check('盾牌擋在前面：扣防護耐久，武器部位不受傷', m.shield.hp < g && m.parts.wpnL.hp === m.parts.wpnL.max);
  const h2 = m.shield.hp;
  hitMech(m, 30, 0, 1, 0, 'kinetic', null, 30, false, 'wpnL');
  check('從背後打到盾牌本身：也是扣防護耐久', m.shield.hp < h2 && m.parts.wpnL.hp === m.parts.wpnL.max);
  hitMech(m, 5000, 0, -1);
  check('盾牌碎了：手臂還在、盾牌壞掉', m.alive && m.shield.hp <= 0 && m.parts.wpnL.broken && !m.parts.armL.broken);
  const s = mk({ armL: 'shield', cond: { wpnL: 0.25 } }), k = survivingParts(s).find(p => p.slot === 'wpnL').k;
  check('帶著受損的盾牌出場', Math.abs(s.shield.hp / s.shield.max - 0.25) < 1e-6 && Math.abs(k - 0.25) < 1e-6);
  damagePart(s, 'wpnL', 1e5);
  check('　盾牌部位被燒壞：防護也沒了', s.shield.hp === 0);
}
{ // 燃燒
  const m = mk();
  applyStatus(m, 'burn', { part: 'wpnL', stacks: 3 });
  check('手上的武器燒起來：那一邊散布變大', burnSpreadK(m, 'armL') > 1 && burnSpreadK(m, 'armR') === 1);
  damagePart(m, 'armL', 1e5); updateStatus(m, 0.016);
  check('　手臂沒了：火燒到軀幹', m.st.some(s => s.id === 'burn' && s.part === 'torso') && !m.st.some(s => s.part === 'wpnL'));
}
{ // 雜魚不拆、菁英要拆
  const g = spawnEnemy({ x: 9, z: 9 }, { ...GRUNTS_LOW.shielder, armor: DEFAULT_LOADOUT.armor }, { x: 3, z: 3 }, { grunt: true, noDrop: true });
  hitMech(g, 9999, -Math.sin(g.torsoYaw), -Math.cos(g.torsoYaw));
  check('雜魚的武器不是獨立部位，盾碎了照舊連手臂一起壞', !g.parts.wpnL && !g.parts.wpnR && g.parts[g.shield.slot].broken);
  const e = spawnEnemy({ x: 9, z: 9 }, ELITES[1], { x: 6, z: 6 }, { noDrop: true });
  check('菁英的武器是獨立部位', !!e.parts.wpnL && !!e.parts.wpnR && boxesOf(e).torso.some(q => q.p === 'wpnL'), `${e.preset.name} 武器耐久 ${Math.round(e.parts.wpnL.max)}`);
}
{ // 舊判定
  BAL.geoHit = false;
  const m = mk({}, { hpMul: 1e6, yaw: 0 }), c = {};
  for (let i = 0; i < 4000; i++) { const r = hitMech(m, 0.01, 0, -1); c[r.part] = (c[r.part] ?? 0) + 1; }
  BAL.geoHit = true;
  check('舊判定也打得到武器', c.wpnL + c.wpnR > 0 && c.armL + c.armR > c.wpnL + c.wpnR, JSON.stringify(c));
}
{ // 每一種武器、每一台現成的機體都建得起來、打得壞
  let n = 0, bad = [];
  for (const [id, W] of Object.entries(WEAPONS)) {
    try {
      const k = W.mount === 'arm' ? 'wpnR' : 'backR', m = mk({ [W.mount + 'R']: id });
      if (!(m.parts[k]?.max > 0)) bad.push(id + ':part');
      damagePart(m, k, m.parts[k].max * 0.6); syncWear(m, k); setPart(m, k, 0.5);
      if (Math.abs(m.parts[k].hp / m.parts[k].max - 0.5) > 1e-6) bad.push(id + ':hp');
      if (W.mount === 'arm' && Math.round(m.parts[k].max) !== wpnHp(id)) bad.push(id + ':max');
      damagePart(m, k, 1e5);
      if (!m.parts[k].broken || m.parts.armR.broken) bad.push(id + ':break');
      boxesOf(m); removeMech(m); n++;
    } catch (e) { bad.push(`${id}: ${e.message}`); }
  }
  check('每一種武器', !bad.length, bad.join('、') || `${n} 種`);
  bad = []; n = 0;
  for (const P of [...ENEMY_PRESETS, ...CQ_ACES, ...ELITES, ...Object.values(GRUNTS), ...Object.values(GRUNTS_LOW)]) {
    try {
      const m = spawnEnemy({ x: 9, z: 9 }, { ...P, armor: P.armor ?? DEFAULT_LOADOUT.armor }, { x: 0, z: 0 }, { grunt: P.hp != null, noDrop: true });
      boxesOf(m); damagePart(m, 'torso', 1e9);
      if (m.alive) bad.push(P.name);
      n++;
    } catch (e) { bad.push(`${P.name}: ${e.message}`); }
  }
  check('每一台現成的機體', !bad.length, bad.join('、') || `${n} 台`);
}
{ // 動畫（有模型才跑）：開火冷卻扣到負的時候武器或手臂壞掉，不能出錯（2026-12-01 抓到過）
  const { poseMech } = await import('../../src/mech.js'), { G } = await import('../../src/core.js'), bad = [];
  if (!process.argv.includes('--headless')) for (const [id, W] of Object.entries(WEAPONS)) if (W.mount === 'arm') for (const k of ['wpnR', 'armR']) {
    try {
      const m = mk({ armR: id });
      const run = n => { for (let i = 0; i < n; i++) { G.now += 1 / 60; for (const g of Object.values(m.guns)) g.cd -= 1 / 60; poseMech(m, 1 / 60); } };
      run(20); m.guns.armR.cd = 0.3; run(40);
      damagePart(m, k, 1e5); run(20);
      if (k === 'wpnR' && m.model.weapons.armR?.blade?.visible) bad.push(id + ':刀身還在');
      removeMech(m);
    } catch (e) { bad.push(`${id}/${k}: ${e.message}`); }
  }
  check('武器 / 手臂壞掉後的動畫', !bad.length, bad.join('、'));
}
console.log(fail ? `\n${fail} 項失敗` : '\n全部通過');
process.exit(fail ? 1 : 0);
