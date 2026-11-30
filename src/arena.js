// ---------- 場地 ----------
// 一格 = 1 單位。地面：
//   混凝土 '.'：一般
//   荒地   'd'：跟混凝土差不多，阻力稍大（大地圖的荒野、廢墟）
//   泥地   'm'：抓地力正常，但阻力大，跑不快、衝刺也很快被吃掉
//   瓦礫   'r'：建築倒塌後留下的，有點卡腳
// '#' = 擋路、擋子彈：外圍圍牆和大地圖的岩壁打不壞；建築在 buildings.js（可破壞）
import * as THREE from 'three';
import { HEADLESS, UNIT_BOX, WALL_H, scene } from './core.js';
import { setWallTest } from './fx.js';
import { fogMaterial, makeFogU } from './fog.js';

export const SURF = {
  '.': { name: '混凝土', mu: 1.0, drag: 0.0 },
  d: { name: '荒地', mu: 1.0, drag: 0.15 },
  r: { name: '瓦礫', mu: 0.85, drag: 0.6, speed: 0.85 },
  m: { name: '泥地', mu: 0.9, drag: 2.0, speed: 0.55 },
};
// 場地可以換（loadMap）：競技場 64 × 48 固定；遠征模式用 mapgen.js 產生的大地圖
// 多層地圖（loadLayers）：好幾層一樣大、共用世界座標的格子，同一時間只有一層在動（setLayer）；W、H、grid 是 live binding，換地圖 / 換層後其他模組讀到的就是新的
//   'v' = 懸空 / 空洞：走不過去（撞到 = 撞牆）、但子彈和視線都過得去；地板在那裡挖空：多層地圖看得到下面那層，不然是看不到底的深坑（坑邊一圈淺色的裂石）
//   會飛的（旋停機、蟲群）可以飛過 / 停在上面
export let W = 64, H = 48, grid = [], mapId = '', layerNo = 0;
// 地形版本：建築倒塌 / 蓋回來就 +1（pathing.js 的流場看到版本變了才重算，不用每 0.6 秒強制重算）
export let gridVer = 0;
export const bumpGrid = () => { gridVer++; };
export const SINK = 5;   // 下面那層畫在多低的地方（往下看的高度感）
// 競技場：64 × 48，兩片泥地對中心點對稱（建築另外蓋，見 buildings.js）
export function arenaMap() {
  const W = 64, H = 48;
  const grid = Array.from({ length: H }, (_, r) => Array.from({ length: W }, (_, c) => (r === 0 || c === 0 || r === H - 1 || c === W - 1) ? '#' : '.'));
  const fill = (c0, r0, w, h, ch) => { for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) grid[r][c] = ch; };
  fill(16, 27, 8, 4, 'm'); fill(18, 31, 4, 2, 'm');
  fill(40, 17, 8, 4, 'm'); fill(42, 15, 4, 2, 'm');
  return { id: 'arena', W, H, grid };
}

export const toWorldX = c => c - W / 2 + 0.5;
export const toWorldZ = r => r - H / 2 + 0.5;
export const tileC = x => Math.floor(x + W / 2);
export const tileR = z => Math.floor(z + H / 2);
export const tileAt = (c, r) => (c < 0 || r < 0 || c >= W || r >= H) ? '#' : grid[r][c];
export const isBlock = (x, z) => tileAt(tileC(x), tileR(z)) === '#';
// 子彈打中岩壁的那一面：x, z = 命中點（rayBlock 的結果，剛進到那格）；dx, dz = 子彈方向
// 回傳那一面的位置（照岩塊實際的偏移和 1.12 倍大小）與朝外的法線；被打的是 x 面還是 z 面看子彈是從哪一邊進來的
export function wallFace(x, z, dx, dz) {
  const c = tileC(x + dx * 0.02), r = tileR(z + dz * 0.02);
  const border = c <= 0 || r <= 0 || c >= W - 1 || r >= H - 1;
  const half = border ? 0.5 : 0.56, cx = toWorldX(c) + (border ? 0 : (hash(r, c) - 0.5) * 0.15), cz = toWorldZ(r) + (border ? 0 : (hash(c + 7, r) - 0.5) * 0.15);
  const xFace = tileC(x - dx * 0.12) !== c || (tileR(z - dz * 0.12) === r && Math.abs(dx) > Math.abs(dz));
  if (xFace) { const nx = dx > 0 ? -1 : 1; return { x: cx + nx * half, z: Math.max(cz - half, Math.min(cz + half, z)), nx, nz: 0 }; }
  const nz = dz > 0 ? -1 : 1;
  return { x: Math.max(cx - half, Math.min(cx + half, x)), z: cz + nz * half, nx: 0, nz };
}
// 站得上去嗎（岩壁、建築、懸空都不行）
export const isSolid = (x, z) => { const t = tileAt(tileC(x), tileR(z)); return t === '#' || t === 'v'; };
export const surfaceAt = (x, z) => SURF[tileAt(tileC(x), tileR(z))] ?? SURF['.'];
setWallTest(isBlock, (x, z) => tileAt(tileC(x), tileR(z)) === 'v');   // 碎片撞牆、掉進空洞

