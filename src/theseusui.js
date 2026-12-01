// ---------- 拼裝連戰的畫面（規則在 theseus.js、串起來在 main.js）----------
// 一個面板三步：loot 收穫（換裝、放庫存，沒拿的會拆掉）→ prep 整備（修理、補彈藥、庫存）→ pick 選下一場的對手
//   左：身上的部位；中：這個部位可以做什麼；右：整台的數值、庫存、廢料、下一步
// 每次改動都叫 onChange（main.js 重建展示間裡的機體）
import { ARMORS, DMG_TYPES, WEAPONS, computeSpec } from './parts.js';
import { sfx } from './audio.js';
import * as T from './theseus.js';

const $ = id => document.getElementById(id);
const U = { open: false, R: null, phase: 'pick', slot: 'wpnL', got: null, options: [], cb: {} };
export const benchOpen = () => U.open;
export function openBench(R, phase, o = {}) {
  U.open = true; U.R = R; U.phase = phase; U.got = o.got ?? null; U.options = o.options ?? []; U.cb = o;
  if (phase === 'loot') U.slot = T.ALL_SLOTS.find(s => R.pool.some(it => T.fits(R, s, it) && upgrade(s, it))) ?? 'wpnL';
  else if (phase === 'prep') U.slot = T.PART_SLOTS.filter(s => R.slots[s]).sort((a, b) => R.slots[a].k - R.slots[b].k)[0];
  $('bench').classList.remove('hidden');
  render();
}
export function closeBench() { U.open = false; $('bench').classList.add('hidden'); }

const pc = v => `${Math.round(100 * v)}%`, n0 = v => Math.round(v);
const hex = c => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const upgrade = (slot, it) => { const c = U.R.slots[slot]; return !c || (T.isGear(it) ? false : it.k * T.itemMax(it) > c.k * T.itemMax(c) + 1); };
const origin = it => it.from ? (it.from.name === '備用零件' ? '備用零件' : `來自第 ${it.from.stage} 場的${it.from.name}`) : '原裝';
const hpBar = it => T.isGear(it) ? '' : `<i class="hp${it.k <= 0 ? ' dead' : it.k < 0.35 ? ' low' : ''}"><u style="width:${pc(it.k)}"></u></i>`;
// 一個零件的說明
function lines(it) {
  const D = T.defOf(it), out = [];
  if (T.isGear(it)) return `${D.desc}<br>重 ${D.weight}`;
  out.push(it.k <= 0 ? '<b class="bad">已損毀</b>' : `耐久 ${n0(it.k * T.itemMax(it))} / ${n0(T.itemMax(it))}`);
  if (it.a != null) out.push(`彈藥 ${pc(it.a)}`);
  out.push(`<span class="tag" style="--c:${ARMORS[it.armor].css}">${ARMORS[it.armor].name}</span>`);
  if (T.isWeapon(it)) out.push(`<span class="tag" style="--c:${DMG_TYPES[D.type].css}">${DMG_TYPES[D.type].name}</span>`);
  if (it.kind === 'arm') out.push(`武器負重 ${D.load}`);
  if (it.kind === 'torso') out.push(`轉速 ${D.turn}・背部負重 ${D.backLoad}`);
  if (it.kind === 'legs') out.push(`極速 ${D.vmax}・負重 ${D.maxLoad}`);
  if (it.kind === 'head') out.push(`鎖定 ${D.lockCount} 台・${D.lockRange} 格`);
  if (D.weight != null) out.push(`重 ${D.weight}`);
  return out.join('・');
}
const name = it => `${it.skin ? `<em style="background:${hex(it.skin.accent)}"></em>` : ''}${T.defOf(it).name}`;
function card(it, buttons, tag = '') {
  return `<div class="bcard${it.k <= 0 ? ' dead' : ''}"><div class="bt"><b>${name(it)}</b><span>${tag}</span></div>${hpBar(it)}<small>${lines(it)}<br><q>${origin(it)}</q></small><div class="bb">${buttons.join('')}</div></div>`;
}
const btn = (act, arg, label, ok = true, cls = '') => `<button data-act="${act}" data-arg="${arg}" class="${cls}"${ok ? '' : ' disabled'}>${label}</button>`;
// 裝上去會差多少
function compare(slot, it) {
  const c = U.R.slots[slot];
  if (!c || T.isGear(it)) return c ? '' : '<span class="up">目前是空的</span>';
  const d = n0(it.k * T.itemMax(it) - c.k * T.itemMax(c));
  return d ? `<span class="${d > 0 ? 'up' : 'down'}">耐久 ${d > 0 ? '+' : '−'}${Math.abs(d)}</span>` : '';
}

