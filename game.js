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
    flash: 0
  };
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
  boss.flash = Math.max(0, boss.flash - dt);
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
  if (player.attack > 0 && !player.attackHit && attackElapsed >= config.attackStart && attackElapsed <= config.attackEnd && overlaps(swordBox(), bossBox())) {
    player.attackHit = true;
    boss.health = Math.max(0, boss.health - config.attackDamage);
    boss.flash = 0.15;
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
  if (boss.attack === "spew" && boss.state !== "idle") {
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
  ctx.fillStyle = "#161914";
  ctx.fillRect(0, CONFIG.world.groundY + 1, canvas.width, canvas.height - CONFIG.world.groundY);
  ctx.fillStyle = "#4e5542";
  ctx.fillRect(0, CONFIG.world.groundY, canvas.width, 1);
  ctx.fillStyle = "#242a20";
  for (let x = 0; x < canvas.width; x += 64) ctx.fillRect(x, CONFIG.world.groundY + 22, 24, 1);
  ctx.imageSmoothingEnabled = false;

  drawDanger(time);
  const bossSprite = currentBossSprite(time);
  ctx.save();
  if (boss.flash > 0) ctx.filter = "brightness(2.5)";
  drawSprite(bossSprite.image, boss.x, CONFIG.world.groundY + 2, 348, 180, bossSprite.flip);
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
  drawHud();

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