// ---------- 地板與岩壁 ----------
// 地板：每格一個顏色畫在一張貼圖上（大地圖每格的像素少一點，貼圖最多 4096 寬）；懸空的格子透明（看得到下面那層）
// 載入時 grid 裡的 '#' 都是不會壞的：外圍是圍牆（灰），裡面的是岩壁（高低不一的岩塊，土褐色）；建築在 buildings.js 另外蓋
// 每層一個 group（地板、岩塊、崖壁、那層的建築）：目前這層 y = 0；下面的層往下沉 SINK、調暗；上面的層不畫
// 每層的設定（map.layers[k]）：grid、under（地下：顏色暗）、edge（看不穿的岩層：離空地 3 格以上的不蓋，反正看不到）、tall（這些岩塊蓋高一點 = 上一層的崖壁）
let built = [];
const FADE_A = 0.2, fades = new Map(), ZERO = HEADLESS ? null : new THREE.Matrix4().makeScale(0, 0, 0), NONE = new Set();   // 擋視線的岩塊（fadeBlocks）
const mtx = new THREE.Matrix4(), col = new THREE.Color();
const hash = (c, r) => { let h = (c * 374761393 + r * 668265263) | 0; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967296; };
export const layerGroup = k => built[k]?.group;
export const layerU = k => built[k]?.U;
export const layerCount = () => built.length;
export const layerGrid = k => built[k]?.grid;
function disposeLayers() {
  clearFades();
  for (const B of built) {
    scene.remove(B.group);
    for (const o of B.own) {
      if (o.geometry !== UNIT_BOX) o.geometry.dispose();
      o.material.map?.dispose(); o.material.dispose();
      if (o.isInstancedMesh) o.dispose();
    }
  }
  built = [];
}
export function loadMap(map) { loadLayers({ ...map, layers: [{ grid: map.grid }] }); }
export function loadLayers(map) {
  disposeLayers();
  W = map.W; H = map.H; mapId = map.id;
  map.layers.forEach((L, k) => built.push(buildLayer(map, L, k)));
  setLayer(0);
}
export function setLayer(k) {
  clearFades();
  layerNo = k; grid = built[k].grid;
  // 下面的層：中間每一層都有懸空的地方才看得到（地表沒有洞 → 地下不用畫）
  let see = k;
  while (see > 0 && built[see].hasVoid && !built[see].bottomless) see--;   // bottomless：這層的洞是深坑（例如地表的坑不要看到地下）
  built.forEach((B, j) => {
    B.group.visible = j <= k && j >= see;
    B.group.position.y = -(k - j) * SINK;
    B.U.fogDim.value = j === k ? 1 : 0.72 * Math.pow(0.7, k - j - 1);
  });
}
// 地板：每格一塊高度略為不同的石板（頂面在 −0.02～−0.09 之間，低的稍暗），相鄰兩格有高低差就補一片側面
// → 不用畫格線也分得出一格一格，地面多一點層次；懸空（'v'）不蓋，坑邊的側面往下接到崖壁柱子的頂（−FLOOR_LO）
const FLOOR_LO = 0.12;
const tileH = (c, r) => -(0.02 + hash(c * 3 + 1, r * 5 + 2) * 0.07);
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function floorGeo(g) {
  const pos = [], nor = [], uv = [], cl = [];
  const vert = (x, y, z, nx, ny, nz, u, v, k) => { pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(u, v); cl.push(k, k, k); };
  const hAt = (c, r) => g[r][c] === 'v' ? -FLOOR_LO : tileH(c, r);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    if (g[r][c] === 'v') continue;
    const h = tileH(c, r), x0 = c - W / 2, z0 = r - H / 2, x1 = x0 + 1, z1 = z0 + 1;
    const u0 = c / W, u1 = (c + 1) / W, v0 = 1 - r / H, v1 = 1 - (r + 1) / H, k = 1 + h * 1.6;
    // 頂面（兩個三角形，從上面看逆時針）
    vert(x0, h, z0, 0, 1, 0, u0, v0, k); vert(x0, h, z1, 0, 1, 0, u0, v1, k); vert(x1, h, z1, 0, 1, 0, u1, v1, k);
    vert(x0, h, z0, 0, 1, 0, u0, v0, k); vert(x1, h, z1, 0, 1, 0, u1, v1, k); vert(x1, h, z0, 0, 1, 0, u1, v0, k);
    // 側面：比旁邊高的那格負責畫（顏色取這格中心、壓暗一點）
    const uc = (c + 0.5) / W, vc = 1 - (r + 0.5) / H, cx = x0 + 0.5, cz = z0 + 0.5;
    for (const [nx, nz] of DIRS4) {
      const c2 = c + nx, r2 = r + nz;
      if (c2 < 0 || r2 < 0 || c2 >= W || r2 >= H) continue;
      const lo = hAt(c2, r2);
      if (lo >= h) continue;
      const mx = cx + nx * 0.5, mz = cz + nz * 0.5, ex = nz * 0.5, ez = -nx * 0.5;   // A = M − e、B = M + e：a b c / a c d 朝外
      const ax = mx - ex, az = mz - ez, bx = mx + ex, bz = mz + ez, sk = 0.62;
      vert(ax, lo, az, nx, 0, nz, uc, vc, sk); vert(bx, lo, bz, nx, 0, nz, uc, vc, sk); vert(bx, h, bz, nx, 0, nz, uc, vc, sk);
      vert(ax, lo, az, nx, 0, nz, uc, vc, sk); vert(bx, h, bz, nx, 0, nz, uc, vc, sk); vert(ax, h, az, nx, 0, nz, uc, vc, sk);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
  geo.computeBoundingSphere();
  return geo;
}
function buildLayer(map, L, k) {
  const g = L.grid.map(row => row.slice()), group = new THREE.Group(), U = makeFogU(), mine = [];
  // 無頭（core.js HEADLESS）：只要格子，不畫地板貼圖、岩塊、崖壁
  if (HEADLESS) return { grid: g, group, U, own: mine, hasVoid: g.some(row => row.includes('v')), bottomless: !!L.bottomless };
  const own = o => { mine.push(o); group.add(o); return o; };
  const PX = Math.max(4, Math.min(16, Math.floor(4096 / W)));
  const cv = document.createElement('canvas');
  cv.width = W * PX; cv.height = H * PX;
  const x2 = cv.getContext('2d'), dk = L.under ? 0.62 : 1;
  const nearV = (c, r) => { for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if (g[y]?.[x] === 'v') return true; return false; };
  const rgb = (r, gg, b) => `rgb(${Math.round(r * dk)},${Math.round(gg * dk)},${Math.round(b * dk * (L.under ? 1.08 : 1))})`;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const t = g[r][c], x = c * PX, y = r * PX, n = ((c * 7 + r * 13) % 5) * 3, q = PX / 16;
    if (t === 'v') continue;   // 懸空：透明
    if (t !== '#' && nearV(c, r)) {
      // 坑邊：淺色的裂石，加幾道裂縫
      const m = Math.floor(hash(c, r) * 8);
      x2.fillStyle = rgb(118 + m, 108 + m, 92 + m); x2.fillRect(x, y, PX, PX);
      x2.fillStyle = 'rgba(30,24,18,.55)';
      x2.fillRect(x + ((c * 5) % 11) * q, y, Math.max(1, q), PX * 0.7);
      x2.fillRect(x, y + ((r * 7) % 11) * q, PX * 0.6, Math.max(1, q));
      continue;
    }
    if (t === 'm') {
      x2.fillStyle = rgb(84 + n, 62 + n, 42 + n); x2.fillRect(x, y, PX, PX);
      x2.fillStyle = 'rgba(30,20,10,.35)'; x2.fillRect(x + ((c * 5) % 10) * q, y + ((r * 3) % 10) * q, 4 * q, 3 * q);
    } else if (t === 'd' || t === '#') {
      const m = Math.floor(hash(c, r) * 5);   // 荒地：顏色變化小一點，不要像棋盤
      x2.fillStyle = rgb(76 + m, 70 + m, 58 + m); x2.fillRect(x, y, PX, PX);
      if (hash(c, r) < 0.3) { x2.fillStyle = 'rgba(40,34,26,.35)'; x2.fillRect(x + ((c * 3) % 9) * q, y + ((r * 7) % 9) * q, 3 * q, 2 * q); }
    } else {
      x2.fillStyle = rgb(62 + n, 66 + n, 74 + n); x2.fillRect(x, y, PX, PX);   // 格線不畫了：地磚高低差自己會分出格子
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  const floor = own(new THREE.Mesh(floorGeo(g), fogMaterial(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }), U)));
  floor.receiveShadow = true;

  // 岩塊離空地幾格（8 方向 BFS，最多算到 10）：看不穿的岩層只蓋表面 2 格、邊緣那圈山蓋 9 格（迷霧看得進去 8 格），再裡面反正看不到
  const dist = new Uint8Array(W * H).fill(255), q = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (g[r][c] !== '#') { dist[r * W + c] = 0; q.push(r * W + c); }
  for (let h = 0; h < q.length; h++) {
    const i = q[h], c = i % W, r = (i - c) / W, d = dist[i] + 1;
    if (d > 10) continue;
    for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) { const j = y * W + x; if (x >= 0 && y >= 0 && x < W && y < H && dist[j] > d) { dist[j] = d; q.push(j); } }
  }
  const blocks = [];
  // 外圍的灰色圍牆只有競技場有；大地圖的邊緣也是岩塊
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r * W + c;
    if (g[r][c] !== '#' || (L.edge?.[i] && dist[i] > 2) || (L.deep?.[i] && dist[i] > 9)) continue;
    blocks.push([c, r, map.id === 'arena' && (r === 0 || c === 0 || r === H - 1 || c === W - 1)]);
  }
  const walls = own(new THREE.InstancedMesh(UNIT_BOX, fogMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff }), U), Math.max(1, blocks.length)));
  blocks.forEach(([c, r, edge], i) => {
    const x = toWorldX(c), z = toWorldZ(r);
    if (edge) { mtx.makeScale(1, WALL_H, 1).setPosition(x, WALL_H / 2, z); col.setHex(0x4a505c); }
    else {
      // 岩塊：高度和顏色隨位置變，往旁邊凸出一點，看起來不是整齊的牆；上一層的崖壁蓋到快跟上一層一樣高
      const h = L.tall?.[r * W + c] ? SINK - 0.4 + hash(c, r) * 0.8 : 2 + hash(c, r) * 1.8, kk = hash(r, c);
      mtx.makeScale(1.12, h, 1.12).setPosition(x + (kk - 0.5) * 0.15, h / 2, z + (hash(c + 7, r) - 0.5) * 0.15);
      col.setRGB((0.36 + kk * 0.1) * dk, (0.32 + kk * 0.08) * dk, (0.27 + kk * 0.06) * dk, THREE.SRGBColorSpace);
    }
    walls.setMatrixAt(i, mtx);
    walls.setColorAt(i, col);
  });
  walls.count = blocks.length;
  // 擋視線用（fadeBlocks）：每格對應的岩塊編號、高度
  const wallIdx = new Int32Array(W * H).fill(-1), wallH = new Float32Array(blocks.length);
  blocks.forEach(([c, r], i) => { wallIdx[r * W + c] = i; walls.getMatrixAt(i, mtx); wallH[i] = mtx.elements[5]; });
  walls.castShadow = walls.receiveShadow = true;
  walls.computeBoundingSphere();
  // 崖壁：懸空旁邊的格子底下補一根到最底層的柱子（從上面斜斜看下去是一面牆，不會看到地板薄薄一片）
  const skirt = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    if (g[r][c] === 'v') continue;
    let edge = false;
    for (let y = r - 1; y <= r + 1 && !edge; y++) for (let x = c - 1; x <= c + 1; x++) if (g[y]?.[x] === 'v') { edge = true; break; }
    if (edge) skirt.push([c, r]);
  }
  if (skirt.length) {
    const sk = own(new THREE.InstancedMesh(UNIT_BOX, fogMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff }), U), skirt.length));
    const hgt = Math.max(k * SINK, 9);   // 至少 9 格深：最底層的坑看起來看不到底
    skirt.forEach(([c, r], i) => {
      mtx.makeScale(1.02, hgt, 1.02).setPosition(toWorldX(c), -hgt / 2 - FLOOR_LO, toWorldZ(r));
      sk.setMatrixAt(i, mtx);
      const kk = hash(c, r);
      sk.setColorAt(i, col.setRGB(0.26 + kk * 0.05, 0.25 + kk * 0.05, 0.25 + kk * 0.04, THREE.SRGBColorSpace));
    });
    sk.castShadow = true;
    sk.computeBoundingSphere();
  }
  scene.add(group);
  return { grid: g, group, U, own: mine, walls, wallIdx, wallH, hasVoid: g.some(row => row.includes('v')), bottomless: !!L.bottomless };
}
loadMap(arenaMap());