function slotsHtml() {
  const R = U.R;
  return T.ALL_SLOTS.map(s => {
    const it = R.slots[s], n = R.pool.filter(x => T.fits(R, s, x)).length + R.stock.filter(x => T.fits(R, s, x)).length;
    return `<button data-act="slot" data-arg="${s}" class="${s === U.slot ? 'on' : ''}"><span>${T.SLOT_LABEL[s]}${n && U.phase !== 'pick' ? `<s>${n}</s>` : ''}</span><small>${it ? `${name(it)}${it.a != null ? `・彈藥 ${pc(it.a)}` : ''}` : '（空）'}</small>${it ? hpBar(it) : ''}</button>`;
  }).join('');
}
function middleHtml() {
  const R = U.R, s = U.slot, it = R.slots[s];
  if (U.phase === 'pick') return U.options.map((c, i) => `<div class="bcard foe"><div class="bt"><b>${c.aces.map(p => p.name).join(' ＋ ')}</b><span>${{ easy: '新手', normal: '普通', hard: '強敵' }[c.diff]}・雜魚 ${c.grunts.length} 台</span></div>${
    c.aces.map(p => `<small>${['armL', 'armR', 'backL', 'backR'].filter(k => p[k]).map(k => `<span class="tag" style="--c:${DMG_TYPES[WEAPONS[p[k]].type].css}">${WEAPONS[p[k]].name}</span>`).join(' ')}<br>裝甲　頭 ${ARMORS[p.armor.head].name}・軀幹 ${ARMORS[p.armor.torso].name}・手臂 ${ARMORS[p.armor.arms].name}・腳 ${ARMORS[p.armor.legs].name}<br><q>${p.note ?? ''}</q></small>`).join('')
  }<div class="bb">${btn('go', i, '空投', T.canLaunch(R), 'primary')}</div></div>`).join('');
  let h = it ? card(it, [
    ...(U.phase === 'prep' ? prepButtons(s) : []),
    ...(T.isWeapon(it) || T.isGear(it) ? [btn('off', s, '拆下', R.open || T.stockable(it) && R.stock.length < R.cap)] : []),
  ], '裝在身上') : '<p class="bnote">這裡是空的</p>';
  const pool = R.pool.filter(x => T.fits(R, s, x)).sort((a, b) => b.k * T.itemMax(b) - a.k * T.itemMax(a)), stock = R.stock.filter(x => T.fits(R, s, x));
  if (pool.length) h += `<h4>可以換上（沒拿的會拆成廢料）</h4>` + pool.map(x => card(x, [btn('equip', `${s}:${x.uid}`, '裝上', true, 'primary'), ...(T.stockable(x) ? [btn('stock', x.uid, '放庫存', R.stock.length < R.cap)] : [])], `${compare(s, x)}　拆掉 +${n0(T.scrapOf(x))}`)).join('');
  if (stock.length) h += '<h4>庫存</h4>' + stock.map(x => card(x, [btn('equip', `${s}:${x.uid}`, '換上', true, 'primary')], compare(s, x))).join('');
  if (!pool.length && !stock.length && U.phase !== 'pick') h += `<p class="bnote">${U.phase === 'loot' ? '這次沒有拿到可以裝在這裡的' : '庫存裡沒有可以裝在這裡的'}</p>`;
  return h;
}
function prepButtons(s) {
  const R = U.R, q = T.repairQuote(R, s), a = T.refillQuote(R, s), out = [];
  if (q?.revive) out.push(btn('repair', s, `復原到 ${pc(q.to)}（${n0(q.cost)} 廢料，兩倍價格）`, q.ok, 'primary'));
  else if (q) out.push(btn('repair', s, `修到 ${pc(q.ok ? q.to : 1)}（${n0(q.ok ? q.cost : q.full)} 廢料）`, q.ok, 'primary'));
  if (a) out.push(btn('refill', s, `彈藥補到 ${pc(a.ok ? a.to : 1)}（${Math.ceil(a.ok ? a.cost : a.full)} 廢料）`, a.ok));
  return out;
}
function bar(label, v, max, warn) {
  return `<div class="stat"><span>${label}</span><b class="${warn ? 'warn' : ''}">${v}/${max}</b><i><u style="width:${100 * Math.min(1, v / max)}%" class="${warn ? 'warn' : ''}"></u></i></div>`;
}
function infoHtml() {
  const R = U.R, S = computeSpec(T.loadoutOf(R)), sum = T.PART_SLOTS.reduce((a, s) => { const it = R.slots[s]; return it ? [a[0] + it.k * T.itemMax(it), a[1] + T.itemMax(it)] : a; }, [0, 0]);
  const left = T.originalsLeft(R), need = T.needBackup(R), cost = T.capCost(R), pool = T.poolScrap(R);
  let h = `<div class="bscrap">廢料 <b>${n0(R.scrap)}</b>${U.phase === 'loot' && R.pool.length ? `<span>＋沒拿的 ${n0(pool)}</span>` : ''}</div>`;
  if (U.got) h += `<div class="line">這場：壞掉的部位 +${n0(U.got.junk)}、雜魚 +${n0(U.got.grunts)}</div>`;
  h += `<div class="stat"><span>總耐久</span><b>${n0(sum[0])} / ${n0(sum[1])}</b><i><u style="width:${pc(sum[0] / sum[1])}"></u></i></div><div class="line dim">出擊後被打掉一半（剩 ${n0(sum[0] / 2)}）或軀幹被打爆就會擊毀</div>`;
  h += bar('總重量 / 腳部負重', S.total, S.legs.maxLoad, S.loadK > 1) + bar('手臂負重', S.armW, S.armLoad, S.armOver) + bar('背部負重', S.backW, S.core.backLoad, S.backOver);
  if (S.loadK > 1 || S.armOver || S.backOver) h += `<div class="note warn">${[S.loadK > 1 && '超重：移動變慢', S.armOver && '手臂超重：轉得慢、子彈較散', S.backOver && '背部超重：能量回復變慢'].filter(Boolean).join('<br>')}</div>`;
  h += `<div class="line">極速 <b>${S.vmax.toFixed(1)}</b>　上半身轉速 <b>${S.turn.toFixed(1)}</b></div>`;
  h += `<div class="line">原裝零件 <b>${left}</b> / ${R.originals}</div>${left ? '' : '<div class="ship">最後一個原裝零件也換掉了。這台機體，還是原來那台嗎？</div>'}`;
  h += `<h4>庫存 ${R.stock.length} / ${R.cap}</h4>${R.stock.map(x => `<div class="bstock"><span>${name(x)}${T.isGear(x) ? '' : ` ${pc(x.k)}`}${x.a != null ? `・彈 ${pc(x.a)}` : ''}</span>${btn('junk', x.uid, `拆 +${n0(T.scrapOf(x))}`)}</div>`).join('') || '<div class="line dim">只放武器、晶片和主動裝置；放著不會自己修好</div>'}`;
  if (cost != null && U.phase !== 'pick') h += btn('cap', '', `多一格庫存（${cost} 廢料）`, R.scrap >= cost);
  h += '<div class="bgo">';
  if (U.phase === 'loot') h += btn('close', '', '拆掉沒拿的 → 整備', true, 'primary');
  if (U.phase === 'prep') {
    h += btn('auto', '', '自動整備', T.PART_SLOTS.some(s => T.repairQuote(R, s)?.ok || T.refillQuote(R, s)?.ok));
    if (need.length) h += btn('backup', '', `領備用零件（${need.map(n => n === 'legs' ? '腳' : '武器').join('、')}）`, true, 'primary');
    h += btn('next', '', '選下一場對手', T.canLaunch(R), need.length ? '' : 'primary');
    if (!T.canLaunch(R)) h += '<div class="note warn">至少要有一把能用的武器才能出擊</div>';
    else if (R.slots.legs.k <= 0) h += '<div class="note warn">腳壞了：可以出擊，但會走得很慢</div>';
  }
  if (U.phase === 'pick' && R.stage > 1) h += btn('back', '', '返回整備');
  return h + '</div>';
}
function render() {
  const R = U.R, root = $('bench'), keep = ['bSlots', 'bItems', 'bInfo'].map(id => $(id).scrollTop);
  const steps = [['loot', '收穫'], ['prep', '整備'], ['pick', '選對手']];
  root.querySelector('.ghead').innerHTML = `<b>第 ${R.stage} 場 / ${T.RULES.stages}</b><span class="bsteps">${steps.map(([k, l]) => `<u class="${k === U.phase ? 'on' : ''}">${l}</u>`).join(' → ')}</span>`;
  $('bSlots').innerHTML = slotsHtml(); $('bItems').innerHTML = middleHtml(); $('bInfo').innerHTML = infoHtml();
  ['bSlots', 'bItems', 'bInfo'].forEach((id, i) => { $(id).scrollTop = keep[i]; });
}
const find = uid => [...U.R.pool, ...U.R.stock].find(it => it.uid === +uid);
const ACT = {
  slot: a => { U.slot = a; $('bItems').scrollTop = 0; return 'view'; },
  equip: a => { const [s, uid] = a.split(':'); return T.equip(U.R, s, find(uid)); },
  off: a => T.unequip(U.R, a),
  stock: a => T.toStock(U.R, find(a)) && 'view',
  junk: a => T.scrapStock(U.R, find(a)) > 0 && 'view',
  cap: () => T.upgradeCap(U.R) && 'view',
  repair: a => T.repair(U.R, a),
  refill: a => T.refill(U.R, a),
  auto: () => { T.autoFix(U.R); return true; },
  backup: () => { T.giveBackup(U.R); return true; },
  close: () => { T.closePool(U.R); U.phase = 'prep'; U.slot = T.PART_SLOTS.filter(s => U.R.slots[s]).sort((a, b) => U.R.slots[a].k - U.R.slots[b].k)[0]; return 'view'; },
  next: () => { U.cb.onNext?.(); return null; },
  back: () => { U.cb.onBack?.(); return null; },
  go: a => { U.cb.onGo?.(U.options[+a]); return null; },
};
$('bench').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled || !U.open) return;
  sfx.click();
  const r = ACT[b.dataset.act]?.(b.dataset.arg);
  if (r === null || !U.open) return;   // 換畫面了
  if (r && r !== 'view') { U.cb.onChange?.(); if (b.dataset.act === 'equip' || b.dataset.act === 'repair') sfx.reload(); }
  render();
});

// 一輪結束的整理：每個零件從哪裡來
export function summaryHtml(R) {
  const rows = T.PART_SLOTS.filter(s => R.slots[s]).map(s => { const it = R.slots[s]; return `<tr><td>${T.SLOT_LABEL[s]}</td><td>${name(it)}</td><td>${origin(it)}</td></tr>`; }).join('');
  const left = T.originalsLeft(R);
  return `<p>擊毀王牌 <b>${R.kills}</b> 台・換了 <b>${R.swaps}</b> 次零件・原裝零件剩 <b>${left}</b> / ${R.originals}</p>${left ? '' : '<p class="ship">這台機體上，已經沒有任何原裝的零件了。它還是原來那台嗎？</p>'}<table class="btable">${rows}</table>`;
}
