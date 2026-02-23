const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const healthEl = document.getElementById('health');
const killsEl = document.getElementById('kills');
const saveStatusEl = document.getElementById('saveStatus');
const hotbarEl = document.getElementById('hotbar');

const WORLD_W = 64;
const WORLD_H = 32;
const WORLD_D = 64;
const SAVE_KEY = 'realistic-minecraft-save-v2';

const AIR = 0;
const GRASS = 1;
const DIRT = 2;
const STONE = 3;
const WOOD = 4;
const LEAF = 5;

const BLOCK_NAMES = {
  [GRASS]: 'Grass',
  [DIRT]: 'Dirt',
  [STONE]: 'Stone',
  [WOOD]: 'Wood',
  [LEAF]: 'Leaf',
};

const PLACEABLE = [GRASS, DIRT, STONE, WOOD, LEAF];
let selectedBlock = GRASS;

const blocks = new Uint8Array(WORLD_W * WORLD_H * WORLD_D);
let mobs = [];
let kills = 0;
let saveStamp = 'not saved';
let autosaveAt = 0;

function idx(x, y, z) {
  return x + z * WORLD_W + y * WORLD_W * WORLD_D;
}

function inBounds(x, y, z) {
  return x >= 0 && x < WORLD_W && y >= 0 && y < WORLD_H && z >= 0 && z < WORLD_D;
}

function getBlock(x, y, z) {
  if (!inBounds(x, y, z)) return AIR;
  return blocks[idx(x, y, z)];
}

function setBlock(x, y, z, value) {
  if (!inBounds(x, y, z)) return;
  blocks[idx(x, y, z)] = value;
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function groundYAt(x, z) {
  const bx = clamp(Math.floor(x), 0, WORLD_W - 1);
  const bz = clamp(Math.floor(z), 0, WORLD_D - 1);
  for (let y = WORLD_H - 2; y >= 1; y--) {
    if (getBlock(bx, y, bz) !== AIR && getBlock(bx, y + 1, bz) === AIR) return y + 1;
  }
  return 10;
}

function clearWorld() {
  blocks.fill(AIR);
}

function makeWorld() {
  clearWorld();
  for (let x = 0; x < WORLD_W; x++) {
    for (let z = 0; z < WORLD_D; z++) {
      const hill =
        8 +
        Math.sin(x * 0.15) * 2.8 +
        Math.cos(z * 0.17) * 3.2 +
        Math.sin((x + z) * 0.08) * 2.2 +
        Math.random() * 1.8;
      const h = clamp(Math.floor(hill), 3, WORLD_H - 6);
      for (let y = 0; y <= h; y++) {
        if (y === h) setBlock(x, y, z, GRASS);
        else if (y > h - 3) setBlock(x, y, z, DIRT);
        else setBlock(x, y, z, STONE);
      }

      if (Math.random() < 0.02 && h > 7) {
        const trunk = 3 + Math.floor(Math.random() * 2);
        for (let t = 1; t <= trunk; t++) setBlock(x, h + t, z, WOOD);
        for (let lx = -2; lx <= 2; lx++) {
          for (let lz = -2; lz <= 2; lz++) {
            for (let ly = trunk - 1; ly <= trunk + 1; ly++) {
              const dist = Math.abs(lx) + Math.abs(lz) + Math.abs(ly - trunk);
              if (dist <= 3) setBlock(x + lx, h + ly, z + lz, LEAF);
            }
          }
        }
      }
    }
  }
}

const player = {
  x: WORLD_W / 2,
  y: 20,
  z: WORLD_D / 2,
  vx: 0,
  vy: 0,
  vz: 0,
  yaw: 0,
  pitch: 0,
  width: 0.35,
  height: 1.8,
  onGround: false,
  health: 100,
  hitCooldown: 0,
};

const keys = new Set();
let pointerLocked = false;

function collides(px, py, pz) {
  const r = player.width;
  const minX = Math.floor(px - r);
  const maxX = Math.floor(px + r);
  const minY = Math.floor(py);
  const maxY = Math.floor(py + player.height);
  const minZ = Math.floor(pz - r);
  const maxZ = Math.floor(pz + r);

  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        if (getBlock(x, y, z) !== AIR) return true;
      }
    }
  }
  return false;
}

function dirFromAngles(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: Math.cos(yaw) * cp,
  };
}

