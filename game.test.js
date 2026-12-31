"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function game() {
  const canvas = { getContext: () => ({}) };
  const elements = new Map([
    ["#game", canvas],
    ["#loading", {}],
    ["#debug-status", {}],
    ["#result", {}]
  ]);
  const context = vm.createContext({
    console,
    document: {
      querySelector: selector => elements.get(selector),
      querySelectorAll: () => []
    },
    window: { addEventListener() {} },
    Image: class {},
    requestAnimationFrame() {}
  });
  const config = fs.readFileSync(path.join(__dirname, "config.js"), "utf8");
  const script = fs.readFileSync(path.join(__dirname, "game.js"), "utf8");
  vm.runInContext(`${config}\n${script}`, context);
  return code => vm.runInContext(code, context);
}

test("ordinary hits react without pausing or interrupting boss movement", () => {
  const run = game();
  run("boss.health = Math.max(boss.health, CONFIG.player.attackDamage * 2); boss.timer = 60; player.x = boss.x - 175; held.add('attack')");
  const startingHealth = run("boss.health");
  for (let i = 0; i < 20; i++) run("update(0.01)");
  assert.equal(run("boss.health"), startingHealth - run("CONFIG.player.attackDamage"));
  assert.ok(run("boss.x < CONFIG.boss.startX"));
  assert.equal(run("boss.state"), "idle");
  assert.equal(run("effects.hitPause"), 0);
  assert.equal(run("effects.droplets.length"), 10);
  assert.ok(run("boss.reactionTime > 0"));
});

test("hit pose squashes and stretches, rebounds, and returns to rest", () => {
  const run = game();
  run("hitBoss({x: 500, y: 350}, 80)");
  assert.equal(run("bossReactionPose().nudge"), 4);
  assert.ok(run("bossReactionPose().scaleX < 1 && bossReactionPose().scaleY > 1"));
  run("boss.reactionTime = CONFIG.boss.reactionDuration - 0.05");
  assert.ok(run("bossReactionPose().scaleX > 1 && bossReactionPose().scaleY < 1"));
  run("boss.reactionTime = 0");
  assert.ok(run("bossReactionPose().scaleX === 1 && bossReactionPose().scaleY === 1 && bossReactionPose().nudge === 0"));
});

test("droplets start at contact, travel away from the blade, and leave temporary stains", () => {
  const run = game();
  run("player.facing = -1; hitBoss({x: 500, y: 350}, 80)");
  assert.ok(run("effects.droplets.length === 10 && effects.droplets.every(d => d.x === 500 && d.y === 350 && d.vx < 0)"));
  for (let i = 0; i < 150; i++) run("updateEffects(0.01)");
  assert.equal(run("effects.droplets.length"), 0);
  assert.ok(run("effects.stains.length > 0"));
  run("updateEffects(CONFIG.effects.stainDuration + 0.1)");
  assert.equal(run("effects.stains.length"), 0);
});

test("only broken poise interrupts an attack, staggers for 1.2 seconds, and refills", () => {
  const run = game();
  run("beginAttack(); boss.state = 'active'; boss.timer = 1");
  const hitsToBreak = run("Math.ceil(CONFIG.boss.maxPoise / CONFIG.boss.poiseDamage)");
  for (let i = 0; i < hitsToBreak - 1; i++) run("hitBoss({x: 600, y: 350}, 80)");
  assert.equal(run("boss.state"), "active");
  assert.ok(run("boss.poise > 0"));
  run("hitBoss({x: 600, y: 350}, 80)");
  assert.equal(run("boss.state"), "stagger");
  assert.equal(run("boss.timer"), 1.2);
  assert.equal(run("effects.shakeStrength"), run("CONFIG.effects.staggerShakeStrength"));
  run("hitBoss({x: 600, y: 350}, 80); updateBoss(0.01)");
  assert.equal(run("boss.timer"), 1.2);
  for (let i = 0; i < 119; i++) run("updateBoss(0.01)");
  assert.equal(run("boss.state"), "stagger");
  run("updateBoss(0.01)");
  assert.equal(run("boss.state"), "idle");
  assert.equal(run("boss.poise"), run("CONFIG.boss.maxPoise"));
});
