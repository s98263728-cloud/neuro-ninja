/* ============================================================
   СЕКТОР-01 // boss.js
   Полигон из четырёх боссов: СЕКТОР-01, ПРИЗМА, РОЙ, ОМЕГА.
   Базовый класс ведёт броню, фазы и общий рендер; наследники
   добавляют уникальные атаки и векторные силуэты.
   ============================================================ */
(function () {
  'use strict';

  window.Game = window.Game || {};
  const G = window.Game;
  const TAU = Math.PI * 2;
  const MONO = 'ui-monospace, "Cascadia Mono", "Segoe UI Mono", Consolas, monospace';
  const ROMAN = ['I', 'II', 'III'];

  const FALLBACK_DEFS = [
    { id: 'sector', stage: 1, code: 'СЕКТОР-01', short: 'СЕКТОР-01', role: 'ШЕСТИУГОЛЬНЫЙ РЕАКТОР', hint: 'ДВОЙНАЯ СПИРАЛЬ // ВЕЕР // КОЛЬЦА', hp: 3300, radius: 44, reward: 180 },
    { id: 'prism', stage: 2, code: 'ПРИЗМА', short: 'ПРИЗМА', role: 'КРИСТАЛЛИЧЕСКАЯ РЕШЁТКА', hint: 'СЕТКИ ЛАЗЕРОВ // ЗВЁЗДЫ // РАЗЛОМ', hp: 4180, radius: 46, reward: 260, fem: true },
    { id: 'swarm', stage: 3, code: 'РОЙ', short: 'РОЙ', role: 'МОДУЛЬНЫЙ УЛЕЙ', hint: 'ОРБИТАЛЬНЫЕ ВОЛНЫ // ДРОНЫ', hp: 5280, radius: 48, reward: 340 },
    { id: 'omega', stage: 4, code: 'ОМЕГА', short: 'ОМЕГА', role: 'ФИНАЛЬНЫЙ ПРОТОКОЛ', hint: 'КАСКАДЫ // СТЕНЫ // ИГЛЫ', hp: 6600, radius: 52, reward: 520, fem: true }
  ];

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }

  function finite(v, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }

  function bossDef(id) {
    const U = G.Upgrades;
    if (U && typeof U.bossDef === 'function') {
      const def = U.bossDef(id);
      if (def) return def;
    }
    for (let i = 0; i < FALLBACK_DEFS.length; i++) {
      if (FALLBACK_DEFS[i].id === id) return FALLBACK_DEFS[i];
    }
    return FALLBACK_DEFS[0];
  }

  /* ------------------------------------------------------------
     Базовая оболочка: броня, фазы, телеграфы, якорь дрейфа.
     ------------------------------------------------------------ */
  class BossBase {
    constructor(world, opts) {
      opts = opts || {};
      this.world = world;
      this.def = bossDef(opts.bossId || 'sector');
      this.stage = this.def.stage;
      this.level = Math.max(1, opts.level || 1);
      this.circle = Math.max(1, opts.circle || 1);
      this.demo = !!opts.demo;
      this.diff = 1 + 0.3 * (this.circle - 1) + Math.min(0.6, (this.level - 1) * 0.012);
      this.maxHp = this.demo ? 100 : Math.round(this.def.hp * this.diff);
      this.hp = this.maxHp;
      this.radius = this.def.radius || 44;
      this.x = world.w / 2;
      this.baseY = this.demo ? Math.max(96, world.h * 0.085) : Math.max(160, world.h * 0.19);
      this.y = this.baseY;
      this.t = 0;
      this.rot = 0;
      this.phase = this.demo ? 2 : 1;
      this.phaseInvuln = 0;
      this.flash = 0;
      this.dead = false;
      this.deathT = 0;
      this.attackIndex = 0;
      this.cool = 0.6;
      this.windup = null;
      this.spiral = null;
      this.laser = null;
      this.driftPhase = Math.random() * TAU;
      this.vx = 0;
      this.vy = 0;
      this.speedMul = (1 + Math.min(0.22, (this.level - 1) * 0.012)) * (1 + 0.05 * (this.circle - 1));
      this.paceMul = 1 / (1 + 0.1 * (this.circle - 1));
    }

    get code() { return this.def.code; }

    updateVisual(dt) {
      if (!Number.isFinite(dt)) return;
      dt = Math.max(0, Math.min(dt, 0.1));
      this.t += dt;
      if (!Number.isFinite(this.t)) this.t = 0;
      this.rot += dt * (0.38 + this.phase * 0.08);
      if (this.dead) {
        this.deathT += dt;
        return;
      }
      if (this.demo) {
        this.x = this.world.w / 2 + Math.sin(this.t * 0.35) * 16;
        this.y = this.baseY + Math.sin(this.t * 0.7) * 4;
      }
    }

    update(dt) {
      if (!Number.isFinite(dt)) return;
      dt = Math.max(0, Math.min(dt, 0.1));
      this.updateVisual(dt);
      if (this.demo || this.dead) return;

      this.flash = Math.max(0, this.flash - dt * 5);

      // Хроно-сдвиг замедляет снаряды, не тормозя корпус босса.
      // Шкала обязана быть конечной и положительной: иначе atkDt
      // отравляет накопители (s.tick) и превращает while в вечный цикл.
      let scale = Number.isFinite(this.world.timeScale) ? this.world.timeScale : 1;
      scale = Math.max(0.05, Math.min(1, scale));
      const atkDt = Math.max(0, Math.min(dt * scale, 0.1));

      let ratio = this.hp / this.maxHp;
      if (!Number.isFinite(ratio)) ratio = 1;
      const want = ratio > 0.66 ? 1 : (ratio > 0.33 ? 2 : 3);
      if (want > this.phase) {
        this.phase = want;
        this.phaseInvuln = 0.8;
        this.resetAttacks();
        this.cool = 0.7;
        if (this.world.onPhaseChange) this.world.onPhaseChange(this.phase);
      }

      if (this.phaseInvuln > 0) {
        this.phaseInvuln = Math.max(0, this.phaseInvuln - dt);
        const k = Math.min(1, dt * 3);
        this.x += (this.world.w / 2 - this.x) * k;
        this.y += ((this.baseY || this.y) - this.y) * k;
        return;
      }

      this.move(dt);
      this.behavior(atkDt);
    }

    resetAttacks() {
      this.windup = null;
      this.spiral = null;
      this.laser = null;
    }

    behavior(dt) {
      if (this.updateAttack(dt)) return;
      this.cool -= dt;
      if (this.cool <= 0) this.startAttack();
    }

    updateAttack() { return false; }

    startAttack() { this.cool = 0.8 * this.paceMul; }

    move(dt) {
      const prevX = this.x;
      this.baseY = Math.max(160, this.world.h * 0.19);
      this.x = this.world.w / 2 + Math.sin(this.t * 0.55 + this.driftPhase) * (92 + this.phase * 12);
      this.y = this.baseY + Math.sin(this.t * 0.9) * 6;
      this.vx = dt > 0 ? clamp((this.x - prevX) / dt, -260, 260) : 0;
      if (!Number.isFinite(this.vx)) this.vx = 0;
    }

    pace() {
      return (0.82 - Math.min(0.2, (this.level - 1) * 0.016)) * this.paceMul;
    }

    aimAngle(lead) {
      const target = this.world.getAimTarget ? this.world.getAimTarget() : this.world.player;
      if (!target) return Math.PI / 2;

      let tx = target.x;
      let ty = target.y;
      const p = this.world.player;
      const hasDecoy = this.world.decoys && this.world.decoys.length > 0;

      if (lead && p && !hasDecoy) {
        tx += (p.vx || 0) * lead;
        ty += (p.vy || 0) * lead;
      }

      const a = Math.atan2(ty - (this.y + 26), tx - this.x);
      return Number.isFinite(a) ? a : Math.PI / 2;
    }

    sound(name) {
      if (this.world.playSound) this.world.playSound(name);
    }

    segmentHits(bx, by, angle, halfWidth) {
      const p = this.world.player;
      if (!p || !p.alive) return false;
      const dx = p.x - bx;
      const dy = p.y - by;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const along = dx * ca + dy * sa;
      if (along <= 0) return false;
      const perp = Math.abs(-dx * sa + dy * ca);
      return perp < halfWidth + p.stats.hitR;
    }

    takeDamage(dmg) {
      if (this.demo || this.dead || this.phaseInvuln > 0) return 0;
      const dealt = Math.min(this.hp, Math.max(0, dmg));
      this.hp -= dealt;
      this.flash = 1;
      if (this.hp <= 0) {
        this.hp = 0;
        this.dead = true;
        this.deathT = 0;
        if (this.world.onBossDown) this.world.onBossDown();
      }
      return dealt;
    }

    getLaserBeams() { return []; }

    getAimLines() {
      const beams = this.getLaserBeams();
      const out = [];
      for (let i = 0; i < beams.length; i++) {
        const b = beams[i];
        out.push({
          x: finite(b.x, 0), y: finite(b.y, 0),
          angle: finite(b.angle, Math.PI / 2),
          width: Math.max(1, finite(b.width, 28)),
          state: b.state || 'fire',
          t: Math.max(0, finite(b.t, 0)),
          aimDur: Math.max(0, finite(b.aimDur, 0)),
          kind: b.kind || 'laser',
          spin: finite(b.spin, 0),
          source: this.def.id
        });
      }
      return out;
    }

    dropLaserLock() {
      if (this.laser) {
        this.laser = null;
        this.cool = Math.max(this.cool, 0.45);
      }
    }


    draw(ctx, showLabel) {
      if (this.dead) return;
      const x = this.x;
      const y = this.y;

      if (!this.demo) this.drawTelegraphs(ctx);

      ctx.save();
      ctx.fillStyle = 'rgba(30,33,36,.07)';
      ctx.beginPath();
      ctx.ellipse(x, y + this.radius + 12, this.radius + 12, 10, 0, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(x, y);
      this.drawBody(ctx);

      if (this.flash > 0) {
        ctx.globalAlpha = Math.min(0.65, this.flash * 0.55);
        ctx.beginPath();
        ctx.arc(0, 0, this.radius, 0, TAU);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (this.phaseInvuln > 0) {
        ctx.globalAlpha = 0.45 + 0.35 * Math.sin(this.t * 22);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, this.radius + 18, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      if (showLabel !== false && !this.demo) this.drawLabel(ctx);
    }

    drawTelegraphs() {}

    drawBody() {}

    drawLabel(ctx) {
      const y = this.y + this.radius + 44;
      const pct = Math.max(0, Math.round(this.hp / this.maxHp * 100));
      const circleTxt = this.circle > 1 ? ' // КРУГ ' + this.circle : '';
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(43,47,51,.62)';
      ctx.font = '700 9px ' + MONO;
      ctx.fillText(this.def.code + ' // ЭТАП ' + this.stage + circleTxt, this.x, y);
      ctx.fillStyle = 'rgba(230,57,70,.82)';
      ctx.font = '600 7px ' + MONO;
      ctx.fillText('ФАЗА ' + ROMAN[this.phase - 1] + ' // ' + pct + '%', this.x, y + 10);
      ctx.restore();
    }
  }

  /* ------------------------------------------------------------
     ЭТАП 1 — СЕКТОР-01: шестиугольный реактор.
     Веер, спираль, одиночный лазер с захватом.
     ------------------------------------------------------------ */
  class SectorBoss extends BossBase {
    constructor(world, opts) {
      super(world, opts);
      this.radius = 44;
    }

    resetAttacks() {
      this.windup = null;
      this.spiral = null;
      this.laser = null;
    }

    updateAttack(dt) {
      if (this.laser) { this.updateLaser(dt); return true; }
      if (this.spiral) { this.updateSpiral(dt); return true; }
      if (this.windup) { this.updateWindup(dt); return true; }
      return false;
    }

    startAttack() {
      const phase = this.phase;
      let type;

      if (phase === 1) type = (this.attackIndex % 3 === 2) ? 'ring' : 'fan';
      else if (phase === 2) type = (this.attackIndex % 2 === 1) ? 'spiral' : 'ring';
      else type = ['laser', 'fan', 'spiral', 'ring'][this.attackIndex % 4];

      this.attackIndex += 1;

      if (type === 'fan') {
        this.windup = {
          type: 'fan', t: 0, dur: 0.3 - phase * 0.02,
          count: 22 + phase * 4,
          spread: 1.38 + phase * 0.06,
          speed: (196 + phase * 14) * this.speedMul,
          angle: this.aimAngle(0.35)
        };
      } else if (type === 'ring') {
        this.windup = {
          type: 'ring', t: 0, dur: 0.34,
          count: 28 + phase * 2,
          gapHalf: 0.15 - phase * 0.01,
          speed: (142 + phase * 9) * this.speedMul,
          angle: Math.random() * TAU
        };
      } else if (type === 'aimed') {
        this.windup = {
          type: 'aimed', t: 0, dur: 0.2, count: 5 + phase,
          speed: 430 * this.speedMul, angle: this.aimAngle(0.5)
        };
      } else if (type === 'spiral') {
        this.spiral = {
          t: 0, dur: phase === 2 ? 2.6 : 2.4,
          tick: 0,
          dir: (this.attackIndex % 2) ? 1 : -1,
          arms: 3,
          angle: Math.random() * TAU,
          step: phase === 2 ? 3.8 : 4.2,
          speed: (172 + phase * 8) * this.speedMul
        };
      } else {
        this.startLaser();
      }
    }

    updateWindup(dt) {
      const w = this.windup;
      w.t += dt;
      if (!Number.isFinite(w.t)) w.t = 0;
      if (!Number.isFinite(w.dur) || w.dur <= 0) w.dur = 0.2;

      if (w.t >= w.dur) {
        this.fireWindup(w);
        this.windup = null;
        const base = w.type === 'fan' ? (this.phase === 1 ? 0.52 : 0.36) : 0.38;
        this.cool = base * this.pace();
      }
    }


    fireWindup(w) {
      const world = this.world;
      const mx = this.x;
      const my = this.y + 30;

      if (w.type === 'fan') {
        for (let i = 0; i < w.count; i++) {
          const f = w.count === 1 ? 0.5 : i / (w.count - 1);
          const a = w.angle + (f - 0.5) * w.spread;
          world.spawnBullet(
            mx + Math.cos(a) * 26,
            my + Math.sin(a) * 8,
            a, w.speed,
            { r: 4.2, dmg: 11, color: i % 2 ? '#E63946' : '#C1121F' }
          );
        }
        this.sound('bossShot');
      } else if (w.type === 'ring') {
        // Плотное кольцо с одним узким проходом: коридор шириной 2-3 пули.
        for (let i = 0; i < w.count; i++) {
          const a = w.angle + i * TAU / w.count;
          let d = a - w.angle;
          while (d > Math.PI) d -= TAU;
          while (d < -Math.PI) d += TAU;
          if (Math.abs(d) < w.gapHalf) continue;
          world.spawnBullet(
            this.x + Math.cos(a) * 30,
            this.y + Math.sin(a) * 28,
            a, w.speed,
            { r: 4.4, dmg: 11, color: i % 3 === 0 ? '#E63946' : '#8E2029' }
          );
        }
        this.sound('bossShot');
      } else {
        for (let i = 0; i < w.count; i++) {
          const a = w.angle + (i - (w.count - 1) / 2) * 0.055;
          world.spawnBullet(
            mx + Math.cos(a) * 22,
            my + Math.sin(a) * 10,
            a, w.speed,
            { r: 3.6, dmg: 14, kind: 'shard', color: '#7C1E26' }
          );
        }
        this.sound('bossAimed');
      }
    }

    updateSpiral(dt) {
      const s = this.spiral;
      const world = this.world;
      s.t += dt;
      s.tick += dt;
      if (!Number.isFinite(s.tick)) s.tick = 0;
      s.tick = Math.min(s.tick, 0.11 * 4);
      s.angle += dt * s.step * s.dir;
      if (!Number.isFinite(s.angle)) s.angle = 0;

      let guard = 0;
      while (s.tick >= 0.11 && guard < 4) {
        s.tick -= 0.11;
        guard += 1;
        const arms = s.arms;
        // Встречные двойные спирали: два цветка вращаются навстречу
        // друг другу, оставляя между лепестками читаемые коридоры.
        for (let k = 0; k < arms; k++) {
          const a1 = s.angle + k * TAU / arms;
          const a2 = -s.angle + Math.PI / arms + k * TAU / arms;
          world.spawnBullet(
            this.x + Math.cos(a1) * 16,
            this.y + Math.sin(a1) * 14,
            a1, s.speed,
            { r: 4.1, dmg: 10, color: k % 2 ? '#E63946' : '#8E2029' }
          );
          world.spawnBullet(
            this.x + Math.cos(a2) * 16,
            this.y + Math.sin(a2) * 14,
            a2, s.speed,
            { r: 4.1, dmg: 10, color: k % 2 ? '#C1121F' : '#7C1E26' }
          );
        }
        this.sound('bossShot');
      }

      if (s.tick >= 0.11) s.tick = 0;

      if (s.t >= s.dur) {
        this.spiral = null;
        this.cool = 0.55 * this.pace();
      }
    }

    startLaser() {
      this.laser = {
        state: 'aim',
        t: 0,
        aimDur: 0.7,
        fireDur: 0.68,
        angle: this.aimAngle(0.22),
        sweep: (Math.random() < 0.5 ? -1 : 1) * 0.95
      };
      this.sound('laserCharge');
    }

    updateLaser(dt) {
      const L = this.laser;
      const world = this.world;
      L.t += dt;
      if (!Number.isFinite(L.t)) L.t = 0;
      if (!Number.isFinite(L.aimDur) || L.aimDur <= 0) L.aimDur = 0.7;
      if (!Number.isFinite(L.fireDur) || L.fireDur <= 0) L.fireDur = 0.68;
      if (!Number.isFinite(L.angle)) L.angle = this.aimAngle(0.22);

      if (L.state === 'aim') {
        if (L.t < L.aimDur - 0.22) L.angle = this.aimAngle(0.22);
        if (L.t >= L.aimDur) {
          L.state = 'fire';
          L.t = 0;
          world.shake = Math.max(world.shake, 8);
          this.sound('laser');
        }
        return;
      }

      L.angle += L.sweep * dt;
      if (!Number.isFinite(L.angle)) L.angle = Math.PI / 2;
      world.shake = Math.max(world.shake, 3.2);

      const sx = this.x;
      const sy = this.y + 30;
      const ldx = Math.cos(L.angle);
      const ldy = Math.sin(L.angle);
      const p = world.player;

      if (p && p.alive) {
        const vx = p.x - sx;
        const vy = p.y - sy;
        const proj = vx * ldx + vy * ldy;
        const perp = Math.abs(-vx * ldy + vy * ldx);
        if (proj > 0 && perp < 16 + p.stats.hitR) world.hitPlayer(26);
      }

      if (L.t >= L.fireDur) {
        this.laser = null;
        this.cool = 0.5 * this.pace();
      }
    }

    getLaserBeams() {
      if (!this.laser) return [];
      return [{
        x: this.x,
        y: this.y + 30,
        angle: this.laser.angle,
        width: 28,
        state: this.laser.state,
        t: this.laser.t,
        aimDur: this.laser.aimDur,
        len: 1600
      }];
    }

    dropLaserLock() {
      if (this.laser) {
        this.laser = null;
        this.cool = Math.max(this.cool, 0.5);
      }
    }

    drawBody(ctx) {
      this.drawRings(ctx);
      this.drawArmor(ctx);
      this.drawMuzzle(ctx);
      this.drawCore(ctx);
    }

    hexPath(ctx, r, rot) {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = rot + i * TAU / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }


    drawRings(ctx) {
      ctx.save();
      ctx.rotate(this.rot);

      ctx.strokeStyle = 'rgba(43,47,51,.32)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 66, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12;
        const r1 = 56;
        const r2 = i % 3 === 0 ? 72 : 64;
        ctx.strokeStyle = 'rgba(43,47,51,.45)';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
        ctx.stroke();
        if (i % 3 === 0) {
          ctx.fillStyle = i === 0 ? '#E63946' : '#2B2F33';
          ctx.fillRect(Math.cos(a) * r2 - 2, Math.sin(a) * r2 - 2, 4, 4);
        }
      }

      ctx.strokeStyle = '#E63946';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 52, i * TAU / 3 + this.rot * 0.8, i * TAU / 3 + 0.28 + this.rot * 0.8);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawArmor(ctx) {
      ctx.save();
      ctx.rotate(-this.rot * 0.35);

      this.hexPath(ctx, 43, -Math.PI / 2);
      ctx.fillStyle = '#2B2F33';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.7;
      ctx.stroke();

      this.hexPath(ctx, 31, -Math.PI / 2 + 0.1);
      ctx.strokeStyle = 'rgba(255,255,255,.26)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,.12)';
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + i * TAU / 6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 13, Math.sin(a) * 13);
        ctx.lineTo(Math.cos(a) * 41, Math.sin(a) * 41);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(255,255,255,.25)';
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + i * TAU / 3 + 0.3;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = '#3A3F44';
        ctx.fillRect(-7, -52, 14, 11);
        ctx.strokeRect(-7, -52, 14, 11);
        ctx.fillStyle = '#E63946';
        ctx.fillRect(-4, -49, 8, 2);
        ctx.restore();
      }

      ctx.fillStyle = 'rgba(230,57,70,.8)';
      ctx.fillRect(-27, 23, 8, 3);
      ctx.fillRect(19, 23, 8, 3);
      ctx.restore();
    }

    drawMuzzle(ctx) {
      const aim = this.laser ? this.laser.angle : this.aimAngle();
      ctx.save();
      ctx.rotate(aim - Math.PI / 2);

      ctx.fillStyle = '#1E2124';
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-7, 26);
      ctx.lineTo(7, 26);
      ctx.lineTo(5, 45);
      ctx.lineTo(-5, 45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 45, 4.5, 0, TAU);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.stroke();

      if (this.windup) {
        const p = Math.min(1, this.windup.t / this.windup.dur);
        ctx.beginPath();
        ctx.arc(0, 45, 6 + p * 6, 0, TAU);
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.3 + 0.55 * p) + ')';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    }

    drawCore(ctx) {
      const pulse = 1 + Math.sin(this.t * 4.2) * 0.06;

      ctx.beginPath();
      ctx.arc(0, 0, 16 * pulse, 0, TAU);
      ctx.fillStyle = '#7C1E26';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, 11.5 * pulse, 0, TAU);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 4.6, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.fill();

      ctx.save();
      ctx.rotate(-this.rot * 1.6);
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const a = i * TAU / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
        ctx.lineTo(Math.cos(a) * 23, Math.sin(a) * 23);
        ctx.stroke();
      }
      ctx.restore();

      if (this.phase >= 2) {
        ctx.strokeStyle = 'rgba(255,255,255,.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-31, -8);
        ctx.lineTo(-19, -2);
        ctx.lineTo(-25, 10);
        ctx.stroke();
        if (this.phase >= 3) {
          ctx.beginPath();
          ctx.moveTo(31, 12);
          ctx.lineTo(19, 4);
          ctx.lineTo(27, -10);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(8, -32);
          ctx.lineTo(2, -20);
          ctx.lineTo(12, -16);
          ctx.stroke();
        }
      }
    }


    drawTelegraphs(ctx) {
      const mx = this.x;
      const my = this.y + 30;

      if (this.windup) {
        const w = this.windup;
        const p = Math.min(1, w.t / w.dur);
        ctx.save();

        if (w.type === 'fan') {
          ctx.strokeStyle = 'rgba(230,57,70,' + (0.14 + 0.32 * p) + ')';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 7]);
          for (let i = 0; i < w.count; i++) {
            const f = w.count === 1 ? 0.5 : i / (w.count - 1);
            const a = w.angle + (f - 0.5) * w.spread;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(mx + Math.cos(a) * 150, my + Math.sin(a) * 150);
            ctx.stroke();
          }
        } else if (w.type === 'ring') {
          ctx.strokeStyle = 'rgba(230,57,70,' + (0.16 + 0.4 * p) + ')';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 7]);
          ctx.beginPath();
          ctx.arc(this.x, this.y, 78 + p * 42, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
          const gapEdge = w.gapHalf;
          ctx.strokeStyle = 'rgba(43,47,51,.5)';
          ctx.beginPath();
          ctx.arc(this.x, this.y, 78 + p * 42, w.angle - gapEdge, w.angle + gapEdge);
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(124,30,38,' + (0.2 + 0.4 * p) + ')';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 5]);
          for (let i = 0; i < w.count; i++) {
            const a = w.angle + (i - (w.count - 1) / 2) * 0.055;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(mx + Math.cos(a) * 180, my + Math.sin(a) * 180);
            ctx.stroke();
          }
        }

        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(mx, my, 7 + p * 6, 0, TAU);
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.35 + 0.5 * p) + ')';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      if (this.laser) {
        const L = this.laser;
        const ldx = Math.cos(L.angle);
        const ldy = Math.sin(L.angle);
        const len = 1500;
        ctx.save();

        if (L.state === 'aim') {
          const p = Math.min(1, L.t / L.aimDur);
          ctx.strokeStyle = 'rgba(230,57,70,' + (0.22 + 0.4 * p) + ')';
          ctx.lineWidth = 1.2 + p * 1.5;
          ctx.setLineDash([9, 8]);
          ctx.lineDashOffset = -this.t * 70;
          ctx.beginPath();
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + ldx * len, my + ldy * len);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.lineDashOffset = 0;

          const bx = mx + ldx * 260;
          const by = my + ldy * 260;
          ctx.strokeStyle = 'rgba(230,57,70,.8)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(bx, by, 10, 0, TAU);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(bx - 16, by); ctx.lineTo(bx - 8, by);
          ctx.moveTo(bx + 8, by); ctx.lineTo(bx + 16, by);
          ctx.moveTo(bx, by - 16); ctx.lineTo(bx, by - 8);
          ctx.moveTo(bx, by + 8); ctx.lineTo(bx, by + 16);
          ctx.stroke();

          ctx.fillStyle = 'rgba(124,30,38,.9)';
          ctx.font = '700 7px ' + MONO;
          ctx.textAlign = 'left';
          ctx.fillText('ЛАЗЕР // ЗАХВАТ', bx + 20, by - 12);
        }
        ctx.restore();
      }
    }
  }


  /* ------------------------------------------------------------
     ЭТАП 2 — ПРИЗМА: треугольный кристалл.
     Перекрёстные лазерные решётки и разрывные снаряды с осколками.
     ------------------------------------------------------------ */
  class PrismBoss extends BossBase {
    constructor(world, opts) {
      super(world, opts);
      this.radius = 46;
      this.grid = null;
      this.cross = null;
      this.burst = null;
      this.stars = null;
    }

    resetAttacks() {
      this.grid = null;
      this.cross = null;
      this.burst = null;
      this.stars = null;
    }

    move(dt) {
      const prevX = this.x;
      this.baseY = Math.max(152, this.world.h * 0.185);
      this.x = this.world.w / 2 + Math.sin(this.t * 0.42 + this.driftPhase) * 118;
      this.y = this.baseY + Math.sin(this.t * 0.8 + 1.1) * 10;
      this.vx = dt > 0 ? clamp((this.x - prevX) / dt, -260, 260) : 0;
    }

    updateAttack(dt) {
      if (this.grid) { this.updateGrid(dt); return true; }
      if (this.cross) { this.updateCross(dt); return true; }
      if (this.burst) { this.updateBurst(dt); return true; }
      if (this.stars) { this.updateStars(dt); return true; }
      return false;
    }

    startAttack() {
      const order = this.phase >= 3
        ? ['grid', 'burst', 'stars', 'cross']
        : (this.phase === 2 ? ['grid', 'burst', 'stars'] : ['grid', 'burst']);
      const type = order[this.attackIndex % order.length];
      this.attackIndex += 1;
      if (type === 'grid') this.startGrid();
      else if (type === 'burst') this.startBurst();
      else if (type === 'stars') this.startStars();
      else this.startCross();
    }

    startGrid() {
      const w = this.world;
      const target = this.world.getAimTarget ? this.world.getAimTarget() : this.world.player;
      const px = target ? target.x : w.w / 2;
      const py = target ? target.y : w.h * 0.72;
      const lines = [
        { x: clamp(px, 74, w.w - 74), y: -24, angle: Math.PI / 2 },
        { x: -24, y: clamp(py, 150, w.h - 92), angle: 0 }
      ];
      if (this.phase >= 2) {
        lines.push({ x: clamp(px + rand(-90, 90), 74, w.w - 74), y: -24, angle: Math.PI / 2 });
      }
      if (this.phase >= 3) {
        lines.push({ x: -24, y: clamp(py + rand(-110, 110), 150, w.h - 92), angle: 0 });
      }
      this.grid = { state: 'aim', t: 0, aimDur: 1.05, fireDur: 0.62, lines: lines };
      this.sound('laserCharge');
    }

    trackGrid(g, dt) {
      const target = this.world.getAimTarget ? this.world.getAimTarget() : this.world.player;
      if (!target) return;
      const k = Math.min(1, dt * 2.4);
      const w = this.world;
      for (let i = 0; i < g.lines.length; i++) {
        const line = g.lines[i];
        if (line.locked) continue;
        if (Math.abs(Math.sin(line.angle)) > 0.9) {
          const want = clamp(target.x + (i % 2 ? 30 : -30), 74, w.w - 74);
          line.x += (want - line.x) * k;
        } else {
          const want = clamp(target.y + (i % 2 ? 34 : -34), 150, w.h - 92);
          line.y += (want - line.y) * k;
        }
      }
    }

    updateGrid(dt) {
      const g = this.grid;
      g.t += dt;

      if (g.state === 'aim') {
        // Честный уворот: решётка перестаёт следить за бойцом
        // за 0.45 с до залпа и фиксирует угол.
        const lockAt = Math.max(0, g.aimDur - 0.45);
        if (!g.locked && g.t >= lockAt) {
          g.locked = true;
          for (let i = 0; i < g.lines.length; i++) g.lines[i].locked = true;
        }
        if (!g.locked) this.trackGrid(g, dt);
        if (g.t >= g.aimDur) {
          g.state = 'fire';
          g.t = 0;
          this.world.shake = Math.max(this.world.shake, 7);
          this.sound('laser');
        }
        return;
      }

      for (let i = 0; i < g.lines.length; i++) {
        const line = g.lines[i];
        if (this.segmentHits(line.x, line.y, line.angle, 15)) this.world.hitPlayer(22);
      }
      this.world.shake = Math.max(this.world.shake, 2.6);

      if (g.t >= g.fireDur) {
        this.grid = null;
        this.cool = 0.55 * this.pace();
      }
    }

    startBurst() {
      this.burst = { t: 0, dur: 0.36, angle: this.aimAngle(0.35), fired: false };
      this.sound('bossAimed');
    }

    updateBurst(dt) {
      const b = this.burst;
      b.t += dt;
      if (b.t < b.dur - 0.06) b.angle = this.aimAngle(0.35);
      if (!b.fired && b.t >= b.dur) {
        b.fired = true;
        const count = this.phase >= 3 ? 4 : 3;
        for (let i = 0; i < count; i++) {
          const a = b.angle + (i - (count - 1) / 2) * 0.16;
          this.world.spawnBullet(
            this.x + Math.cos(a) * 30,
            this.y + Math.sin(a) * 22,
            a,
            (164 + this.phase * 12) * this.speedMul,
            {
              r: 6.2, dmg: 13, kind: 'burster', color: '#7C1E26', life: 9,
              splitAt: 0.72 + i * 0.06,
              splitN: 7 + this.phase,
              splitSpeed: 165,
              childR: 3.8,
              childDmg: 9,
              childKind: 'shard',
              childColor: '#8E2029'
            }
          );
        }
        this.sound('bossShot');
      }
      if (b.fired && b.t >= b.dur + 0.35) {
        this.burst = null;
        this.cool = 0.55 * this.pace();
      }
    }


    // Радиальные звёзды: два встречных кольца с чередующимися
    // прорехами — Самураю есть что отражать, а коридоры читаемы.
    startStars() {
      this.stars = {
        t: 0, aimDur: 0.52, fired: 0,
        count: 18 + this.phase * 4,
        layers: this.phase >= 3 ? 2 : 1,
        angle: Math.random() * TAU
      };
      this.sound('laserCharge');
    }

    updateStars(dt) {
      const s = this.stars;
      s.t += dt;

      if (!s.fired && s.t >= s.aimDur) {
        s.fired = 1;
        for (let layer = 0; layer < s.layers; layer++) {
          const off = s.angle + layer * Math.PI / s.count;
          const count = s.count;
          for (let i = 0; i < count; i++) {
            const a = off + i * TAU / count;
            const gap = ((i + layer * 2) % 8 === 0);
            if (gap) continue;
            this.world.spawnBullet(
              this.x + Math.cos(a) * (30 + layer * 6),
              this.y + Math.sin(a) * (28 + layer * 6),
              a,
              (126 + this.phase * 8 + layer * 34) * this.speedMul,
              {
                r: 4.6, dmg: 11, kind: 'star', color: layer % 2 ? '#E63946' : '#7C1E26',
                spin: Math.random() * TAU
              }
            );
          }
        }
        this.world.shake = Math.max(this.world.shake, 5);
        this.sound('bossShot');
      }

      if (s.fired && s.t >= s.aimDur + 0.3) {
        this.stars = null;
        this.cool = 0.5 * this.pace();
      }
    }


    startCross() {
      this.cross = {
        state: 'aim', t: 0, aimDur: 0.72, fireDur: 0.95,
        angle: rand(0, TAU),
        spin: (Math.random() < 0.5 ? -1 : 1) * 1.1
      };
      this.sound('laserCharge');
    }

    updateCross(dt) {
      const c = this.cross;
      c.t += dt;

      if (c.state === 'aim') {
        if (c.t < c.aimDur - 0.22) c.angle = this.aimAngle(0.2) + Math.PI / 4;
        if (c.t >= c.aimDur) {
          c.state = 'fire';
          c.t = 0;
          this.world.shake = Math.max(this.world.shake, 6);
          this.sound('laser');
        }
        return;
      }

      c.angle += c.spin * dt;
      this.world.shake = Math.max(this.world.shake, 2.2);

      for (let k = 0; k < 4; k++) {
        if (this.segmentHits(this.x, this.y + 18, c.angle + k * Math.PI / 2, 10)) {
          this.world.hitPlayer(18);
        }
      }

      if (c.t >= c.fireDur) {
        this.cross = null;
        this.cool = 0.6 * this.pace();
      }
    }

    getLaserBeams() {
      const beams = [];
      if (this.grid) {
        for (let i = 0; i < this.grid.lines.length; i++) {
          const l = this.grid.lines[i];
          beams.push({
            x: l.x, y: l.y, angle: l.angle, width: 30,
            state: this.grid.state, t: this.grid.t, aimDur: this.grid.aimDur, len: 1700,
            kind: 'grid', spin: 0
          });
        }
      }
      if (this.cross) {
        for (let k = 0; k < 4; k++) {
          beams.push({
            x: this.x, y: this.y + 18,
            angle: this.cross.angle + k * Math.PI / 2,
            width: 20, state: this.cross.state,
            t: this.cross.t, aimDur: this.cross.aimDur, len: 1300,
            kind: 'cross', spin: this.cross.spin
          });
        }
      }
      return beams;
    }

    dropLaserLock() {
      const p = this.world.player;
      if (this.grid) {
        for (let i = 0; i < this.grid.lines.length; i++) {
          const l = this.grid.lines[i];
          l.locked = true;
          if (Math.abs(Math.sin(l.angle)) > 0.9) {
            const px = p ? p.x : this.world.w / 2;
            let nx = px + (Math.random() < 0.5 ? -1 : 1) * rand(110, 190);
            if (Math.abs(nx - px) < 90) nx = px - (Math.random() < 0.5 ? -1 : 1) * rand(120, 190);
            l.x = clamp(nx, 74, this.world.w - 74);
          } else {
            const py = p ? p.y : this.world.h * 0.7;
            let ny = py + (Math.random() < 0.5 ? -1 : 1) * rand(110, 190);
            if (Math.abs(ny - py) < 90) ny = py - (Math.random() < 0.5 ? -1 : 1) * rand(120, 190);
            l.y = clamp(ny, 150, this.world.h - 92);
          }
        }
      }
      if (this.cross) this.cross.angle += Math.PI / 4;
    }

    triPath(ctx, r, rot) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = rot + i * TAU / 3;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }

    drawTelegraphs(ctx) {
      if (this.grid && this.grid.state === 'aim') {
        const g = this.grid;
        const p = Math.min(1, g.t / g.aimDur);
        ctx.save();
        for (let i = 0; i < g.lines.length; i++) {
          const l = g.lines[i];
          const ldx = Math.cos(l.angle);
          const ldy = Math.sin(l.angle);
          ctx.strokeStyle = 'rgba(230,57,70,' + (0.14 + 0.44 * p) + ')';
          ctx.lineWidth = 1.1 + p * 1.5;
          ctx.setLineDash([10, 9]);
          ctx.lineDashOffset = -this.t * 60;
          ctx.beginPath();
          ctx.moveTo(l.x - ldx * 20, l.y - ldy * 20);
          ctx.lineTo(l.x + ldx * 1700, l.y + ldy * 1700);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;

        ctx.fillStyle = 'rgba(124,30,38,.85)';
        ctx.font = '700 7px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText('РЕШЁТКА // ЗАХВАТ', this.world.w / 2, 124);
        ctx.restore();
      }

      if (this.burst) {
        const b = this.burst;
        const p = Math.min(1, b.t / b.dur);
        ctx.save();
        ctx.setLineDash([3, 6]);
        ctx.strokeStyle = 'rgba(124,30,38,' + (0.25 + 0.45 * p) + ')';
        ctx.lineWidth = 1.2;
        const count = this.phase >= 3 ? 3 : 2;
        for (let i = 0; i < count; i++) {
          const a = b.angle + (i - (count - 1) / 2) * 0.2;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y + 22);
          ctx.lineTo(this.x + Math.cos(a) * 230, this.y + 22 + Math.sin(a) * 230);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.3 + 0.5 * p) + ')';
        ctx.beginPath();
        ctx.arc(this.x, this.y, 52 + p * 8, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }

      if (this.stars) {
        const s = this.stars;
        const p = Math.min(1, s.t / s.aimDur);
        ctx.save();
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.2 + 0.4 * p) + ')';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(this.x, this.y, 54 + p * 46, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < s.count; i += 2) {
          const a = s.angle + i * TAU / s.count;
          ctx.beginPath();
          ctx.moveTo(this.x + Math.cos(a) * 62, this.y + Math.sin(a) * 62);
          ctx.lineTo(this.x + Math.cos(a) * (86 + p * 22), this.y + Math.sin(a) * (86 + p * 22));
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(124,30,38,.85)';
        ctx.font = '700 7px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText('ЗВЁЗДНЫЙ ЗАЛП', this.x, this.y + 104);
        ctx.restore();
      }

      if (this.cross) {
        const c = this.cross;
        if (c.state !== 'aim') return;
        const p = Math.min(1, c.t / c.aimDur);
        ctx.save();
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.2 + 0.4 * p) + ')';
        ctx.lineWidth = 1 + p * 1.6;
        ctx.setLineDash([8, 8]);
        ctx.lineDashOffset = -this.t * 80;
        for (let k = 0; k < 4; k++) {
          const a = c.angle + k * Math.PI / 2;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y + 18);
          ctx.lineTo(this.x + Math.cos(a) * 1300, this.y + 18 + Math.sin(a) * 1300);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
        ctx.restore();
      }
    }


    drawBody(ctx) {
      ctx.save();
      ctx.rotate(-this.rot * 0.5);
      for (let i = 0; i < 3; i++) {
        this.triPath(ctx, 64 + i * 9, this.rot * 0.3 + i * 0.9);
        ctx.strokeStyle = i === 0 ? 'rgba(43,47,51,.35)' : 'rgba(230,57,70,.3)';
        ctx.lineWidth = i === 0 ? 1.2 : 1;
        ctx.stroke();
      }
      for (let i = 0; i < 3; i++) {
        const a = this.rot * 1.2 + i * TAU / 3;
        const sx = Math.cos(a) * 76;
        const sy = Math.sin(a) * 76;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a);
        ctx.fillStyle = '#2B2F33';
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.lineTo(-3, 4.5);
        ctx.lineTo(-3, -4.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      ctx.save();
      ctx.rotate(this.rot * 0.35);
      this.triPath(ctx, 46, -Math.PI / 2);
      ctx.fillStyle = '#2B2F33';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.7;
      ctx.stroke();

      this.triPath(ctx, 33, -Math.PI / 2 + 0.16);
      ctx.strokeStyle = 'rgba(255,255,255,.3)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(230,57,70,.65)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + i * TAU / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
        ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.stroke();
      }
      ctx.restore();

      const pulse = 1 + Math.sin(this.t * 4.4) * 0.07;
      ctx.save();
      ctx.rotate(-this.rot * 1.2);
      ctx.beginPath();
      ctx.moveTo(0, -19 * pulse);
      ctx.lineTo(13 * pulse, 0);
      ctx.lineTo(0, 19 * pulse);
      ctx.lineTo(-13 * pulse, 0);
      ctx.closePath();
      ctx.fillStyle = '#7C1E26';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-6, 0);
      ctx.closePath();
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-38, -16);
      ctx.lineTo(-26, -6);
      ctx.stroke();
      if (this.phase >= 2) {
        ctx.beginPath();
        ctx.moveTo(38, -16);
        ctx.lineTo(26, -6);
        ctx.stroke();
      }
      if (this.phase >= 3) {
        ctx.beginPath();
        ctx.moveTo(0, 40);
        ctx.lineTo(0, 26);
        ctx.stroke();
      }
    }
  }

  /* ------------------------------------------------------------
     ЭТАП 3 — РОЙ: модульный улей.
     Дроны-камикадзе, веерные очереди, радиальные залпы.
     ------------------------------------------------------------ */
  class SwarmBoss extends BossBase {
    constructor(world, opts) {
      super(world, opts);
      this.radius = 48;
      this.droneWave = null;
      this.volley = null;
      this.ring = null;
      this.moduleSpin = 0;
      this.droneBlink = 0;
    }

    resetAttacks() {
      this.droneWave = null;
      this.volley = null;
      this.ring = null;
    }

    moduleCount() {
      return 2 + this.phase;
    }

    moduleAngle(i) {
      return this.moduleSpin + i * TAU / this.moduleCount();
    }

    move(dt) {
      const prevX = this.x;
      this.baseY = Math.max(158, this.world.h * 0.19);
      this.x = this.world.w / 2 + Math.sin(this.t * 0.62 + this.driftPhase) * 96;
      this.y = this.baseY + Math.sin(this.t * 1.7) * 5;
      this.vx = dt > 0 ? clamp((this.x - prevX) / dt, -280, 280) : 0;
      this.moduleSpin += dt * (0.8 + this.phase * 0.15);
    }

    updateAttack(dt) {
      if (this.droneWave) { this.updateDroneWave(dt); return true; }
      if (this.volley) { this.updateVolley(dt); return true; }
      if (this.ring) { this.updateRing(dt); return true; }
      return false;
    }

    startAttack() {
      const type = this.pickAttack();
      this.attackIndex += 1;
      if (type === 'drones') this.startDroneWave();
      else if (type === 'volley') this.startVolley();
      else this.startRing();
    }

    pickAttack() {
      if (this.phase === 1) return this.attackIndex % 2 === 0 ? 'drones' : 'volley';
      if (this.phase === 2) return ['drones', 'volley', 'ring'][this.attackIndex % 3];
      return ['volley', 'drones', 'ring', 'drones'][this.attackIndex % 4];
    }


    startDroneWave() {
      this.droneWave = {
        t: 0, released: 0,
        count: 3 + Math.min(3, this.phase),
        next: 0.34, gap: 0.14
      };
      this.sound('bossAimed');
    }

    spawnDrone(index) {
      const n = this.moduleCount();
      const a = this.moduleAngle(index % n);
      const px = this.x + Math.cos(a) * 58;
      const py = this.y + Math.sin(a) * 54;
      const target = this.world.getAimTarget ? this.world.getAimTarget() : this.world.player;
      const ang = target ? Math.atan2(target.y - py, target.x - px) : Math.PI / 2;
      this.world.spawnBullet(px, py, ang, (168 + this.phase * 14) * this.speedMul, {
        r: 8.5, dmg: 15, kind: 'drone', color: '#2B2F33',
        hp: 6 + Math.floor(this.circle * 0.5),
        turn: 2.6 + this.phase * 0.15,
        life: 7.5, data: 3
      });
      this.droneBlink = 0.3;
      this.sound('drone');
    }

    updateDroneWave(dt) {
      const d = this.droneWave;
      d.t += dt;
      this.droneBlink = Math.max(0, this.droneBlink - dt);

      if (d.released < d.count && d.t >= d.next) {
        d.next += d.gap;
        this.spawnDrone(d.released);
        d.released += 1;
      }

      if (d.released >= d.count && d.t >= d.next + 0.3) {
        this.droneWave = null;
        this.cool = 0.55 * this.pace();
      }
    }

    startVolley() {
      this.volley = {
        t: 0, dur: 0.32,
        gap: this.phase >= 3 ? 0.16 : 0.21,
        waves: this.phase >= 3 ? 5 : 4,
        fired: 0,
        angle: this.aimAngle(0.3)
      };
      this.sound('bossAimed');
    }

    updateVolley(dt) {
      const v = this.volley;
      v.t += dt;

      if (v.t < v.dur - 0.05) v.angle = this.aimAngle(0.3);

      if (v.fired < v.waves && v.t >= v.dur + v.fired * v.gap) {
        // Плотные волны от каждого орбитального модуля: 25-35 пуль
        // с узкими промежутками между веерами.
        const modules = this.moduleCount();
        const per = 7;
        const spread = 0.66 + this.phase * 0.06;
        for (let m = 0; m < modules; m++) {
          const ma = this.moduleAngle(m);
          const mx = this.x + Math.cos(ma) * 58;
          const my = this.y + Math.sin(ma) * 54;
          const base = Math.atan2(
            (this.world.getAimTarget ? this.world.getAimTarget().y : this.world.player.y) - my,
            (this.world.getAimTarget ? this.world.getAimTarget().x : this.world.player.x) - mx
          );
          for (let i = 0; i < per; i++) {
            const f = per === 1 ? 0.5 : i / (per - 1);
            const a = base + (f - 0.5) * spread;
            this.world.spawnBullet(
              mx + Math.cos(a) * 14,
              my + Math.sin(a) * 14,
              a,
              (208 + this.phase * 12) * this.speedMul,
              { r: 4.4, dmg: 11, color: i % 2 ? '#E63946' : '#C1121F' }
            );
          }
        }
        v.fired += 1;
        this.sound('bossShot');
      }

      if (v.fired >= v.waves && v.t >= v.dur + (v.waves - 1) * v.gap + 0.32) {
        this.volley = null;
        this.cool = 0.5 * this.pace();
      }
    }

    startRing() {
      this.ring = { t: 0, dur: 0.68, fired: false };
      this.sound('laserCharge');
    }

    updateRing(dt) {
      const r = this.ring;
      r.t += dt;

      if (!r.fired && r.t >= r.dur) {
        r.fired = true;
        const count = 26 + this.phase * 4;
        const offset = Math.random() * TAU;
        for (let i = 0; i < count; i++) {
          const a = offset + i * TAU / count;
          this.world.spawnBullet(
            this.x + Math.cos(a) * 34,
            this.y + Math.sin(a) * 30,
            a,
            (146 + this.phase * 10) * this.speedMul,
            { r: 4.2, dmg: 10, color: i % 2 ? '#E63946' : '#8E2029' }
          );
        }
        this.world.shake = Math.max(this.world.shake, 4);
        this.sound('bossShot');
      }

      if (r.fired && r.t >= r.dur + 0.3) {
        this.ring = null;
        this.cool = 0.62 * this.pace();
      }
    }

    drawTelegraphs(ctx) {
      const n = this.moduleCount();

      if (this.droneWave) {
        const d = this.droneWave;
        const p = Math.min(1, d.t / 0.6);
        ctx.save();
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.2 + 0.45 * p) + ')';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 5]);
        for (let i = 0; i < n; i++) {
          const a = this.moduleAngle(i);
          const mx = this.x + Math.cos(a) * 58;
          const my = this.y + Math.sin(a) * 54;
          ctx.beginPath();
          ctx.arc(mx, my, 12 + p * 8, 0, TAU);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(124,30,38,.85)';
        ctx.font = '700 7px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText('ПОДГОТОВКА ДРОНОВ', this.x, this.y + 92);
        ctx.restore();
      }

      if (this.volley) {
        const v = this.volley;
        const p = Math.min(1, v.t / v.dur);
        ctx.save();
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.16 + 0.4 * p) + ')';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 6]);
        const n = this.moduleCount();
        for (let m = 0; m < n; m++) {
          const ma = this.moduleAngle(m);
          const mx = this.x + Math.cos(ma) * 58;
          const my = this.y + Math.sin(ma) * 54;
          ctx.beginPath();
          ctx.arc(mx, my, 16 + p * 12, 0, TAU);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (this.ring) {
        const r = this.ring;
        const p = Math.min(1, r.t / r.dur);
        ctx.save();
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.18 + 0.4 * p) + ')';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 7]);
        ctx.beginPath();
        ctx.arc(this.x, this.y, 46 + p * 26, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }


    drawBody(ctx) {
      const n = this.moduleCount();

      ctx.save();
      ctx.strokeStyle = 'rgba(43,47,51,.3)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      for (let i = 0; i < n; i++) {
        const a = this.moduleAngle(i);
        const mx = Math.cos(a) * 58;
        const my = Math.sin(a) * 54;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 26, Math.sin(a) * 24);
        ctx.lineTo(mx, my);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      for (let i = 0; i < n; i++) {
        const a = this.moduleAngle(i);
        const mx = Math.cos(a) * 58;
        const my = Math.sin(a) * 54;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(a + this.t * 1.4);

        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const pa = k * TAU / 6;
          const px = Math.cos(pa) * 13;
          const py = Math.sin(pa) * 13;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = this.droneBlink > 0 ? '#7C1E26' : '#3A3F44';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255,255,255,.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-18, 0);
        ctx.lineTo(18, 0);
        ctx.moveTo(0, -18);
        ctx.lineTo(0, 18);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, TAU);
        ctx.fillStyle = '#E63946';
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.rotate(this.rot * 0.6);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + i * TAU / 6;
        const px = Math.cos(a) * 34;
        const py = Math.sin(a) * 34;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#2B2F33';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.7;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, TAU);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(230,57,70,.7)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 27, i * TAU / 3 + this.rot, i * TAU / 3 + 0.4 + this.rot);
        ctx.stroke();
      }
      ctx.restore();

      const pulse = 1 + Math.sin(this.t * 5) * 0.08;
      ctx.beginPath();
      ctx.arc(0, 0, 12 * pulse, 0, TAU);
      ctx.fillStyle = '#7C1E26';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 8 * pulse, 0, TAU);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, TAU);
      ctx.fill();
    }
  }


  /* ------------------------------------------------------------
     ЭТАП 4 — ОМЕГА: финальный протокол полигона.
     Стены пуль с узким проходом, самонаводящиеся иглы, телепорты.
     ------------------------------------------------------------ */
  class OmegaBoss extends BossBase {
    constructor(world, opts) {
      super(world, opts);
      this.radius = 52;
      this.homeX = this.x;
      this.wall = null;
      this.needles = null;
      this.tele = null;
      this.cascade = null;
    }

    resetAttacks() {
      this.wall = null;
      this.needles = null;
      this.tele = null;
      this.cascade = null;
    }

    move(dt) {
      if (this.tele) {
        this.vx = 0;
        return;
      }
      const prevX = this.x;
      this.baseY = Math.max(158, this.world.h * 0.18);
      this.homeX += (this.world.w / 2 - this.homeX) * Math.min(1, dt * 0.5);
      this.x = this.homeX + Math.sin(this.t * 0.48 + this.driftPhase) * 68;
      this.y = this.baseY + Math.sin(this.t * 0.7) * 8;
      this.vx = dt > 0 ? clamp((this.x - prevX) / dt, -300, 300) : 0;
      if (!Number.isFinite(this.vx)) this.vx = 0;
    }

    updateAttack(dt) {
      if (this.wall) { this.updateWall(dt); return true; }
      if (this.cascade) { this.updateCascade(dt); return true; }
      if (this.needles) { this.updateNeedles(dt); return true; }
      if (this.tele) { this.updateTeleport(dt); return true; }
      return false;
    }

    startAttack() {
      let order;
      if (this.phase === 1) order = ['wall', 'cascade', 'needles'];
      else if (this.phase === 2) order = ['wall', 'cascade', 'needles', 'teleport'];
      else order = ['wall', 'cascade', 'wall', 'needles', 'teleport'];

      const type = order[this.attackIndex % order.length];
      this.attackIndex += 1;

      if (type === 'wall') this.startWall();
      else if (type === 'cascade') this.startCascade();
      else if (type === 'needles') this.startNeedles();
      else this.startTeleport();
    }

    aimTarget() {
      return this.world.getAimTarget ? this.world.getAimTarget() : this.world.player;
    }

    startWall() {
      const w = this.world;
      this.wall = {
        t: 0, aimDur: 0.92, fired: false,
        gapX: rand(96, Math.max(120, w.w - 96)),
        gapW: this.phase >= 3 ? 54 : (this.phase === 2 ? 64 : 78),
        rows: this.phase >= 3 ? 3 : (this.phase === 2 ? 2 : 1)
      };
      this.sound('laserCharge');
    }

    updateWall(dt) {
      const wl = this.wall;
      const w = this.world;
      wl.t += dt;

      const target = this.aimTarget();
      if (!wl.fired && wl.t < wl.aimDur - 0.2 && target) {
        const want = clamp(target.x, 96, w.w - 96);
        wl.gapX += clamp(want - wl.gapX, -dt * 190, dt * 190);
      }

      if (!wl.fired && wl.t >= wl.aimDur) {
        wl.fired = true;
        const step = 24;
        for (let row = 0; row < wl.rows; row++) {
          // Стена рождается уже внутри арены, чтобы её не срезал
          // предохранитель пуль за границей экрана.
          const sy = 6 + row * 42;
          for (let x = 14; x <= w.w - 14; x += step) {
            if (Math.abs(x - wl.gapX) < wl.gapW / 2 - 2) continue;
            w.spawnBullet(x, sy, Math.PI / 2, (188 + this.phase * 10) * this.speedMul, {
              r: 6.2, dmg: 12, kind: 'block', color: '#2B2F33', life: 11
            });
          }
        }
        w.shake = Math.max(w.shake, 7);
        this.sound('wall');
      }

      if (wl.fired && wl.t >= wl.aimDur + 0.45) {
        this.wall = null;
        this.cool = 0.6 * this.pace();
      }
    }


    // Многослойные каскады: 3 волны по 26-36 пуль, каждая со своими
    // окнами, стартуют с задержкой — приходится проскальзывать между слоями.
    startCascade() {
      this.cascade = {
        t: 0, fired: 0,
        layers: 3,
        gap: 0.18,
        count: 24 + this.phase * 4,
        angle: Math.random() * TAU
      };
      this.sound('laserCharge');
    }

    updateCascade(dt) {
      const c = this.cascade;
      c.t += dt;

      while (c.fired < c.layers && c.t >= 0.5 + c.fired * c.gap) {
        const layer = c.fired;
        const count = c.count;
        const off = c.angle + layer * 0.21;
        for (let i = 0; i < count; i++) {
          // В каждом слое 4 узких окна со смещением.
          const slot = i % 8;
          if (slot < 1) continue;
          const a = off + i * TAU / count;
          this.world.spawnBullet(
            this.x + Math.cos(a) * 30,
            this.y + Math.sin(a) * 28,
            a,
            (118 + this.phase * 7 + layer * 26) * this.speedMul,
            { r: 4.2, dmg: 11, color: layer % 2 ? '#E63946' : '#8E2029' }
          );
        }
        c.fired += 1;
        this.sound('bossShot');
      }

      if (c.fired >= c.layers && c.t >= 0.5 + c.layers * c.gap + 0.3) {
        this.cascade = null;
        this.cool = 0.55 * this.pace();
      }
    }

    startNeedles() {
      this.needles = {
        t: 0, dur: 0.75, fired: false,
        count: 4 + this.phase,
        angle: this.aimAngle(0.15)
      };
      this.sound('laserCharge');
    }

    updateNeedles(dt) {
      const nd = this.needles;
      nd.t += dt;
      if (nd.t < nd.dur - 0.08) nd.angle = this.aimAngle(0.15);

      if (!nd.fired && nd.t >= nd.dur) {
        nd.fired = true;
        const spread = 0.45 + this.phase * 0.08;
        for (let i = 0; i < nd.count; i++) {
          const f = nd.count === 1 ? 0.5 : i / (nd.count - 1);
          const a = nd.angle + (f - 0.5) * spread;
          this.world.spawnBullet(
            this.x + Math.cos(a) * 34,
            this.y + Math.sin(a) * 24,
            a,
            (165 + this.phase * 8) * this.speedMul,
            {
              r: 3.8, dmg: 16, kind: 'needle', color: '#7C1E26',
              turn: 1.5 + this.phase * 0.12, life: 5.5
            }
          );
        }
        this.sound('needle');
      }

      if (nd.fired && nd.t >= nd.dur + 0.4) {
        this.needles = null;
        this.cool = 0.55 * this.pace();
      }
    }

    startTeleport() {
      this.tele = {
        t: 0, done: 0,
        hops: 2 + this.phase,
        nextAt: 0.3,
        gap: 0.36,
        from: { x: this.x, y: this.y }
      };
      this.sound('teleport');
    }

    updateTeleport(dt) {
      const tp = this.tele;
      const w = this.world;
      tp.t += dt;

      if (tp.done < tp.hops && tp.t >= tp.nextAt) {
        tp.from.x = this.x;
        tp.from.y = this.y;

        const nx = rand(70, w.w - 70);
        const top = Math.max(150, w.h * 0.12);
        const ny = rand(top, Math.max(top + 40, w.h * 0.26));
        this.x = nx;
        this.y = ny;
        this.homeX = nx;
        this.baseY = ny;
        this.vx = 0;

        if (w.spawnRing) {
          w.spawnRing(tp.from.x, tp.from.y, {
            color: 'rgba(43,47,51,.5)', r: 12, vr: 220, life: 0.35, width: 1.4
          });
          w.spawnRing(nx, ny, {
            color: 'rgba(230,57,70,.55)', r: 18, vr: 300, life: 0.4, width: 2
          });
        }

        const target = this.aimTarget();
        if (target) {
          const base = Math.atan2(target.y - ny, target.x - nx);
          const count = 3 + this.phase;
          for (let i = 0; i < count; i++) {
            const a = base + (i - (count - 1) / 2) * 0.11;
            w.spawnBullet(
              nx + Math.cos(a) * 30,
              ny + Math.sin(a) * 20,
              a,
              (250 + this.phase * 14) * this.speedMul,
              { r: 5, dmg: 13, kind: 'shard', color: '#7C1E26' }
            );
          }
        }

        w.shake = Math.max(w.shake, 6);
        tp.done += 1;
        tp.nextAt += tp.gap;
        this.sound('teleport');
      }

      if (tp.done >= tp.hops && tp.t >= tp.nextAt + 0.25) {
        this.tele = null;
        this.cool = 0.55 * this.pace();
      }
    }

    drawTelegraphs(ctx) {
      if (this.wall) {
        const wl = this.wall;
        const p = Math.min(1, wl.t / wl.aimDur);
        const w = this.world;
        ctx.save();
        ctx.fillStyle = 'rgba(230,57,70,' + (0.05 + 0.09 * p) + ')';
        ctx.fillRect(0, 2, w.w, 30);
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.25 + 0.45 * p) + ')';
        ctx.lineWidth = 1 + p;
        ctx.setLineDash([6, 7]);
        ctx.beginPath();
        ctx.moveTo(wl.gapX - wl.gapW / 2, 2);
        ctx.lineTo(wl.gapX - wl.gapW / 2, 32);
        ctx.moveTo(wl.gapX + wl.gapW / 2, 2);
        ctx.lineTo(wl.gapX + wl.gapW / 2, 32);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = 'rgba(43,47,51,.4)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(wl.gapX, 32);
        ctx.lineTo(wl.gapX, 52);
        ctx.stroke();

        ctx.fillStyle = 'rgba(124,30,38,.9)';
        ctx.font = '700 7px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText('ПРОХОД // ' + Math.round(wl.gapW) + ' PX', wl.gapX, 48);
        ctx.restore();
      }

      if (this.cascade) {
        const c = this.cascade;
        const p = Math.min(1, c.t / 0.5);
        ctx.save();
        ctx.strokeStyle = 'rgba(230,57,70,' + (0.15 + 0.4 * p) + ')';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 7]);
        for (let layer = 0; layer < 3; layer++) {
          ctx.beginPath();
          ctx.arc(this.x, this.y, 52 + layer * 22 + p * 20, 0, TAU);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(124,30,38,.85)';
        ctx.font = '700 7px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText('КАСКАД // 3 СЛОЯ', this.x, this.y + 108);
        ctx.restore();
      }

      if (this.needles) {
        const nd = this.needles;
        const p = Math.min(1, nd.t / nd.dur);
        ctx.save();
        ctx.strokeStyle = 'rgba(124,30,38,' + (0.2 + 0.45 * p) + ')';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 6]);
        const spread = 0.45 + this.phase * 0.08;
        for (let i = 0; i < nd.count; i++) {
          const f = nd.count === 1 ? 0.5 : i / (nd.count - 1);
          const a = nd.angle + (f - 0.5) * spread;
          ctx.beginPath();
          ctx.moveTo(this.x, this.y + 24);
          ctx.lineTo(this.x + Math.cos(a) * 300, this.y + 24 + Math.sin(a) * 300);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (this.tele) {
        const tp = this.tele;
        ctx.save();
        ctx.strokeStyle = 'rgba(230,57,70,.4)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 6]);
        ctx.beginPath();
        ctx.arc(this.x, this.y, 62 + Math.sin(this.t * 12) * 5, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }


    drawBody(ctx) {
      ctx.save();
      ctx.rotate(-this.rot * 0.35);
      ctx.strokeStyle = 'rgba(43,47,51,.4)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, 84, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(230,57,70,.55)';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 68, i * TAU / 4 + this.rot, i * TAU / 4 + 0.5 + this.rot);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.rotate(this.rot * 0.55);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = -Math.PI / 2 + i * TAU / 8;
        const r = i % 2 === 0 ? 58 : 44;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#2B2F33';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = -Math.PI / 2 + i * TAU / 8;
        const r = i % 2 === 0 ? 40 : 30;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(255,255,255,.3)';
      ctx.lineWidth = 1;
      ctx.stroke();

      for (let i = 0; i < 4; i++) {
        const a = -Math.PI / 2 + i * TAU / 4;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = '#3A3F44';
        ctx.fillRect(-9, -72, 18, 12);
        ctx.strokeStyle = 'rgba(255,255,255,.8)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-9, -72, 18, 12);
        ctx.fillStyle = '#E63946';
        ctx.fillRect(-5, -68, 10, 3);
        ctx.restore();
      }

      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-24, -22);
      ctx.lineTo(-10, -8);
      ctx.lineTo(-22, 8);
      ctx.moveTo(24, 22);
      ctx.lineTo(10, 8);
      ctx.lineTo(22, -8);
      ctx.stroke();
      ctx.restore();

      const pulse = 1 + Math.sin(this.t * 3.4) * 0.07;
      ctx.beginPath();
      ctx.arc(0, 0, 22 * pulse, 0, TAU);
      ctx.fillStyle = '#7C1E26';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 15 * pulse, 0, TAU);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.save();
      ctx.rotate(this.t * 1.8);
      ctx.strokeStyle = 'rgba(255,255,255,.6)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 26, Math.sin(a) * 26);
        ctx.lineTo(Math.cos(a) * 32, Math.sin(a) * 32);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, TAU);
      ctx.fill();
    }
  }

  /* ------------------------------------------------------------
     Фабрика: выбор класса по идентификатору этапа.
     ------------------------------------------------------------ */
  const BOSS_CLASSES = {
    sector: SectorBoss,
    prism: PrismBoss,
    swarm: SwarmBoss,
    omega: OmegaBoss
  };

  function createBoss(world, opts) {
    opts = opts || {};
    let id = opts.bossId;
    if (!id && opts.stage && G.Upgrades && G.Upgrades.bossByStage) {
      id = G.Upgrades.bossByStage(opts.stage).id;
    }
    const Cls = BOSS_CLASSES[id] || SectorBoss;
    return new Cls(world, opts);
  }

  G.Boss = createBoss;
  G.BossBase = BossBase;
  G.BossTypes = BOSS_CLASSES;
})();

