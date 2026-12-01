import * as THREE from 'three';
import { sfx, unlockAudio } from './audio.js';
import { CAM_PITCH, G, addMat, angleDiff, camDist, camTarget, camera, hemi, renderer, scene, sun } from './core.js';
import { clearPressed, input, padUi, updateInput } from './input.js';
import { arenaMap, fadeBlocks, isSolid, occluders, layerCount, layerGrid, layerGroup, layerU, loadLayers, loadMap, mapId, randomOpenSpot, spreadPack, rayBlock, setLayer, tileC, tileR } from './arena.js';
import { THEMES, rng } from './mapgen.js';
import { TERRAINS, genStage, terrainOf } from './stagegen.js';
import { bigArena, conquestArena } from './blockgen.js';
import { clearConquest, conquestDeath, cqState, drawOverview, overviewStats, conquestHud, tierBars, focusMech, cqPickInfo, cqSpawnAt, cqJoin, updateOrderMark, ROLE_NAME, startConquestMirror, cqMirrorUpdate, postUpdate as cqPost, preUpdate as cqPre, setFocus, startConquest, teamList, updateConquest } from './conquest.js';
import { expDiff, planSquads } from './explan.js';
import { updateTacView } from './tacview.js';
import { HEAVY, applyHeavy, clearHeavy, packUnits } from './heavy.js';
import { flowDist, flyDist, updateFlow } from './pathing.js';
import { addProp, clearProps, nearProp, props, removeProp, setPortal, setPropLayer, spendProp, updateProps } from './props.js';
import { RADIUS, cutU, exploredAt, fogActive, fogOff, initFogLayers, setFogLayer, setHeightFog, updateFog, visibleAt } from './fog.js';
import { hideMinimap, initMinimap, setMinimapLayer, updateMinimap } from './minimap.js';
import { renderFrame } from './post.js';
import { setHaze, updateHaze } from './haze.js';
import { closeSettings, openSettings, settingsOpen } from './settings.js';
import { perfBegin, perfEnd } from './perf.js';
import { hideMech, showCam, showMech, showScene, updateShowroom } from './showroom.js';
import { openWorkshop, updateWorkshop, workshopOpen, wsCam, wsScene } from './workshop.js';
import { lifeK, onAceDestroyed, setHalfBase, setPart, slotBroken, HALF, halfRule, ENEMY_COLORS, PLAYER_COLORS, activeSlot, collideMechs, driveMech, facing, makeMech, mechs, poseMech, muzzleOf, removeMech, syncWear, toggleReady, tryBoost, wantsLock } from './mech.js';
import { ARENA_LAYOUT, buildLayerBuildings, resetBuildings, setBuildingLayer, setLayout, updateBuildings } from './buildings.js';
import { SLOW_K, clearHusks, clearWrecks, killCam, setHuskLayer, updateWrecks } from './wreck.js';
import { autoCfg, autoTarget, clearAuto, updateAuto } from './autolock.js';
import { aimLine, clearShots, makeGuns, updateGuns, updateShots } from './weapons.js';
import { dropIn, updateDrop, AI, DIFFS, clearEnemies, enemies, keepEnemies, parkEnemy, removeEnemy, spawnEnemy, stepMech, unparkEnemy, updateEnemy } from './ai.js';
import { applyFrame, pushFrame, setCtrl } from './control.js';
import { connectOnline, disconnectOnline, loginOnline, online, onlineInfo, onlineSpecTarget, onlineStep, reconnectOnline, sendPick, sitOnline, standOnline } from './online.js';
import { burst, clearCasings, clearRubble, makeLaser, repairFx, setLaser, setRubbleLayer, smoke, updateParticles } from './fx.js';
import { clearWarp, startWarp, updateWarp } from './warp.js';
import { CHIPS, DEVICES, hasChip, smokeHides, techName } from './tech.js';
import { clearDevices, deviceReady, updateDeviceCd, updateDevices, useDevice } from './devices.js';
import { clearStatus, updateStatus } from './status.js';
import { closeReasm, openReasm, reasmActive, renderReasm, updateReasm } from './reasm.js';
import { ARMORS, DMG_TYPES, ELITES, ENEMY_PRESETS, NEW_ACES, GRUNTS, GRUNTS_LOW, LEGS, SLOTS, SLOT_KEYS, SLOT_NAMES, SQUADS, WEAPONS, gruntOf, loadLoadout, randomGrunt, randomLoadout, canEnter, pickEntry, REINFORCE_ENTRIES } from './parts.js';
import { clearPickups, pickups, restorePickups, spawnPickup, stashPickups, updatePickups } from './pickups.js';
import { drawSensors, sensors, setSensorsVisible, updateSensors } from './sensors.js';
import { closeGarage, garage, openGarage } from './garage.js';
import * as TR from './theseus.js';
import { benchOpen, closeBench, openBench, summaryHtml } from './theseusui.js';
import { forward, s2w, turning, view, w2s } from './camview.js';
import { updatePadNav } from './padnav.js';
import { updateLockWarn } from './lockwarn.js';

const $ = id => document.getElementById(id);

// ---------- 模式 ----------
// menu：主選單（機體站在場中間、鏡頭慢慢繞）
// duel：一對一，打倒對手或被打倒就結束
// sandbox：試玩場，敵機一開始停火（T 切換），被打爆會自動重生
// endless：無盡模式，雜魚越來越多越來越強，打爆會掉彈藥 / 修理 / 強化模組，撐越久越好（被打爆就結束）
// explore：遠征，一關一張大地圖：撿武器、開補給箱、清小隊、啟動傳送門打頭目、進下一關（見下面「遠征模式」）
// watch：觀戰，兩台電腦機體互打（現成配裝或隨機組裝），打完自動換一組重開
// watch 只剩一種（MODE.kind 'brainpack'）：王牌 vs 雜魚包
const MODE = { name: 'menu', kind: 'duel', duel: null, endT: 0, round: 0, score: { blue: 0, red: 0 }, horde: null, sk: null };
const BLUE_COLORS = { accent: 0x3a8cff, glow: 0x90c0ff };
// 試玩場從中間偏下出發；對戰 / 觀戰兩邊從競技場左右兩側出發、面對面
const PLAYER_START = { x: 0, z: 6 }, SIDE_A = { x: -26, z: 0 }, SIDE_B = { x: 26, z: 0 };   // 兩側出發點：x 跟著場地（resetWorld 照 map.side 改；競技場 ±26、新觀戰場地 ±42）

// ---------- 玩家 ----------
let loadout = loadLoadout();
let player = null, respawnT = 0;
// 本地玩家的控制器：這一幀的鍵盤 / 手把 → 操作幀（格式見 control.js）
function localFrame() {
  const [mx, mz] = s2w(input.move.x, input.move.y);   // WASD / 左搖桿是畫面方向
  return { mx, mz, aimYaw, aim: aimPoint, fire: { L: input.fireL, R: input.fireR }, ready: { L: input.readyL, R: input.readyR },
    boost: input.boostPressed ? { x: mx, z: mz } : null, device: input.techPressed && player.device ? { x: aimPoint.x, z: aimPoint.z } : null, locks: sensors.locks };
}
const NOBODY = { x: 0, z: 0, vx: 0, vz: 0, alive: false, team: 'none', r: 1 };   // 據點戰：沒有對手時給 AI 的空目標
function spawnPlayer(x = PLAYER_START.x, z = PLAYER_START.z, yaw = Math.PI, lo = loadout) {
  if (player) { if (player.drop) { scene.remove(player.drop.ring); player.drop = null; } removeMech(player); }
  player = makeMech({ team: 'player', colors: PLAYER_COLORS, loadout: lo, x, z, yaw });
  player.isPlayer = true;   // 玩家機體（據點戰時 team 會改成 'blue'，所以判斷「是不是玩家」一律看這個）
  player.guns = makeGuns(lo);
  player.dmgMul = 1; player.rateMul = 1; player.lockMul = 1;
  player.onDeath = () => {
    if (MODE.name === 'conquest') { conquestDeath(player); toast('機體損毀・選擇下一台機體'); return; }   // 據點戰：戰績、階段，開選機體畫面
    if (MODE.name === 'theseus') { if (MODE.result !== 'win') { MODE.endT = 3.4; MODE.result = 'lose'; } return; }
    if (MODE.name === 'duel' || MODE.name === 'endless' || MODE.name === 'explore') { MODE.endT = 3.4; MODE.result = 'lose'; }
    else { respawnT = 2.5; toast('機體損毀'); }
  };
  return player;
}
const guides = { L: makeLaser(0xff3a3a, 0xff9a9a), R: makeLaser(0x3aff6a, 0xa0ffb8) };   // 左右瞄準雷射：照飛機翼尖的航行燈（左紅、右綠）
// 演出用的覆蓋層：出現時 CSS 動畫淡入；收起來先淡出（.fadeout）再藏（now = 直接藏）
function fxShow(id) { const el = $(id); clearTimeout(el.fadeT); el.classList.remove('hidden', 'fadeout'); }
function fxHide(id, now = false) {
  const el = $(id);
  clearTimeout(el.fadeT);
  if (now || el.classList.contains('hidden')) { el.classList.add('hidden'); el.classList.remove('fadeout'); return; }
  el.classList.add('fadeout');
  el.fadeT = setTimeout(() => { el.classList.add('hidden'); el.classList.remove('fadeout'); }, 700);
}