// ---------- 擋住視線的岩塊變半透明（2026-11-30）----------
// 鏡頭壓低（越肩）時，機體和鏡頭之間比視線高的岩塊：從大批的岩塊裡拿掉（縮成 0），換一塊一樣的半透明方塊慢慢淡掉；不擋了再淡回來、放回去
// 只看目前這層；影子照留（半透明的那塊照樣投影）
// 從 (px, pz) 機體到鏡頭 cam 之間：視線（看機體的腳和頭兩條）穿過的岩塊編號
export function occluders(px, pz, cam) {
  const B = built[layerNo];
  if (!B?.wallIdx) return NONE;
  const out = new Set(), dx = cam.x - px, dz = cam.z - pz, L = Math.hypot(dx, dz);
  if (L < 0.5) return out;
  const ux = dx / L, uz = dz / L;
  for (let d = 0.6; d < L; d += 0.3) {
    const yLo = 0.5 + (cam.y - 0.5) * d / L, yHi = 2.2 + (cam.y - 2.2) * d / L;
    for (const w of [-0.7, 0, 0.7]) {   // 機體有寬度：左右各偏一點
      const x = px + ux * d - uz * w, z = pz + uz * d + ux * w, c = tileC(x), r = tileR(z);
      if (c < 0 || r < 0 || c >= W || r >= H) continue;
      const i = B.wallIdx[r * W + c];
      if (i >= 0 && B.wallH[i] > (w ? yHi : yLo)) out.add(i);
    }
  }
  return out;
}
export function fadeBlocks(want, dt) {
  const B = built[layerNo];
  if (!B?.walls) return;
  for (const i of want) if (!fades.has(i)) {
    const m = new THREE.Mesh(UNIT_BOX, new THREE.MeshLambertMaterial({ transparent: true, opacity: 1, depthWrite: false }));
    B.walls.getMatrixAt(i, mtx); mtx.decompose(m.position, m.quaternion, m.scale);
    B.walls.getColorAt(i, m.material.color);
    m.castShadow = true;
    B.group.add(m);
    B.walls.setMatrixAt(i, ZERO); B.walls.instanceMatrix.needsUpdate = true;
    fades.set(i, { m, a: 1, orig: mtx.clone() });
  }
  for (const [i, F] of fades) {
    const on = want.has(i);
    F.a += ((on ? FADE_A : 1) - F.a) * (1 - Math.exp(-(on ? 12 : 6) * dt));
    F.m.material.opacity = F.a;
    if (!on && F.a > 0.97) { B.walls.setMatrixAt(i, F.orig); B.walls.instanceMatrix.needsUpdate = true; dropFade(i, F); }
  }
}
function dropFade(i, F) { F.m.parent?.remove(F.m); F.m.material.dispose(); fades.delete(i); }
function clearFades() {
  const B = built[layerNo];
  for (const [i, F] of fades) { if (B?.walls) { B.walls.setMatrixAt(i, F.orig); B.walls.instanceMatrix.needsUpdate = true; } dropFade(i, F); }
}