function raycast(maxDist = 6, step = 0.05) {
  const eyeY = player.y + player.height * 0.9;
  const dir = dirFromAngles(player.yaw, player.pitch);
  let last = { x: Math.floor(player.x), y: Math.floor(eyeY), z: Math.floor(player.z) };

  for (let t = 0; t <= maxDist; t += step) {
    const x = player.x + dir.x * t;
    const y = eyeY + dir.y * t;
    const z = player.z + dir.z * t;
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bz = Math.floor(z);

    if (!inBounds(bx, by, bz)) break;
    if (getBlock(bx, by, bz) !== AIR) {
      return { hit: { x: bx, y: by, z: bz }, place: last, dist: t };
    }
    last = { x: bx, y: by, z: bz };
  }
  return null;
}

function findMobInCrosshair(maxDist = 3.2) {
  const eyeY = player.y + player.height * 0.9;
  const dir = dirFromAngles(player.yaw, player.pitch);
  let best = null;

  for (const mob of mobs) {
    const vx = mob.x - player.x;
    const vy = mob.y + mob.height * 0.5 - eyeY;
    const vz = mob.z - player.z;
    const dist = Math.hypot(vx, vy, vz);
    if (dist > maxDist) continue;

    const dot = (vx * dir.x + vy * dir.y + vz * dir.z) / (dist || 1);
    if (dot < 0.97) continue;
    if (!best || dist < best.dist) best = { mob, dist };
  }

  return best;
}

const COLORS = {
  [GRASS]: '#5fb84d',
  [DIRT]: '#8a5a38',
  [STONE]: '#a3adba',
  [WOOD]: '#8f633f',
  [LEAF]: '#419347',
};

const FACE_DEFS = [
  { n: [0, 0, 1], shade: 1.0, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 0.65, c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
  { n: [1, 0, 0], shade: 0.8, c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], shade: 0.75, c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], shade: 1.15, c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [0, -1, 0], shade: 0.55, c: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]] },
];

function shadeHex(hex, factor) {
  const r = Math.floor(parseInt(hex.slice(1, 3), 16) * factor);
  const g = Math.floor(parseInt(hex.slice(3, 5), 16) * factor);
  const b = Math.floor(parseInt(hex.slice(5, 7), 16) * factor);
  return `rgb(${clamp(r, 0, 255)}, ${clamp(g, 0, 255)}, ${clamp(b, 0, 255)})`;
}

function project(wx, wy, wz, fov) {
  const dx = wx - player.x;
  const dy = wy - (player.y + player.height * 0.9);
  const dz = wz - player.z;

  const cosy = Math.cos(-player.yaw);
  const siny = Math.sin(-player.yaw);
  const x1 = dx * cosy - dz * siny;
  const z1 = dx * siny + dz * cosy;

  const cosp = Math.cos(-player.pitch);
  const sinp = Math.sin(-player.pitch);
  const y2 = dy * cosp - z1 * sinp;
  const z2 = dy * sinp + z1 * cosp;

  if (z2 <= 0.05) return null;
  const sx = canvas.width / 2 + (x1 / z2) * fov;
  const sy = canvas.height / 2 - (y2 / z2) * fov;
  return { sx, sy, z: z2 };
}

function pushFacesForBox(faces, x, y, z, w, h, d, baseColor) {
  const corners = [
    [x, y, z],
    [x + w, y, z],
    [x + w, y + h, z],
    [x, y + h, z],
    [x, y, z + d],
    [x + w, y, z + d],
    [x + w, y + h, z + d],
    [x, y + h, z + d],
  ];

  const boxFaces = [
    { idxs: [4, 5, 6, 7], shade: 1.0 },
    { idxs: [1, 0, 3, 2], shade: 0.65 },
    { idxs: [5, 1, 2, 6], shade: 0.8 },
    { idxs: [0, 4, 7, 3], shade: 0.75 },
    { idxs: [3, 7, 6, 2], shade: 1.15 },
    { idxs: [0, 1, 5, 4], shade: 0.55 },
  ];

  for (const face of boxFaces) {
    const pts = [];
    let depth = 0;
    let hidden = false;
    for (const id of face.idxs) {
      const c = corners[id];
      const p = project(c[0], c[1], c[2], canvas.height * 0.9);
      if (!p) {
        hidden = true;
        break;
      }
      pts.push(p);
      depth += p.z;
    }
    if (hidden) continue;
    faces.push({ pts, depth: depth / 4, color: shadeHex(baseColor, face.shade), mob: true });
  }
}