// map：要用的地圖（不給 = 競技場）；換了才重新載入
const ARENA = arenaMap();
function resetWorld(map = null) {
  if (benchOpen()) { closeBench(); garage.open = false; }
  clearEnemies();
  clearConquest(); G.noKillCam = false; $('cqOver').classList.add('hidden');
  $('cqPick').classList.add('hidden'); document.body.classList.remove('cqplay'); cqPickKey = ''; cqOrderKey = '';
  $('lobby').classList.add('hidden');
  disconnectOnline();
  clearHeavy();   // 重火力測試的數值覆蓋：任何模式重設場地都先還原（startStage 再視需要套上）
  const want = map ?? ARENA;
  SIDE_B.x = want.side ?? 26; SIDE_A.x = -SIDE_B.x;
  if (want.layers) {
    // 多層地圖：每層的地板、岩壁、建築都蓋好（蓋建築要先切到那層），再回到第 0 層
    loadLayers(want);
    want.layers.forEach((L, k) => { setLayer(k); buildLayerBuildings(k, L.buildings, layerGroup(k), layerU(k)); });
    setLayer(0); setBuildingLayer(0);
  } else {
    if (mapId !== want.id || layerCount() !== 1) { loadMap(want); setLayout(map ? map.buildings : ARENA_LAYOUT); }
    resetBuildings();
  }
  setPropLayer(0);
  applyLight(false, want.terrain);
  scene.background.setHex(want.layers ? 0x000000 : 0x0b0d12);   // 遠征：地圖外面跟沒去過的地方一樣全黑
  hideMinimap();
  fogOff();
  for (const b of blips) b.visible = false;
  clearShots();
  G.paused = false; G.slowMo = 0; G.hitStop = 0;
  clearWrecks(); clearHusks(); setHuskLayer(0); clearCasings();
  clearPickups();
  clearProps();
  $('boss').classList.add('hidden'); $('prompt').classList.add('hidden'); fxHide('warning', true); fxHide('bossIntro', true);
  fxHide('warpFade');   // 傳送進下一關：白畫面在新地圖上淡掉
  clearWarp();
  clearDevices();
  clearRubble();   // 留在地上的碎片：換關 / 換模式清掉
  if (bossIntro.t > 0) { bossIntro.t = 0; document.body.classList.remove('killcam'); }
  $('endless').classList.add('hidden');
  sensors.progress.clear(); sensors.locks = [];
  MODE.endT = 0; MODE.result = null; MODE.clock = 0;
  hidePanel();
}
function startSandbox() {
  resetWorld();
  MODE.name = 'sandbox';
  AI.sandbox = true; AI.passive = true; AI.count = 2; AI.diff = DIFFS.normal;
  spawnPlayer();
  showHud();
  toast('試玩場・敵機停火中（T 開火）');
}
function startDuel(preset, diffKey) {
  resetWorld();
  MODE.name = 'duel';
  MODE.duel = { preset, diffKey };
  MODE.endT = 0; MODE.result = null;
  AI.sandbox = false; AI.passive = false; AI.diff = DIFFS[diffKey];
  spawnPlayer(SIDE_A.x, SIDE_A.z, Math.PI / 2);
  const P = preset ?? ENEMY_PRESETS[Math.floor(Math.random() * ENEMY_PRESETS.length)];
  spawnEnemy(player, P, SIDE_B);
  showHud();
  toast(`對戰・${P.name}`);
}
// ---------- 拼裝連戰（試玩，2026-12-01）：規則 theseus.js、畫面 theseusui.js ----------
// 兩場之間：garage.open = true → 世界停住、機體搬進展示間（跟整備一樣），右邊是收穫 / 整備 / 選對手的面板
// 戰鬥用遠征的新數值（heavy.js）和 64×48 的對戰場地；每台王牌一個顏色 → 撿來的零件看得出從誰身上來
const TH_COLORS = [{ accent: 0xe07a2a, glow: 0xff5040 }, { accent: 0xb02840, glow: 0xff6080 }, { accent: 0x7a48c8, glow: 0xc090ff }, { accent: 0x4a9a3a, glow: 0xa0ff70 }, { accent: 0xd0a828, glow: 0xffe060 }, { accent: 0xc84898, glow: 0xff90d8 }];
let TH = null;   // { R 這一輪, infos 這場擊毀的王牌, grunts 擊毀幾台雜魚, sweep 打完了、下一幀清掉飛行中的東西 }
onAceDestroyed(i => { if (TH && MODE.name === 'theseus' && i.team === 'enemy') TH.infos.push(i); });
function startTheseus() {
  TH = { R: TR.newRun(), infos: [], grunts: 0, sweep: false };
  thBench('pick');
}
function thBench(phase, got = null) {
  resetWorld(); applyHeavy();
  MODE.name = 'theseus';
  AI.sandbox = false; AI.passive = true;
  const R = TH.R, show = () => spawnPlayer(0, 0, 0, TR.loadoutOf(R));
  show();
  $('menu').classList.add('hidden'); $('duel').classList.add('hidden'); $('watch').classList.add('hidden'); $('hud').classList.add('hidden');
  setSensorsVisible(false);
  garage.open = true;
  if (phase === 'pick') TH.options ??= TR.choices(R);   // 返回整備再回來還是同樣兩組
  openBench(R, phase, { got, options: TH.options ?? [], onChange: show,
    onNext: () => { if (!TH.moved) { R.stage++; TH.moved = true; } thBench('pick'); },
    onBack: () => thBench('prep'),
    onGo: thFight });
}
function thFight(c) {
  const R = TH.R;
  TR.choose(R, c);
  resetWorld(); applyHeavy();   // resetWorld 會關掉面板
  MODE.name = 'theseus';
  Object.assign(TH, { infos: [], grunts: 0, sweep: false, options: null, moved: false });
  AI.sandbox = false; AI.passive = false; AI.diff = DIFFS[c.diff];
  spawnPlayer(SIDE_A.x, SIDE_A.z, Math.PI / 2, TR.loadoutOf(R));
  setHalfBase(player); dropIn(player);
  c.aces.forEach((P, i) => {
    const e = spawnEnemy(player, P, { x: SIDE_B.x, z: (i - (c.aces.length - 1) / 2) * 8 }, { colors: TH_COLORS[(R.kills + i) % TH_COLORS.length] });
    setHalfBase(e);
  });
  c.grunts.forEach((k, i) => spawnEnemy(player, gruntOf(k), { x: SIDE_B.x - 4, z: (i - (c.grunts.length - 1) / 2) * 5 + 2 }, { grunt: true }));
  showHud();
  toast(`第 ${R.stage} 場・${c.aces.map(p => p.name).join(' ＋ ')}`);
}
function thEnd() {
  const R = TH.R, win = MODE.result === 'win', done = win && R.stage >= TR.RULES.stages;
  if (win) TR.readBack(R, player);
  const got = win ? TR.harvest(R, TH.infos, TH.grunts) : null;
  if (win && !done) { thBench('loot', got); return; }
  if (done) TR.closePool(R);
  G.paused = true; sfx.click();
  showPanel(done ? '拼裝連戰・完成' : `拼裝連戰・止步第 ${R.stage} 場`, summaryHtml(R), [
    { label: '再來一輪', primary: true, run: startTheseus },
    { label: '回主選單', run: showMenu },
  ]);
}
$('mTheseus').onclick = () => { unlockAudio(); sfx.click(); startTheseus(); };
// 觀戰的王牌：只用測試前幾名的配裝（parts.js NEW_ACES）
const watchLoadout = () => NEW_ACES[Math.floor(Math.random() * NEW_ACES.length)];
// 觀戰「王牌 vs 雜魚包」用的那幾組（2026-11-25 整理，tools/sim/gauntlet.mjs --packs ace 同一份）：
//   蟲族（蟲巢守衛、衝鋒蟲群、蟲群）整組拿掉，之後重設計；
//   突擊隊（純近戰）、砲擊陣地（迫擊砲 + 觀測）、狙擊組：單獨對王牌幾乎打不出傷害（模擬 29 / 38 / 65；換成員也拉不起來）→ 不放，留給更大規模的衝突
//   飛彈小隊改成機砲兵 ×2 + 巡邏兵（heavy.js）
//   拿掉弱隊之後每組都是硬隊 → 一組 = 一隊強的 + 兩隊中等
//   裝甲小隊（戰車）在組合裡很硬，當第二組難的放進來
//   雜魚分路（ai.js laneGoal）之後整體降到約 65%（保留）；縱火隊衝進來只是送分 → 拿掉，換成砲車隊 / 遊獵隊
const ACE_PACKS = [
  { name: '衝鋒隊 + 自爆小隊 + 砲車隊', squads: ['breakers', 'kamikaze', 'gunline'] },
  { name: '飛彈小隊 + 自爆小隊 + 遊獵隊', squads: ['missile', 'kamikaze', 'hunters'] },
  { name: '巡邏隊 + 衝鋒隊 + 砲車隊', squads: ['patrol', 'breakers', 'gunline'] },
  { name: '巡邏隊 + 遊獵隊 + 精英小隊', squads: ['patrol', 'hunters', 'elite'] },
  { name: '精英小隊 ×2 + 重裝隊（難）', squads: ['elite', 'elite', 'heavy'] },
  { name: '裝甲小隊 + 自爆小隊 + 遊獵隊（難）', squads: ['armor', 'kamikaze', 'hunters'] },
];
// AI vs 雜魚（新數值）：上一隊全滅 → 下一隊從天上空投到它自己的集結點
function bpNextWave() {
  const B = MODE.bp, W = B.queue.shift();
  B.wave++;
  for (const u of W) { const g = spawnEnemy(SIDE_A, gruntOf(u.k), u.at, { team: 'red', colors: GRUNT_COLORS, diff: DIFFS.hard, grunt: true }); g.ai.flank = u.at.flank; g.foe = B.ace; B.reds.push(g); }
  toast(`第 ${B.wave} / ${B.waves} 隊投入`);
}
// 觀戰唯一的模式「王牌 vs 雜魚包」—— 內建王牌 AI（新數值戰術 + 紀律）、配裝從 NEW_ACES 挑，打三個小隊（每隊 3 台、一次一隊）
//   舊的觀戰（電腦一對一、王牌 vs 18 台、雜魚 vs 雜魚、代理作品 AI 對打 / 2v2 / AI vs 雜魚）2026-11-26 拿掉了；代理作品還在 tools/sim（無頭模擬）
function startBrainPack(fresh = false) {
  resetWorld(BIG_ARENA);
  applyHeavy();
  const E = { lo: watchLoadout() };
  MODE.name = 'watch';
  if (fresh || MODE.kind !== 'brainpack') { MODE.round = 0; MODE.score = { blue: 0, red: 0 }; }
  MODE.kind = 'brainpack';
  MODE.round++;
  AI.sandbox = false; AI.passive = false; AI.diff = DIFFS.hard;
  if (player) { removeMech(player); player.alive = false; }
  const pack = ACE_PACKS[(MODE.round - 1) % ACE_PACKS.length], groups = pack.squads.map(k => packUnits(SQUADS, k)), units = groups.flat();   // 每隊最多 3 台（HEAVY.packSquadMax）
  const ace = spawnEnemy(SIDE_B, E.lo, SIDE_A, { team: 'blue', colors: BLUE_COLORS, diff: DIFFS.hard });
  // 每個小隊各自的集結點沿著右側整個高度散開（spreadPack），路上也往自己那一側繞
  const spots = spreadPack(groups, SIDE_B.x);
  const mk = (k, at) => { const g = spawnEnemy(SIDE_A, gruntOf(k), at, { team: 'red', colors: GRUNT_COLORS, diff: DIFFS.hard, grunt: true }); g.ai.flank = at.flank; g.foe = ace; return g; };
  // 一次只投入一個小隊（場上同時交戰的數量少，總量不變）→ 這隊全滅才空投下一隊（bpNextWave）
  let j = 0;
  const waves = groups.map(G => G.map(k => ({ k, at: spots[j++] })));
  const reds = waves[0].map(u => mk(u.k, u.at)), queue = waves.slice(1);
  ace.foe = reds[0];
  MODE.bp = { ace, reds, total: units.length, pack, queue, wave: 1, waves: groups.length };
  $('menu').classList.add('hidden'); $('duel').classList.add('hidden'); $('hud').classList.add('hidden');
  $('watch').classList.remove('hidden');
  setSensorsVisible(false);
  $('wBName').textContent = ace.preset.name;
  $('wBGuns').innerHTML = SLOTS.map(s => E.lo[s]).filter(Boolean).map(id => `<span class="wt" style="--c:${DMG_TYPES[WEAPONS[id].type].css}">${WEAPONS[id].name}</span>`).join('') + `<span class="wt" style="--c:#8a96a6">${LEGS[E.lo.legs].name}</span>`;
  $('wRName').textContent = pack.name;
  document.querySelector('#watch .whint').textContent = 'Esc 暫停 / 下一場 / 回主選單';
  $('cqCamBar').classList.add('hidden');
  toast(`第 ${MODE.round} 場・雜魚 ${reds.length} 台`);   // 小隊名字在右下的面板
}
// 據點戰（src/conquest.js，docs/CONQUEST_PLAN.md）：3 對 3 主力機 + 三座蟲巢據點；第一版全 AI 觀戰
const CQ_ARENA = conquestArena();
function startConquestMode(fresh = false) {
  resetWorld(CQ_ARENA);
  applyHeavy();
  MODE.name = 'watch';
  if (fresh || MODE.kind !== 'conquest') { MODE.round = 0; MODE.score = { blue: 0, red: 0 }; }
  MODE.kind = 'conquest';
  MODE.round++;
  AI.sandbox = false; AI.passive = false; AI.diff = DIFFS.hard;
  if (player) { removeMech(player); player.alive = false; }
  $('menu').classList.add('hidden'); $('duel').classList.add('hidden'); $('hud').classList.add('hidden');
  $('watch').classList.remove('hidden');
  setSensorsVisible(false);
  $('wBName').textContent = '藍隊'; $('wRName').textContent = '紅隊';
  G.noKillCam = true;
  cqCam.free = false; cqCam.zoom = 1;
  document.querySelector('#watch .whint').textContent = '拖曳 / WASD 自由鏡頭・滾輪縮放・Q / E 上一台 / 下一台・F 跟隨・V 俯視 / 追尾・1～6 指定・Tab 總覽・Esc 暫停';
  $('cqCamBar').classList.remove('hidden');
  startConquest(CQ_ARENA, toast);
}
// 據點戰・參戰：玩家 = 藍隊 1 號機（另外 5 台 AI）；開場先選機體（選好之前時間停住）
function startConquestPlay() {
  resetWorld(CQ_ARENA);
  applyHeavy();
  MODE.name = 'conquest'; MODE.kind = 'conquest'; MODE.round = (MODE.round ?? 0) + 1;
  AI.sandbox = false; AI.passive = false; AI.diff = DIFFS.hard;
  if (player) { removeMech(player); player.alive = false; }
  G.noKillCam = true;
  showHud();
  document.body.classList.add('cqplay');
  $('watch').classList.remove('hidden'); $('cqCamBar').classList.add('hidden');
  $('wBName').textContent = '藍隊（你在這隊）'; $('wRName').textContent = '紅隊';
  startConquest(CQ_ARENA, toast, { player });
}
// 據點戰・線上（伺服器權威）：規則在 Cloudflare 的伺服器跑（server/），這裡只畫；入口要先過網站的密碼（deploy/functions）
function startOnline() {
  resetWorld(CQ_ARENA);
  applyHeavy();
  MODE.name = 'online'; MODE.kind = 'conquest';
  AI.sandbox = false; AI.passive = true;
  if (player) { removeMech(player); player.alive = false; }
  G.noKillCam = true;
  showHud();
  document.body.classList.add('cqplay');
  $('watch').classList.remove('hidden'); $('cqCamBar').classList.add('hidden');
  $('wBName').textContent = '藍隊（你在這隊）'; $('wRName').textContent = '紅隊';
  startConquestMirror(CQ_ARENA, toast);
  connectOnline(toast);
  online.onNewMatch = reconn => {   // 伺服器開了下一場（或斷線重連）：場地、建築、殘骸重來，座位不變
    clearEnemies(); clearShots(); clearWrecks(); resetBuildings(); clearDevices();
    startConquestMirror(CQ_ARENA, toast);
    MODE.result = null; MODE.endT = 0; hidePanel();
    if (!reconn) toast('下一場開始');
  };
  openLobby();
}
// 大廳（座位）：6 個主力機座位，誰坐著 / 哪台 AI；點了就坐（當場接手那台）
let lobbyKey = '';
function openLobby() { $('lobby').classList.remove('hidden'); $('lbName').value = online.name; lobbyKey = ''; G.paused = false; hidePanel(); }
function renderLobby() {
  const seats = online.seats, mine = online.seat;
  const key = JSON.stringify(seats) + JSON.stringify(mine);
  if (key === lobbyKey) return;
  lobbyKey = key;
  $('lbSeats').innerHTML = seats.map((q, i) => {
    const me = mine && mine.team === q.team && mine.k === q.k, taken = !!q.name && !me;
    return `<button class="card ${q.team} ${taken ? 'taken' : ''} ${me ? 'on mine' : ''}" data-i="${i}" ${taken ? 'disabled' : ''}><b>${q.team === 'blue' ? '藍' : '紅'} ${(q.team === 'red' ? 4 : 1) + q.k} 號</b>
      <small>${me ? '<span class="wt" style="--c:#7fe08a">你</span> ' : q.name ? `<span class="wt" style="--c:#ffd060">${q.name}</span> ` : '<span class="wt" style="--c:#9aa0aa">AI</span> '}${q.lo ?? '重組中'}${q.alive ? '' : '（重組中）'}</small>
      <small>${me ? '你在這裡' : taken ? '有人了' : '點一下接手'}</small></button>`;
  }).join('') || '<p class="sub">連線中…</p>';
  $('lbSeats').querySelectorAll('.card').forEach(b => b.onclick = () => {
    const q = online.seats[+b.dataset.i];
    if (!q || (q.name && !(online.seat?.team === q.team && online.seat?.k === q.k))) return;
    unlockAudio(); sfx.click();
    sitOnline(q.team, q.k, ($('lbName').value.trim() || online.name).slice(0, 16));
    $('lobby').classList.add('hidden');
  });
}
$('lbWatch').onclick = () => { sfx.click(); $('lobby').classList.add('hidden'); };
// 沒登入就想坐：大廳跳出密碼欄；對了 → 網站發 cookie → 重新連線（帶登入狀態）→ 坐回那個座位
online.onNeedPassword = (team, k) => { $('lobby').classList.remove('hidden'); $('lbPw').classList.remove('hidden'); $('lbPwIn').focus(); online.wantSeat = { team, k }; lobbyKey = ''; };
$('lbPwGo').onclick = async () => {
  unlockAudio(); sfx.click();
  if (!(await loginOnline($('lbPwIn').value))) { toast('密碼不對'); return; }
  $('lbPw').classList.add('hidden'); $('lbPwIn').value = ''; SITE_AUTH = true; applyMenuAuth();
  reconnectOnline(online.wantSeat); $('lobby').classList.add('hidden');
  toast('登入了・坐上座位');
};
// 網站登入狀態（觀戰不用密碼）：沒登入 → 主選單只放「輸入密碼」和線上據點戰（觀戰）；本機開發沒有這個網址 → 當成登入了
let SITE_AUTH = true;
function applyMenuAuth() {
  for (const b of $('mMain').querySelectorAll('.btn')) if (b.id !== 'mOnline' && b.id !== 'mLogin') b.classList.toggle('locked', !SITE_AUTH);
  $('mLogin').classList.toggle('hidden', SITE_AUTH);
  $('mOnline').firstChild.textContent = SITE_AUTH ? '據點戰・線上' : '據點戰・線上（觀戰）';
}
fetch('/__auth', { cache: 'no-store' }).then(r => r.ok ? r.json() : { authed: true }).then(j => { SITE_AUTH = j.authed !== false; applyMenuAuth(); }).catch(() => {});
$('mLogin').onclick = () => {
  unlockAudio(); sfx.click();
  showPanel('輸入密碼', '<input id="pwIn" type="password" autocomplete="current-password" style="width:100%;padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.35);color:#e8ecf2;font:inherit">', [
    { label: '確定', primary: true, run: async () => { if (await loginOnline($('pwIn').value)) { SITE_AUTH = true; applyMenuAuth(); hidePanel(); toast('登入了'); } else toast('密碼不對'); } },
    { label: '取消', run: hidePanel },
  ]);
  setTimeout(() => $('pwIn')?.focus(), 50);
};
$('lbBack').onclick = () => { sfx.click(); showMenu(); };
// 選機體畫面：開放的配裝卡片（階段不夠 / 隊友在用 → 鎖住）、AI 建議、重組倒數；倒數完按出擊（或選好後再等 8 秒自動出擊）
let cqPickSel = null, cqPickKey = '', cqPickWait = 0, cqPickSent = 0;   // cqPickSent：線上送出選擇的時間（等伺服器回之前不要再跳出來）
function renderCqPick(I) {
  const key = `${I.tier}|${I.options.map(o => o.lock).join(',')}|${cqPickSel?.name}`;
  if (key !== cqPickKey) {
    cqPickKey = key;
    $('cqPickCards').innerHTML = I.options.map((o, i) => {
      const lo = o.lo, armors = [...new Set(Object.values(lo.armor))].map(a => `<span class="wt" style="--c:${ARMORS[a].css}">${ARMORS[a].name}</span>`).join('');
      return `<button class="card ${cqPickSel?.name === lo.name ? 'on' : ''} ${o.lock ? 'lock' : ''}" data-i="${i}" ${o.lock ? 'disabled' : ''}>
        <b>${lo.name}</b><small><span class="wt" style="--c:#e0c070">第 ${o.tier} 階</span> <span class="wt" style="--c:#9ad0ff">${ROLE_NAME[lo.role] ?? lo.role}</span>${o.hint ? ' <span class="wt" style="--c:#7fe08a">AI 建議</span>' : ''}${o.last ? ' <span class="wt" style="--c:#aaa">上一台</span>' : ''}${o.lock ? ` <span class="wt" style="--c:#ff7a60">${o.lock}</span>` : ''}</small>
        <small>${LEGS[lo.legs].name}${lo.device ? `・${techName(lo.device)}` : ''}</small><div>${SLOTS.map(sl => wTag(lo[sl])).join('')}</div><div>裝甲 ${armors}</div>${lo.note ? `<small>${lo.note}</small>` : ''}</button>`;
    }).join('');
    $('cqPickCards').querySelectorAll('.card').forEach(b => b.onclick = () => { const o = I.options[+b.dataset.i]; if (o.lock) return; cqPickSel = o.lo; sfx.click(); cqPickKey = ''; });
  }
  const ready = I.t <= 0;
  $('cqPickTitle').textContent = I.first ? '選擇出擊機體' : '機體損毀・選擇下一台';
  $('cqPickInfo').textContent = `藍隊第 ${I.tier} 階（進度 ${I.prog.toFixed(1)} / ${I.need}）・${ready ? (cqPickSel ? `選好了：${cqPickSel.name}${I.first ? '・按出擊開始' : `・${Math.ceil(cqPickWait)} 秒後自動出擊`}` : '選一台機體出擊') : `重組中 ${Math.ceil(I.t)} 秒`}`;
  $('cqGo').disabled = !ready || !cqPickSel;
  $('cqGo').textContent = ready ? '出擊' : `重組中 ${Math.ceil(I.t)}s`;
}
function cqDeploy() {
  const I = cqPickInfo();
  if (!I || I.t > 0 || !cqPickSel) return;
  if (MODE.name === 'online') { cqPickSent = performance.now(); sendPick(cqPickSel.name); $('cqPick').classList.add('hidden'); cqPickKey = ''; return; }   // 線上：伺服器生機體
  const lo = cqPickSel, at = cqSpawnAt();
  spawnPlayer(at.x, at.z, at.yaw, lo);
  cqJoin(player, lo);
  $('cqPick').classList.add('hidden'); cqPickKey = '';
  sfx.deploy?.();
}
$('cqGo').onclick = () => { unlockAudio(); sfx.click(); cqDeploy(); };
let cqOrderKey = '';
// 雜魚的派系色：裝甲混 78% 隊伍色、腳下一圈光環
const GRUNT_COLORS = { accent: 0xa8321a, glow: 0xff5a30, tint: 0.78 };
// ---------- 無盡模式 ----------
// 雜魚從天上一直空投，時間越久：場上上限越高（4 台起，每 12 秒 +1，最多 40）、空投越快、傷害和耐久越高
//   前期全是低階雜魚（GRUNTS_LOW），1 分半後開始混進精英雜魚（觀戰用的那批，最多一半）；每 150 秒來一台王牌機
// 掉落：雜魚 彈藥 14%、修理 8%、模組 5%（精英 18 / 12 / 22%）；王牌掉彈藥、修理各一、模組兩個
// 強化模組會疊加，被打爆就結束（記錄最久撐了多久）
const EN_MAX = 40, EN_ACE = 150;
const MODS = {
  armor: { name: '追加裝甲', desc: '全部位耐久 +10%', apply: p => { for (const k in p.parts) { const q = p.parts[k]; const add = q.max * 0.1; q.max += add; if (!q.broken) q.hp += add; } } },
  rate: { name: '射控晶片', desc: '射速 +8%', apply: p => { p.rateMul /= 1.08; } },
  dmg: { name: '高爆彈頭', desc: '傷害 +10%', apply: p => { p.dmgMul *= 1.1; } },
  lock: { name: '鎖定演算', desc: '鎖定時間 -12%', apply: p => { p.lockMul *= 0.88; } },
  speed: { name: '強化致動器', desc: '移動速度 +6%', apply: p => { p.spec.vmax *= 1.06; p.spec.acc *= 1.06; } },
  mag: { name: '擴充彈倉', desc: '彈藥上限 +25%', apply: p => { for (const s in p.guns) { const g = p.guns[s]; if (g.max === Infinity) continue; const add = Math.round(g.def.ammo * 0.25); g.max += add; g.ammo += add; } } },
  cap: { name: '高效電容', desc: '能量回復 +15%', apply: p => { p.spec.regen *= 1.15; } },
};
let EN = null;
const enLevel = () => 1 + EN.t / 60;
// 雜魚的難度：從新手開始，每分鐘傷害 +15%、耐久 +12%、打得更勤、瞄得更準
function enDiff() {
  const L = enLevel() - 1, D = DIFFS.easy;
  return { ...D, dmg: D.dmg * (1 + 0.15 * L), hp: D.hp * (1 + 0.12 * L), rest: Math.max(1.2, D.rest - 0.1 * L), err: Math.max(0.05, D.err - 0.015 * L) };
}
function startEndless() {
  resetWorld();
  MODE.name = 'endless';
  AI.sandbox = false; AI.passive = false; AI.diff = DIFFS.easy;
  spawnPlayer(0, 0, Math.PI);
  let best = 0;
  try { best = +(localStorage.getItem('brickmecha.endlessBest') ?? 0) || 0; } catch { /* 沒有就 0 */ }
  EN = { t: 0, kills: 0, spawnT: 2, aceT: EN_ACE, mods: {}, best };
  for (let i = 0; i < 3; i++) enDrop();
  showHud();
  $('endless').classList.remove('hidden');
  toast('無盡模式・撐越久越好');
}
function enDrop(ace = false) {
  const at = randomOpenSpot(player.x, player.z, ace ? 16 : 11);
  if (ace) {
    const P = randomLoadout();
    const e = spawnEnemy(player, P, at, { diff: EN.t > 400 ? DIFFS.hard : DIFFS.normal });
    e.enAce = true;
    toast(`王牌機接近！・${P.name}`);
    return;
  }
  const elite = Math.random() < Math.min(0.5, Math.max(0, (EN.t - 90) / 300));
  const e = spawnEnemy(player, randomGrunt(elite ? GRUNTS : GRUNTS_LOW), at, { colors: GRUNT_COLORS, diff: enDiff(), grunt: true });
  e.enElite = elite;
}
function updateEndless(dt) {
  if (!EN || MODE.result) return;
  EN.t += dt;
  const cap = Math.min(EN_MAX, 4 + Math.floor(EN.t / 12));
  const onField = enemies.filter(e => e.alive).length;
  if (onField < cap && (EN.spawnT -= dt) <= 0) {
    EN.spawnT = Math.max(0.35, 2.2 - EN.t / 100) * (0.6 + Math.random() * 0.8);
    enDrop(); if (cap - onField > 6) enDrop();   // 少很多的時候一次補兩台
  }
  if ((EN.aceT -= dt) <= 0) { EN.aceT = EN_ACE; enDrop(true); }
  updatePickups(dt, player, takePickup, canTake);
}
function enLoot(e) {
  const x = e.x, z = e.z;
  if (e.enAce) { for (const k of ['ammo', 'repair', 'mod', 'mod']) spawnPickup(k, x, z); return; }
  const [a, r, m] = e.enElite ? [0.18, 0.12, 0.22] : [0.14, 0.08, 0.05];
  if (Math.random() < a) spawnPickup('ammo', x, z);
  if (Math.random() < r) spawnPickup('repair', x, z);
  if (Math.random() < m) spawnPickup('mod', x, z);
}
// 撿到：彈藥每把補 30%（全滿就不撿）、修理沒壞的部位各 +25%（全滿就不撿）、模組隨機一種
// 撿得起來嗎（彈藥 / 修理全滿就不撿，也不會被吸過來）
function canTake(kind) {
  const p = player;
  if (kind === 'ammo') return Object.values(p.guns).some(g => g.max !== Infinity && g.ammo < g.max);
  if (kind === 'repair') return Object.values(p.parts).some(q => !q.broken && q.hp < q.max);
  return true;
}
function takePickup(kind, val, src) {
  const p = player;
  if (kind === 'scrap') { EN.scrap += val; return; }
  if (kind === 'tech') {
    if (!EN.inv.includes(val)) EN.inv.push(val);
    toast(`取得${CHIPS[val] ? '晶片' : '裝置'}：${techName(val)}（下次傳送重組時可以換上）`); sfx.lock();
    return;
  }
  if (kind === 'ammo') {
    let any = false;
    for (const s in p.guns) { const g = p.guns[s]; if (g.max === Infinity || g.ammo >= g.max) continue; g.ammo = Math.min(g.max, g.ammo + Math.ceil(g.max * 0.3)); any = true; }
    if (!any) return false;
    toast('彈藥補給'); sfx.reload();
  } else if (kind === 'repair') {
    let any = false;
    for (const k in p.parts) { const q = p.parts[k]; if (q.broken || q.hp >= q.max) continue; q.hp = Math.min(q.max, q.hp + q.max * 0.25); syncWear(p, k); any = true; }
    if (!any) return false;
    repairFx(p, src?.x ?? p.x, 0.6, src?.z ?? p.z, 12, 0.15, 3); sfx.lock();
  } else {
    const keys = Object.keys(MODS), k = keys[Math.floor(Math.random() * keys.length)];
    MODS[k].apply(p);
    EN.mods[k] = (EN.mods[k] ?? 0) + 1;
    toast(`強化模組：${MODS[k].name}（${MODS[k].desc}）`); sfx.lock();
  }
}
function updateExploreHud() {
  const Z = zoneAt(player.x, player.z);
  $('enTime').textContent = mmss(EN.t);
  const LN = EX.map.layers.length > 1 ? `・${EX.map.layers[EX.layer].name}` : '';
  $('enInfo').textContent = `第 ${EN.stage} 關${LN}・零件 ${EN.scrap}・小隊 ${Math.min(EX.cleared, EX.need)} / ${EX.need}・擊破 ${EN.kills}` +
    (Z ? `・${THEMES[Z.theme]}${Z.depth > 0 ? `（深度 ${Z.depth}）` : '（出發區）'}${Z.reinforce ? '・增援據點' : ''}` : '');
  const mods = Object.entries(EN.mods).map(([k, n]) => `<span class="wt" style="--c:#c080ff">${MODS[k].name}${n > 1 ? ' ×' + n : ''}</span>`).join('');
  if (EN.modsHtml !== mods) { EN.modsHtml = mods; $('enMods').innerHTML = mods; }
  const pt = promptText(EX.near);
  if (pt !== EX.prompt) { EX.prompt = pt; $('prompt').textContent = pt; $('prompt').classList.toggle('hidden', !pt); }
  if (EX.boss) {
    // 總耐久過半擊毀：看軀幹和「離一半還多遠」哪個先到
    const B = EX.boss, t = Math.max(0, B.parts.torso.hp) / B.parts.torso.max;
    $('bossHp').style.width = 100 * (halfRule(B) ? Math.min(t, Math.max(0, (lifeK(B) - HALF) / (1 - HALF))) : t) + '%';
  }
}
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function updateEndlessHud() {
  if (!EN) return;
  const onField = enemies.filter(e => e.alive).length;
  $('enTime').textContent = mmss(EN.t);
  $('enInfo').textContent = `威脅 ${enLevel().toFixed(1)}・擊破 ${EN.kills}・場上 ${onField}・王牌 ${Math.ceil(EN.aceT)} 秒`;
  const mods = Object.entries(EN.mods).map(([k, n]) => `<span class="wt" style="--c:#c080ff">${MODS[k].name}${n > 1 ? ' ×' + n : ''}</span>`).join('');
  if (EN.modsHtml !== mods) { EN.modsHtml = mods; $('enMods').innerHTML = mods; }
}
function showEndlessResult() {
  G.paused = true;
  sfx.click();
  const best = Math.max(EN.best, EN.t), rec = EN.t > EN.best;
  try { localStorage.setItem('brickmecha.endlessBest', String(best)); } catch { /* 存不了就算了 */ }
  const mods = Object.entries(EN.mods).map(([k, n]) => `${MODS[k].name}${n > 1 ? ' ×' + n : ''}`).join('、') || '無';
  showPanel(rec ? '新紀錄' : '機體損毀', `撐了 <b>${mmss(EN.t)}</b>（最佳 ${mmss(best)}）・擊破 <b>${EN.kills}</b> 台・威脅 ${enLevel().toFixed(1)}<br>強化：${mods}`, [
    { label: '再來一次', primary: true, run: startEndless },
    { label: '整備', run: () => { hidePanel(); openGarageFrom('result'); } },
    { label: '回主選單', run: showMenu },
  ]);
}
// ---------- 遠征模式 ----------
// 一關一張大地圖（mapgen.js）：大小不一的區域、岩壁隔開、靠隘口相連；每個區域有自己的主題和駐軍（兩種小隊輪流），有的是「增援據點」
// 機體：骨架（頭、軀幹、腳、裝甲）用整備裡的；武器從一把機槍開始，其他的要撿
// 小隊平常待命不動；玩家進到 WAKE_R 格內而且看得到、或有人被打 → 整隊醒來（增援據點：幾秒後從兩三個方向空降增援）
//   全部離玩家的路程超過 LOSE_R 格 → 跟丟、回到待命；看不到玩家時照流場繞路追（pathing.js）
// 效能：離玩家 SPAWN_R 格內才生出來，待命中離開 DESPAWN_R 格就先收起來（記住剩多少血、死了哪幾台）
// 零件：打爆敵機一定掉（精英多、越深越多），拿來開補給箱（強化模組）和武器箱；每張圖的箱子有限 → 強化的數量也有限
// 清掉 need 隊 → 傳送門可以啟動（標在小地圖上）→ 啟動後頭目從天而降、每隔一陣子來一波增援 → 打倒頭目 → 傳送到下一關（整台修好、彈藥補滿）
// 越後面的關卡 / 越深的區域：敵人傷害和耐久越高；箱子也越貴
// 派系互打：正規軍（team 'enemy'）和蟲（team 'bug'）互相敵對；看得到、INFIGHT_R 格內的別派系也會被當成目標（pickFoes）
//   被玩家驚動的小隊（S.byPlayer）：玩家有 PLAYER_BIAS 格的優勢，沒有別派系可打就去追玩家
//   被別派系驚動的：只打別派系，打完回到待命（不會因為遠處的蟲打架就整張圖衝向玩家）；增援只有玩家驚動才叫
const SPAWN_R = 58, DESPAWN_R = 72, WAKE_R = 24, LOSE_R = 85, INFIGHT_R = 16, PLAYER_BIAS = 2;
const facTeam = P => P.faction === 'bug' ? 'bug' : 'enemy';
const START_WEAPONS = { armL: null, armR: 'mg', backL: 'missile', backR: null };   // 右手機槍、左背飛彈
const COST = { cache: 25, weapon: 35, supply: 15 };
let EX = null;
const costOf = base => Math.round(base * (1 + 0.35 * (EN.stage - 1)));
const exDiff = depth => expDiff(depth, EN.stage);
const PLAYER_WEAPONS = Object.keys(WEAPONS).filter(k => !WEAPONS[k].low);
// stage > 1：直接從那關開始（測試 / 選關用）：空的掛點補隨機武器（最多 2 把）、每跳過一關 2 個隨機強化模組和 30 零件
// 遠征模式（出發時選，只記在這次開遊戲的記憶體裡）：'std' 標準 = 機體損毀可以從檢查點重組；'iron' 鐵人 = 損毀就結束
let expMode = 'std';
function startRun(seed, stage = 1) {
  EN = { t: 0, kills: 0, mods: {}, scrap: (stage - 1) * 30, stage, explore: true, loadout: { ...structuredClone(loadout), ...START_WEAPONS }, inv: [], iron: expMode === 'iron', retries: 0 };   // inv：撿到的晶片 / 裝置（關卡之間重組時可以換上）
  if (stage > 1) {
    const keys = Object.keys(MODS);
    for (let i = 0; i < (stage - 1) * 2; i++) { const k = keys[Math.floor(Math.random() * keys.length)]; EN.mods[k] = (EN.mods[k] ?? 0) + 1; }
    let n = Math.min(2, stage - 1);
    for (const s of SLOTS) {
      if (n <= 0 || EN.loadout[s]) continue;
      const pool = PLAYER_WEAPONS.filter(id => s.startsWith(WEAPONS[id].mount));
      EN.loadout[s] = pool[Math.floor(Math.random() * pool.length)]; n--;
    }
  }
  startStage(seed);
}
// 觀戰場地：96 × 72 的街區（blockgen.js bigArena，固定種子、點對稱），用新數值（heavy.js）
const BIG_ARENA = bigArena();
function spawnRunPlayer(x, z, yaw) {
  spawnPlayer(x, z, yaw, EN.loadout);
  for (const [k, n] of Object.entries(EN.mods)) for (let i = 0; i < n; i++) MODS[k].apply(player);
}
// 遠征一律用新數值（2026-11-26，跟觀戰同一套：heavy.js）：挑小隊之前就要套上（小隊表、雜魚池都會被改），
//   resetWorld 會先還原 → 之後再套一次（要在玩家、敵人生出來之前：彈藥量在 makeGuns 時決定）
// restore：從檢查點重組（retryRun）→ 不重新記錄這關的檢查點
function startStage(seed, restore = false) {
  const en0 = restore ? null : snapEN();
  applyHeavy();
  const map = genStage(seed, EN.stage, window.__dbg?.terrain);
  if (!restore) { EN.cp = { seed: map.seed, en: en0 }; EN.bossCp = null; }   // 檢查點 1：每關開頭（同一個種子 = 同一張圖、同樣的駐軍）
  const R = rng(map.seed * 7 + 13);
  const { zones, squads } = planSquads(map, R);   // explan.js：每區的駐軍、支援隊、守備工事
  resetWorld(map);
  applyHeavy();
  MODE.name = 'explore';
  AI.sandbox = false; AI.passive = false; AI.diff = DIFFS.easy;
  spawnRunPlayer(map.spawn.x, map.spawn.z, Math.PI / 2);
  map.layers.forEach((L, k) => { setLayer(k); for (const S of squads) if (S.patrol && S.layer === k) S.route = patrolRoute(S); });   // 巡邏路線照那層的地形算
  EX = { map, zones, squads, waves: [], pending: [], chasers: [], stash: [], layer: map.spawn.layer ?? 0, hop: null, cleared: 0, need: Math.min(squads.length, 5 + EN.stage), boss: null, waveT: 0, portalKnown: false, prompt: '' };
  EX.portal = addProp('portal', map.portal.x, map.portal.z, { layer: map.portal.layer ?? 0 });
  for (const c of map.caches) {
    const layer = c.layer ?? 0;
    if (c.kind === 'mod') addProp('cache', c.x, c.z, { cost: costOf(COST.cache), layer });
    else if (c.kind === 'station') addProp('station', c.x, c.z, { cost: costOf(COST.cache), layer });
    else if (c.kind === 'supply') addProp('supply', c.x, c.z, { cost: costOf(COST.supply), layer });
    else addProp('weapon', c.x, c.z, { cost: costOf(COST.weapon), weapon: PLAYER_WEAPONS[Math.floor(R() * PLAYER_WEAPONS.length)], layer });
  }
  // 連接點：能從這頭走的那頭才放（彈射台的落點、跳下點的下面不放）
  for (const L of map.links ?? []) {
    const two = L.kind === 'lift' || L.kind === 'stairs';
    for (const end of two ? ['a', 'b'] : ['a']) {
      const here = L[end], there = L[end === 'a' ? 'b' : 'a'], up = there.layer > here.layer;
      const style = L.kind === 'stairs' ? (up ? 'shaft' : 'hole') : L.kind === 'drop' ? 'edge' : 'pad';
      addProp('link', here.x, here.z, { layer: here.layer, link: L, end, up, style });
    }
  }
  EX.nStatic = props.length;   // 到這裡為止的物件（傳送門、箱子、站、連接點）順序固定 → 頭目前的檢查點用索引記「開過了沒」
  // 迷霧：每層一份；1 層樓的建築不擋視線
  initFogLayers(map.layers.map((L, k) => {
    const low = new Set();
    for (const [c, r, w, h, f] of L.buildings) if (f === 1) for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) low.add(y * map.W + x);
    return { low, edge: L.edge, deep: L.deep, sight: L.sight ?? RADIUS, g: layerGrid(k), U: layerU(k) };
  }));
  initMinimap(map.layers.map((L, k) => ({ grid: layerGrid(k), buildings: L.buildings, under: L.under })));
  enterLayer(map.spawn.layer ?? 0);
  showHud();
  $('endless').classList.remove('hidden');
  toast(`第 ${EN.stage} 關・${TERRAINS[map.terrain]}・清除 ${EX.need} 支小隊後就能啟動傳送門`);
}
// 巡邏路線：據點 → 兩個 10～18 格外、從據點看得到的空地，來回走
function patrolRoute(S) {
  const pts = [{ x: S.x, z: S.z }];
  for (let t = 0; t < 60 && pts.length < 3; t++) {
    const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 8, x = S.x + Math.cos(a) * d, z = S.z + Math.sin(a) * d;
    if (openAround(x, z) && rayBlock(S.x, S.z, Math.cos(a), Math.sin(a), d) >= d) pts.push({ x, z });
  }
  return pts;
}
// ---------- 小隊登場 ----------
// spread：散開站在據點周圍（一般 3～7 格、守備據點 2～4 格），不會擠成一團
// drop：一開始不在場上；玩家走到據點 DROP_R 格內時，先在據點周圍 4～9 格挑好每台的空降點（包圍點，看不到）；
//   玩家再走到任一個空降點 DROP_TRIG 格內（或據點 DROP_TRIG 格內）才開始空投：一台一台降，每台間隔 DROP_GAP 秒（紅圈不會同時出現），落地就醒著
const DROP_R = 18, DROP_TRIG = 7, DROP_GAP = [1.15, 1.5];   // 間隔比降落動畫（ai.js DROP_TIME 1.1 秒）長 → 一次只有一個紅圈
function spreadSpot(cx, cz, r0, r1, taken) {
  for (let t = 0; t < 40; t++) {
    const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (openAround(x, z) && !taken.some(p => Math.hypot(p.x - x, p.z - z) < 2.5)) return { x, z };
  }
  return null;
}
function spawnSquad(S) {
  S.members = [];
  const taken = [];
  S.units.forEach((u, i) => {
    if (u.dead || u.away) return;   // away：追到別層去了
    const a = i / S.units.length * Math.PI * 2;
    let at = S.hold ? spreadSpot(S.x, S.z, 2, 4, taken) : spreadSpot(S.x, S.z, 3, 7, taken);
    at ??= { x: S.x + Math.sin(a) * 1.8, z: S.z + Math.cos(a) * 1.8 };
    taken.push(at);
    spawnUnit(S, u, i, at, false);
  });
}
function spawnUnit(S, u, i, at, drop) {
  const a = i / S.units.length * Math.PI * 2;
  const P = gruntOf(u.key), look = drop ? player : { x: at.x + Math.sin(a), z: at.z + Math.cos(a) };
  const e = spawnEnemy(look, P, at, { team: facTeam(P), colors: GRUNT_COLORS, diff: exDiff(S.depth), grunt: true, noDrop: !drop });
  e.dormant = !S.awake; e.squad = S; e.unit = u; e.enElite = u.key.endsWith('*'); e.lvl = S.depth; e.fixed = !!P.fixed;
  e.chase = chaseOf(e);
  if (S.hold) e.hold = { x: S.x, z: S.z, r: S.hold };
  e.slot = i;
  if (u.hp != null) { e.parts.torso.hp = Math.min(u.hp, e.parts.torso.max); syncWear(e, 'torso', 0, 0, true); }
  e.seenHp = e.parts.torso.hp;
  S.members.push(e);
  return e;
}
// 空投小隊的包圍點：據點周圍 4～9 格、走得到的空地，每台一個
function dropPoints(S) {
  const pts = [];
  S.units.forEach((u, i) => {
    if (u.dead || u.away) return;
    let at = null;
    for (let t = 0; t < 40 && !at; t++) {
      const b = Math.random() * Math.PI * 2, r = 4 + Math.random() * 5, x = S.x + Math.cos(b) * r, z = S.z + Math.sin(b) * r;
      if (openAround(x, z) && !pts.some(p => Math.hypot(p.x - x, p.z - z) < 3)) at = { x, z };
    }
    at ??= spreadSpot(S.x, S.z, 2, 6, pts) ?? { x: S.x + Math.sin(i * 2.1) * 1.8, z: S.z + Math.cos(i * 2.1) * 1.8 };
    pts.push({ x: at.x, z: at.z, u, i });
  });
  return pts;
}
function despawnSquad(S) {
  for (const e of S.members) if (e.alive) { e.unit.hp = e.parts.torso.hp; removeEnemy(e); }
  S.members = [];
}
// ---------- 增援 ----------
// groups 批、每批 n 台，從玩家周圍平均分開的方向空降（離玩家 22～32 格、走得到的空地）；一落地就醒著、照流場包圍過來
const DIR_NAMES = ['東', '東南', '南', '西南', '西', '西北', '北', '東北'];
const dirName = a => DIR_NAMES[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
function openAround(x, z) {
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (isSolid(x + dx * 1.2, z + dz * 1.2)) return false;
  return true;
}
function callReinforcements(groups, n, depth, pool) {
  const base = Math.random() * Math.PI * 2, names = [];
  for (let g = 0; g < groups; g++) {
    let spot = null, ang = 0;
    for (let t = 0; t < 60 && !spot; t++) {
      // 先在這一批的方向附近找，找不到（那邊是岩壁 / 地圖邊緣）再隨便找個方向
      ang = t < 30 ? base + g * Math.PI * 2 / groups + (Math.random() - 0.5) * 0.9 : Math.random() * Math.PI * 2;
      const rad = 22 + Math.random() * 10, x = player.x + Math.cos(ang) * rad, z = player.z + Math.sin(ang) * rad;
      if (openAround(x, z) && flowDist(x, z) < rad * 2) spot = { x, z };
    }
    if (!spot) continue;
    const W = { wave: true, hunt: true, members: [], awake: true, x: spot.x, z: spot.z, depth, layer: EX.layer };   // hunt：看不到也直接找玩家（ai.js recall）
    for (let i = 0; i < n; i++) {
      const key = pool[Math.floor(Math.random() * pool.length)], a = i / n * Math.PI * 2;
      const P = gruntOf(key), e = spawnEnemy(player, P, { x: spot.x + Math.sin(a) * 1.6, z: spot.z + Math.cos(a) * 1.6 }, { team: facTeam(P), colors: GRUNT_COLORS, diff: exDiff(depth), grunt: true });
      e.squad = W; e.unit = { key, dead: false }; e.enElite = key.endsWith('*'); e.lvl = depth; e.chase = chaseOf(e);
      W.members.push(e);
    }
    EX.waves.push(W);
    names.push(dirName(ang));
  }
}
const zoneAt = (x, z) => EX.zones[EX.map.layers[EX.layer].zoneOf[tileR(z) * EX.map.W + tileC(x)]];
// e 看不看得到 o（R 格內、中間沒有牆、沒有煙）
function sees(e, o, R) {
  const dx = o.x - e.x, dz = o.z - e.z, d = Math.hypot(dx, dz);
  if (d > R) return false;
  if (d < 1e-3) return true;
  return rayBlock(e.x, e.z, dx / d, dz / d, d) >= d - o.r && !smokeHides(e.x, e.z, o.x, o.z);
}
const rivalNear = (e, R) => enemies.some(o => o.alive && !o.drop && o.team !== e.team && sees(e, o, R));
// 增援據點：小隊第一次被（玩家）驚動，5 秒後從兩三個方向來增援（用這個區域的駐軍兵種）；同一個區域 45 秒內只叫一次
function callFor(S) {
  const Z = EX.zones[S.zone];
  if (!Z?.reinforce || S.called || EN.t - (Z.lastCall ?? -99) <= 45 || !(EX.portal.state === 'idle' || EX.portal.state === 'ready')) return;   // 傳送門啟動後不再叫增援
  S.called = true; Z.lastCall = EN.t;
  EX.pending.push({ t: 5, groups: 1 + (S.depth >= 3 ? 1 : 0), n: 2, depth: S.depth, pool: Z.squads.flatMap(k => SQUADS[k].units).filter(k => pickEntry(k, REINFORCE_ENTRIES)) });
}
// 小隊被玩家驚動：連動的支援隊 / 主力，和同區 ALERT_R 格內還在待命的小隊一起醒來（被玩家驚動），
//   而且共享這隊對玩家的記憶（ai.js memOf 照小隊）→ 去最後知道的位置找、找不到就回據點（staleOn → 回到待命）
const ALERT_R = 30;
function alertNear(S) {
  remember(S);
  for (const O of EX.squads) {
    if (O === S || O.cleared || O.layer !== S.layer || (O.awake && O.byPlayer !== false)) continue;
    if (!S.link.includes(O) && !(O.zone === S.zone && Math.hypot(O.x - S.x, O.z - S.z) < ALERT_R)) continue;
    O.awake = true; O.byPlayer = true; O.found ||= S.link.includes(O);
    O.mem = { ...O.mem, [player.id]: { ...S.mem[player.id] } };
    for (const e of O.members) if (e.alive) e.dormant = false;
  }
}
// 這隊對玩家的記憶：醒來那一刻記下玩家位置；staleOn = 12 秒沒更新（跟丟了）
function remember(S) { S.mem ??= {}; const r = S.mem[player.id]; if (!r || G.now - r.t > 0.5) S.mem[player.id] = { x: player.x, z: player.z, t: G.now, src: 'sight' }; }
const staleOn = S => { const r = S.mem?.[player.id]; return !r || G.now - r.t > 12 || r.t > G.now; };
// 每台醒著的挑目標（e.foe；updateEnemy 用 e.foe ?? player）：玩家、或看得到的 INFIGHT_R 格內別派系，挑最近的
//   玩家有 PLAYER_BIAS 格的優勢、現在的目標有 3 格的優勢（不會一直換）；頭目只打玩家
function pickFoes() {
  const live = enemies.filter(e => e.alive && !e.drop);
  for (const e of live) {
    const S = e.squad;
    if (e.boss || (S && !S.awake)) { e.foe = null; continue; }
    const chaseP = !S || S.byPlayer !== false;
    let best = chaseP ? player : null, bd = chaseP ? Math.hypot(player.x - e.x, player.z - e.z) - PLAYER_BIAS - (e.foe === player ? 3 : 0) : Infinity;
    for (const o of live) {
      if (o.team === e.team) continue;
      const s = Math.hypot(o.x - e.x, o.z - e.z) - (o === e.foe ? 3 : 0);
      if (s < bd && sees(e, o, INFIGHT_R)) { bd = s; best = o; }
    }
    e.foe = best;
    if (!chaseP) e.dormant = !best;
  }
}
function updateExplore(dt) {
  if (!EX || MODE.result) return;
  EN.t += dt;
  for (const S of EX.squads) {
    if (S.cleared || S.layer !== EX.layer) continue;   // 別層的小隊不動（換層時已經收起來）
    const d = Math.hypot(S.x - player.x, S.z - player.z);
    if (S.members.some(e => e.alive && e.fogVis)) S.found = true;   // 親眼看到才算發現
    // 空投進行中：時間到就降下一台
    if (S.dropQ?.length) {
      S.dropT = (S.dropT ?? 0) + dt;
      while (S.dropQ.length && S.dropQ[0].t <= S.dropT) {
        const q = S.dropQ.shift();
        if (!q.u.dead && !q.u.away) spawnUnit(S, q.u, q.i, q, true).dormant = false;
      }
      if (S.dropQ.length) continue;
    }
    if (!S.members.length) {
      if (S.entry === 'drop' && !S.dropped) {
        // 空投小隊：玩家走近據點時先挑好包圍點；再走到任一包圍點附近才開始一台一台空降
        //   （之後被甩掉收起來，再出現就照一般方式散開站著）
        if (d < DROP_R && player.alive) {
          S.dropPts ??= dropPoints(S);
          if (d < DROP_TRIG || S.dropPts.some(p => Math.hypot(p.x - player.x, p.z - player.z) < DROP_TRIG)) {
            S.dropped = S.awake = S.found = true;
            let t = 0;
            S.dropQ = S.dropPts.map(p => { const q = { ...p, t }; t += DROP_GAP[0] + Math.random() * (DROP_GAP[1] - DROP_GAP[0]); return q; });
          }
        }
        continue;
      }
      if (d < SPAWN_R) spawnSquad(S);
      continue;
    }
    if (!S.awake && d > DESPAWN_R) { despawnSquad(S); continue; }
    const live = S.members.filter(e => e.alive);
    // 巡邏：待命中沿著路線走；大家都到了（或走了 25 秒還沒到）就換下一個點
    if (S.route && !S.awake && live.length) {
      const T = S.route[S.wp % S.route.length];
      let all = true;
      for (const e of live) {
        const a = e.slot / S.units.length * Math.PI * 2, tx = T.x + Math.sin(a) * 1.6, tz = T.z + Math.cos(a) * 1.6;
        e.patrol = { x: tx, z: tz };
        if (Math.hypot(tx - e.x, tz - e.z) > 2.2) all = false;
      }
      if (all || (S.legT += dt) > 25) { S.wp++; S.legT = 0; }
    }
    if (!S.awake) {
      // 醒來：玩家在 WAKE_R 格內而且看得到、剛被打（跟上次看的時候比少了血；不然被打過又跟丟的小隊會一直醒來又跟丟）、或看得到別派系
      let hit = false;
      for (const e of live) { if (e.parts.torso.hp < (e.seenHp ?? e.parts.torso.max) - 0.01) hit = true; e.seenHp = e.parts.torso.hp; }
      const seeP = player.alive && live.some(e => sees(e, player, WAKE_R));
      const rival = live.some(e => rivalNear(e, hit ? INFIGHT_R : WAKE_R));
      // 被打的時候旁邊有別派系 → 算是被別派系驚動；不然算玩家打的
      const byP = seeP || (hit && !rival && player.alive);
      if (byP || rival) {
        S.awake = true; S.byPlayer = byP; for (const e of live) e.dormant = false;
        if (byP) { S.found = true; callFor(S); alertNear(S); }
      }
    } else if (S.byPlayer === false) {
      // 被別派系驚動的：看到玩家就改成追玩家；別派系打完（大家都沒目標了）回到待命
      if (player.alive && live.some(e => sees(e, player, WAKE_R))) { S.byPlayer = true; S.found = true; for (const e of live) e.dormant = false; callFor(S); alertNear(S); }
      else if (live.length && live.every(e => e.dormant)) { S.awake = false; for (const e of live) e.seenHp = e.parts.torso.hp; }
    } else if (live.length && S.x != null && !S.hold && staleOn(S) && live.every(e => Math.hypot(e.x - S.x, e.z - S.z) < 6)) {
      // 跟丟、搜完、走回據點了（ai.js recall）→ 回到待命（巡邏隊繼續巡邏；要再被看到 / 被打才會醒）
      S.awake = false; for (const e of live) { e.dormant = true; e.seenHp = e.parts.torso.hp; }
    } else if (live.length && !live.some(e => e.foe && e.foe !== player && e.foe.alive) && live.every(e => (e.fly ? flyDist(e.x, e.z) : flowDist(e.x, e.z)) > LOSE_R)) {   // 用實際要走的路程算（繞岩壁追過來的不算跟丟）；還在跟別派系打的不算
      S.awake = false; for (const e of live) { e.dormant = true; e.seenHp = e.parts.torso.hp; }
    }
  }
  pickFoes();
  updateChasers(dt);
  for (let i = EX.pending.length - 1; i >= 0; i--) { const P = EX.pending[i]; if ((P.t -= dt) <= 0) { EX.pending.splice(i, 1); if (player.alive) callReinforcements(P.groups, P.n, P.depth, P.pool); } }
  // 增援部隊：全滅就收掉；全部離玩家很遠（被甩掉）也收掉
  for (let i = EX.waves.length - 1; i >= 0; i--) {
    const W = EX.waves[i], live = W.members.filter(e => e.alive);
    if (!live.length) { EX.waves.splice(i, 1); continue; }
    if (live.every(e => Math.hypot(e.x - player.x, e.z - player.z) > DESPAWN_R)) { for (const e of live) removeEnemy(e); EX.waves.splice(i, 1); }
  }
  // 傳送門
  const P = EX.portal;
  if (P.layer === EX.layer && visibleAt(P.x, P.z)) EX.portalKnown = true;
  if (P.state === 'idle' && EX.cleared >= EX.need) { setPortal(P, 'ready'); EX.portalKnown = true; toast('傳送門可以啟動了（已標在小地圖上）'); sfx.lock(); }
  updateBossIntro(dt);
  // 互動
  const near = player.alive ? nearProp(player.x, player.z, EX.layer) : null;
  EX.near = near;
  if (near && input.interactPressed) interact(near);
  updateProps(dt);
  for (const q of props) q.g.visible = q.layer === EX.layer && exploredAt(q.x, q.z);   // 箱子、傳送門：這層、看過的地方才畫
  updatePickups(dt, player, takePickup, canTake);
}
// ---------- 互動：箱子、武器、傳送門 ----------
const weaponLine = id => { const W = WEAPONS[id]; const tg = `<span class="wt" style="--c:${DMG_TYPES[W.type].css}">${DMG_TYPES[W.type].name}</span>`;
  if (W.desc) return `${tg} 手臂・${W.name}：${W.desc}・${W.info}・重量 ${W.weight}`;
  if (W.kind === 'flame') return `${tg} 手臂・火焰噴射：${W.range} 格內扇形、穿透、疊燃燒・燃料 ${W.ammo}・重量 ${W.weight}`;
  if (W.kind === 'napalm') return `${tg} 背部・燒夷彈：拋到游標、留下 ${W.zoneT} 秒火海・彈藥 ${W.ammo}・重量 ${W.weight}`;
  if (W.kind === 'shield') return `<span class="wt" style="--c:${DMG_TYPES[W.type].css}">盾牌</span> 手臂・耐久 ${W.guard}・純被動：盾那一側前方的攻擊先打在盾上（爆風擋一半）・上半身轉速 ×${W.turnMul}・重量 ${W.weight}`; return `<span class="wt" style="--c:${DMG_TYPES[W.type].css}">${DMG_TYPES[W.type].name}</span> ${W.mount === 'arm' ? '手臂' : '背部'}・傷害 ${W.dmg}${W.pellets ? ' ×' + W.pellets : ''}${W.salvo > 1 ? ' ×' + W.salvo : ''}${W.splash ? '・爆風' : ''}・${W.ammo ? '彈藥 ' + W.ammo : '吃能量'}・重量 ${W.weight}`; };
function promptText(p) {
  if (!p || EX.warpT != null) return '';
  if (p.kind === 'cache') return `F・打開補給箱（${p.cost} 零件）${EN.scrap < p.cost ? '・零件不足' : ''}`;
  if (p.kind === 'weapon') return `F・打開武器箱：${WEAPONS[p.weapon].name}（${p.cost} 零件）${EN.scrap < p.cost ? '・零件不足' : ''}`;
  if (p.kind === 'gun') return `F・拿起 ${WEAPONS[p.weapon].name}`;
  if (p.kind === 'station') return !damaged() ? '修復站・機體沒有損傷' : `F・全機修復（${p.cost} 零件）${EN.scrap < p.cost ? '・零件不足' : ''}`;
  if (p.kind === 'supply') return !lowAmmo() ? '彈藥補給站・彈藥是滿的' : `F・彈藥全部補滿（${p.cost} 零件）${EN.scrap < p.cost ? '・零件不足' : ''}`;
  if (p.kind === 'link') {
    const to = p.link[p.end === 'a' ? 'b' : 'a'], name = EX.map.layers[to.layer].name;
    return p.style === 'hole' ? `F・下到${name}` : p.style === 'shaft' ? `F・回到${name}` : p.style === 'edge' ? `F・跳下去（${name}）` : p.up ? `F・${p.link.kind === 'pad' ? '彈射' : '升'}到${name}` : `F・降到${name}`;
  }
  if (p.kind === 'portal') return p.state === 'idle' ? `傳送門・還要清除 ${EX.need - EX.cleared} 支小隊` : p.state === 'ready' ? 'F・啟動傳送門（頭目會出現）' : p.state === 'boss' ? '先打倒頭目' : `F・傳送到第 ${EN.stage + 1} 關`;
  return '';
}
function interact(p) {
  if (p.kind === 'cache' || p.kind === 'weapon') {
    if (EN.scrap < p.cost) { toast(`零件不足（需要 ${p.cost}，現在 ${EN.scrap}）`); sfx.click(); return; }
    EN.scrap -= p.cost; spendProp(p); sfx.reload();
    if (p.kind === 'cache') { const t = Math.random() < 0.3 ? randomTech() : null; t ? spawnPickup('tech', p.x, p.z, t) : spawnPickup('mod', p.x, p.z); }   // 三成機率開出晶片 / 裝置
    else offerGun(addProp('gun', p.x, p.z + 1.2, { weapon: p.weapon }));
  } else if (p.kind === 'supply') {
    if (!lowAmmo()) { toast('彈藥是滿的'); sfx.click(); return; }
    if (EN.scrap < p.cost) { toast(`零件不足（需要 ${p.cost}，現在 ${EN.scrap}）`); sfx.click(); return; }
    EN.scrap -= p.cost; spendProp(p);
    for (const g of Object.values(player.guns)) if (g.max !== Infinity) g.ammo = g.max;
    if (player.device && DEVICES[player.device.id].charges) player.device.charges = DEVICES[player.device.id].charges;
    toast('彈藥補滿'); sfx.reloadDone();
  } else if (p.kind === 'station') {
    if (!damaged()) { toast('機體沒有損傷'); sfx.click(); return; }
    if (EN.scrap < p.cost) { toast(`零件不足（需要 ${p.cost}，現在 ${EN.scrap}）`); sfx.click(); return; }
    EN.scrap -= p.cost; spendProp(p);
    rebuild(EN.loadout, null, true);
    repairFx(player, p.x, 0.9, p.z, 34, 0.5, 6); sfx.lock();
  } else if (p.kind === 'gun') offerGun(p);
  else if (p.kind === 'link') useLink(p);
  else if (p.kind === 'portal') {
    if (p.state === 'ready') startBoss(p);
    else if (p.state === 'open') warpOut();
    else { toast(promptText(p)); sfx.click(); }
  }
}
// 武器：有空的同類掛點就直接裝；不然問要換掉哪一邊（1 / 2 選、或點按鈕），換下來的丟在地上
function offerGun(p) {
  const W = WEAPONS[p.weapon], slots = SLOTS.filter(s => s.startsWith(W.mount));
  const empty = slots.find(s => !EN.loadout[s]);
  if (empty) { equip(p, empty); return; }
  G.paused = true;
  showPanel(`拿起 ${W.name}`, weaponLine(p.weapon), [
    ...slots.map((s, i) => ({ label: `${i + 1}・換掉${SLOT_NAMES[s]}的${WEAPONS[EN.loadout[s]].name}`, primary: i === 0, run: () => { hidePanel(); G.paused = false; equip(p, s); } })),
    { label: '3・先不要', run: () => { hidePanel(); G.paused = false; } },
  ]);
}
function equip(p, slot) {
  removeProp(p);
  const junk = slot.startsWith('arm') && !!player.parts['wpn' + slot[3]]?.broken;   // 壞掉的武器不會留在地上（不然丟掉再撿回來就修好了）
  const prev = refit(slot, p.weapon);
  if (prev && !junk) { const a = player.torsoYaw + Math.PI; addProp('gun', player.x + Math.sin(a) * 1.6, player.z + Math.cos(a) * 1.6, { weapon: prev }); }
  toast(`${SLOT_NAMES[slot]}：${WEAPONS[p.weapon].name}`); sfx.reload();
}
// 換武器 = 照新的配裝重組一台，再把原本的狀態搬過去（各部位耐久比例、壞掉的部位、其他武器的彈藥比例、速度、能量）
const lowAmmo = () => Object.values(player.guns).some(g => g.max !== Infinity && g.ammo < g.max) || (player.device && DEVICES[player.device.id].charges && player.device.charges < DEVICES[player.device.id].charges);
const damaged = () => Object.values(player.parts).some(q => q.broken || q.hp < q.max - 0.5);
function refit(slot, id) {
  const prev = EN.loadout[slot];
  rebuild({ ...EN.loadout, [slot]: id }, slot, false);
  return prev;
}
// 照 lo 重組玩家機體；fresh = 換上的那個掛點（彈藥全滿）；repair = 全部修好（修復站），不然搬原本的耐久
function rebuild(lo, fresh, repair) {
  const old = player, keep = {}, ammo = {};
  for (const k in old.parts) keep[k] = { r: old.parts[k].hp / old.parts[k].max, broken: old.parts[k].broken };
  for (const s in old.guns) { const g = old.guns[s]; ammo[s] = g.max === Infinity ? 1 : g.ammo / g.max; }
  EN.loadout = lo;
  const st = { vx: old.vx, vz: old.vz, energy: old.energy, legYaw: old.legYaw, ...(old.device?.id === lo.device ? { device: old.device } : {}) };
  spawnRunPlayer(old.x, old.z, old.torsoYaw);
  Object.assign(player, st);
  for (const k in player.parts) {
    const o = keep[k];
    if (!o || repair || fresh?.startsWith('arm') && k === 'wpn' + fresh[3]) continue;   // 手上換了新武器：武器是新的（手臂照舊）
    setPart(player, k, o.broken ? 0 : o.r);
  }
  for (const s in player.guns) { const g = player.guns[s]; if (s !== fresh && ammo[s] != null && g.max !== Infinity) g.ammo = Math.round(g.max * ammo[s]); }
}
// ---------- 頭目 ----------
// 完整的機體（隨機組裝），耐久好幾倍；在傳送門附近空降。打倒 → 傳送門打開、掉一個強化模組和一把武器
// 登場演出：全畫面警告（上下兩條跑馬燈、中間大字、紅色閃爍、警報聲）WARN_T 秒 → 頭目從天而降 → 著陸瞬間定格特寫 INTRO_T 秒（時間停住、鏡頭拉近、黑邊、名牌）
const WARN_T = 3.2, INTRO_T = 1.8;
const bossIntro = { t: 0, x: 0, z: 0 };
function startBoss(p) {
  EN.bossCp = snapBoss();   // 檢查點 2：啟動傳送門（頭目前）
  setPortal(p, 'boss');
  EX.pending = [];   // 頭目是完整機體、不比玩家差：啟動後所有增援都關掉（已經在場上的留著，不再新增）
  EX.warnT = WARN_T; EX.beepT = 0;
  fxShow('warning');
}
function spawnBoss(p) {
  fxHide('warning');
  let at = null;
  // 落點：傳送門周圍 8～14 格的空地，而且走得到玩家（路程不超過直線的 2.5 倍）→ 不會掉進被建築圍住的角落出不來
  for (let t = 0; t < 120 && !at; t++) {
    const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 6, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    if (openAround(x, z) && flowDist(x, z) < Math.hypot(x - player.x, z - player.z) * 2.5 + 6) at = { x, z };
  }
  if (!at && openAround(player.x + 6, player.z)) at = { x: player.x + 6, z: player.z };
  const P = randomLoadout(), D = EN.stage >= 3 ? DIFFS.hard : DIFFS.normal;
  const e = spawnEnemy(player, P, at ?? { x: p.x, z: p.z + 6 }, { diff: { ...D, hp: D.hp * (2.2 + 0.4 * EN.stage), dmg: D.dmg * (0.75 + 0.15 * EN.stage) } });
  e.boss = true;
  EX.boss = e; EX.bossLanding = true;
  $('bossName').textContent = `頭目・${P.name}`;
  $('biName').textContent = P.name;
  $('biGuns').innerHTML = SLOTS.map(s => P[s]).filter(Boolean).map(id => `<span class="wt" style="--c:${DMG_TYPES[WEAPONS[id].type].css}">${WEAPONS[id].name}</span>`).join('') + `<span class="wt" style="--c:#8a96a6">${LEGS[P.legs].name}</span>`;
}
// 每幀：警告倒數、警報聲；頭目一著陸就定格
function updateBossIntro(dt) {
  if (EX.warnT > 0) {
    if ((EX.beepT -= dt) <= 0) { EX.beepT = 0.8; sfx.alarm(); }
    if ((EX.warnT -= dt) <= 0) spawnBoss(EX.portal);
  }
  const b = EX.boss;
  if (EX.bossLanding && b && !b.drop) {
    EX.bossLanding = false;
    bossIntro.t = INTRO_T; bossIntro.x = b.x; bossIntro.z = b.z;
    document.body.classList.add('killcam');
    fxShow('bossIntro');
    $('boss').classList.remove('hidden');
    sfx.land(); G.trauma = Math.min(1, G.trauma + 0.6);
  }
}
// ---------- 傳送到下一關 ----------
// 機體從頭頂往下分解成小方塊往上飛走（warp.js），這段時間世界停住；最後畫面白掉 → 換新地圖 → 白畫面淡掉
const WARP_FADE = 1.3, WARP_T = 1.65;
function warpOut() {
  EX.warpT = 0;
  startWarp(player.model.root);
  sfx.warp();
}
function updateWarpOut(raw) {
  if (EX.warpT < WARP_FADE && EX.warpT + raw >= WARP_FADE) fxShow('warpFade');
  if ((EX.warpT += raw) >= WARP_T) { EX.warpT = null; enterReasm(); }
}
// 傳送途中：重組畫面（reasm.js）。白畫面淡掉露出傳送隧道；按出發 → 換上選的晶片 / 裝置 → 白掉 → 下一關
function enterReasm() {
  $('hud').classList.add('hidden'); $('minimap').classList.add('hidden'); $('prompt').classList.add('hidden'); $('boss').classList.add('hidden');
  openReasm(EN.loadout, EN.inv, EN.stage + 1, sel => {
    EN.loadout = { ...EN.loadout, chips: sel.chips, device: sel.device };
    fxShow('warpFade');
    setTimeout(() => { closeReasm(); EN.stage++; startStage(); }, 380);
  });
  fxHide('warpFade');
}
// ---------- 換層（多層地圖） ----------
// 用連接點：機體跳起來（往上）或沉下去（往下）→ 換到目的地那層、落地；這段時間世界停住
// 換層時：會追的敵機（頭目、精英、深處的敵人，每台追的次數有限：chase）照離連接點的路程晚幾秒從那頭空降過來；
//   其他的收起來（小隊回到待命、記住血量；增援部隊直接散掉）；地上的掉落物收起來，回到那層再擺回去
const HOP_T = 0.6, HOP_SWAP = 0.28;
const chaseOf = e => e.boss ? 99 : e.fixed || e.hold ? 0 : e.enElite || (e.lvl ?? 0) >= 3 ? 1 : 0;
// 燈光 + 空氣（地面的風沙 src/haze.js、坑和下層的高度霧 src/fog.js）：地下暗、霧濃、灰塵少；地表照地形換風沙的顏色
const HAZE = { ruins: [0xc2a87e, 0.17], hive: [0x9c9a82, 0.13] };
function applyLight(dark, terrain = null) {
  hemi.intensity = dark ? 0.55 : 1.3; sun.intensity = dark ? 0.75 : 2.4;
  const [hc, ha] = dark ? [0x6c6a60, 0.09] : HAZE[terrain] ?? [0xa8a69c, 0.08];
  setHaze(hc, ha);
  setHeightFog(dark ? 0x0b0d11 : 0x2a2f37, dark ? 0.2 : 0.12);
}
function useLink(p) {
  const to = p.link[p.end === 'a' ? 'b' : 'a'];
  EX.hop = { t: 0, to, up: to.layer > EX.layer, swapped: false, y: 0, dark: p.style === 'hole' || p.style === 'shaft' };
  if (EX.hop.dark) fxShow('hopFade');
  sfx.boost();
}
function updateHop(raw) {
  const h = EX.hop;
  h.t += raw;
  if (!h.swapped) {
    const k = Math.min(1, h.t / HOP_SWAP);
    h.y = h.up ? k * k * 5 : -k * k * 3;
    if (h.t >= HOP_SWAP) { h.swapped = true; switchLayer(h.to); if (h.dark) fxHide('hopFade'); }
  } else {
    const k = Math.min(1, (h.t - HOP_SWAP) / (HOP_T - HOP_SWAP));
    h.y = (1 - k * k) * 4;
    if (h.t >= HOP_T) {
      EX.hop = null;
      sfx.land(); G.trauma = Math.min(1, G.trauma + 0.35);
      burst(player.x, 0.3, player.z, [0x6a6e78, 0x4a4e58], 10, 4);
      smoke(player.x, 0.3, player.z, 6, 1.3, 0x55585f);
    }
  }
}
function switchLayer(to) {
  const from = EX.layer, chasers = [];
  const goHome = e => { if (e.unit && e.squad && !e.squad.wave) { e.unit.away = false; e.unit.hp = e.parts.torso.hp; } };
  // 追過來的：路程 70 格內、醒著、還有追的次數
  for (const e of enemies.slice()) {
    if (!e.alive) { removeEnemy(e); continue; }
    const d = e.fly ? flyDist(e.x, e.z) : flowDist(e.x, e.z), q = e.boss ? 99 : e.chase ?? 0;
    if (!e.dormant && !e.drop && e.squad?.byPlayer !== false && q > 0 && d < 70 && canEnter(e.preset, 'drop')) {   // 追到別層是空投下來的 → 不能空投的（蟲群）不追
      e.chase = q - 1;
      if (e.unit && e.squad && !e.squad.wave) { e.unit.away = true; e.unit.hp = e.parts.torso.hp; const i = e.squad.members.indexOf(e); if (i >= 0) e.squad.members.splice(i, 1); }
      parkEnemy(e);
      chasers.push({ e, t: 1.2 + d / 7 + Math.random() * 1.2 });
    }
  }
  // 還在路上、要追到上一層的：還能追就改追到這層，不然回家
  for (const c of EX.chasers) {
    if (c.e.boss || (c.e.chase ?? 0) > 0) { if (!c.e.boss) c.e.chase--; c.t = 2.5 + Math.random() * 2; chasers.push(c); }
    else { goHome(c.e); }
  }
  for (const S of EX.squads) if (S.members.length) { despawnSquad(S); S.awake = false; }
  for (const e of enemies.slice()) { goHome(e); removeEnemy(e); }
  EX.waves = EX.waves.filter(W => W.members.some(e => chasers.some(c => c.e === e)));
  for (const W of EX.waves) W.layer = to.layer;
  EX.pending = [];
  EX.stash[from] = stashPickups();
  clearShots(); clearWrecks(); clearDevices(); clearCasings();
  sensors.progress.clear(); sensors.locks = [];
  player.x = to.x; player.z = to.z; player.vx = player.vz = 0;
  enterLayer(to.layer);
  for (const c of chasers) { c.x = to.x; c.z = to.z; }
  EX.chasers = chasers;
}
// 換到第 k 層（地圖、建築、迷霧、小地圖、之後新增的物件、燈光、那層地上的掉落物）
function enterLayer(k) {
  EX.layer = k;
  setLayer(k); setBuildingLayer(k); setFogLayer(k); setMinimapLayer(k); setPropLayer(k); setRubbleLayer(k, layerGroup(k), layerU(k)); setHuskLayer(k);
  applyLight(!!EX.map.layers[k].under, EX.map.terrain);
  restorePickups(EX.stash[k]); EX.stash[k] = null;
  updateFog(1, player.x, player.z);
}
// 追過來的敵機：時間到就在連接點附近空降
function updateChasers(dt) {
  for (let i = EX.chasers.length - 1; i >= 0; i--) {
    const c = EX.chasers[i];
    if ((c.t -= dt) > 0) continue;
    EX.chasers.splice(i, 1);
    let at = null;
    for (let t = 0; t < 30 && !at; t++) { const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 3, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; if (openAround(x, z)) at = { x, z }; }
    at ??= { x: c.x, z: c.z };
    unparkEnemy(c.e, at.x, at.z);
    c.e.dormant = false;
  }
}
function exLoot(e) {
  const x = e.x, z = e.z;
  spawnPickup('scrap', x, z, (e.enElite ? 9 : 3) + (e.lvl ?? 0) + (EN.stage - 1) * 2);
  const [a, r] = e.enElite ? [0.08, 0.05] : [0.05, 0.03];   // 彈藥 / 修理掉落率（零件一定掉）
  if (Math.random() < a) spawnPickup('ammo', x, z);
  if (Math.random() < r) spawnPickup('repair', x, z);
}
function exploreKill(e) {
  EN.kills++;
  if (e.boss) {
    EX.boss = null;
    $('boss').classList.add('hidden');
    setPortal(EX.portal, 'open');
    spawnPickup('mod', e.x, e.z); spawnPickup('repair', e.x, e.z); spawnPickup('ammo', e.x, e.z);
    const t = randomTech(); if (t) spawnPickup('tech', e.x, e.z, t);   // 頭目一定掉一個晶片 / 裝置
    addProp('gun', e.x, e.z, { weapon: PLAYER_WEAPONS[Math.floor(Math.random() * PLAYER_WEAPONS.length)] });
    toast('頭目擊破！傳送門開啟'); sfx.lock();
    return;
  }
  exLoot(e);
  const S = e.squad;
  if (!S) return;
  e.unit.dead = true;
  if (S.wave || !S.units.every(u => u.dead)) return;
  S.cleared = true; S.awake = false; EX.cleared++;
  if (Math.random() < 0.35) spawnPickup('repair', e.x, e.z);
  if (Math.random() < 0.35) spawnPickup('ammo', e.x, e.z);
  spawnPickup('scrap', e.x, e.z, 8 + S.depth * 2);
  if (EX.cleared <= EX.need) toast(`小隊清除 ${EX.cleared} / ${EX.need}`);   // 只報傳送門進度，不報是哪一隊
}
// ---------- 迷霧裡的東西 ----------
// 敵機：看得到的格子上才畫；開火會暴露位置 1 秒（看不見的狙擊手打你時至少知道在哪）
// 長距鎖定頭：鎖定距離內看不到的敵機顯示成紅色訊號點；其他頭：正在鎖 / 已鎖上的也顯示
// 掉落物：看得到才畫
const BLIP_GEO = new THREE.RingGeometry(0.45, 0.7, 4), blips = [];
function fogVisibility(dt) {
  const on = fogActive(), Hd = sensors.head;
  let n = 0;
  for (const e of enemies) {
    if (!e.alive) continue;
    for (const s in e.guns) { const g = e.guns[s]; if (g.cd > (g.pcd ?? 0) + 0.01) e.revealT = 1; g.pcd = g.cd; }
    e.revealT = Math.max(0, (e.revealT ?? 0) - dt);
    const vis = !on || visibleAt(e.x, e.z) || e.revealT > 0;
    e.fogVis = vis;
    e.model.root.visible = vis;
    if (on && !vis && player.alive && ((Hd?.radarLock && Math.hypot(e.x - player.x, e.z - player.z) < Hd.lockRange) || sensors.progress.has(e))) {
      let b = blips[n];
      if (!b) { b = blips[n] = new THREE.Mesh(BLIP_GEO, addMat(0xff5040, 0.85)); b.rotation.x = -Math.PI / 2; scene.add(b); }
      b.visible = true; b.position.set(e.x, 0.1, e.z); b.rotation.z = G.now * 2;
      n++;
    }
  }
  for (let i = n; i < blips.length; i++) blips[i].visible = false;
  for (const p of pickups) if (on && !visibleAt(p.x, p.z)) p.g.visible = false;
}
// ---------- 檢查點（標準模式）----------
// 機體損毀 → 從最後的檢查點「重組」（故事：機體會自己重組；不是篝火：敵人不會因為休息復活、也不能刷零件）
//   每關開頭：EN 的快照（配裝、強化、零件、晶片 / 裝置、時間、擊破數）+ 地圖種子 → 同一張圖重來，敵人、箱子全部重置
//   頭目前（啟動傳送門那一刻）：再加上整張圖的進度（清掉的小隊、死掉的成員、開過的箱子 / 用過的站）和機體當下的狀態（耐久、彈藥、能量、位置）
//   重組次數記在結算；鐵人模式沒有檢查點
const snapEN = () => { const { cp, bossCp, ...rest } = EN; return structuredClone(rest); };
function snapBoss() {
  const parts = {}, ammo = {};
  for (const k in player.parts) parts[k] = [player.parts[k].hp, player.parts[k].broken];
  for (const s in player.guns) ammo[s] = player.guns[s].ammo;
  return { en: snapEN(), cleared: EX.cleared, squads: EX.squads.map(S => ({ c: S.cleared, d: S.units.map(u => u.dead) })),
    used: props.slice(0, EX.nStatic).flatMap((q, i) => q.used ? [i] : []),
    pl: { layer: EX.layer, x: player.x, z: player.z, yaw: player.torsoYaw, parts, ammo, energy: player.energy, charges: player.device?.charges } };
}
function restoreBoss(B) {
  EX.squads.forEach((S, i) => { const q = B.squads[i]; if (!q) return; S.cleared = q.c; S.found ||= q.c; q.d.forEach((d, j) => { if (S.units[j]) S.units[j].dead = d; }); });
  EX.cleared = B.cleared;
  for (const i of B.used) if (props[i]) spendProp(props[i]);
  const P = B.pl;
  if (P.layer !== EX.layer) enterLayer(P.layer);
  player.x = P.x; player.z = P.z; player.vx = player.vz = 0; player.torsoYaw = player.legYaw = P.yaw;
  for (const k in player.parts) {
    const q = player.parts[k], o = P.parts[k];
    if (!o) continue;
    setPart(player, k, o[1] ? 0 : o[0] / q.max);
  }
  for (const s in player.guns) if (P.ammo[s] != null) player.guns[s].ammo = P.ammo[s];
  player.energy = P.energy;
  if (player.device && P.charges != null) player.device.charges = P.charges;
  EX.portalKnown = true;
  setPortal(EX.portal, 'ready');
  updateFog(1, player.x, player.z);
  startBoss(EX.portal);
}
// kind 'stage'：這關開頭；'boss'：頭目前
function retryRun(kind) {
  const cp = EN.cp, B = kind === 'boss' ? EN.bossCp : null, retries = (EN.retries ?? 0) + 1;
  EN = { ...structuredClone(B ? B.en : cp.en), cp, bossCp: B, retries };
  hidePanel(); G.paused = false;
  startStage(cp.seed, true);
  if (B) restoreBoss(B);
  toast(`機體重組・${B ? '從頭目前' : `從第 ${EN.stage} 關開頭`}（第 ${retries} 次）`);
}
const runSummary = () => {
  const mods = Object.entries(EN.mods).map(([k, n]) => `${MODS[k].name}${n > 1 ? ' ×' + n : ''}`).join('、') || '無';
  const guns = SLOTS.map(s => EN.loadout[s]).filter(Boolean).map(id => WEAPONS[id].name).join('、') || '無';
  return `第 <b>${EN.stage}</b> 關・${mmss(EN.t)}・擊破 <b>${EN.kills}</b> 台・${EN.iron ? '<b>鐵人</b>' : `標準・重組 ${EN.retries ?? 0} 次`}<br>武器：${guns}<br>強化：${mods}`;
};
function showExploreResult() {
  G.paused = true;
  sfx.click();
  const cps = EN.iron || !EN.cp ? [] : [
    ...(EN.bossCp ? [{ label: '從頭目前重組', primary: true, run: () => retryRun('boss') }] : []),
    { label: `從第 ${EN.stage} 關開頭重組`, primary: !EN.bossCp, run: () => retryRun('stage') },
  ];
  showPanel('機體損毀', runSummary(), [
    ...cps,
    { label: '再出發', primary: !cps.length, run: () => startRun() },
    { label: '整備（換骨架）', run: () => { hidePanel(); openGarageFrom('result'); } },
    { label: '回主選單', run: showMenu },
  ]);
}
function endWatch(result) {
  MODE.result = result;
  if (result !== 'draw') MODE.score[result]++;
  MODE.endT = 4.5;
  const text = result === 'draw' ? '平手' : result === 'blue' ? '王牌勝利：雜魚全滅' : '王牌被擊墜';
  setTimeout(() => { if (MODE.name === 'watch') toast(text); }, 2000);
}
// 殘骸回收：擊破一台，所有武器回復上限 4% 的彈藥
function salvage() { if (player?.alive && hasChip(player, 'salvage')) for (const g of Object.values(player.guns)) if (g.max !== Infinity) g.ammo = Math.min(g.max, g.ammo + Math.ceil(g.max * 0.04)); }
// 遠征裡撿得到的晶片 / 裝置：不是基礎款、還沒拿過的
function randomTech() {
  const pool = [...Object.keys(CHIPS), ...Object.keys(DEVICES)].filter(id => !(CHIPS[id] ?? DEVICES[id]).basic && !EN.inv.includes(id));
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}
AI.onEnemyDeath = (e) => {
  if (MODE.name === 'online') return;   // 線上：戰績、階段都是伺服器算的
  if (!e.isPlayer) salvage();
  if (MODE.name === 'endless') { if (!MODE.result) { EN.kills++; enLoot(e); } return; }
  if (MODE.name === 'explore') { if (!MODE.result) exploreKill(e); return; }
  if (MODE.kind === 'conquest' && (MODE.name === 'watch' || MODE.name === 'conquest')) { conquestDeath(e); return; }
  if (MODE.name === 'watch' && MODE.kind === 'brainpack') {
    if (MODE.result) return;
    if (e === MODE.bp.ace) endWatch('red');
    else if (!MODE.bp.reds.some(g => g.alive)) { if (MODE.bp.queue?.length) bpNextWave(); else endWatch('blue'); }
    return;
  }
  if (MODE.name === 'duel' && !enemies.some(e => e.alive) && !MODE.result) { MODE.endT = 3.4; MODE.result = 'win'; }
  if (MODE.name === 'theseus' && TH) {
    if (e.grunt) TH.grunts++;
    if (!enemies.some(o => o.alive) && !MODE.result) { MODE.endT = 3.4; MODE.result = 'win'; TH.sweep = true; }   // 打完了：清掉還在飛的、地上的火（贏了才被炸死很冤）
  }
};
function showHud() {
  $('menu').classList.add('hidden'); $('duel').classList.add('hidden'); $('watch').classList.add('hidden');
  $('hud').classList.remove('hidden');
  setSensorsVisible(true);
  $('help').classList.toggle('hidden', MODE.name !== 'sandbox');
}
function showMenu() {
  resetWorld();
  MODE.name = 'menu';
  AI.sandbox = false;
  spawnPlayer(0, 0, 0);
  $('hud').classList.add('hidden'); $('duel').classList.add('hidden'); $('watch').classList.add('hidden');
  $('menu').classList.remove('hidden'); hideSub();
  setSensorsVisible(false);
}

// ---------- 面板（暫停、結果、說明） ----------
function showPanel(title, html, buttons) {
  $('pTitle').textContent = title;
  $('pBody').innerHTML = html;
  const box = $('pButtons');
  box.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.className = 'btn' + (b.primary ? ' primary' : '');
    el.textContent = b.label;
    el.onclick = () => { unlockAudio(); sfx.click(); b.run(); };
    box.appendChild(el);
  }
  $('panel').classList.remove('hidden');
}
function hidePanel() { $('panel').classList.add('hidden'); }
const panelOpen = () => !$('panel').classList.contains('hidden');
function restart() { MODE.name === 'theseus' ? startTheseus() : MODE.name === 'online' ? startOnline() : MODE.name === 'conquest' ? startConquestPlay() : MODE.name === 'explore' ? startRun() : MODE.name === 'endless' ? startEndless() : MODE.name === 'duel' ? startDuel(MODE.duel.preset, MODE.duel.diffKey) : MODE.name === 'watch' ? nextWatch() : startSandbox(); }
const WATCH_LIMIT = 180;   // 觀戰一場最多幾秒（遊戲時間）
const nextWatch = () => MODE.kind === 'conquest' ? startConquestMode() : startBrainPack();
function pause() {
  G.paused = true;
  showPanel('暫停', MODE.name === 'theseus' ? `拼裝連戰・第 ${TH.R.stage} 場 / ${TR.RULES.stages}<br>重新開始會從第 1 場重來` : MODE.name === 'explore' ? `遠征・地圖 #${EX.map.seed}<br>${runSummary()}` : MODE.name === 'endless' ? `無盡模式・${mmss(EN.t)}・擊破 ${EN.kills}` : MODE.name === 'duel' ? `對戰・${DIFFS[MODE.duel.diffKey].name}` : MODE.name === 'watch' ? `觀戰（王牌 vs 雜魚包）・第 ${MODE.round} 場` : MODE.name === 'conquest' ? '據點戰・你是藍隊 1 號機・Tab 地圖與戰績' : MODE.name === 'online' ? '線上據點戰（伺服器上跑，暫停不會停住比賽）・Tab 地圖與戰績' : '試玩場', [
    { label: '繼續', primary: true, run: () => { hidePanel(); G.paused = false; } },
    { label: MODE.name === 'watch' ? '下一場' : '重新開始', run: restart },
    ...(MODE.name === 'duel' ? [{ label: '換對手', run: openDuelSetup }] : []),
    ...(MODE.name === 'online' ? [{ label: '換座位', run: openLobby }, { label: '離開座位（觀戰）', run: () => { standOnline(); hidePanel(); G.paused = false; } }] : []),
    { label: '設定', run: () => openSettings() },
    { label: '回主選單', run: showMenu },
  ]);
}
function showCqResult(r) {
  if (MODE.name === 'online') {   // 線上：大家同一場，15 秒後伺服器自動開下一場（座位保留）
    showPanel(r === 'blue' ? '藍隊勝利' : r === 'red' ? '紅隊勝利' : '平手', overviewStats() + '<p>15 秒後自動開始下一場，座位保留</p>', [
      { label: '留下來', primary: true, run: hidePanel },
      { label: '換座位', run: openLobby },
      { label: '回主選單', run: showMenu },
    ]);
    return;
  }
  G.paused = true;
  sfx.click();
  showPanel(r === 'blue' ? '藍隊勝利' : r === 'red' ? '紅隊勝利' : '平手', overviewStats(), [
    { label: '再一場', primary: true, run: () => MODE.name === 'online' ? startOnline() : startConquestPlay() },
    { label: '回主選單', run: showMenu },
  ]);
}
function showResult(win) {
  G.paused = true;
  sfx.click();
  showPanel(win ? '勝利' : '敗北', win ? '對手機體已擊毀' : '機體損毀', [
    { label: '再戰一次', primary: true, run: restart },
    { label: '換對手', run: openDuelSetup },
    { label: '整備', run: () => { hidePanel(); openGarageFrom('result'); } },
    { label: '回主選單', run: showMenu },
  ]);
}
const HELP = `<div class="help">
<b>操作</b>WASD 移動・滑鼠瞄準・左鍵 / 右鍵 左右手・Q / E 左右背・Space / Shift 推進衝刺<br>G 整備・F 互動（遠征：開箱、撿武器、傳送門）・Esc 暫停<br>
手把：左搖桿移動、右搖桿瞄準、LB / RB 左右開火、RT 衝刺、X / Y 切換左右的手臂 / 背部武器、A 互動 / 確認、B 取消、LT 或按下右搖桿 主動裝置、Back 整備、Start 暫停（設定裡可以換成任天堂配置：A 在右、B 在下）<br>
<b>移動</b>有慣性：放開方向鍵會滑一段。冰面很滑、泥地很慢。衝刺吃能量，不受摩擦限制<br>
<b>屬性</b>動能剋鏡面、化學剋複合、能量剋陶瓷；反過來會被擋下（藍白色火花）<br>
<b>自動鎖定</b>（試玩，設定裡可以關）上半身自動轉向敵人，所有武器都打它：滑鼠轉向鎖最靠近畫面中間的、固定鏡頭鎖最靠近游標的（手把看右搖桿方向）。按住 C（手把：按下左搖桿）暫時解除，自己瞄<br>
<b>部位</b>打中模型的哪裡就是哪裡，想打不同部位就換武器：狙擊、光束打正對的部位，霰彈灑很開，垂直飛彈打頭和背部，火焰、燒夷彈打腳。軀幹正面最硬、背面是弱點<br>
<b>鎖定</b>敵機永遠看得到。地上淡淡的扇形是頭的鎖定範圍，架起飛彈後扇形裡（或準星附近）的敵機會慢慢鎖上；頭被打掉還能鎖，只是範圍變小</div>`;

