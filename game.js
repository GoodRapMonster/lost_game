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
let effects;
const tintedFrames = new WeakMap();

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
    attackCooldown: 0,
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
    poise: CONFIG.boss.maxPoise,
    reactionTime: 0,
    reactionDirection: 1,
    reactionColor: "#a6bf57",
    hitCount: 0,
    staggerFresh: false
  };
  fightState = "playing";
  effects = { hitPause: 0, shake: 0, shakeDuration: 0, shakeStrength: 0, particles: [], droplets: [], stains: [], numbers: [] };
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

function contactPoint(sword, body, direction) {
  const top = Math.max(sword.y, body.y);
  const bottom = Math.min(sword.y + sword.height, body.y + body.height);
  return {
    x: direction > 0 ? Math.max(sword.x, body.x) : Math.min(sword.x + sword.width, body.x + body.width),
    y: (top + bottom) / 2
  };
}

function startShake(duration, strength) {
  effects.shake = duration;
  effects.shakeDuration = duration;
  effects.shakeStrength = strength;
}

function spawnParticles(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = CONFIG.effects.particleSpeed * (0.4 + Math.random() * 0.6);
    effects.particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - CONFIG.effects.particleSpeed * 0.45,
      life: 0.3 + Math.random() * 0.3,
      size: 2 + Math.floor(Math.random() * 4),
      color
    });
  }
}

function impact(x, y, damage, color) {
  spawnParticles(x, y, color, 12);
  effects.numbers.push({ x, y, damage, color, life: 0.7 });
  effects.hitPause = CONFIG.effects.hitPause;
  startShake(CONFIG.effects.shakeDuration, CONFIG.effects.shakeStrength);
}

function hitBoss(point, damage) {
  boss.reactionTime = CONFIG.boss.reactionDuration;
  boss.reactionDirection = player.facing;
  boss.hitCount++;
  boss.reactionColor = boss.hitCount % 2 ? "#a6bf57" : "#b84d4d";
  effects.numbers.push({ x: point.x, y: point.y, damage, color: "#f5e6a3", life: 0.7 });
  for (let i = 0; i < 10; i++) {
    const speed = CONFIG.effects.fluidSpeed;
    effects.droplets.push({
      x: point.x,
      y: point.y,
      vx: player.facing * speed * (0.35 + Math.random() * 0.65),
      vy: -speed * (0.2 + Math.random() * 0.8),
      size: 4 + Math.floor(Math.random() * 4),
      color: i % 3 === 0 ? "#9b493c" : "#a8ad50"
    });
  }
  if (boss.state !== "stagger") {
    boss.poise = Math.max(0, boss.poise - CONFIG.boss.poiseDamage);
    if (boss.poise === 0 && boss.health > 0) {
      boss.state = "stagger";
      boss.timer = CONFIG.boss.staggerDuration;
      boss.duration = boss.timer;
      boss.staggerFresh = true;
      startShake(CONFIG.effects.staggerShakeDuration, CONFIG.effects.staggerShakeStrength);
    }
  }
}