function render() {
  ctx.fillStyle = '#7bb2e3';
  ctx.fillRect(0, 0, canvas.width, canvas.height / 2);
  ctx.fillStyle = '#9fcf6b';
  ctx.fillRect(0, canvas.height / 2, canvas.width, canvas.height / 2);

  const faces = [];
  const radius = 20;
  const minX = clamp(Math.floor(player.x) - radius, 0, WORLD_W - 1);
  const maxX = clamp(Math.floor(player.x) + radius, 0, WORLD_W - 1);
  const minY = clamp(Math.floor(player.y) - 8, 0, WORLD_H - 1);
  const maxY = clamp(Math.floor(player.y) + 16, 0, WORLD_H - 1);
  const minZ = clamp(Math.floor(player.z) - radius, 0, WORLD_D - 1);
  const maxZ = clamp(Math.floor(player.z) + radius, 0, WORLD_D - 1);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const block = getBlock(x, y, z);
        if (block === AIR) continue;

        for (const face of FACE_DEFS) {
          const nx = x + face.n[0];
          const ny = y + face.n[1];
          const nz = z + face.n[2];
          if (getBlock(nx, ny, nz) !== AIR) continue;

          const pts = [];
          let depth = 0;
          let hidden = false;
          for (const corner of face.c) {
            const p = project(x + corner[0], y + corner[1], z + corner[2], canvas.height * 0.9);
            if (!p) {
              hidden = true;
              break;
            }
            depth += p.z;
            pts.push(p);
          }
          if (hidden) continue;
          faces.push({ pts, depth: depth / 4, color: shadeHex(COLORS[block], face.shade) });
        }
      }
    }
  }

  for (const mob of mobs) {
    pushFacesForBox(faces, mob.x - 0.35, mob.y, mob.z - 0.35, 0.7, mob.height, 0.7, '#3e1e6d');
  }

  faces.sort((a, b) => b.depth - a.depth);
  for (const f of faces) {
    ctx.beginPath();
    ctx.moveTo(f.pts[0].sx, f.pts[0].sy);
    for (let i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].sx, f.pts[i].sy);
    ctx.closePath();
    ctx.fillStyle = f.color;
    ctx.fill();
  }

  const centerX = canvas.width / 2;
  const centerY = canvas.height / 2;
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX - 8, centerY);
  ctx.lineTo(centerX + 8, centerY);
  ctx.moveTo(centerX, centerY - 8);
  ctx.lineTo(centerX, centerY + 8);
  ctx.stroke();

  const target = findMobInCrosshair();
  const hit = raycast();
  if (target || hit) {
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(centerX - 9, centerY - 9, 18, 18);
  }
}

function updatePlayer(dt) {
  const moveSpeed = keys.has('shift') ? 8.5 : 5.8;
  const forward = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
  const right = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);

  const norm = Math.hypot(forward, right) || 1;
  const fx = (Math.sin(player.yaw) * forward + Math.cos(player.yaw) * right) / norm;
  const fz = (Math.cos(player.yaw) * forward - Math.sin(player.yaw) * right) / norm;

  player.vx = fx * moveSpeed;
  player.vz = fz * moveSpeed;
  player.vy -= 20 * dt;
  if (player.onGround && keys.has(' ')) {
    player.vy = 7.2;
    player.onGround = false;
  }

  const nx = player.x + player.vx * dt;
  if (!collides(nx, player.y, player.z)) player.x = nx;

  const nz = player.z + player.vz * dt;
  if (!collides(player.x, player.y, nz)) player.z = nz;

  const ny = player.y + player.vy * dt;
  if (!collides(player.x, ny, player.z)) {
    player.y = ny;
    player.onGround = false;
  } else {
    if (player.vy < 0) player.onGround = true;
    player.vy = 0;
  }

  player.x = clamp(player.x, 1, WORLD_W - 2);
  player.z = clamp(player.z, 1, WORLD_D - 2);
  player.hitCooldown = Math.max(0, player.hitCooldown - dt);
}

function spawnMobs(count = 8) {
  mobs = [];
  for (let i = 0; i < count; i++) {
    const x = 8 + Math.random() * (WORLD_W - 16);
    const z = 8 + Math.random() * (WORLD_D - 16);
    mobs.push({
      x,
      y: groundYAt(x, z),
      z,
      hp: 30,
      height: 1.7,
      wander: Math.random() * Math.PI * 2,
      attackCooldown: 0,
    });
  }
}