// ---------- 主選單與對戰設定 ----------
$('mDuel').onclick = () => { unlockAudio(); sfx.click(); openDuelSetup(); };
// 子選單：主選單的按鈕換成一串選項（試玩場、無盡模式先收起來，程式還在）
function showSub(title, items) {
  $('mSubTitle').textContent = title;
  const list = $('mSubList');
  list.innerHTML = '';
  for (const it of items) {
    const el = document.createElement('button');
    el.className = 'btn' + (it.primary ? ' primary' : '');
    el.innerHTML = `${it.label}<small>${it.desc}</small>`;
    el.onclick = () => { unlockAudio(); sfx.click(); hideSub(); it.run(); };
    list.appendChild(el);
  }
  $('mMain').classList.add('hidden'); $('mSub').classList.remove('hidden');
}
function hideSub() { $('mSub').classList.add('hidden'); $('mMain').classList.remove('hidden'); }
$('mSubBack').onclick = () => { sfx.click(); hideSub(); };
$('mExplore').onclick = () => {
  unlockAudio(); sfx.click();
  showSub('遠征・選關', [
    { label: `模式：${expMode === 'iron' ? '鐵人' : '標準'}`, desc: expMode === 'iron' ? '機體損毀就結束（按一下換成標準）' : '機體損毀可以從這關開頭 / 頭目前重組（按一下換成鐵人）', run: () => { expMode = expMode === 'iron' ? 'std' : 'iron'; $('mExplore').onclick(); } },
    { label: '第 1 關', desc: `${TERRAINS[terrainOf(1)]}・從機槍和飛彈出發`, primary: true, run: () => startRun() },
    ...[2, 3, 4, 5, 6].map(n => ({ label: `第 ${n} 關`, desc: `${TERRAINS[terrainOf(n)]}・直接從這關開始：補 ${Math.min(2, n - 1)} 把隨機武器、${(n - 1) * 2} 個強化模組、${(n - 1) * 30} 零件`, run: () => startRun(undefined, n) })),
  ]);
};
$('mConquest').onclick = () => { unlockAudio(); sfx.click(); startConquestPlay(); };
$('mOnline').onclick = () => { unlockAudio(); sfx.click(); startOnline(); };
$('mWatchMenu').onclick = () => {
  unlockAudio(); sfx.click();
  // 觀戰只剩一個模式：王牌 vs 雜魚包（新數值）；舊的電腦對電腦、王牌 vs 18 台、雜魚 vs 雜魚、代理作品、舊數值切換都撤掉了（2026-11-25，程式還在、選單不放）
  showSub('觀戰', [
    { label: '據點戰（3 對 3）', desc: '藍紅各 3 台王牌機搶三座蟲巢：九座不同功能的蟲巢（全隊耐久、攻擊、速度、能源、增援）：先打掉蟲族守衛、站圈佔領，持有越多得分越快；增援條滿了就從大本營空投一隊雜魚・先到 600 分（或 12 分鐘）・數字鍵 1～6 切換鏡頭跟的機體', run: () => startConquestMode(true) },
    { label: '王牌 vs 雜魚包', desc: '一台王牌機（測試前幾名的配裝）對上三個雜魚小隊（每隊 3 台，一次空投一隊，全滅才來下一隊）・每場換一組小隊・打完自動下一場', primary: true, run: () => startBrainPack(true) },
  ]);
};
$('mGarage').onclick = () => { unlockAudio(); sfx.click(); openGarageFrom('menu'); };
$('mSettings').onclick = () => { unlockAudio(); sfx.click(); openSettings(); };
// 零件工坊：關掉時重蓋玩家機體（試穿的外型套上 / 拿掉）
$('mWorkshop').onclick = () => { unlockAudio(); sfx.click(); $('menu').classList.add('hidden'); openWorkshop(() => { spawnPlayer(0, 0, 0); $('menu').classList.remove('hidden'); }); };
$('mHelp').onclick = () => { unlockAudio(); sfx.click(); showPanel('操作說明', HELP, [{ label: '返回', primary: true, run: hidePanel }]); };

