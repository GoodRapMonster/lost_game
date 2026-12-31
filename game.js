"use strict";

const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const loading = document.querySelector("#loading");
const debugStatus = document.querySelector("#debug-status");
const result = document.querySelector("#result");
const held = new Set();
const pressed = new Set();
const attackOrder = ["spew", "slam", "eruption"];
const keys = {
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
  Space: "jump", ArrowUp: "jump", KeyW: "jump",
  ShiftLeft: "dodge", ShiftRight: "dodge",
  KeyJ: "attack", KeyH: "debug", KeyR: "reset"
};
const animations = {
  idle: { y: 41, frames: 6, fps: 7 },
  run: { y: 167, frames: 8, fps: 12 },
  attack: { y: 293, frames: 6, fps: 14 },
  jump: { y: 413, frames: 6, fps: 9 }
};

let player;
let boss;
let fightState;
let debug = false;
let sprites;
let previousTime = 0;
let particles = [];
let puddles = [];
let impactRings = [];
let screenShake = { timer: 0, duration: 0, intensity: 0 };
let hitstop = 0;

const tintCanvas = document.createElement("canvas");
const tintCtx = tintCanvas.getContext("2d");
const grossPalette = [
  { fill: "#9db33f", rim: "#3d4616", shine: "#dce89a" },
  { fill: "#7d9132", rim: "#2d3510", shine: "#bdd174" },
  { fill: "#c2b862", rim: "#4d461f", shine: "#efe9a8" },
  { fill: "#a83c40", rim: "#421518", shine: "#df8485" },
  { fill: "#c15956", rim: "#4c1d1c", shine: "#efb0ad" },
  { fill: "#697928", rim: "#242b0d", shine: "#a4b856" }
];

function reset() {
  player = {
    x: CONFIG.player.startX,
    y: CONFIG.world.groundY,
    health: CONFIG.player.maxHealth,
    vy: 0,
    facing: 1,
    dodge: 0,
    cooldown: 0,
    attack: 0,
    attackHit: false,
    invulnerable: 0,
    flash: 0,
    animation: "idle",
    animationTime: 0
  };
  boss = {
    x: CONFIG.boss.startX,
    health: CONFIG.boss.maxHealth,
    phase: 1,
    state: "idle",
    timer: CONFIG.boss.openingDelay,
    duration: CONFIG.boss.openingDelay,
    nextAttack: 0,
    attack: null,
    direction: -1,
    zone: null,
    hitPlayer: false,
    scaleX: 1,
    scaleY: 1,
    scaleXV: 0,
    scaleYV: 0,
    wobbleTimer: 0,
    knockbackX: 0,
    knockbackStart: 0,
    knockbackTimer: 0,
    flashTimer: 0,
    tintTimer: 0,
    poise: CONFIG.boss.hitReaction.poise.max,
    poiseRegenTimer: 0,
    staggerTilt: 0,
    hitDir: 1
  };
  particles = [];
  puddles = [];
  impactRings = [];
  screenShake = { timer: 0, duration: 0, intensity: 0 };
  hitstop = 0;
  fightState = "playing";
  held.clear();
  pressed.clear();
  result.hidden = true;
}

function setControl(control, down) {
  if (down) {
    if (!held.has(control)) pressed.add(control);
    held.add(control);
  } else {
    held.delete(control);
  }
}