function updateEffects(dt) {
  effects.shake = Math.max(0, effects.shake - dt);
  for (const particle of effects.particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += CONFIG.effects.particleGravity * dt;
    particle.life -= dt;
  }
  effects.particles = effects.particles.filter(particle => particle.life > 0);
  for (const stain of effects.stains) stain.life -= dt;
  effects.stains = effects.stains.filter(stain => stain.life > 0);
  const airborne = [];
  for (const droplet of effects.droplets) {
    droplet.x += droplet.vx * dt;
    droplet.y += droplet.vy * dt;
    droplet.vy += CONFIG.effects.fluidGravity * dt;
    if (droplet.x < 0 || droplet.x > CONFIG.world.width) continue;
    if (droplet.y >= CONFIG.world.groundY) {
      effects.stains.push({ x: droplet.x, size: droplet.size, color: droplet.color, life: CONFIG.effects.stainDuration });
    } else {
      airborne.push(droplet);
    }
  }
  effects.droplets = airborne;
  for (const number of effects.numbers) {
    number.y -= CONFIG.effects.numberRiseSpeed * dt;
    number.life -= dt;
  }
  effects.numbers = effects.numbers.filter(number => number.life > 0);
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
  if (boss.state === "stagger") {
    if (boss.staggerFresh) {
      boss.staggerFresh = false;
      return;
    }
    boss.timer -= dt;
    if (boss.timer <= 0) {
      boss.state = "idle";
      boss.poise = CONFIG.boss.maxPoise;
      boss.timer = 0.3;
      boss.duration = boss.timer;
    }
    return;
  }
  boss.timer -= dt;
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
        const x = boss.attack === "spew"
          ? boss.x + boss.direction * CONFIG.boss.width / 2
          : boss.zone.x + boss.zone.width / 2;
        spawnParticles(x, CONFIG.world.groundY - 12, "#d4d46b", 20);
        startShake(CONFIG.effects.shakeDuration, CONFIG.effects.shakeStrength);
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
        impact(player.x, player.y - CONFIG.player.height / 2, attack.damage, "#ff9c82");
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
  updateEffects(dt);
  if (fightState !== "playing") {
    pressed.clear();
    return;
  }
  const config = CONFIG.player;
  const direction = Number(held.has("right")) - Number(held.has("left"));
  const grounded = player.y >= CONFIG.world.groundY;
  player.cooldown = Math.max(0, player.cooldown - dt);
  player.dodge = Math.max(0, player.dodge - dt);
  player.attack = Math.max(0, player.attack - dt);
  player.attackCooldown = Math.max(0, player.attackCooldown - dt);
  player.invulnerable = Math.max(0, player.invulnerable - dt);
  player.flash = Math.max(0, player.flash - dt);
  boss.reactionTime = Math.max(0, boss.reactionTime - dt);

  if (direction && player.dodge === 0) player.facing = direction;
  if (pressed.has("jump") && grounded) player.vy = -config.jumpSpeed;
  if (pressed.has("dodge") && player.cooldown === 0) {
    player.dodge = config.dodgeDuration;
    player.cooldown = config.dodgeCooldown;
  }
  if ((held.has("attack") || pressed.has("attack")) && player.attackCooldown === 0) {
    player.attack = config.attackDuration;
    player.attackCooldown = config.attackDuration + config.attackRecovery;
    player.attackHit = false;
  }

  const speed = player.dodge > 0 ? player.facing * config.dodgeSpeed : direction * config.moveSpeed;
  player.x = Math.max(config.width / 2, Math.min(CONFIG.world.width - config.width / 2, player.x + speed * dt));
  player.vy += config.gravity * dt;
  player.y = Math.min(CONFIG.world.groundY, player.y + player.vy * dt);
  if (player.y === CONFIG.world.groundY && player.vy > 0) player.vy = 0;

  const attackElapsed = config.attackDuration - player.attack;
  const sword = swordBox();
  const body = bossBox();
  if (player.attack > 0 && !player.attackHit && attackElapsed >= config.attackStart && attackElapsed <= config.attackEnd && overlaps(sword, body)) {
    player.attackHit = true;
    const damage = Math.min(config.attackDamage, boss.health);
    boss.health -= damage;
    hitBoss(contactPoint(sword, body, player.facing), damage);
    if (boss.health <= CONFIG.boss.maxHealth / 2) boss.phase = 2;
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
  pressed.clear();
}

function drawSprite(image, x, y, width, height, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(image, -width / 2, -height, width, height);
  ctx.restore();
}

function tintedFrame(image, color) {
  let frames = tintedFrames.get(image);
  if (!frames) {
    frames = new Map();
    tintedFrames.set(image, frames);
  }
  if (!frames.has(color)) {
    const frame = document.createElement("canvas");
    frame.width = image.width;
    frame.height = image.height;
    const frameCtx = frame.getContext("2d");
    frameCtx.drawImage(image, 0, 0);
    frameCtx.globalCompositeOperation = "source-in";
    frameCtx.fillStyle = color;
    frameCtx.fillRect(0, 0, frame.width, frame.height);
    frames.set(color, frame);
  }
  return frames.get(color);
}

function bossReactionPose() {
  if (boss.reactionTime <= 0) return { scaleX: 1, scaleY: 1, nudge: 0 };
  const elapsed = CONFIG.boss.reactionDuration - boss.reactionTime;
  const envelope = Math.exp(-9 * elapsed) * (1 - elapsed / CONFIG.boss.reactionDuration);
  const wobble = envelope * Math.cos(elapsed * Math.PI * 20);
  return {
    scaleX: 1 - 0.13 * wobble,
    scaleY: 1 + 0.15 * wobble,
    nudge: boss.reactionDirection * CONFIG.boss.reactionNudge * Math.max(0, 1 - elapsed / CONFIG.boss.nudgeRecovery)
  };
}

function drawBoss(sprite) {
  const pose = bossReactionPose();
  ctx.save();
  ctx.translate(boss.x + pose.nudge, CONFIG.world.groundY + 2);
  if (boss.state === "stagger") {
    const elapsed = CONFIG.boss.staggerDuration - boss.timer;
    const remaining = Math.max(0, boss.timer / CONFIG.boss.staggerDuration);
    ctx.rotate(Math.sin(elapsed * 18) * 0.1 * remaining);
    ctx.scale(1.05, 0.94);
  }
  ctx.scale(pose.scaleX, pose.scaleY);
  const elapsed = CONFIG.boss.reactionDuration - boss.reactionTime;
  if (boss.reactionTime > 0 && elapsed < CONFIG.boss.flashDuration) {
    drawSprite(tintedFrame(sprite.image, "#ffffff"), 0, 0, 348, 180, sprite.flip);
  } else {
    drawSprite(sprite.image, 0, 0, 348, 180, sprite.flip);
    const tintElapsed = elapsed - CONFIG.boss.flashDuration;
    if (boss.reactionTime > 0 && tintElapsed < CONFIG.boss.tintDuration) {
      ctx.globalAlpha = 0.65 * (1 - tintElapsed / CONFIG.boss.tintDuration);
      drawSprite(tintedFrame(sprite.image, boss.reactionColor), 0, 0, 348, 180, sprite.flip);
    }
  }
  ctx.restore();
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
  ctx.textAlign = "left";
  ctx.fillStyle = "#a8a99a";
  ctx.fillText("SWORD", 24, 58);
  ctx.fillStyle = "#303328";
  ctx.fillRect(65, 51, 100, 6);
  ctx.fillStyle = "#d4e287";
  const readiness = 1 - player.attackCooldown / (CONFIG.player.attackDuration + CONFIG.player.attackRecovery);
  ctx.fillRect(65, 51, 100 * Math.max(0, Math.min(1, readiness)), 6);
  ctx.fillStyle = "#a8a99a";
  ctx.fillText(player.attackCooldown > 0 ? "RECOVERING" : "READY", 172, 58);
  if (player.cooldown > 0) {
    ctx.fillText("DODGE RECHARGING", 24, 74);
  }
}

function drawDanger(time) {
  if (boss.state !== "warning" && boss.state !== "active") return;
  const zone = boss.zone;
  const warning = boss.state === "warning";
  ctx.save();
  ctx.fillStyle = warning ? `rgba(255, 91, 77, ${0.14 + 0.07 * (1 + Math.sin(time / 100))})` : "rgba(165, 176, 76, 0.28)";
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

function drawBossSplash(time) {
  if (boss.state !== "active") return;
  const zone = boss.zone;
  ctx.save();
  ctx.beginPath();
  ctx.rect(zone.x, zone.y, zone.width, zone.height);
  ctx.clip();
  if (boss.attack === "slam") {
    drawSprite(sprites.bossSlam[3], boss.x, CONFIG.world.groundY, 310, 60);
  } else if (boss.attack === "eruption") {
    drawSprite(sprites.bossSlam[4], zone.x + zone.width / 2, CONFIG.world.groundY, zone.width, zone.height);
  }
  const ground = CONFIG.world.groundY;
  const columns = 16;
  const step = zone.width / columns;
  ctx.fillStyle = "#889f3f";
  ctx.beginPath();
  ctx.moveTo(zone.x, ground);
  for (let i = 0; i <= columns; i++) {
    const height = 4 + (Math.sin(time / 110 + i * 1.9) + 1) * Math.min(7, zone.height / 8);
    ctx.lineTo(zone.x + i * step, ground - height);
  }
  ctx.lineTo(zone.x + zone.width, ground);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 18; i++) {
    const x = zone.x + ((i * 43 + time * (0.03 + (i % 3) * 0.01)) % zone.width);
    const arc = Math.abs(Math.sin(time / 180 + i * 1.7));
    const y = ground - 8 - arc * zone.height * (boss.attack === "eruption" ? 0.8 : 0.6);
    const size = 3 + (i % 3) * 2;
    ctx.fillStyle = i % 2 ? "#c4d16a" : "#e5e9a1";
    ctx.fillRect(Math.round(x), Math.round(y), size, size);
  }
  ctx.restore();
}

function drawSword() {
  const elapsed = CONFIG.player.attackDuration - player.attack;
  if (player.attack <= 0 || elapsed < CONFIG.player.attackStart || elapsed > CONFIG.player.attackEnd) return;
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.scale(player.facing, 1);
  ctx.strokeStyle = "#d5edec";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(37, -62);
  ctx.quadraticCurveTo(86, -50, 67, -10);
  ctx.stroke();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawEffects() {
  for (const particle of effects.particles) {
    ctx.fillStyle = particle.color;
    ctx.globalAlpha = Math.min(1, particle.life * 4);
    ctx.fillRect(Math.round(particle.x), Math.round(particle.y), particle.size, particle.size);
  }
  ctx.globalAlpha = 1;
  for (const droplet of effects.droplets) {
    ctx.fillStyle = droplet.color;
    ctx.fillRect(Math.round(droplet.x), Math.round(droplet.y), droplet.size, droplet.size + 3);
    ctx.fillStyle = "#dbd988";
    ctx.fillRect(Math.round(droplet.x + 1), Math.round(droplet.y + 1), 2, 2);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "center";
  ctx.font = "bold 15px monospace";
  for (const number of effects.numbers) {
    ctx.globalAlpha = Math.min(1, number.life * 3);
    ctx.fillStyle = number.color;
    ctx.fillText(`-${number.damage}`, number.x, number.y);
  }
  ctx.globalAlpha = 1;
}

function drawStains() {
  for (const stain of effects.stains) {
    ctx.globalAlpha = Math.min(0.8, stain.life);
    ctx.fillStyle = stain.color;
    const x = Math.round(stain.x);
    const y = CONFIG.world.groundY + 2;
    ctx.fillRect(x - stain.size * 2, y + 2, stain.size * 4, 3);
    ctx.fillRect(x - stain.size, y, stain.size * 2, 7);
  }
  ctx.globalAlpha = 1;
}

function currentBossSprite(time) {
  if (boss.attack === "spew" && (boss.state === "warning" || boss.state === "active" || boss.state === "recovery")) {
    let index = 5;
    if (boss.state === "warning") index = Math.min(2, Math.floor((1 - boss.timer / boss.duration) * 3));
    if (boss.state === "active") index = 3 + Math.min(1, Math.floor((1 - boss.timer / boss.duration) * 2));
    return { image: sprites.bossSpew[index], flip: boss.direction < 0 };
  }
  if (boss.attack === "slam" && (boss.state === "warning" || boss.state === "active")) {
    const index = boss.state === "active" ? 2 : Math.min(1, Math.floor((1 - boss.timer / boss.duration) * 2));
    return { image: sprites.bossSlam[index], flip: boss.direction < 0 };
  }
  return { image: sprites.bossIdle[Math.floor(time / 180) % sprites.bossIdle.length], flip: boss.direction > 0 };
}

function render(time) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  if (effects.shake > 0) {
    const strength = effects.shakeStrength * effects.shake / effects.shakeDuration;
    ctx.translate(Math.round((Math.random() * 2 - 1) * strength), Math.round((Math.random() * 2 - 1) * strength));
  }
  ctx.fillStyle = "#161914";
  ctx.fillRect(0, CONFIG.world.groundY + 1, canvas.width, canvas.height - CONFIG.world.groundY);
  ctx.fillStyle = "#4e5542";
  ctx.fillRect(0, CONFIG.world.groundY, canvas.width, 1);
  ctx.fillStyle = "#242a20";
  for (let x = 0; x < canvas.width; x += 64) ctx.fillRect(x, CONFIG.world.groundY + 22, 24, 1);
  ctx.imageSmoothingEnabled = false;

  drawStains();
  drawDanger(time);
  const bossSprite = currentBossSprite(time);
  drawBoss(bossSprite);
  drawBossSplash(time);
  if (boss.state === "stagger") {
    ctx.fillStyle = "#f4d296";
    ctx.textAlign = "center";
    ctx.font = "bold 13px monospace";
    ctx.fillText("STAGGERED", boss.x, CONFIG.world.groundY - 205);
  }

  const animation = animations[player.animation];
  const frameIndex = player.animation === "attack"
    ? Math.min(animation.frames - 1, Math.floor((CONFIG.player.attackDuration - player.attack) * animation.fps))
    : Math.floor(player.animationTime * animation.fps) % animation.frames;
  ctx.save();
  if (player.flash > 0) ctx.filter = "brightness(2.5)";
  if (player.dodge > 0) ctx.globalAlpha = 0.65;
  drawSprite(sprites[player.animation][frameIndex], player.x, player.y + 2, 130, 110, player.facing < 0);
  ctx.restore();
  drawSword();
  drawEffects();

  if (debug) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#75e9d1";
    const body = playerBox();
    ctx.strokeRect(body.x, body.y, body.width, body.height);
    ctx.strokeStyle = "#f59e86";
    const beast = bossBox();
    ctx.strokeRect(beast.x, beast.y, beast.width, beast.height);
    if (player.attack > 0) {
      ctx.strokeStyle = "#fff08d";
      const sword = swordBox();
      ctx.strokeRect(sword.x, sword.y, sword.width, sword.height);
    }
    if (boss.state === "active") {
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
  if (effects.hitPause > 0 && !pressed.has("reset")) {
    effects.hitPause = Math.max(0, effects.hitPause - dt);
  } else {
    update(dt);
  }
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
