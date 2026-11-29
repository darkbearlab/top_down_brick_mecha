// 記憶體 + 速度：照伺服器的方式連跑 4 場（每 3 tick 給 2 個觀戰者各做一份狀態），每 3000 tick 量一次 GC 後的 heap 和超過 16 ms 的步數
//   node --expose-gc --import ../tools/sim/register.mjs memmatch.mjs（量之前等 3 秒：讓殘骸移除的 setTimeout 跑完，不然看起來像漏記憶體）
import { Room } from './room.mjs';
const mb = async () => { await new Promise(r => setTimeout(r, 3000)); global.gc(); return (process.memoryUsage().heapUsed / 1048576).toFixed(1); };
for (let match = 1; match <= 4; match++) {
  const R = new Room(), K = [new Set(), new Set()], F = [true, true];
  let r = null, t0 = Date.now(), slow = 0;
  while (!r) {
    const a = performance.now(); r = R.step(); const d = performance.now() - a; if (d > 16) slow++;
    if (R.ticks % 3 === 0) { const c = R.common(); for (let i = 0; i < 2; i++) { JSON.stringify(R.view('spec' + i, c, K[i], F[i])); F[i] = false; } }
    if (R.ticks % 3000 === 0) console.log(`match ${match} tick ${R.ticks}: heap ${await mb()} MB, mechs ${R.common().m.length}, steps over 16 ms ${slow}`);
  }
  console.log(`match ${match} over at tick ${R.ticks} (${r}), ${((Date.now() - t0) / 1000).toFixed(0)} s real, heap ${await mb()} MB`);
}