window.addEventListener("keydown", event => {
  const control = keys[event.code];
  if (!control) return;
  event.preventDefault();
  setControl(control, true);
});
window.addEventListener("keyup", event => {
  const control = keys[event.code];
  if (control) {
    event.preventDefault();
    setControl(control, false);
  }
});
window.addEventListener("blur", () => {
  held.clear();
  pressed.clear();
});
document.querySelectorAll("[data-control]").forEach(button => {
  button.addEventListener("pointerdown", event => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    setControl(button.dataset.control, true);
  });
  document.querySelector("#restart").addEventListener("click", reset);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, () => setControl(button.dataset.control, false));
  }
});

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}.`));
    image.src = src;
  });
}

function cutFrame(image, x, y, width, height, background) {
  const frame = document.createElement("canvas");
  frame.width = width;
  frame.height = height;
  const frameCtx = frame.getContext("2d", { willReadFrequently: true });
  frameCtx.drawImage(image, x, y, width, height, 0, 0, width, height);
  const pixels = frameCtx.getImageData(0, 0, width, height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const r = pixels.data[i];
    const g = pixels.data[i + 1];
    const b = pixels.data[i + 2];
    const isBackground = background === "light"
      ? r > 145 && g > 145 && b > 145 && Math.max(r, g, b) - Math.min(r, g, b) < 40
      : g > r && b > r;
    if (isBackground) pixels.data[i + 3] = 0;
  }
  frameCtx.putImageData(pixels, 0, 0);

  const outlined = document.createElement("canvas");
  outlined.width = width + 4;
  outlined.height = height + 4;
  const outlineCtx = outlined.getContext("2d");
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) outlineCtx.drawImage(frame, 2 + dx, 2 + dy);
  }
  outlineCtx.globalCompositeOperation = "source-in";
  outlineCtx.fillStyle = "#f4f4e9";
  outlineCtx.fillRect(0, 0, outlined.width, outlined.height);
  outlineCtx.globalCompositeOperation = "source-over";
  outlineCtx.drawImage(frame, 2, 2);
  return outlined;
}

async function prepareSprites() {
  const [knight, boss] = await Promise.all([
    loadImage("assets/knight_mc.png"),
    loadImage("assets/boss.png")
  ]);
  const result = {};
  for (const [name, animation] of Object.entries(animations)) {
    result[name] = Array.from({ length: animation.frames }, (_, i) =>
      cutFrame(knight, 272 + i * 100, animation.y, 100, 85, "light")
    );
  }
  result.bossIdle = Array.from({ length: 6 }, (_, i) =>
    cutFrame(boss, 19 + i * 218, 183, 218, 113, "dark")
  );
  result.bossSpew = Array.from({ length: 6 }, (_, i) =>
    cutFrame(boss, 19 + i * 218, 330, 218, 113, "dark")
  );
  result.bossSlam = Array.from({ length: 7 }, (_, i) =>
    cutFrame(boss, Math.round(19 + i * 1306 / 7), 477, 187, 113, "dark")
  );
  result.bossStagger = [
    cutFrame(boss, 19, 624, 164, 113, "dark"),
    cutFrame(boss, 183, 624, 164, 113, "dark"),
    cutFrame(boss, 348, 624, 164, 113, "dark")
  ];
  return result;
}

function playerBox() {
  return { x: player.x - CONFIG.player.width / 2, y: player.y - CONFIG.player.height, width: CONFIG.player.width, height: CONFIG.player.height };
}

function bossBox() {
  return { x: boss.x - CONFIG.boss.width / 2, y: CONFIG.world.groundY - CONFIG.boss.height, width: CONFIG.boss.width, height: CONFIG.boss.height };
}

function swordBox() {
  const width = CONFIG.player.attackRange;
  return { x: player.facing > 0 ? player.x : player.x - width, y: player.y - 62, width, height: 54 };
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getHitContactPoint(sword, beast) {
  const ix0 = Math.max(sword.x, beast.x);
  const ix1 = Math.min(sword.x + sword.width, beast.x + beast.width);
  const iy0 = Math.max(sword.y, beast.y);
  const iy1 = Math.min(sword.y + sword.height, beast.y + beast.height);
  const hitX = player.facing > 0 ? Math.min(ix1, ix0 + 8) : Math.max(ix0, ix1 - 8);
  const hitY = clamp((iy0 + iy1) * 0.5, beast.y + 12, beast.y + beast.height - 14);
  return { x: hitX, y: hitY };
}

function spawnPuddle(x, swatch, baseRadius) {
  const pCfg = CONFIG.boss.hitReaction.particles;
  const jitterY = 1 + Math.random() * 11;
  puddles.push({
    x: clamp(x, 8, CONFIG.world.width - 8),
    y: CONFIG.world.groundY + jitterY,
    rx: baseRadius * (1.75 + Math.random() * 0.9),
    ry: 2.2 + Math.random() * 2.2,
    lobeOffset: (Math.random() - 0.5) * baseRadius * 2.6,
    lobeScale: 0.45 + Math.random() * 0.45,
    speckOffset: (Math.random() - 0.5) * baseRadius * 4.2,
    swatch,
    life: pCfg.puddleDuration,
    maxLife: pCfg.puddleDuration
  });
  if (puddles.length > pCfg.maxPuddles) {
    puddles.splice(0, puddles.length - pCfg.maxPuddles);
  }
}

function spawnGrossParticles(x, y, dir, count, speedScale = 1) {
  for (let i = 0; i < count; i++) {
    const swatch = grossPalette[Math.floor(Math.random() * grossPalette.length)];
    const spread = Math.random();
    const isBackSpray = i === 0 && Math.random() < 0.25;
    const vxDir = isBackSpray ? -dir : dir;
    const vx = vxDir * (55 + spread * 215) * speedScale + (Math.random() - 0.5) * 70;
    const vy = -(115 + Math.random() * 255) * speedScale;
    const radius = 3.2 + Math.random() * 3.8;
    particles.push({
      x: x + (Math.random() - 0.5) * 10,
      y: y + (Math.random() - 0.5) * 18,
      vx,
      vy,
      radius,
      swatch,
      life: 1.8,
      wobblePhase: Math.random() * Math.PI * 2
    });
  }
}

function triggerPoiseBreak(contact, dir) {
  const pCfg = CONFIG.boss.hitReaction.poise;
  boss.state = "stagger";
  boss.duration = pCfg.staggerDuration;
  boss.timer = pCfg.staggerDuration;
  boss.attack = null;
  boss.zone = null;
  boss.hitPlayer = false;
  boss.hitDir = dir;
  boss.poise = 0;
  boss.staggerTilt = dir * 0.14;

  // Dramatic collapse squash & heave on poise break
  boss.scaleX = 1.28;
  boss.scaleY = 0.72;
  boss.scaleXV = 1.2;
  boss.scaleYV = -1.6;
  boss.wobbleTimer = 0.55;

  screenShake = {
    timer: pCfg.shakeDuration,
    duration: pCfg.shakeDuration,
    intensity: pCfg.shakeIntensity
  };
  hitstop = pCfg.hitstop;

  spawnGrossParticles(contact.x, contact.y, dir, 18 + Math.floor(Math.random() * 5), 1.3);
  impactRings.push({ x: contact.x, y: contact.y, radius: 10, maxRadius: 110, life: 0.36, maxLife: 0.36 });
}

function triggerBossHit(contact) {
  const rx = CONFIG.boss.hitReaction;
  const dir = player.x <= boss.x ? 1 : -1;
  boss.hitDir = dir;

  // 1. Fleshy Wobble (damped spring oscillation + tiny 4px visual knockback)
  const wobble = rx.wobble;
  boss.scaleX = clamp(wobble.scaleX + (boss.scaleX - 1) * 0.25, 0.7, 1.3);
  boss.scaleY = clamp(wobble.scaleY + (boss.scaleY - 1) * 0.25, 0.72, 1.34);
  boss.scaleXV = wobble.scaleXV;
  boss.scaleYV = wobble.scaleYV;
  boss.wobbleTimer = wobble.duration;
  boss.knockbackStart = dir * wobble.knockbackPixels;
  boss.knockbackX = boss.knockbackStart;
  boss.knockbackTimer = wobble.knockbackDuration;

  // 2. Color & Flash (0.06s solid white, then sickly green/red tint fade)
  boss.flashTimer = rx.flash.whiteDuration;
  boss.tintTimer = rx.flash.tintDuration;

  // 3. Gross Impact Particles (8-12 viscous droplets splattering away from blade)
  const count = rx.particles.minCount + Math.floor(Math.random() * (rx.particles.maxCount - rx.particles.minCount + 1));
  spawnGrossParticles(contact.x, contact.y, dir, count, 1);

  // 4. Hidden Poise Meter -> only interrupt with 1.2s stagger + heavy screen shake at 0
  if (boss.state !== "stagger" && boss.health > 0) {
    boss.poise = Math.max(0, boss.poise - rx.poise.damagePerHit);
    boss.poiseRegenTimer = rx.poise.regenDelay;
    if (boss.poise <= 0) {
      triggerPoiseBreak(contact, dir);
    }
  }
}

function updateBossReactions(dt) {
  const rx = CONFIG.boss.hitReaction;
  const wobble = rx.wobble;

  // Sub-stepped damped spring oscillation for scaleX / scaleY
  if (boss.wobbleTimer > 0) {
    boss.wobbleTimer = Math.max(0, boss.wobbleTimer - dt);
    const steps = 4;
    const stepDt = dt / steps;
    for (let i = 0; i < steps; i++) {
      const ax = -wobble.stiffness * (boss.scaleX - 1) - wobble.damping * boss.scaleXV;
      const ay = -wobble.stiffness * (boss.scaleY - 1) - wobble.damping * boss.scaleYV;
      boss.scaleXV += ax * stepDt;
      boss.scaleYV += ay * stepDt;
      boss.scaleX = clamp(boss.scaleX + boss.scaleXV * stepDt, 0.66, 1.36);
      boss.scaleY = clamp(boss.scaleY + boss.scaleYV * stepDt, 0.66, 1.38);
    }
    if (boss.wobbleTimer === 0) {
      boss.scaleX = 1;
      boss.scaleY = 1;
      boss.scaleXV = 0;
      boss.scaleYV = 0;
    }
  }

  // Quick 4-pixel knockback nudge recovery (visual only; hyper-armor preserves movement)
  if (boss.knockbackTimer > 0) {
    boss.knockbackTimer = Math.max(0, boss.knockbackTimer - dt);
    const t = 1 - boss.knockbackTimer / wobble.knockbackDuration;
    boss.knockbackX = boss.knockbackStart * (1 - t) * (1 - t);
    if (boss.knockbackTimer === 0) boss.knockbackX = 0;
  }

  // Flash sequence: solid white first, then sickly green/red tint fade
  if (boss.flashTimer > 0) {
    boss.flashTimer = Math.max(0, boss.flashTimer - dt);
  } else if (boss.tintTimer > 0) {
    boss.tintTimer = Math.max(0, boss.tintTimer - dt);
  }

  // Hidden poise recovery when not staggered
  if (boss.state !== "stagger") {
    if (boss.poiseRegenTimer > 0) {
      boss.poiseRegenTimer = Math.max(0, boss.poiseRegenTimer - dt);
    } else if (boss.poise < rx.poise.max) {
      boss.poise = Math.min(rx.poise.max, boss.poise + rx.poise.regenRate * dt);
    }
    boss.staggerTilt *= Math.exp(-16 * dt);
    if (Math.abs(boss.staggerTilt) < 0.001) boss.staggerTilt = 0;
  }
}

function updateParticles(dt) {
  const gravity = CONFIG.boss.hitReaction.particles.gravity;
  const groundLine = CONFIG.world.groundY + 1;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    p.vy += gravity * dt;
    p.vx *= Math.max(0, 1 - 0.75 * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.y >= groundLine && p.vy > 0) {
      spawnPuddle(p.x, p.swatch, p.radius);
      particles.splice(i, 1);
      continue;
    }
    if (p.life <= 0 || p.x < -30 || p.x > CONFIG.world.width + 30) {
      particles.splice(i, 1);
    }
  }
  for (let i = puddles.length - 1; i >= 0; i--) {
    puddles[i].life -= dt;
    if (puddles[i].life <= 0) puddles.splice(i, 1);
  }
  for (let i = impactRings.length - 1; i >= 0; i--) {
    const ring = impactRings[i];
    ring.life -= dt;
    const t = 1 - ring.life / ring.maxLife;
    ring.radius = 10 + (ring.maxRadius - 10) * (1 - (1 - t) * (1 - t));
    if (ring.life <= 0) impactRings.splice(i, 1);
  }
}

function finish(won) {
  fightState = won ? "won" : "lost";
  document.querySelector("#result-label").textContent = won ? "THE HOLLOW FALLS SILENT" : "THE HOLLOW CLAIMS ANOTHER";
  document.querySelector("#result-title").textContent = won ? "Beast vanquished." : "You fell.";
  document.querySelector("#result-message").textContent = won ? "Not bad for a little knight." : "Learn its rhythm. Find your opening.";
  result.hidden = false;
  held.clear();
}

function beginAttack() {
  boss.attack = attackOrder[boss.nextAttack % attackOrder.length];
  boss.nextAttack++;
  boss.direction = player.x < boss.x ? -1 : 1;
  boss.hitPlayer = false;
  const attack = CONFIG.boss.attacks[boss.attack];
  let x;
  if (boss.attack === "spew") {
    x = boss.direction < 0 ? boss.x - CONFIG.boss.width / 2 - attack.range : boss.x + CONFIG.boss.width / 2;
  } else if (boss.attack === "slam") {
    x = boss.x - attack.range / 2;
  } else {
    x = Math.max(0, Math.min(CONFIG.world.width - attack.range, player.x - attack.range / 2));
  }
  boss.zone = { x, y: CONFIG.world.groundY - attack.height, width: attack.range, height: attack.height };
  boss.state = "warning";
  boss.duration = attack.warning * (boss.phase === 2 ? CONFIG.boss.phaseTwoTiming : 1);
  boss.timer = boss.duration;
}

function updateBoss(dt) {
  updateBossReactions(dt);
  boss.timer -= dt;
  if (boss.state === "stagger") {
    const progress = 1 - Math.max(0, boss.timer) / boss.duration;
    const tremor = Math.sin(progress * 52) * (1 - progress) * 0.035;
    boss.staggerTilt = boss.hitDir * (0.11 * (1 - progress * 0.65)) + tremor;
    if (boss.timer <= 0) {
      boss.state = "idle";
      boss.timer = 0.35;
      boss.duration = boss.timer;
      boss.poise = CONFIG.boss.hitReaction.poise.max;
      boss.poiseRegenTimer = 0;
      boss.scaleX = 0.92;
      boss.scaleY = 1.1;
      boss.wobbleTimer = 0.25;
    }
    return;
  }
  if (boss.state === "idle") {
    const distance = player.x - boss.x;
    boss.direction = distance < 0 ? -1 : 1;
    if (Math.abs(distance) > 160) {
      const speed = boss.phase === 2 ? CONFIG.boss.phaseTwoSpeed : CONFIG.boss.moveSpeed;
      boss.x += Math.sign(distance) * Math.min(speed * dt, Math.abs(distance) - 160);
    }
    if (boss.timer <= 0) beginAttack();
  } else {
    const attack = CONFIG.boss.attacks[boss.attack];
    if (boss.timer <= 0) {
      if (boss.state === "warning") {
        boss.state = "active";
        boss.timer = attack.active;
        boss.duration = attack.active;
      } else if (boss.state === "active") {
        boss.state = "recovery";
        boss.duration = attack.recovery * (boss.phase === 2 ? CONFIG.boss.phaseTwoTiming : 1);
        boss.timer = boss.duration;
      } else {
        boss.state = "idle";
        boss.timer = 0.3;
        boss.duration = boss.timer;
      }
    }
    if (boss.state === "active" && !boss.hitPlayer && overlaps(playerBox(), boss.zone)) {
      if (player.dodge === 0 && player.invulnerable === 0) {
        boss.hitPlayer = true;
        player.health = Math.max(0, player.health - attack.damage);
        player.invulnerable = CONFIG.player.invulnerability;
        player.flash = 0.2;
        if (player.health === 0) finish(false);
      }
    }
  }
}

function update(dt) {
  if (pressed.has("reset")) {
    reset();
    return;
  }
  if (pressed.has("debug")) {
    debug = !debug;
    debugStatus.textContent = debug ? "HITBOXES ON" : "HITBOXES OFF";
  }
  if (fightState !== "playing") {
    pressed.clear();
    return;
  }
  if (screenShake.timer > 0) {
    screenShake.timer = Math.max(0, screenShake.timer - dt);
  }
  if (hitstop > 0) {
    hitstop = Math.max(0, hitstop - dt);
    updateParticles(dt * 0.25);
    pressed.clear();
    return;
  }

  const config = CONFIG.player;
  const direction = Number(held.has("right")) - Number(held.has("left"));
  const grounded = player.y >= CONFIG.world.groundY;
  player.cooldown = Math.max(0, player.cooldown - dt);
  player.dodge = Math.max(0, player.dodge - dt);
  player.attack = Math.max(0, player.attack - dt);
  player.invulnerable = Math.max(0, player.invulnerable - dt);
  player.flash = Math.max(0, player.flash - dt);

  if (direction && player.dodge === 0) player.facing = direction;
  if (pressed.has("jump") && grounded) player.vy = -config.jumpSpeed;
  if (pressed.has("dodge") && player.cooldown === 0) {
    player.dodge = config.dodgeDuration;
    player.cooldown = config.dodgeCooldown;
  }
  if ((held.has("attack") || pressed.has("attack")) && player.attack === 0) {
    player.attack = config.attackDuration;
    player.attackHit = false;
  }

  const speed = player.dodge > 0 ? player.facing * config.dodgeSpeed : direction * config.moveSpeed;
  player.x = Math.max(config.width / 2, Math.min(CONFIG.world.width - config.width / 2, player.x + speed * dt));
  player.vy += config.gravity * dt;
  player.y = Math.min(CONFIG.world.groundY, player.y + player.vy * dt);
  if (player.y === CONFIG.world.groundY && player.vy > 0) player.vy = 0;

  const attackElapsed = config.attackDuration - player.attack;
  const beast = bossBox();
  const sword = swordBox();
  if (player.attack > 0 && !player.attackHit && attackElapsed >= config.attackStart && attackElapsed <= config.attackEnd && overlaps(sword, beast)) {
    player.attackHit = true;
    const contact = getHitContactPoint(sword, beast);
    boss.health = Math.max(0, boss.health - config.attackDamage);
    if (boss.health <= CONFIG.boss.maxHealth / 2) boss.phase = 2;
    triggerBossHit(contact);
    if (boss.health === 0) {
      finish(true);
      pressed.clear();
      return;
    }
  }

  const animation = player.attack > 0 ? "attack" : player.y < CONFIG.world.groundY ? "jump" : direction || player.dodge > 0 ? "run" : "idle";
  if (animation !== player.animation) {
    player.animation = animation;
    player.animationTime = 0;
  } else {
    player.animationTime += dt;
  }
  updateBoss(dt);
  updateParticles(dt);
  pressed.clear();
}

function drawSprite(image, x, y, width, height, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(image, -width / 2, -height, width, height);
  ctx.restore();
}

function makeSilhouette(image, color) {
  if (tintCanvas.width !== image.width || tintCanvas.height !== image.height) {
    tintCanvas.width = image.width;
    tintCanvas.height = image.height;
  } else {
    tintCtx.clearRect(0, 0, tintCanvas.width, tintCanvas.height);
  }
  tintCtx.globalCompositeOperation = "source-over";
  tintCtx.drawImage(image, 0, 0);
  tintCtx.globalCompositeOperation = "source-in";
  tintCtx.fillStyle = color;
  tintCtx.fillRect(0, 0, tintCanvas.width, tintCanvas.height);
  tintCtx.globalCompositeOperation = "source-over";
  return tintCanvas;
}

function drawPuddles() {
  for (const p of puddles) {
    const ratio = p.life / p.maxLife;
    const alpha = ratio > 0.35 ? 0.88 : (ratio / 0.35) * 0.88;
    const dryScale = 0.82 + 0.18 * Math.min(1, ratio / 0.35);
    ctx.save();
    ctx.globalAlpha = alpha;
    // Dark rim
    ctx.fillStyle = p.swatch.rim;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx * dryScale + 1.2, p.ry * dryScale + 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    // Main viscous pool
    ctx.fillStyle = p.swatch.fill;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx * dryScale, p.ry * dryScale, 0, 0, Math.PI * 2);
    ctx.fill();
    // Secondary organic splatter lobe
    ctx.beginPath();
    ctx.ellipse(p.x + p.lobeOffset, p.y + 1, p.rx * p.lobeScale * dryScale, p.ry * 0.72 * dryScale, 0, 0, Math.PI * 2);
    ctx.fill();
    // Tiny stray drop
    ctx.fillRect(Math.round(p.x + p.speckOffset), Math.round(p.y - 1), 2, 2);
    // Wet glossy sheen
    if (ratio > 0.25) {
      ctx.globalAlpha = alpha * 0.65;
      ctx.fillStyle = p.swatch.shine;
      ctx.beginPath();
      ctx.ellipse(p.x - p.rx * 0.25, p.y - p.ry * 0.28, Math.max(1.5, p.rx * 0.3), Math.max(0.9, p.ry * 0.32), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of particles) {
    const angle = Math.atan2(p.vy, p.vx);
    const speed = Math.hypot(p.vx, p.vy);
    const stretch = clamp(1 + speed / 340, 1, 2.25);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    // Dark outline for gross thick goo readability
    ctx.fillStyle = p.swatch.rim;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.radius * stretch + 1.2, p.radius * 0.78 + 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    // Main viscous droplet body
    ctx.fillStyle = p.swatch.fill;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.radius * stretch, p.radius * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wet specular glint
    ctx.fillStyle = p.swatch.shine;
    ctx.beginPath();
    ctx.ellipse(p.radius * 0.22, -p.radius * 0.24, Math.max(1, p.radius * 0.32), Math.max(0.8, p.radius * 0.22), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const ring of impactRings) {
    const alpha = Math.max(0, ring.life / ring.maxLife);
    ctx.save();
    ctx.strokeStyle = `rgba(225, 240, 150, ${alpha * 0.85})`;
    ctx.lineWidth = 4 * alpha + 1;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawBar(x, y, width, current, maximum, color) {
  ctx.fillStyle = "#272822";
  ctx.fillRect(x, y, width, 9);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width * current / maximum, 9);
  ctx.strokeStyle = "#55594a";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, width - 1, 8);
}

function drawHud() {
  ctx.textBaseline = "alphabetic";
  ctx.font = "bold 12px monospace";
  ctx.fillStyle = "#e7ead7";
  ctx.textAlign = "left";
  ctx.fillText("THE KNIGHT", 24, 23);
  ctx.textAlign = "right";
  ctx.fillText(`${player.health} / ${CONFIG.player.maxHealth}`, 276, 23);
  drawBar(24, 31, 252, player.health, CONFIG.player.maxHealth, "#d4e287");

  ctx.textAlign = "left";
  ctx.fillStyle = "#e7ead7";
  ctx.fillText("THE HOLLOW BEAST", 432, 23);
  ctx.textAlign = "right";
  ctx.fillText(`${boss.health} / ${CONFIG.boss.maxHealth}`, 936, 23);
  drawBar(432, 31, 504, boss.health, CONFIG.boss.maxHealth, boss.phase === 2 ? "#e77762" : "#b28c65");
  ctx.fillStyle = boss.phase === 2 ? "#f8a18e" : "#a8a99a";
  ctx.font = "10px monospace";
  ctx.fillText(boss.phase === 2 ? "PHASE 02  /  ENRAGED" : "PHASE 01", 936, 58);
  if (player.cooldown > 0) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#a8a99a";
    ctx.fillText("DODGE RECHARGING", 24, 58);
  }
}

function drawDanger(time) {
  if (boss.state === "stagger") {
    const pulse = 0.72 + 0.28 * Math.sin(time / 65);
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold 16px monospace";
    ctx.fillStyle = `rgba(222, 238, 128, ${pulse})`;
    ctx.fillText("STAGGERED!", CONFIG.world.width / 2, 88);
    ctx.restore();
    return;
  }
  if (boss.state !== "warning" && boss.state !== "active") return;
  const zone = boss.zone;
  const warning = boss.state === "warning";
  ctx.save();
  ctx.fillStyle = warning ? `rgba(255, 91, 77, ${0.14 + 0.07 * (1 + Math.sin(time / 100))})` : "rgba(242, 113, 66, 0.65)";
  ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
  ctx.strokeStyle = warning ? "#ff8e79" : "#ffd08b";
  ctx.lineWidth = 2;
  if (warning) ctx.setLineDash([8, 6]);
  ctx.strokeRect(zone.x, zone.y, zone.width, zone.height);
  ctx.setLineDash([]);
  ctx.textAlign = "center";
  ctx.font = "bold 15px monospace";
  ctx.fillStyle = warning ? "#ffad9a" : "#ffe0ae";
  ctx.fillText(warning ? `! ${CONFIG.boss.attacks[boss.attack].name} !` : CONFIG.boss.attacks[boss.attack].name, CONFIG.world.width / 2, 88);
  if (warning) {
    ctx.fillStyle = "#492b28";
    ctx.fillRect(CONFIG.world.width / 2 - 75, 96, 150, 4);
    ctx.fillStyle = "#ff9d85";
    ctx.fillRect(CONFIG.world.width / 2 - 75, 96, 150 * (1 - boss.timer / boss.duration), 4);
  }
  ctx.restore();
}

function currentBossSprite(time) {
  if (boss.state === "stagger") {
    const progress = 1 - Math.max(0, boss.timer) / boss.duration;
    let index = 1;
    if (progress < 0.16) index = 0;
    else if (progress < 0.76) index = Math.min(2, 1 + Math.floor((progress - 0.16) / 0.3));
    else index = 1;
    return { image: sprites.bossStagger[index], flip: boss.direction > 0, width: 264, height: 180 };
  }
  if (boss.attack === "spew" && boss.state !== "idle") {
    let index = 5;
    if (boss.state === "warning") index = Math.min(2, Math.floor((1 - boss.timer / boss.duration) * 3));
    if (boss.state === "active") index = 3 + Math.min(1, Math.floor((1 - boss.timer / boss.duration) * 2));
    return { image: sprites.bossSpew[index], flip: boss.direction < 0, width: 348, height: 180 };
  }
  if (boss.attack === "slam" && (boss.state === "warning" || boss.state === "active")) {
    const index = boss.state === "active" ? 2 : Math.min(1, Math.floor((1 - boss.timer / boss.duration) * 2));
    return { image: sprites.bossSlam[index], flip: boss.direction < 0, width: 348, height: 180 };
  }
  return { image: sprites.bossIdle[Math.floor(time / 180) % sprites.bossIdle.length], flip: boss.direction > 0, width: 348, height: 180 };
}

function render(time) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Heavy screen shake on poise break
  let shakeX = 0;
  let shakeY = 0;
  if (screenShake.timer > 0) {
    const decay = screenShake.timer / screenShake.duration;
    const magnitude = screenShake.intensity * decay * decay;
    shakeX = (Math.random() * 2 - 1) * magnitude;
    shakeY = (Math.random() * 2 - 1) * magnitude;
  }

  ctx.save();
  ctx.translate(shakeX, shakeY);
  ctx.fillStyle = "#161914";
  ctx.fillRect(-20, CONFIG.world.groundY + 1, canvas.width + 40, canvas.height - CONFIG.world.groundY + 20);
  ctx.fillStyle = "#4e5542";
  ctx.fillRect(-20, CONFIG.world.groundY, canvas.width + 40, 1);
  ctx.fillStyle = "#242a20";
  for (let x = 0; x < canvas.width; x += 64) ctx.fillRect(x, CONFIG.world.groundY + 22, 24, 1);
  ctx.imageSmoothingEnabled = false;

  drawPuddles();
  drawDanger(time);

  // Draw boss with bottom-center fleshy wobble, 4px knockback nudge, and stagger tilt
  const bossSprite = currentBossSprite(time);
  const drawW = bossSprite.width;
  const drawH = bossSprite.height;
  ctx.save();
  ctx.translate(boss.x + boss.knockbackX, CONFIG.world.groundY + 2);
  if (boss.staggerTilt !== 0) ctx.rotate(boss.staggerTilt);
  ctx.scale(boss.scaleX, boss.scaleY);
  if (bossSprite.flip) ctx.scale(-1, 1);
  ctx.drawImage(bossSprite.image, -drawW / 2, -drawH, drawW, drawH);

  // 2. Solid white flash for 0.06s, followed by sickly green/red tint fade
  if (boss.flashTimer > 0) {
    const whiteSilhouette = makeSilhouette(bossSprite.image, "#ffffff");
    ctx.drawImage(whiteSilhouette, -drawW / 2, -drawH, drawW, drawH);
  } else if (boss.tintTimer > 0) {
    const tintDuration = CONFIG.boss.hitReaction.flash.tintDuration;
    const progress = 1 - boss.tintTimer / tintDuration;
    const r = Math.round(196 + (116 - 196) * progress);
    const g = Math.round(48 + (182 - 48) * progress);
    const b = Math.round(44 + (38 - 44) * progress);
    const tintSilhouette = makeSilhouette(bossSprite.image, `rgb(${r}, ${g}, ${b})`);
    ctx.globalAlpha = 0.62 * (1 - progress);
    ctx.drawImage(tintSilhouette, -drawW / 2, -drawH, drawW, drawH);
  } else if (boss.state === "stagger") {
    const bruiseAlpha = 0.2 + 0.14 * Math.sin(time / 70);
    const bruiseSilhouette = makeSilhouette(bossSprite.image, "#7ea632");
    ctx.globalAlpha = bruiseAlpha;
    ctx.drawImage(bruiseSilhouette, -drawW / 2, -drawH, drawW, drawH);
  }
  ctx.restore();

  const animation = animations[player.animation];
  const frameIndex = player.animation === "attack"
    ? Math.min(animation.frames - 1, Math.floor((CONFIG.player.attackDuration - player.attack) * animation.fps))
    : Math.floor(player.animationTime * animation.fps) % animation.frames;
  ctx.save();
  if (player.flash > 0) ctx.filter = "brightness(2.5)";
  if (player.dodge > 0) ctx.globalAlpha = 0.65;
  drawSprite(sprites[player.animation][frameIndex], player.x, player.y + 2, 130, 110, player.facing < 0);
  ctx.restore();

  drawParticles();

  if (debug) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#75e9d1";
    const body = playerBox();
    ctx.strokeRect(body.x, body.y, body.width, body.height);
    ctx.strokeStyle = boss.state === "stagger" ? "#d9f06e" : "#f59e86";
    const beast = bossBox();
    ctx.strokeRect(beast.x, beast.y, beast.width, beast.height);
    ctx.font = "11px monospace";
    ctx.fillStyle = "#e8f29e";
    ctx.textAlign = "center";
    ctx.fillText(`POISE ${Math.round(boss.poise)}/${CONFIG.boss.hitReaction.poise.max}`, beast.x + beast.width / 2, beast.y - 8);
    if (player.attack > 0) {
      ctx.strokeStyle = "#fff08d";
      const sword = swordBox();
      ctx.strokeRect(sword.x, sword.y, sword.width, sword.height);
    }
    if (boss.state === "active" && boss.zone) {
      ctx.strokeStyle = "#ff4f52";
      ctx.strokeRect(boss.zone.x, boss.zone.y, boss.zone.width, boss.zone.height);
    }
  }
  ctx.restore();

  drawHud();
}

function tick(time) {
  const dt = previousTime ? Math.min((time - previousTime) / 1000, 0.05) : 0;
  previousTime = time;
  update(dt);
  render(time);
  requestAnimationFrame(tick);
}

reset();
prepareSprites().then(result => {
  sprites = result;
  loading.hidden = true;
  requestAnimationFrame(tick);
}).catch(error => {
  console.error(error);
  loading.classList.add("error");
  loading.textContent = "Could not prepare the sprites. Start the local server as described in README.md and reload.";
});
