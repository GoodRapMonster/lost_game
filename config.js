"use strict";

const CONFIG = Object.freeze({
  world: { width: 960, height: 480, groundY: 390 },
  player: {
    startX: 230,
    maxHealth: 100,
    moveSpeed: 215,
    jumpSpeed: 460,
    gravity: 1250,
    dodgeSpeed: 410,
    dodgeDuration: 0.22,
    dodgeCooldown: 0.6,
    attackDuration: 0.5,
    attackRecovery: 0.22,
    attackStart: 0.12,
    attackEnd: 0.32,
    attackDamage: 80,
    attackRange: 92,
    invulnerability: 0.75,
    width: 32,
    height: 67
  },
  boss: {
    startX: 720,
    maxHealth: 1000,
    width: 210,
    height: 135,
    moveSpeed: 30,
    phaseTwoSpeed: 48,
    phaseTwoTiming: 0.8,
    openingDelay: 1.8,
    maxPoise: 320,
    poiseDamage: 80,
    staggerDuration: 1.2,
    reactionDuration: 0.35,
    reactionNudge: 4,
    nudgeRecovery: 0.12,
    flashDuration: 0.06,
    tintDuration: 0.2,
    attacks: {
      spew: { name: "BILE SPEW", warning: 1.25, active: 0.55, recovery: 1.35, damage: 55, range: 290, height: 68 },
      slam: { name: "FLESH SLAM", warning: 1.3, active: 0.4, recovery: 1.5, damage: 20, range: 410, height: 48 },
      eruption: { name: "BILE ERUPTION", warning: 1.4, active: 0.45, recovery: 1.3, damage: 18, range: 140, height: 140 }
    }
  },
  effects: {
    particleSpeed: 145,
    particleGravity: 420,
    numberRiseSpeed: 35,
    fluidSpeed: 130,
    fluidGravity: 500,
    stainDuration: 3.5,
    hitPause: 0.045,
    shakeDuration: 0.16,
    shakeStrength: 5,
    staggerShakeDuration: 0.5,
    staggerShakeStrength: 12
  }
});
