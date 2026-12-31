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
    maxHealth: 10000,
    width: 210,
    height: 135,
    moveSpeed: 30,
    phaseTwoSpeed: 48,
    phaseTwoTiming: 0.8,
    openingDelay: 1.8,
    hitReaction: {
      wobble: {
        duration: 0.35,
        scaleX: 0.82,
        scaleY: 1.2,
        scaleXV: -2.2,
        scaleYV: 2.4,
        stiffness: 1080,
        damping: 17,
        knockbackPixels: 4,
        knockbackDuration: 0.14
      },
      flash: {
        whiteDuration: 0.06,
        tintDuration: 0.24
      },
      particles: {
        minCount: 8,
        maxCount: 12,
        gravity: 980,
        puddleDuration: 4.5,
        maxPuddles: 48
      },
      poise: {
        max: 480,
        damagePerHit: 80,
        regenRate: 28,
        regenDelay: 2.5,
        staggerDuration: 1.2,
        hitstop: 0.045,
        shakeDuration: 0.65,
        shakeIntensity: 12
      }
    },
    attacks: {
      spew: { name: "BILE SPEW", warning: 1.25, active: 0.55, recovery: 1.35, damage: 15, range: 290, height: 68 },
      slam: { name: "FLESH SLAM", warning: 1.3, active: 0.4, recovery: 1.5, damage: 20, range: 410, height: 48 },
      eruption: { name: "BILE ERUPTION", warning: 1.4, active: 0.45, recovery: 1.3, damage: 18, range: 140, height: 140 }
    }
  }
});