let duelPick = 0, duelDiff = 'normal';
const DUEL_LIST = [...ENEMY_PRESETS, ...ELITES];   // 對戰可以選的：一般機體 + 菁英（實驗）
const wTag = id => id ? `<span class="wt" style="--c:${DMG_TYPES[WEAPONS[id].type].css}">${WEAPONS[id].name}</span>` : '';
function presetCard(P, i) {
  const armors = [...new Set(Object.values(P.armor))].map(a => `<span class="wt" style="--c:${ARMORS[a].css}">${ARMORS[a].name}</span>`).join('');
  return `<button class="card ${i === duelPick ? 'on' : ''}" data-i="${i}"><b>${P.name}</b>
    <small>${P.elite ? '<span class="wt" style="--c:#ffb040">菁英</span> ' : ''}${LEGS[P.legs].name}・${SLOTS.map(s => P[s]).filter(Boolean).length} 把武器</small>${P.note ? `<small>${P.note}</small>` : ''}
    <div>${SLOTS.map(s => wTag(P[s])).join('')}</div><div>裝甲 ${armors}</div></button>`;
}
function renderDuel() {
  $('dCards').innerHTML = DUEL_LIST.map(presetCard).join('') +
    `<button class="card ${duelPick === -1 ? 'on' : ''}" data-i="-1"><b>隨機</b><small>四種裡隨便挑一台</small></button>`;
  $('dDiff').innerHTML = Object.entries(DIFFS).map(([k, D]) => `<button class="${k === duelDiff ? 'on' : ''}" data-k="${k}">${D.name}</button>`).join('');
  $('dCards').querySelectorAll('.card').forEach(b => b.onclick = () => { duelPick = +b.dataset.i; sfx.click(); renderDuel(); });
  $('dDiff').querySelectorAll('button').forEach(b => b.onclick = () => { duelDiff = b.dataset.k; sfx.click(); renderDuel(); });
}
function openDuelSetup() {
  hidePanel();
  if (MODE.name !== 'menu') showMenu();
  $('menu').classList.add('hidden');
  $('duel').classList.remove('hidden');
  renderDuel();
}
$('dStart').onclick = () => { unlockAudio(); sfx.click(); startDuel(duelPick < 0 ? null : DUEL_LIST[duelPick], duelDiff); };
$('dBack').onclick = () => { sfx.click(); $('duel').classList.add('hidden'); $('menu').classList.remove('hidden'); };