function updateMobs(dt) {
  for (const mob of mobs) {
    const dx = player.x - mob.x;
    const dz = player.z - mob.z;
    const dist = Math.hypot(dx, dz);

    let vx = 0;
    let vz = 0;
    if (dist < 14) {
      vx = (dx / (dist || 1)) * 2.2;
      vz = (dz / (dist || 1)) * 2.2;
    } else {
      mob.wander += (Math.random() - 0.5) * 0.8 * dt;
      vx = Math.sin(mob.wander) * 0.8;
      vz = Math.cos(mob.wander) * 0.8;
    }

    mob.x = clamp(mob.x + vx * dt, 1, WORLD_W - 2);
    mob.z = clamp(mob.z + vz * dt, 1, WORLD_D - 2);
    mob.y = groundYAt(mob.x, mob.z);

    mob.attackCooldown = Math.max(0, mob.attackCooldown - dt);
    if (dist < 1.4 && mob.attackCooldown <= 0 && player.hitCooldown <= 0) {
      player.health = Math.max(0, player.health - 10);
      player.hitCooldown = 0.5;
      mob.attackCooldown = 1.0;
    }
  }

  if (player.health <= 0) {
    player.health = 100;
    player.x = WORLD_W / 2;
    player.z = WORLD_D / 2;
    player.y = groundYAt(player.x, player.z) + 1;
  }
}

function attack() {
  const target = findMobInCrosshair();
  if (!target) return false;
  target.mob.hp -= 15;
  if (target.mob.hp <= 0) {
    kills += 1;
    target.mob.x = 8 + Math.random() * (WORLD_W - 16);
    target.mob.z = 8 + Math.random() * (WORLD_D - 16);
    target.mob.y = groundYAt(target.mob.x, target.mob.z);
    target.mob.hp = 30;
  }
  return true;
}

function updateHud() {
  healthEl.textContent = `❤️ ${player.health}`;
  killsEl.textContent = `☠️ ${kills}`;
  saveStatusEl.textContent = saveStamp;
}

function updateHotbar() {
  hotbarEl.innerHTML = '';
  PLACEABLE.forEach((block, i) => {
    const slot = document.createElement('div');
    slot.className = `slot${selectedBlock === block ? ' active' : ''}`;
    slot.textContent = `${i + 1}:${BLOCK_NAMES[block]}`;
    hotbarEl.appendChild(slot);
  });
}

function saveGame() {
  const save = {
    blocks: Array.from(blocks),
    player: { ...player },
    kills,
    mobs,
    selectedBlock,
    ts: Date.now(),
  };
  localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  saveStamp = `saved ${new Date(save.ts).toLocaleTimeString()}`;
}

function loadGame() {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) {
    saveStamp = 'no save found';
    return;
  }
  const save = JSON.parse(raw);
  blocks.set(save.blocks);
  Object.assign(player, save.player);
  mobs = save.mobs || [];
  kills = save.kills || 0;
  selectedBlock = save.selectedBlock || GRASS;
  saveStamp = `loaded ${new Date().toLocaleTimeString()}`;
  updateHotbar();
}

function newWorld() {
  makeWorld();
  spawnMobs();
  kills = 0;
  player.health = 100;
  player.x = WORLD_W / 2;
  player.z = WORLD_D / 2;
  player.y = groundYAt(player.x, player.z) + 1;
  saveStamp = 'new world';
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.03, (now - last) / 1000);
  last = now;
  updatePlayer(dt);
  updateMobs(dt);
  render();
  updateHud();

  autosaveAt += dt;
  if (autosaveAt >= 10) {
    autosaveAt = 0;
    saveGame();
  }

  requestAnimationFrame(loop);
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

window.addEventListener('resize', resize);
window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  keys.add(key);
  if (e.key === ' ') e.preventDefault();

  if (['1', '2', '3', '4', '5'].includes(e.key)) {
    selectedBlock = PLACEABLE[Number(e.key) - 1];
    updateHotbar();
  }

  if (key === 'k') attack();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

canvas.addEventListener('mousedown', (e) => {
  if (!pointerLocked) {
    canvas.requestPointerLock();
    return;
  }

  if (e.button === 0) {
    if (attack()) return;
    const hit = raycast();
    if (hit) setBlock(hit.hit.x, hit.hit.y, hit.hit.z, AIR);
  } else if (e.button === 2) {
    const hit = raycast();
    if (!hit) return;
    const { x, y, z } = hit.place;
    if (!collides(x + 0.5, y, z + 0.5)) setBlock(x, y, z, selectedBlock);
  }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  overlay.classList.toggle('hidden', pointerLocked);
});

document.addEventListener('mousemove', (e) => {
  if (!pointerLocked) return;
  player.yaw += e.movementX * 0.0028;
  player.pitch = clamp(player.pitch - e.movementY * 0.0022, -1.45, 1.45);
});

document.getElementById('saveBtn').addEventListener('click', saveGame);
document.getElementById('loadBtn').addEventListener('click', loadGame);
document.getElementById('resetBtn').addEventListener('click', newWorld);

newWorld();
loadGame();
updateHotbar();
resize();
loop(last);