// ---------- 碰撞 ----------
// 圓形 o（x, z, vx, vz）撞方塊：推出來、法向速度反彈 e；回傳撞擊的法向速度（沒撞到 = 0）與法線
export function collideBlocks(o, rad, e = 0.25, fly = false) {
  let hit = 0, nx = 0, nz = 0;
  const c0 = tileC(o.x), r0 = tileR(o.z), n = Math.ceil(rad) + 1;
  for (let r = r0 - n; r <= r0 + n; r++) for (let c = c0 - n; c <= c0 + n; c++) {
    const t = tileAt(c, r);
    if (t !== '#' && (t !== 'v' || fly)) continue;   // 懸空也走不過去（會飛的除外）
    const minX = c - W / 2, minZ = r - H / 2;
    const px = Math.max(minX, Math.min(o.x, minX + 1)), pz = Math.max(minZ, Math.min(o.z, minZ + 1));
    let dx = o.x - px, dz = o.z - pz, d = Math.hypot(dx, dz);
    if (d >= rad) continue;
    if (d < 1e-5) { dx = 0; dz = -1; d = 1; }   // 中心進到方塊裡：往上推（很少發生）
    const ux = dx / d, uz = dz / d;
    o.x += ux * (rad - d); o.z += uz * (rad - d);
    const vn = o.vx * ux + o.vz * uz;
    if (vn < 0) {
      o.vx -= (1 + e) * vn * ux; o.vz -= (1 + e) * vn * uz;
      if (-vn > hit) { hit = -vn; nx = ux; nz = uz; }
    }
  }
  return { hit, nx, nz };
}

