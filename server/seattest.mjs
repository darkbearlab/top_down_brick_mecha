// 本機測座位：坐下 → 自己的機體被打爆 → 倒數完選機體出擊 → 送操作，看重組出來的那台會不會動
//   2026-11-29：重組出來的會一直停在空投降落中（遠端控制器沒跑 updateDrop）→ 完全不能動
import { Room } from './room.mjs';
import { damagePart } from '../src/mech.js';
import * as C from '../src/conquest.js';
const R = new Room();
const go = (n, f) => { for (let i = 0; i < n; i++) { if (f) R.input('me', f); R.step(); } };
const F = { mx: 1, mz: 0, aimYaw: 0, fire: { L: false, R: false } };
go(120);
console.log('sit', R.sit('me', 'blue', 0, 'test'));
let e = R.mechOf('me'), x0 = e.x, z0 = e.z;
go(120, F); console.log('first life moved', Math.hypot(e.x - x0, e.z - z0).toFixed(2));
damagePart(e, 'torso', 1e9, 0, 1);
let n = 0; while (C.cqNetSeat('blue', 0)?.prespawn?.t !== 0 && n++ < 60 * 60) R.step();
go(30);
const P = C.cqNetSeat('blue', 0).prespawn, S = C.cqState(), names = [P.hint, P.last];
for (const t of ['blue', 'red']) for (const a of S.aces[t]) if (a?.cq?.lo) names.push(a.cq.lo.name);
let ok = false; for (const nm of names) if (!ok && nm) ok = R.pick('me', nm);
console.log('waited', (n / 60).toFixed(1), 's, pick', ok);
e = R.mechOf('me'); x0 = e.x; z0 = e.z; console.log('drop at spawn', !!e.drop);
go(240, F); console.log('second life moved', Math.hypot(e.x - x0, e.z - z0).toFixed(2), 'still dropping', !!e.drop, 'alive', e.alive);
process.exit(0);