// ---------- 整備 ----------
let garageFrom = null;
function openGarageFrom(from) {
  garageFrom = from;
  $('menu').classList.add('hidden');
  openGarage(loadout, lo => {
    loadout = lo;
    const keep = player.alive ? [player.x, player.z, player.torsoYaw] : [PLAYER_START.x, PLAYER_START.z, Math.PI];
    spawnPlayer(...keep);
  });
}
function leaveGarage() {
  closeGarage();
  if (garageFrom === 'menu') $('menu').classList.remove('hidden');
  else if (garageFrom === 'result') restart();
}
$('gClose').addEventListener('click', () => { sfx.click(); leaveGarage(); });

// ---------- 瞄準 ----------
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), tmpV = new THREE.Vector3();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.4);
// look = 玩家自己指的（滑鼠 / 搖桿：鏡頭看它）；aim = 機體真正瞄的（上半身轉向它）。沒有自動鎖定時兩個一樣
let aimYaw = Math.PI, aimPoint = { x: 0, z: 0 }, lookYaw = Math.PI, lookPoint = { x: 0, z: 0 };
// 自動鎖定開著（線上模式不用）：滑鼠轉向的鏡頭直接跟著滑鼠，不跟上半身（不然會黏在鎖住的敵人身上，換不了目標）
const autoOn = () => autoCfg.on && MODE.name !== 'online';
// 離「中間」多遠：滑鼠轉向 = 畫面中間（上下只算一半，正前方遠一點的也選得到）、固定 = 游標、固定 + 手把 = 右搖桿的方向；畫面外的不鎖
function autoScore(e) {
  if (!turning() && input.source === 'pad') return Math.abs(angleDiff(lookYaw, Math.atan2(e.x - player.x, e.z - player.z))) + Math.hypot(e.x - player.x, e.z - player.z) * 0.01;
  tmpV.set(e.x, 1.2 * (e.k ?? 1) + (e.flyH ?? 0), e.z).project(camera);
  if (tmpV.z > 1 || Math.abs(tmpV.x) > 1.05 || Math.abs(tmpV.y) > 1.05) return null;
  if (turning()) return Math.hypot(tmpV.x * camera.aspect, tmpV.y * 0.5);
  return Math.hypot((tmpV.x + 1) / 2 * innerWidth - input.mouse.x, (1 - tmpV.y) / 2 * innerHeight - input.mouse.y) / innerHeight * 2;
}
function updateAim(raw, dt) {
  updateLook(raw);
  aimYaw = lookYaw; aimPoint = lookPoint;
  const T = autoOn() && player.alive && !input.freeAim ? updateAuto(player, enemies, autoScore, dt, { L: input.fireL, R: input.fireR }) : clearAuto(player);
  if (T) { aimYaw = T.yaw; aimPoint = { x: T.x, z: T.z }; }
  if (turning()) {
    // 準星（游標旁的彈藥）畫在瞄準點上
    tmpV.set(aimPoint.x, 1.4, aimPoint.z).project(camera);
    input.mouse.x = (tmpV.x + 1) / 2 * innerWidth; input.mouse.y = (1 - tmpV.y) / 2 * innerHeight;
  }
}
const LOOK_SENS = 0.0032, LOOK_LEAD = 1.1;   // 滑鼠轉向：每像素轉幾弧度（× 設定的靈敏度）、瞄準最多領先上半身幾弧度
function updateLook(raw) {
  // 滑鼠轉向：左右 = 轉鏡頭（上半身跟著轉到鏡頭正前方）、上下 = 瞄準點遠近；手把右搖桿左右轉
  // 滑鼠動的是「想轉到的方向」（lookYaw），上半身照機體的轉向速度追過去、鏡頭跟著上半身；最多領先上半身 LOOK_LEAD（再甩也不會更前面）
  if (turning()) {
    if (input.source === 'pad') { if (input.padAim.active) lookYaw -= input.padAim.x * 2.6 * raw; }
    else if (input.locked) {
      lookYaw -= input.look.dx * LOOK_SENS * view.sens;
      view.aimDist = Math.max(3, Math.min(26, view.aimDist - input.look.dy * 0.035 * view.sens));
    }
    const from = autoOn() ? view.yaw - Math.PI : player.torsoYaw, lead = angleDiff(from, lookYaw);   // 自動鎖定時領先的是鏡頭
    if (Math.abs(lead) > LOOK_LEAD) lookYaw = from + Math.sign(lead) * LOOK_LEAD;
    const fx = Math.sin(lookYaw), fz = Math.cos(lookYaw);
    lookPoint = { x: player.x + fx * view.aimDist, z: player.z + fz * view.aimDist };
    return;
  }
  if (input.source === 'pad') {
    if (input.padAim.active) { const [ax, az] = s2w(input.padAim.x, input.padAim.y); lookYaw = Math.atan2(ax, az); }
    lookPoint = { x: player.x + Math.sin(lookYaw) * 8, z: player.z + Math.cos(lookYaw) * 8 };
    return;
  }
  if (!input.mouse.seen) return;
  ndc.set(input.mouse.x / innerWidth * 2 - 1, -(input.mouse.y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  if (!raycaster.ray.intersectPlane(aimPlane, tmpV)) return;
  lookPoint = { x: tmpV.x, z: tmpV.z };
  if (Math.hypot(tmpV.x - player.x, tmpV.z - player.z) > 0.3) lookYaw = Math.atan2(tmpV.x - player.x, tmpV.z - player.z);
}

// ---------- HUD ----------
function toast(text) {
  const t = $('toast');
  t.textContent = text; t.className = ''; void t.offsetWidth; t.className = 'show';
}
const hpColor = p => p.broken ? null : `hsl(${Math.round(120 * p.hp / p.max)}, 70%, 50%)`;
// 部位示意：底色 = 血量、外框 = 裝甲種類（intel = false 就只顯示血量）
function paintDoll(el, m, intel = true) {
  for (const d of el.querySelectorAll('[data-p]')) {
    const p = m?.parts[d.dataset.p];
    d.classList.toggle('none', !p);
    if (!p) continue;
    d.classList.toggle('broken', p.broken);
    d.classList.toggle('hit', p.flash > 0);
    d.style.background = hpColor(p) ?? '';
    d.style.outlineColor = intel ? ARMORS[p.armor].css : 'transparent';
  }
}
// 總耐久條（BAL.halfKill）：紅線在一半的位置，剩到那裡就擊毀
function paintTotal(el, m) {
  const on = !!m?.alive && halfRule(m);
  el.classList.toggle('hidden', !on);
  if (!on) return;
  const k = lifeK(m);   // 拼裝連戰：100% = 出擊時的總耐久
  el.firstElementChild.style.width = `${k * 100}%`;
  el.lastElementChild.textContent = `總耐久 ${Math.ceil(k * 100)}%`;
  el.classList.toggle('low', k < HALF + 0.15);
}
function gunState(m, slot) {
  const g = m.guns[slot];
  if (!g) return '—';
  if (slotBroken(m, slot)) return `<span class="bad">${m.parts[slot]?.broken && slot.startsWith('arm') ? '手臂損毀' : '損毀'}</span>`;
  if (g.def.kind === 'module') return '作用中';
  if (g.def.kind === 'shield') return m.shield ? `${Math.ceil(m.shield.hp)}/${Math.round(m.shield.max)}` : '—';
  if (g.ammo <= 0) return '<span class="bad">彈盡</span>';
  if (m.deployT[slot.slice(-1)] > 0 && activeSlot(m, slot.slice(-1)) === slot) return '展開中';
  if (g.def.energy) return m.energy < g.def.energy ? '<span class="bad">能量不足</span>' : g.cd > 0 ? '冷卻' : '就緒';
  if (g.def.needLock && !sensors.locks.length) return '需要鎖定';
  return g.def.ammo ? `${g.ammo}/${g.max}` : g.cd > 0 ? '冷卻' : '就緒';
}
let gunsKey = '';
// 游標旁的彈藥（只有用滑鼠時）：每個掛點一個數字，正在用的（左右鍵現在打的那把）白色、其他灰色；
//   能量武器 / 劍 ∞、盾牌顯示盾的耐久、壞掉 ×、打光 0（紅）、沒裝東西 NaN；開火時那個數字閃一下（放大、變亮）
const retKey = {}, retCd = {};
const RET_BASE = 'scale(1.18, 0.78)', RET_FLASH = [{ transform: 'scale(1.5, 1)', filter: 'brightness(2.2)' }, { transform: RET_BASE, filter: 'brightness(1)' }];
// 越肩的游標：滑鼠鎖住看不到系統游標 → 自己畫一個，放在你指的位置（lookPoint）
//   跟彈藥數字分開：自動鎖定時彈藥數字跟著鎖住的敵人，游標還是留在你指的地方；超出畫面就停在邊緣
function updateAimCursor(show) {
  const el = $('aimCursor');
  el.classList.toggle('hidden', !show);
  if (!show) return;
  camera.updateMatrixWorld();   // 鏡頭這一幀剛移動過
  tmpV.set(lookPoint.x, 1.4, lookPoint.z).project(camera);
  const x = Math.max(24, Math.min(innerWidth - 24, (tmpV.x + 1) / 2 * innerWidth)), y = Math.max(24, Math.min(innerHeight - 24, (1 - tmpV.y) / 2 * innerHeight));
  el.style.transform = `translate(${x}px, ${y}px)`;
}
function updateReticle(show) {
  const el = $('reticle');
  el.classList.toggle('hidden', !show);
  if (!show) return;
  el.style.transform = `translate(${input.mouse.x}px, ${input.mouse.y}px)`;
  const p = player;
  for (const s of SLOTS) {
    const g = p.guns[s], side = s.slice(-1);
    let txt = '', bad = false;   // 沒裝武器的槽：不顯示（原本寫 'NaN'，會在準星旁邊跑出來）
    if (g) {
      if (slotBroken(p, s)) { txt = '×'; bad = true; }
      else if (g.def.kind === 'shield') txt = p.shield ? `盾${Math.ceil(p.shield.hp)}` : '';
      else if (g.max === Infinity) txt = '∞';
      else { txt = String(g.ammo); bad = g.ammo <= 0; }
    }
    const cls = `${s.startsWith('arm') ? 'top' : 'bot'} ${side === 'L' ? 'L' : 'R'} ${activeSlot(p, side) === s ? 'act' : ''} ${bad ? 'bad' : ''} ${g ? '' : 'none'}`;
    const sp = $('r' + s);
    // 開火：冷卻剛被重新設定（比上一幀大）
    if (g && g.cd > (retCd[s] ?? 0) + 0.005) sp.animate(RET_FLASH, { duration: 110, easing: 'ease-out' });
    retCd[s] = g?.cd ?? 0;
    const k = txt + '|' + cls;
    if (retKey[s] === k) continue;
    retKey[s] = k;
    sp.textContent = txt; sp.className = cls;
  }
}
function updateHud() {
  const p = player;
  paintDoll($('dollP'), p.alive ? p : null);
  paintTotal($('totP'), p);
  // 每一邊：目前準備好的那把亮著（kbd 顯示左鍵 / 右鍵），另一把暗著（背部顯示切換鍵）
  const rows = SLOTS.map(s => {
    const g = p.guns[s], side = s.slice(-1), act = activeSlot(p, side) === s;
    const key = act ? (side === 'L' ? '左鍵' : '右鍵') : s.startsWith('back') ? (side === 'L' ? 'Q' : 'E') : '—';
    return `<div class="gun${act ? ' act' : ' idle'}"><kbd>${key}</kbd>${g ? `<i style="background:${DMG_TYPES[g.def.type].css}"></i>${g.def.name}` : '<span class="dim">（空）</span>'}<em>${gunState(p, s)}</em></div>`;
  }).join('');
  const D = p.device && DEVICES[p.device.id];
  const devRow = D ? `<div class="gun ${deviceReady(p) ? 'act' : 'idle'}"><kbd>R</kbd><i style="background:#60d0ff"></i>${D.name}<em>${D.charges ? `${p.device.charges}/${D.charges}` : p.device.cd > 0 ? `${Math.ceil(p.device.cd)} 秒` : '就緒'}</em></div>` : '';
  if (rows + devRow !== gunsKey) { gunsKey = rows + devRow; $('guns').innerHTML = rows + devRow; }
  $('energy').style.width = p.energy + '%';
  $('energy').parentElement.classList.toggle('low', p.energy < 30);
  $('surf').textContent = p.surf?.name ?? '';
  $('speed').textContent = Math.hypot(p.vx, p.vz).toFixed(1);
  const H = sensors.head;
  $('lockInfo').textContent = (!H?.lockCount ? '無法鎖定' : wantsLock(p) ? `鎖定 ${sensors.locks.length}/${H.lockCount}` : '鎖定待命（未備飛彈）') + (H?.health != null && H.lockCount ? `・感測受損 ${Math.round((1 - H.health) * 100)}%` : '');
  const S = p.spec;
  $('warn').textContent = [p.staggerT > 0 && '失衡！', S.loadK > 1 && '超重', S.armOver && '手臂超重', S.backOver && '背部超重', p.parts.head.broken && '頭部損毀：鎖定距離縮短'].filter(Boolean).join('・');
  // 準星附近、看得到的敵機；對戰中一直顯示對手
  let best = null, bd = MODE.name === 'duel' ? Infinity : 6;
  for (const e of enemies) {
    if (!e.alive || e.drop || e.fogVis === false || e.team === p.team) continue;   // 隊友不算目標（據點戰）
    const d = Math.hypot(e.x - aimPoint.x, e.z - aimPoint.z);
    if (d < bd) { bd = d; best = e; }
  }
  const intel = !!H?.intel;
  $('target').classList.toggle('hidden', !best);
  if (best) {
    paintDoll($('dollE'), best, intel);
    paintTotal($('totE'), best);
    $('tName').textContent = intel ? best.preset.name : '目標';
  }
  $('passive').classList.toggle('hidden', !(AI.passive && MODE.name === 'sandbox'));
}

// ---------- 鏡頭看得到的範圍 ----------
// 從上一幀的鏡頭打四條射線到地面（畫面左右邊緣、上下邊緣往內一點），量出從畫面中心往四個方向看得到多遠；除以鏡頭距離 = 每單位距離的範圍
let lockZoom = 1, lastCd = 30, minimapYaw = '';
// 滑鼠轉向的鏡頭彈簧（ω，每秒）：0 = 低緩衝（跟得緊）、1 = 中、2 = 高（最慢最重）
const CAM_SPRING = [10, 6.5, 4.2];
let camYawV = 0;
const NO_FADE = new Set();
const SH_PITCH = 0.663, CHASE_PITCH = 0.61, SH_DIST = 0.55, SH_FOOT = 0.9;   // SH_FOOT：越肩時腳底在畫面的哪裡（1 = 下緣，0.9 ≈ 離下緣 5% 畫面高）
// 越肩鏡頭（滑鼠轉向）：仰角 38°（2026-12-01 從 35° 抬高一點）、距離 0.55 倍；據點戰觀戰的追尾鏡頭維持 35°（CHASE_PITCH）
// 滑鼠轉向模式：遊戲中游標鎖住（點一下畫面才鎖得住，瀏覽器規定要有使用者動作）；離開遊戲畫面就放開
// 鎖住時按 Esc 瀏覽器會直接放開、不送按鍵給網頁 → 被放開又還在玩 = 當作按了暫停
let wantLock = false;
function updatePointerLock(want) {
  wantLock = turning() && want;
  if (!wantLock && input.locked) document.exitPointerLock?.();
  lockHint.classList.toggle('hidden', !wantLock || input.locked);
}
// 小地圖的指北針（N）
const northMark = document.createElement('div');
northMark.id = 'northMark'; northMark.className = 'hidden'; northMark.textContent = 'N';
document.body.appendChild(northMark);
const lockHint = document.createElement('div');
lockHint.id = 'lockHint'; lockHint.className = 'hidden'; lockHint.textContent = '點一下畫面鎖定滑鼠（滑鼠轉向模式）';
document.body.appendChild(lockHint);
addEventListener('mousedown', e => {
  if (!wantLock || input.locked || e.target !== renderer.domElement) return;
  renderer.domElement.requestPointerLock?.();
  e.stopImmediatePropagation();   // 這一下只是拿來鎖游標，不開火
}, true);
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && wantLock && !G.paused) pause(); });
const camLook = new THREE.Vector3(), extRay = new THREE.Raycaster(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), extV = new THREE.Vector3();
function viewExtents() {
  const out = {};
  // 上下留比較多：下方有狀態欄、上方有提示
  for (const [k, x, y] of [['r', 0.9, 0], ['l', -0.9, 0], ['t', 0, 0.82], ['b', 0, -0.72]]) {
    extRay.setFromCamera({ x, y }, camera);
    if (!extRay.ray.intersectPlane(groundPlane, extV)) { out[k] = 0.3; continue; }
    const [sx, sy] = w2s(extV.x - camLook.x, extV.z - camLook.z);   // 換成畫面方向量（鏡頭可能轉了）
    out[k] = (k === 'r' || k === 'l' ? Math.abs(sx) : Math.abs(sy)) / lastCd;
  }
  return out;
}