// 射線打方塊：回傳距離（小步前進，子彈用）
export function rayBlock(ox, oz, dx, dz, max) {
  const step = 0.1;
  for (let t = 0; t <= max; t += step) if (isBlock(ox + dx * t, oz + dz * t)) return t;
  return max;
}

// 走路用的射線：岩壁、建築、懸空都算擋住（敵機避障用；子彈用 rayBlock）
export function rayWalk(ox, oz, dx, dz, max) {
  for (let t = 0; t <= max; t += 0.1) if (isSolid(ox + dx * t, oz + dz * t)) return t;
  return max;
}

// 隨機一塊空地（離 (fx, fz) 至少 minD）
// 雜魚包散開部署（新數值）：每個小隊一個集結點，沿著那一側的整個高度平均分開（x 在 side 往內 0～12 格之間隨機），
//   每台在集結點 2.5 格內找空地；回傳 [{ x, z, flank }]（flank = 集結點的 z × 0.5：路上往那一側繞，不會一出發就擠成一條）
export function spreadPack(groups, side) {
  const out = [], G = groups.length, span = H - 16, sgn = Math.sign(side) || 1;
  const open = (x, z) => { for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const t = tileAt(tileC(x + dx * 1.1), tileR(z + dz * 1.1)); if (t === '#' || t === 'v') return false; } return true; };
  groups.forEach((units, g) => {
    let ax = side, az = ((g + 0.5) / G - 0.5) * span;
    for (let t = 0; t < 60; t++) { const x = side - sgn * Math.random() * 12, z = az + (Math.random() - 0.5) * 8; if (open(x, z)) { ax = x; az = z; break; } }
    units.forEach((k, j) => {
      let p = { x: ax, z: az };
      for (let t = 0; t < 30; t++) { const a = Math.random() * 6.283, r = 1.2 + Math.random() * 1.6, x = ax + Math.cos(a) * r, z = az + Math.sin(a) * r; if (open(x, z) && !out.some(q => Math.hypot(q.x - x, q.z - z) < 1.6)) { p = { x, z }; break; } }
      out.push({ ...p, k, flank: az * 0.5 });
    });
  });
  return out;
}
export function randomOpenSpot(fx, fz, minD) {
  for (let k = 0; k < 400; k++) {
    const c = 3 + Math.floor(Math.random() * (W - 6)), r = 3 + Math.floor(Math.random() * (H - 6));
    let ok = true;
    for (let dr = -2; dr <= 2 && ok; dr++) for (let dc = -2; dc <= 2; dc++) if (tileAt(c + dc, r + dr) === '#' || tileAt(c + dc, r + dr) === 'v') { ok = false; break; }
    const x = toWorldX(c), z = toWorldZ(r);
    if (ok && Math.hypot(x - fx, z - fz) >= minD) return { x, z };
  }
  return { x: 0, z: 0 };
}