// ---------- 主迴圈 ----------
const TICK = location.search.includes('tick');
const nextFrame = TICK ? cb => setTimeout(() => cb(performance.now()), 16) : requestAnimationFrame;
let last = performance.now(), lastLocks = 0, garageK = 0, watchK = 1, killK = 0, shK = 0, shDead = false, introK = false;   // shDead：越肩時被擊毀了（還沒重新出擊）；introK：這次特寫是頭目登場； shK：越肩（滑鼠轉向）鏡頭的混合比例
function frame(t) {
  nextFrame(frame);
  const ms = t - last;
  perfBegin(); step(t); perfEnd(ms);
}
function step(t) {
  const raw = Math.min(0.05, (t - last) / 1000);
  last = t;
  G.now += raw;
  updateInput();
  // 手把：選單開著 → 十字鍵 / 確認 / 取消操作選單；沒有選單 → 確認鍵 = 互動
  if (!updatePadNav() && padUi.confirm) input.interactPressed = true;
  // 重組畫面：世界停住，只畫傳送隧道
  if (reasmActive()) { updateReasm(raw); renderReasm(renderer); updateReticle(false); clearPressed(); return; }
  const playing = MODE.name !== 'menu', watching = MODE.name === 'watch';
  if (input.garagePressed && !watching && MODE.name !== 'endless' && MODE.name !== 'explore' && MODE.name !== 'conquest' && MODE.name !== 'online' && MODE.name !== 'theseus') { if (garage.open) leaveGarage(); else if (playing && !panelOpen()) openGarageFrom('play'); }
  if (input.pausePressed && settingsOpen()) { closeSettings(); input.pausePressed = false; }
  if (input.pausePressed) {
    if (garage.open && !benchOpen()) leaveGarage();
    else if (playing && (!MODE.result || watching)) { if (G.paused) { hidePanel(); G.paused = false; } else pause(); }
  }
  if (playing && MODE.name === 'sandbox' && input.passivePressed) { AI.passive = !AI.passive; toast(AI.passive ? '敵機停火' : '敵機開火'); }
  if (playing && MODE.name === 'sandbox' && input.resetPressed && !garage.open) { spawnPlayer(player.x, player.z, player.torsoYaw); toast('機體修復'); }

  let dt = !playing || G.paused || garage.open || window.__dbg.paused ? 0 : raw;
  // 據點戰・參戰：沒有機體 → 選機體畫面（開場選好之前時間停住）
  const CPI = MODE.name === 'conquest' || MODE.name === 'online' ? cqPickInfo() : null;
  if (CPI) {
    if ($('cqPick').classList.contains('hidden') && !(MODE.name === 'online' && cqPickSent > performance.now() - 1500)) { $('cqPick').classList.remove('hidden'); cqPickSel = CPI.options.find(o => o.last && !o.lock)?.lo ?? CPI.options.find(o => o.hint && !o.lock)?.lo ?? null; cqPickKey = ''; cqPickWait = 8; }
    if (CPI.t <= 0 && cqPickSel && !G.paused && !CPI.first && (cqPickWait -= raw) <= 0) cqDeploy();
    else renderCqPick(CPI);
    if (CPI.first && MODE.name === 'conquest') dt = 0;
  }
  if (!CPI && MODE.name === 'online' && !$('cqPick').classList.contains('hidden')) { $('cqPick').classList.add('hidden'); cqPickKey = ''; }   // 線上：伺服器說出擊了才收
  $('status').style.visibility = CPI ? 'hidden' : '';   // 選機體時：左下的機體狀態（是上一台的）先藏起來
  // 頭目著陸定格：時間停住（鏡頭照樣動）
  if (bossIntro.t > 0 && !G.paused) { if ((bossIntro.t -= raw) <= 0) { document.body.classList.remove('killcam'); fxHide('bossIntro'); } dt = 0; }
  // 傳送中：世界停住，只播分解演出（粒子照樣飛）
  const warping = MODE.name === 'explore' && EX?.warpT != null;
  if (warping && !G.paused) { dt = 0; updateWarpOut(raw); }
  // 換層：世界停住一下（跳起來 → 換層 → 落地）
  const hopping = MODE.name === 'explore' && !!EX?.hop;
  if (hopping && !G.paused) { dt = 0; updateHop(raw); }
  updateWarp(G.paused ? 0 : raw);
  if (dt > 0 && G.hitStop > 0) { G.hitStop -= raw; dt = 0; }
  // 慢動作：被擊墜時很慢（SLOW_K），最後 0.4 秒慢慢回到正常速度
  if (dt > 0 && G.slowMo > 0) { G.slowMo -= raw; const k = killCam.t > 0 ? SLOW_K : 0.35; dt *= G.slowMo < 0.4 ? k + (1 - k) * (1 - G.slowMo / 0.4) : k; }

  if (!turning()) view.yaw = 0;
  updatePointerLock(playing && !watching && !garage.open && !G.paused && !panelOpen() && !settingsOpen() && player.alive && !MODE.result && input.source === 'mouse');
  if (playing && !watching && !garage.open) updateAim(raw, dt);
  else if (autoTarget()) clearAuto(player);
  $('lockDot').classList.toggle('hidden', !(turning() && autoOn() && playing && !watching && player.alive && !garage.open && !G.paused && !input.freeAim));   // 滑鼠轉向：畫面中間的小點（鎖最靠近它的）
  if (MODE.name === 'online' && !$('lobby').classList.contains('hidden')) renderLobby();
  if (dt > 0 && MODE.name === 'online') {
    // 線上據點戰（src/online.js）：規則在伺服器跑；這裡送操作、預測自己的移動、對上其他機體、畫子彈 / 殘骸 / 建築
    const me = onlineStep(dt, localFrame());
    const cam = me ?? onlineSpecTarget();   // 沒坐座位 = 觀戰：鏡頭跟一台主力機
    if (cam && cam !== player) player = cam;
    updateShots(dt); updateWrecks(dt, raw); updateBuildings(dt);
    if (player.alive) drawSensors(player);
    if (sensors.locks.length > lastLocks) sfx.lock();
    lastLocks = sensors.locks.length;
    const r = cqState()?.result;
    if (r && !MODE.result) { MODE.result = r; MODE.endT = 4; toast(r === 'draw' ? '據點戰・平手' : `據點戰・${r === 'blue' ? '藍隊' : '紅隊'}勝利`); }
    if (MODE.endT > 0 && (MODE.endT -= raw) <= 0) showCqResult(MODE.result);
  } else if (dt > 0) {
    if (TH?.sweep) { TH.sweep = false; clearShots(); clearStatus(player); }
    if (watching) { /* 沒有玩家 */ }
    else if (player.alive && player.drop) updateDrop(player, dt, { x: player.x, z: player.z, alive: false });   // 空投中（拼裝連戰）
    else if (player.alive) applyFrame(player, localFrame(), dt);   // 本地玩家的控制器：鍵盤 / 手把 → 操作幀 → 執行器（control.js）
    else if (MODE.name === 'sandbox' && (respawnT -= dt) <= 0) { spawnPlayer(); toast('重新出擊'); }
    if (MODE.name === 'endless') updateEndless(dt);
    if (MODE.name === 'explore') updateExplore(dt);
    if (!watching && player.alive) updateFlow(dt, player.x, player.z);
    // 王牌 vs 雜魚包：王牌每幀打最近的那台（跟無頭模擬一樣；新戰術的王牌會自己再挑，ai.js aceTarget）
    if (watching && MODE.kind === 'brainpack' && MODE.bp?.ace.alive) {
      const A = MODE.bp.ace; let bd = Infinity;
      let near = null;
      for (const g of MODE.bp.reds) if (g.alive && !g.drop) { const d = Math.hypot(g.x - A.x, g.z - A.z); if (d < bd) { bd = d; near = g; } }
      if (near) A.foe = near;
    }
    const cq = (watching || MODE.name === 'conquest') && MODE.kind === 'conquest';
    if (cq) cqPre(dt);
    // 其他機體：各自的控制器出幀 → 執行器照做（ai.js stepMech：內建 AI / 外掛大腦 / 遠端）；據點戰沒有對手就不打（不要拿玩家 = 隊友當目標）
    for (const e of enemies.slice()) stepMech(e, dt, e.foe ?? (cq ? NOBODY : player), cq ? cqPost : null);
    if (cq && !MODE.result) {
      const r = updateConquest(dt);
      if (r) { MODE.result = r; if (r !== 'draw') MODE.score[r]++; MODE.endT = MODE.name === 'conquest' ? 4 : 8; toast(r === 'draw' ? '據點戰・平手' : `據點戰・${r === 'blue' ? '藍隊' : '紅隊'}勝利`); }
    }
    keepEnemies(player);
    collideMechs();
    updateShots(dt);
    for (const m of mechs.slice()) updateStatus(m, dt);   // 持續效果（燃燒之類，status.js）
    updateWrecks(dt, raw);
    updateBuildings(dt);
    updateDevices(dt);
    if (!watching) {
      updateSensors(player, enemies, aimPoint, dt);
      if (player.lockBreak) { sensors.progress.clear(); sensors.locks = []; player.lockBreak = false; }   // 失衡：鎖定被打斷
      if (sensors.locks.length > lastLocks) sfx.lock();
      lastLocks = sensors.locks.length;
    }
    // 觀戰時間上限（彈藥打光可能僵住）：比兩邊剩下的耐久；一次一隊的雜魚包打得久 → 上限是 WATCH_LIMIT 的兩倍
    if (watching && MODE.kind !== 'conquest' && !MODE.result && (MODE.clock += dt) > WATCH_LIMIT * 2) {
      {
        const hpK = t => enemies.filter(e => e.team === t && e.alive).reduce((a, e) => a + Object.values(e.parts).reduce((s, p) => s + p.hp / p.max, 0), 0);
        const b = hpK('blue'), r = hpK('red');
        endWatch(Math.abs(b - r) < 0.05 ? 'draw' : b > r ? 'blue' : 'red');
      }
      toast('時間到');
    }
    // 對戰結束：倒下的動畫播一下再出結果；觀戰：自動下一場
    if (MODE.endT > 0 && (MODE.endT -= raw) <= 0) watching ? nextWatch() : MODE.name === 'conquest' ? showCqResult(MODE.result) : MODE.name === 'endless' ? showEndlessResult() : MODE.name === 'explore' ? showExploreResult() : MODE.name === 'theseus' ? thEnd() : showResult(MODE.result === 'win');
  }
  if (!playing || dt > 0 || garage.open) updateParticles(playing ? dt : raw);
  else if ((warping || hopping) && !G.paused) updateParticles(raw);
  for (const m of mechs) poseMech(m, dt);
  if (hopping && EX?.hop) player.model.root.position.y += EX.hop.y;
  if (!playing) { player.torsoYaw = player.legYaw = G.now * 0.25; poseMech(player, 0); }
  clearPressed();

  // 瞄準線：左右各一條，從那一邊目前準備好的武器的槍口、沿上半身正前方射出（子彈就是這樣飛的）；空手、壞掉、劍不畫
  for (const side of ['L', 'R']) {
    const slot = activeSlot(player, side), g = player.guns?.[slot];
    if (playing && !watching && player.alive && !garage.open && !warping && !hopping && g && !slotBroken(player, slot) && g.def.kind !== 'saber' && g.def.kind !== 'shield') {
      // 子彈、光束照模型判定時會往目標收攏（weapons.js aimLine）：瞄準線跟著一樣斜（散布不畫）
      const mz = muzzleOf(player, slot), kind = g.def.kind, f = facing(player);
      const L = kind === 'bullet' || kind === 'beam' || kind === 'pulse' ? aimLine(player, mz, kind === 'pulse' ? null : aimPoint, g.def.hit, g.def) : { dx: f.x, dz: f.z, sl: 0 };
      const len = L.sl < 0 ? Math.min(22, (0.05 - mz.y) / L.sl) : 22;
      setLaser(guides[side], mz.x, mz.z, L.dx, L.dz, rayBlock(mz.x, mz.z, L.dx, L.dz, len), mz.y, 0.3, 0.03, L.sl);
    } else guides[side].g.visible = false;
  }

  // 鏡頭：跟著玩家、往瞄準方向偏；整備時拉近、讓機體在畫面左邊；主選單拉近看機體
  // 偏多少：瞄準方向上「整個鎖定距離」都要在畫面裡（鎖定得到的敵人一定看得到）；滑鼠拉遠時至少照原本的手感偏（最多 5 格）
  // 偏到玩家快出畫面還裝不下（長距鎖定頭 34 格）就把鏡頭拉遠
  garageK += ((garage.open || !playing ? 1 : 0) - garageK) * (1 - Math.exp(-6 * raw));
  const REST_Z = -1.2 * (1 - garageK);
  let lx = 0, lz = 0, zoomWant = 1;
  // 越肩（滑鼠轉向，2026-11-29）：照據點戰觀戰的追尾鏡頭——上半身後方、壓低到 35°、距離 0.55 倍、看著前方 4 格；不做鎖定距離的偏移 / 拉遠
  // 被擊毀也留在越肩（鏡頭方向不變、看著殘骸）；重新出擊再站回新機體的正後方
  const shoulder = turning() && playing && !watching && !garage.open;
  if (!shoulder || !player.alive) shDead = shoulder;
  else if (shDead) { shDead = false; lookYaw = player.torsoYaw; view.yaw = lookYaw + Math.PI; camYawV = 0; }
  if (shoulder && shK < 0.02) { lookYaw = player.torsoYaw; view.yaw = lookYaw + Math.PI; camYawV = 0; }   // 剛進越肩（出擊、關掉整備）：直接站到機體正後方，不要從朝北甩一大圈（中途會穿過岩壁）
  shK += ((shoulder ? 1 : 0) - shK) * (1 - Math.exp(-5 * raw));
  if (playing && !watching && player.alive && !garage.open && !shoulder) {
    const H = sensors.head, R = Math.max(8, H?.lockRange ?? 18), M = 2.5;
    // 偏移方向看「游標在畫面上相對畫面中心」（手把看右搖桿），不看瞄準角度：
    // 瞄準角度又跟玩家在畫面上的位置有關，用它會跟鏡頭偏移互相拉扯、卡在錯的方向
    let dx, dz, gate = 1;
    if (turning()) { dx = 0; dz = -1; }   // 滑鼠轉向：一直往正前方（畫面上方）偏
    else if (input.source === 'pad') { dx = input.padAim.x; dz = input.padAim.y; }
    else {
      const nx = input.mouse.x / innerWidth * 2 - 1, ny = input.mouse.y / innerHeight * 2 - 1, nl = Math.hypot(nx, ny) || 1;
      dx = nx / nl; dz = ny / nl;
      gate = Math.min(1, Math.max(0, (nl - 0.02) / 0.05));  // 游標幾乎在正中間：方向不穩，不偏（稍微離開一點就全偏）
    }
    const E = viewExtents();
    // 從畫面中心往 (ux, uz) 方向，地上看得到多遠（鏡頭距離 s 時）
    const reach = (ux, uz, s) => Math.min(ux > 1e-3 ? E.r * s / ux : ux < -1e-3 ? E.l * s / -ux : 1e9, uz < -1e-3 ? E.t * s / -uz : uz > 1e-3 ? E.b * s / uz : 1e9);
    zoomWant = Math.max(1, (R + 2 * M) / (reach(dx, dz, camDist) + reach(-dx, -dz, camDist)));
    const s0 = camDist * lockZoom, fwd = reach(dx, dz, s0), back = reach(-dx, -dz, s0);
    const need = Math.max(0, R + M - fwd), room = Math.max(0, back - M);
    const mouse = Math.min(Math.hypot(lookPoint.x - player.x, lookPoint.z - player.z) * 0.3, 5);
    const off = Math.min(Math.max(need, mouse), room) * gate;
    lx = dx * off; lz = dz * off;
  } else if (shoulder) {
    // 越肩：機體腳底差不多在畫面下緣（shAhead），畫面上緣看得到的地面要包住整個鎖定距離（+2 格）；不夠就把鏡頭往後拉（角度不變）
    //   仰角 p、鏡頭到看的點 cd：畫面上緣的視線往下 a = p − 半視角、下緣（留一點邊）b = p + 半視角 × SH_FOOT
    //   → 腳底到上緣看得到 cd · sin p · (1 / tan a − 1 / tan b)
    const R = Math.max(8, sensors.head?.lockRange ?? 18), h = camera.fov * Math.PI / 360, a = SH_PITCH - h, b = SH_PITCH + h * SH_FOOT;
    const per = a > 0.02 ? Math.sin(SH_PITCH) * (1 / Math.tan(a) - 1 / Math.tan(b)) : 1e9;
    zoomWant = Math.max(1, (R + 2) / (camDist * SH_DIST * per));
  }
  lockZoom += (zoomWant - lockZoom) * (1 - Math.exp(-2.5 * raw));
  const dist = camDist * (1 - garageK * 0.45) * lockZoom;
  if (garageK > 0.001) {
    // 整備 / 選單面板在右邊：鏡頭往右移，讓機體落在左邊空出來的那塊中間
    const visW = 2 * dist * Math.tan(camera.fov * Math.PI / 360) * camera.aspect;
    const panel = (garage.open ? Math.min(820, innerWidth * 0.66) : Math.min(560, innerWidth * 0.5)) / innerWidth;
    lx += garageK * visW * panel / 2;
  }
  // 觀戰：鏡頭看兩台的中間，離得越遠拉得越遠
  let fx = player.x, fz = player.z, restZ = REST_Z, distK = 1;   // restZ：畫面方向（往上）的偏移，觀戰 / 特寫不用
  if (watching && MODE.kind === 'conquest') {
    // 據點戰：跟一台主力機（數字鍵 1～6），或自由鏡頭（拖曳 / WASD 移動、滾輪縮放；0 鍵或拖曳就切過去）
    const C = cqCam, f = C.free ? null : focusMech();
    if (C.free) {
      if (Math.hypot(input.move.x, input.move.y) > 0.1) { C.x += input.move.x * 34 * C.zoom * raw; C.z += input.move.y * 34 * C.zoom * raw; }
      fx = C.x; fz = C.z;
    } else if (f && C.chase) {
      // 追尾：鏡頭在機體上半身後方、低角度，看著前方 4 格
      const ux = Math.sin(f.torsoYaw), uz = Math.cos(f.torsoYaw);
      fx = f.x + ux * 4; fz = f.z + uz * 4; C.x = f.x; C.z = f.z;
      C.yaw += angleDiff(C.yaw, f.torsoYaw + Math.PI) * (1 - Math.exp(-4 * raw));
    } else if (f) { fx = f.x; fz = f.z - 0.8; C.x = fx; C.z = fz; }
    distK = (C.chase && f ? 0.55 : 1.25) * C.zoom; lx = lz = 0; restZ = 0;
  } else if (watching) {
    const pool = enemies;
    const live = pool.filter(e => e.alive && !e.drop), all = live.length ? live : pool;
    if (all.length) {
      fx = all.reduce((a, e) => a + e.x, 0) / all.length; fz = all.reduce((a, e) => a + e.z, 0) / all.length - 0.8;
      let sep = all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].z - all[1].z) : 0;
      distK = Math.max(0.75, Math.min(2, 0.6 + sep / 22));   // 場地比較大：拉得更遠
    }
    lx = lz = 0; restZ = 0;
  } else if (shoulder) {
    // 看的點放在機體前方：鏡頭往下 b 的那條視線（畫面下緣往上一點）剛好落在腳底 → 前方 = cd · (cos p − sin p / tan b)；鏡頭在 view.yaw 那一邊 → 前方 = 反方向
    const cd = camDist * SH_DIST * lockZoom, b = SH_PITCH + camera.fov * Math.PI / 360 * SH_FOOT, ahead = cd * (Math.cos(SH_PITCH) - Math.sin(SH_PITCH) / Math.tan(b));
    fx = player.x - Math.sin(view.yaw) * ahead; fz = player.z - Math.cos(view.yaw) * ahead; restZ = 0;
  }
  // 擊墜特寫：鏡頭飛到被打爆的那台、拉近
  const kc = (killCam.t > 0 || bossIntro.t > 0) && playing;
  if (kc) introK = bossIntro.t > 0;
  if (kc) { const K = bossIntro.t > 0 ? bossIntro : killCam; fx = K.x; fz = K.z - 0.4; lx = lz = 0; restZ = 0; }
  killK += ((kc ? 1 : 0) - killK) * (1 - Math.exp(-(kc ? 7 : 2.5) * raw));
  const ck = 1 - Math.exp(-(kc ? 8 : watching ? 2.5 : 5) * raw);
  const [wlx, wlz] = s2w(lx, lz + restZ);   // 偏移都是畫面方向，換成世界方向
  if (!isFinite(fx + wlx + fz + wlz) && !window.__nanLog) window.__nanLog = { fx, fz, wlx, wlz, lx, lz, restZ, px: player.x, pz: player.z, mirror: !!player.mirror, alive: player.alive, ax: aimPoint.x, az: aimPoint.z, watching, playing };   // 診斷用：記下第一次算出無效數字時的狀態
  camTarget.x += (fx + wlx - camTarget.x) * ck;
  camTarget.z += (fz + wlz - camTarget.z) * ck;
  if (!isFinite(camTarget.x) || !isFinite(camTarget.z)) camTarget.set(isFinite(fx) ? fx : 0, 0, isFinite(fz) ? fz : 0);   // 鏡頭一旦變成 NaN 會永遠黑畫面：重設
  watchK += (distK - watchK) * (1 - Math.exp(-1.5 * raw));
  G.trauma = Math.max(0, G.trauma - raw * 1.6);
  const sh = G.trauma * G.trauma * 0.7;
  const ox = (Math.random() - 0.5) * sh, oz = (Math.random() - 0.5) * sh;
  // 越肩時的擊墜特寫（自己或敵人被擊毀）：角度、方向都不變，只拉近看那一台；頭目登場和固定鏡頭照舊回到朝北的俯視
  const topK = shoulder && !introK ? 0 : killK, shk = shK * (1 - topK);
  const cdN = dist * (watching ? watchK : 1 - (1 - SH_DIST) * shk) * (1 - 0.42 * topK);
  const cd = cdN + (Math.min(cdN, camDist * 0.5) - cdN) * (killK - topK);
  // 滑鼠轉向：鏡頭跟著上半身轉（上半身照機體的轉向速度追滑鼠，重的機體鏡頭就轉得慢）
  //   用臨界阻尼的彈簧追（不是直接貼上）：起步慢慢加速、快到的時候慢慢減速停下，不會一下甩到底 → 比較不暈、有重量感
  //   ω 越小越慢越「重」（設定的鏡頭緩衝）；上半身照樣用機體的轉向速度轉，鏡頭在後面追
  if (turning() && playing && !watching && player.alive && !garage.open) {
    const w = CAM_SPRING[view.smooth] ?? CAM_SPRING[1], d = angleDiff(view.yaw, (autoOn() ? lookYaw : player.torsoYaw) + Math.PI);   // 自動鎖定：鏡頭跟滑鼠，不跟上半身
    camYawV += (w * w * d - 2 * w * camYawV) * raw;
    view.yaw += camYawV * raw;
  } else camYawV = 0;
  // 特寫（固定鏡頭的擊墜、頭目登場）和觀戰：暫時回到固定朝北的鏡頭，結束後轉回來
  // 據點戰觀戰的追尾鏡頭：跟著機體轉、角度壓低（35°）
  const chaseCam = watching && MODE.kind === 'conquest' && cqCam.chase && !cqCam.free && !!focusMech();
  const camYaw = chaseCam ? cqCam.yaw : watching ? 0 : view.yaw + angleDiff(view.yaw, 0) * topK, pitch = chaseCam ? CHASE_PITCH : CAM_PITCH + (SH_PITCH - CAM_PITCH) * shk;
  const back = Math.cos(pitch) * cd;   // 鏡頭在正前方的反方向（固定模式 = 南邊）
  camera.position.set(camTarget.x + ox + Math.sin(camYaw) * back, Math.sin(pitch) * cd, camTarget.z + Math.cos(camYaw) * back + oz);
  // 機體和鏡頭之間擋住視線的岩塊：半透明（主要是越肩鏡頭低的時候；俯視時很高的崖壁也會用到）
  const seeMe = playing && !watching && (player.alive || shoulder) && !garage.open;
  const see = shoulder && kc && !introK ? killCam : player;   // 越肩的擊墜特寫：看得到被擊毀的那台
  fadeBlocks(seeMe ? occluders(see.x, see.z, camera.position) : NO_FADE, raw);
  cutU.cutOn.value = seeMe ? 1 : 0; cutU.cutA.value.copy(camera.position); cutU.cutB.value.set(see.x, 1.2, see.z);   // 建築：鏡頭到機體那條線周圍鏤空（fog.js）
  const mm = $('minimap'), mmKey = mm.classList.contains('hidden') ? 'off' : `${view.yaw}|${mm.offsetWidth}|${innerWidth}`;
  if (minimapYaw !== mmKey) {   // 小地圖跟著轉（上方 = 鏡頭正前方）；指北針貼在小地圖的框上、指著北邊
    minimapYaw = mmKey;
    mm.style.transform = view.yaw ? `rotate(${view.yaw}rad)` : '';
    const r = mm.offsetWidth / 2, [nx, ny] = w2s(0, -1);
    northMark.style.left = `${mm.offsetLeft + r + nx * (r - 2) - 7}px`; northMark.style.top = `${mm.offsetTop + r + ny * (r - 2) - 8}px`;
    northMark.classList.toggle('hidden', mmKey === 'off');
  }
  camera.lookAt(camTarget.x + ox, 0, camTarget.z + oz);
  lastCd = cd; camLook.set(camTarget.x + ox, 0, camTarget.z + oz);
  sun.position.set(camTarget.x - 8, 22, camTarget.z + 6);
  sun.target.position.set(camTarget.x, 0, camTarget.z);

  if (playing && !watching) updateHud();
  updateLockWarn(raw, player, playing && !watching && !garage.open && !G.paused && !panelOpen() && MODE.name !== 'menu');   // 被鎖定警示
  updateAimCursor(shoulder && player.alive && !G.paused && !panelOpen() && !settingsOpen());
  updateReticle(playing && !watching && player.alive && !garage.open && !G.paused && !panelOpen() && input.source === 'mouse' && MODE.name !== 'menu');
  if (MODE.name === 'endless') updateEndlessHud();
  if (MODE.name === 'explore' && EX) { updateFog(raw, player.x, player.z); fogVisibility(dt); updateExploreHud(); updateMinimap(raw, player, enemies, EX.squads.filter(S => S.layer === EX.layer), EX); }
  // 據點戰・參戰：上方的分數 / 階段 / 巢穴、兩隊名單（觀戰那一套）+ 給玩家的指令
  if ((MODE.name === 'conquest' || MODE.name === 'online') && cqState()) {
    const CS = cqState();
    $('wBGuns').innerHTML = teamList('blue'); $('wRGuns').innerHTML = teamList('red');
    $('wScore').innerHTML = `<b class="blue">${Math.floor(CS.score.blue)}</b> : <b class="red">${Math.floor(CS.score.red)}</b>`;
    $('wRound').textContent = MODE.name === 'online' ? `線上據點戰・${mmss(CS.t)} / 12:00・${(I => I.status === 'open' ? `延遲 ${I.rtt} ms` : I.status === 'connecting' ? '連線中…' : '連線中斷')(onlineInfo())}` : `據點戰・${mmss(CS.t)} / 12:00`;
    $('wNext').innerHTML = conquestHud();
    $('wTier').innerHTML = tierBars();
    const O = MODE.name === 'online' ? cqMirrorUpdate(dt) : updateOrderMark(dt);
    const key = O?.text.replace(/（\d+%）$/, '') ?? '';
    if (key && key !== cqOrderKey) { if (cqOrderKey) toast(`新指令：${key}`); sfx.lock?.(); }
    cqOrderKey = key;
    $('cqOrder').classList.toggle('hidden', !O);
    if (O) $('cqOrder').innerHTML = `<b>指令</b>${O.text}<span>${Math.round(O.d)} 格</span>`;
    if (!$('cqOver').classList.contains('hidden') && (cqOverT -= raw) <= 0) { cqOverT = 0.2; drawOverview($('cqMap'), { free: false, x: player.x, z: player.z }); $('cqStats').innerHTML = overviewStats(); }
  }
  if (watching) {
    const blue = enemies.find(e => e.team === 'blue' && e.alive) ?? enemies.find(e => e.team === 'blue');
    paintDoll($('dollB'), blue?.alive ? blue : null); paintDoll($('dollR'), null);
    if (MODE.kind === 'conquest') {
      const f = focusMech();
      paintDoll($('dollB'), f?.team === 'blue' ? f : null); paintDoll($('dollR'), f?.team === 'red' ? f : null);
      $('wBGuns').innerHTML = teamList('blue'); $('wRGuns').innerHTML = teamList('red');
    }
    if (MODE.kind === 'brainpack' && MODE.bp) {
      const left = MODE.bp.reds.filter(g => g.alive).length;
      $('wRGuns').innerHTML = `<span class="wt" style="--c:#e08a50">剩 ${left} / ${MODE.bp.total}</span>`;
    }
    const CS = MODE.kind === 'conquest' ? cqState() : null;
    $('wScore').innerHTML = CS ? `<b class="blue">${Math.floor(CS.score.blue)}</b> : <b class="red">${Math.floor(CS.score.red)}</b>` : `<b class="blue">${MODE.score.blue}</b> : <b class="red">${MODE.score.red}</b>`;
    $('wRound').textContent = CS ? `第 ${MODE.round} 場（藍 ${MODE.score.blue} : 紅 ${MODE.score.red}）・${mmss(CS.t)} / 12:00` : `第 ${MODE.round} 場`;
    if (CS && !(MODE.result && MODE.endT > 0)) $('wNext').innerHTML = conquestHud();
    $('wTier').innerHTML = CS ? tierBars() : '';
    if (CS) {
      const f = cqCam.free ? null : focusMech();
      $('cqFocus').textContent = f ? `${f.team === 'blue' ? '藍' : '紅'} ${(f.team === 'red' ? 4 : 1) + f.cq.k}・${f.cq.lo.name}` : '自由鏡頭';
      $('cqFocus').style.color = f ? (f.team === 'blue' ? '#6aaaff' : '#ff7a40') : '#ccd';
      $('cqViewBtn').textContent = cqCam.chase ? '視角：追尾' : '視角：俯視';
    }
    if (CS && !$('cqOver').classList.contains('hidden') && (cqOverT -= raw) <= 0) { cqOverT = 0.2; drawOverview($('cqMap'), cqCam); $('cqStats').innerHTML = overviewStats(); }
    else $('wNext').textContent = MODE.result && MODE.endT > 0 ? `${Math.ceil(MODE.endT)} 秒後下一場` : '';
  }
  updateHaze(raw, camTarget.x, camTarget.z);
  updateTacView(raw);   // 戰場意識圖（I 鍵）
  // 零件工坊（src/workshop.js）：自己的場景和鏡頭
  if (workshopOpen()) { hideMech(scene, player && mechs.includes(player) ? player.model.root : null); updateWorkshop(raw); renderFrame(wsScene, wsCam); return; }
  // 主選單、整備：畫展示空間（src/showroom.js），機體搬過去
  const showOn = (MODE.name === 'menu' || garage.open) && !!player;
  if (showOn) {
    const panelPx = garage.open ? Math.min(820, innerWidth * 0.66) : $('menu').classList.contains('hidden') && $('duel').classList.contains('hidden') ? 0 : Math.min(560, innerWidth * 0.5);
    showMech(player.model.root); updateShowroom(raw, player.x, player.z, panelPx);
  } else hideMech(scene, player && mechs.includes(player) ? player.model.root : null);   // 觀戰已經把玩家移出場上（removeMech）：展示空間裡的模型直接丟掉，不要搬回戰場（以前會站在地圖中央）
  renderFrame(showOn ? showScene : scene, showOn ? showCam : camera);   // 模型桌後製（src/post.js），O 鍵開關
}
addEventListener('pointerdown', unlockAudio);
// 面板上的按鈕可以用數字鍵選（1 = 第一個）
addEventListener('keydown', e => { if (panelOpen() && !settingsOpen() && /^Digit[1-9]$/.test(e.code)) $('pButtons').children[+e.code.slice(5) - 1]?.click(); });
addEventListener('keydown', unlockAudio);
// 據點戰觀戰：數字鍵 1～6 跟一台機體（1～3 藍、4～6 紅）、0 自由鏡頭；左鍵拖曳移動鏡頭（變成自由鏡頭）、滾輪縮放
const cqCam = { free: false, x: 0, z: 0, zoom: 1, drag: null, chase: false, yaw: Math.PI };
// 鏡頭操作（鍵盤和觀戰畫面下方的按鈕共用）
const cqFollow = d => { const S = cqState(); if (!S) return; if (d) setFocus(((S.focus + d) % 6 + 6) % 6); cqCam.free = false; const f = focusMech(); if (f) cqCam.yaw = f.torsoYaw + Math.PI; };
const cqView = () => { cqCam.chase = !cqCam.chase; if (cqCam.free) cqFollow(0); };
const cqOn = () => MODE.name === 'watch' && MODE.kind === 'conquest' && !panelOpen() && !G.paused;
// 參戰：只有 Tab（地圖與戰績）；Q / E 之類是操作機體的鍵
addEventListener('keydown', e => { if ((MODE.name === 'conquest' || MODE.name === 'online') && e.code === 'Tab' && !panelOpen()) { e.preventDefault(); $('cqOver').classList.toggle('hidden'); cqOverT = 0; } });
addEventListener('keydown', e => {
  if (!cqOn()) return;
  if (/^Digit[1-6]$/.test(e.code)) { setFocus(+e.code.slice(5) - 1); cqFollow(0); }
  else if (e.code === 'Digit0') cqCam.free = true;
  else if (e.code === 'KeyE') cqFollow(1);
  else if (e.code === 'KeyQ') cqFollow(-1);
  else if (e.code === 'KeyF') cqFollow(0);
  else if (e.code === 'KeyV') cqView();
  else if (e.code === 'Tab') { e.preventDefault(); $('cqOver').classList.toggle('hidden'); cqOverT = 0; }   // 地圖與戰績總覽
});
$('cqPrev').onclick = () => cqFollow(-1); $('cqNext').onclick = () => cqFollow(1);
$('cqViewBtn').onclick = cqView; $('cqFreeBtn').onclick = () => { cqCam.free = true; };
// 總覽地圖：點一下 → 自由鏡頭飛到那裡
let cqOverT = 0;
$('cqMap').addEventListener('pointerdown', e => {
  const cv = $('cqMap'), R = cv.getBoundingClientRect(), S = cqState();
  if (!S) return;
  cqCam.free = true;
  cqCam.x = (e.clientX - R.left) / R.width * cv.width / 4 - cv.width / 8;
  cqCam.z = (e.clientY - R.top) / R.height * cv.height / 4 - cv.height / 8;
});
const cqUi = e => e.target.closest?.('button, .wside, #panel, #menu, #cqOver');   // 觀戰畫面蓋在畫布上 → 監聽整個視窗，點在介面上的不算
addEventListener('pointerdown', e => { if (cqOn() && e.button === 0 && !cqUi(e)) cqCam.drag = { x: e.clientX, y: e.clientY }; });
addEventListener('pointermove', e => {
  const D = cqCam.drag;
  if (!D || !cqOn()) return;
  const k = 2 * lastCd * Math.tan(camera.fov * Math.PI / 360) / innerHeight;   // 一個像素 ≈ 地面上多少格
  const dx = e.clientX - D.x, dy = e.clientY - D.y;
  if (!cqCam.free && Math.hypot(dx, dy) < 4) return;   // 小小的點一下不算拖曳
  cqCam.free = true;
  cqCam.x -= dx * k; cqCam.z -= dy * k / Math.sin(CAM_PITCH);
  D.x = e.clientX; D.y = e.clientY;
});
addEventListener('pointerup', () => { cqCam.drag = null; });
addEventListener('wheel', e => { if (cqOn() && !cqUi(e)) { cqCam.zoom = Math.max(0.5, Math.min(2.6, cqCam.zoom * Math.exp(e.deltaY * 0.0012))); e.preventDefault(); } }, { passive: false });
window.__dbg = { startTheseus, get TH() { return TH; }, startOnline, get online() { return onlineInfo(); }, get player() { return player; }, cqCam, startConquestMode, startConquestPlay, cqPickInfo, pushFrame, setCtrl, get cq() { return cqState(); }, enemies, mechs, AI, G, input, sensors, MODE, startDuel, startSandbox, startBrainPack, startEndless, startRun, startStage, callReinforcements, warpOut, startBoss, useLink, switchLayer, props, get EN() { return EN; }, get EX() { return EX; }, showMenu, paused: false };
showMenu();
camTarget.set(player.x, 0, player.z);
nextFrame(frame);
