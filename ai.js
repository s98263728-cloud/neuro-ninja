/* ============================================================
   СЕКТОР-01 // ai.js
   Автопилот бойца: сенсорные лучи, оценка траекторий,
   пунктирный вектор уклонения и Dash с неуязвимостью.
   ============================================================ */
(function () {
  'use strict';

  window.Game = window.Game || {};
  const G = window.Game;
  const TAU = Math.PI * 2;

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  function finite(v, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }

  // O(1)-нормализация угла. Бесконечность и NaN раньше превращались
  // в вечный цикл while (diff -= TAU), теперь безопасно дают 0.
  function normAngle(a) {
    if (typeof a !== 'number' || !Number.isFinite(a)) return 0;
    a %= TAU;
    if (a > Math.PI) a -= TAU;
    else if (a < -Math.PI) a += TAU;
    return a;
  }

  class AIController {
    constructor(world, stats) {
      this.world = world;
      this.stats = stats;
      const sensor = finite(stats && stats.sensor, 260);
      this.angle = -Math.PI / 2;
      this.desired = { x: 0, y: -1 };
      this.decideIn = 0;
      this.dashScanIn = 0;
      this.rays = [];
      this.rayCount = Math.round(clamp(12 + (sensor - 45) / 30, 12, 24));
      this.bestCost = 0;
      this.lastDashAt = -99;
      this.lastPlan = -Math.PI / 2;
      this.bladeTarget = null;
      this.bladeWait = 0;
      this.nearBullets = [];
    }

    update(dt, player, world) {
      if (!player || !player.alive) return;
      if (!Number.isFinite(dt) || dt < 0) dt = 0;
      if (dt > 0.1) dt = 0.1;

      // Один проход по пулям: всё, что за пределами радара, в уклонении
      // не участвует. При 300+ снарядах это главный источник экономии CPU.
      this.scanNear(player, world);
      this.computeRays(player, world);

      this.decideIn -= dt;
      if (this.decideIn <= 0) {
        this.decideIn = Math.max(0.02, finite(this.stats.reaction, 0.2) * (0.85 + Math.random() * 0.35));
        this.decide(player, world);
      }
      this.orbitCross(player, world);

      this.dashScanIn -= dt;
      if (this.stats.dashUnlocked && this.dashScanIn <= 0) {
        this.dashScanIn = 0.07 + finite(this.stats.reaction, 0.2) * 0.26;
        this.checkDash(player, world);
      }

      if (this.stats.model === 'blade') this.updateBlade(dt, player, world);
      else if (this.stats.model === 'phantom') this.updatePhantom(dt, player, world);
    }

    /* МОДЕЛЬ-03: ФАНТОМ.
       Оружия нет: каждый рывок оставляет взрывные голограммы. Поэтому
       ИИ использует Dash не только для спасения, но и как основную
       атаку — сразу, как только привод перезарядился. */
    updatePhantom(dt, player, world) {
      if (!this.stats.dashUnlocked || !player || !player.alive) return;
      if (world.cascade || player.dashCd > 0.02 || player.dashT > 0) return;
      const boss = world.boss;
      if (!boss || boss.dead) return;

      let a = this.pickDashDirection(player, world);
      if (a === null) a = Math.atan2(boss.y - player.y, boss.x - player.x);
      if (!Number.isFinite(a)) a = finite(this.angle, -Math.PI / 2);

      if (world.requestDash(a)) {
        this.lastDashAt = world.time;
        this.angle = a;
        this.lastPlan = a;
        this.desired.x = Math.cos(a);
        this.desired.y = Math.sin(a);
        this.decideIn = Math.max(this.decideIn, 0.16);
      }
    }

    /* ПРИЗМА: вращающийся крест.
       Пока лучи горят, ИИ не жмётся в угол, а бежит по окружности
       вокруг босса в сторону вращения и держится в центре
       ближайшего безопасного сектора между лучами. */
    crossInfo(world) {
      const boss = world.boss;
      if (!boss || boss.dead || !boss.cross) return null;
      const c = boss.cross;
      if (c.state !== 'fire') return null;
      const angle = finite(c.angle, 0);
      const spin = finite(c.spin, 1) < 0 ? -1 : 1;
      return { boss: boss, angle: angle, spin: spin };
    }

    orbitCross(player, world) {
      const info = this.crossInfo(world);
      if (!info) return false;
      const boss = info.boss;
      const cx = boss.x;
      const cy = boss.y + 18;
      const rel = Math.atan2(player.y - cy, player.x - cx);
      const dist = Math.hypot(player.x - cx, player.y - cy);

      // Радиус орбиты подстраивается под текущую дистанцию,
      // чтобы не нырять в босса и не упираться в верхнюю кромку.
      let ring = clamp(finite(dist, 170), 128, 196);
      ring = Math.min(ring, Math.max(120, world.h * 0.23));

      const look = rel + info.spin * 0.55;
      let best = Infinity;
      let sector = info.angle + Math.PI / 4;
      for (let k = 0; k < 4; k++) {
        const c = info.angle + Math.PI / 4 + k * Math.PI / 2;
        const d = Math.abs(normAngle(c - look));
        if (d < best) {
          best = d;
          sector = c;
        }
      }
      const goalA = sector + info.spin * 0.14;
      let tx = cx + Math.cos(goalA) * ring;
      let ty = cy + Math.sin(goalA) * ring;
      tx = clamp(tx, 26, world.w - 26);
      ty = clamp(ty, 112, world.h - 30);

      let dx = tx - player.x;
      let dy = ty - player.y;
      let d = Math.hypot(dx, dy);
      if (d < 6) {
        const t = rel + info.spin * Math.PI / 2;
        dx = Math.cos(t);
        dy = Math.sin(t);
        d = 1;
      }
      this.desired.x = dx / d;
      this.desired.y = dy / d;
      this.angle = Math.atan2(this.desired.y, this.desired.x);
      this.lastPlan = this.angle;
      return true;
    }

    /* МОДЕЛЬ-02: КЛИНОК.
       ИИ замечает пулю на границе радиуса взмаха, ждёт задержку
       реакции и резко бьёт катаной. Возврат пуль выполняет main.js. */
    updateBlade(dt, player, world) {
      if (!player.alive || player.slashCd > 0 || player.slashT > 0) {
        this.bladeTarget = null;
        this.bladeWait = 0;
        return;
      }

      const radius = clamp(finite(this.stats.bladeRadius, 64), 10, 300);
      const scanR = radius + 18;
      const scan2 = scanR * scanR;
      let target = null;
      let bestScore = Infinity;

      for (let i = 0; i < world.bullets.length; i++) {
        const b = world.bullets[i];
        const dx = b.x - player.x;
        const dy = b.y - player.y;
        if (dx * dx + dy * dy > scan2) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > radius + b.r) continue;

        const rvx = b.vx - player.vx;
        const rvy = b.vy - player.vy;
        const closing = d > 0.01 ? -(dx * rvx + dy * rvy) / d : 0;
        const score = d - closing * 0.28;

        if (score < bestScore) {
          bestScore = score;
          target = b;
        }
      }

      if (!target) {
        // Ремонт Самурая: лазерные боссы без пуль тоже должны получать
        // урон. В ближнем радиусе ИИ бьёт катаной по корпусу, а main.js
        // выпускает серповидный энерго-разрез.
        const boss = world.boss;
        if (boss && !boss.dead) {
          const bd = Math.hypot(boss.x - player.x, boss.y - player.y);
          const reach = 150 + radius;
          if (bd <= reach + boss.radius * 0.5) {
            if (!Number.isFinite(this.bladeWait)) this.bladeWait = 0;
            this.bladeWait -= dt;
            if (this.bladeWait <= 0) {
              if (world.requestSlash && world.requestSlash()) {
                this.bladeWait = 0.34;
                this.decideIn = Math.max(this.decideIn, 0.1);
              } else {
                this.bladeWait = 0.05;
              }
            }
            return;
          }
        }
        this.bladeTarget = null;
        this.bladeWait = 0;
        return;
      }

      if (target !== this.bladeTarget) {
        this.bladeTarget = target;
        this.bladeWait = (finite(this.stats.bladeDelay, 0.1)) * (0.75 + Math.random() * 0.6);
      }

      if (!Number.isFinite(this.bladeWait)) this.bladeWait = 0;
      this.bladeWait -= dt;
      if (this.bladeWait <= 0) {
        if (world.requestSlash && world.requestSlash()) {
          this.bladeTarget = null;
          this.bladeWait = 0;
          this.decideIn = Math.max(this.decideIn, 0.06);
        } else {
          this.bladeWait = 0.03;
        }
      }
    }

    scanNear(player, world) {
      const radar = clamp(finite(this.stats.sensor, 260), 40, 600);
      const lim = radar + 36;
      const list = [];
      const bullets = world.bullets;
      for (let i = 0; i < bullets.length; i++) {
        const b = bullets[i];
        const dx = b.x - player.x;
        const dy = b.y - player.y;
        const r = lim + b.r;
        if (dx * dx + dy * dy > r * r) continue;
        list.push(b);
      }
      this.nearBullets = list;
    }

    computeRays(player, world) {
      const range = clamp(finite(this.stats.sensor, 260), 40, 600);
      const rotation = finite(world.time, 0) * 0.16;
      const rays = [];
      const bullets = this.nearBullets;

      for (let i = 0; i < this.rayCount; i++) {
        const a = rotation + (i / this.rayCount) * TAU;
        // ПАКТ «СЛЕПОЙ СЕКТОР»: выключаем 4 луча позади курса.
        if (this.stats.blindSector) {
          const arc = (TAU / this.rayCount) * 2.05;
          if (Math.abs(normAngle(a - (this.angle + Math.PI))) < arc) continue;
        }
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        let heat = 0;
        let hitD = 0;
        let hx = 0;
        let hy = 0;

        for (let k = 0; k < bullets.length; k++) {
          const b = bullets[k];
          const dx = b.x - player.x;
          const dy = b.y - player.y;
          const proj = dx * ca + dy * sa;
          if (proj <= 0 || proj > range) continue;
          const perp = Math.abs(dx * sa - dy * ca);
          const cone = b.r + 6 + proj * 0.035;
          if (perp <= cone) {
            const h = 1 - proj / range;
            if (h > heat) {
              heat = h;
              hitD = proj;
              hx = player.x + ca * proj;
              hy = player.y + sa * proj;
            }
          }
        }

        rays.push({ a: a, len: range, heat: heat, hx: hx, hy: hy, hitD: hitD });
      }

      this.rays = rays;
    }

    laserLines(world) {
      const boss = world.boss;
      if (!boss || boss.dead) return [];

      let raw = null;
      if (typeof boss.getAimLines === 'function') {
        try {
          raw = boss.getAimLines();
        } catch (err) {
          raw = null;
        }
      }
      if (raw && raw.length) return this.sanitizeLines(raw);

      const L = boss.laser;
      if (L) {
        return this.sanitizeLines([{
          x: boss.x, y: boss.y + 30, angle: L.angle,
          width: 30, state: L.state, t: L.t, aimDur: L.aimDur
        }]);
      }
      return [];
    }

    // Приводим линии к безопасному виду: NaN/Infinity в angle/width/t
    // ломали перпендикуляры и оценочные функции ИИ.
    sanitizeLines(lines) {
      const out = [];
      if (!lines || !lines.length) return out;
      const max = Math.min(lines.length, 32);
      for (let i = 0; i < max; i++) {
        const line = lines[i];
        if (!line) continue;
        out.push({
          x: finite(line.x, 0),
          y: finite(line.y, 0),
          angle: finite(line.angle, Math.PI / 2),
          width: clamp(finite(line.width, 28), 1, 400),
          state: line.state === 'fire' ? 'fire' : (line.state === 'aim' ? 'aim' : 'idle'),
          t: Math.max(0, finite(line.t, 0)),
          aimDur: Math.max(0, finite(line.aimDur, 0)),
          kind: line.kind === 'cross' ? 'cross' : 'laser',
          spin: finite(line.spin, 0)
        });
      }
      return out;
    }

    decide(player, world) {
      const best = this.pickDirection(player, world, 1);
      const sloppy = clamp((this.stats.reaction - 0.14) / 0.44, 0, 1);
      // На 6-10 уровне ИИ не паникует: сглаженный шум и меньше
      // случайных рывков в сторону.
      const calm = this.stats.aiLevel >= 6 ? 0.35 : 1;
      const noise = sloppy * 0.5 * calm;
      let a = best.angle;

      if (Math.random() < sloppy * 0.18 * calm) {
        a += (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.7);
      } else {
        a += (Math.random() - 0.5) * noise;
      }

      if (!Number.isFinite(a)) a = finite(this.angle, -Math.PI / 2);
      this.angle = a;
      this.lastPlan = a;
      this.bestCost = finite(best.cost, 0);
      this.desired.x = Math.cos(a);
      this.desired.y = Math.sin(a);
    }

    pickDirection(player, world, horizon) {
      let steps = this.stats.reaction <= 0.2 ? 48 : (this.stats.reaction <= 0.4 ? 32 : 24);
      if (this.stats.aiLevel >= 6) steps = 48;
      let bestAngle = this.angle;
      let bestCost = Infinity;
      // Лазерные линии одинаковы для всех направлений — считаем один раз,
      // а не 24-48 раз за кадр (раньше это давало тяжёлые пики CPU).
      const lines = this.laserLines(world);

      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * TAU;
        const c = this.directionCost(a, player, world, horizon, lines);
        if (Number.isFinite(c) && c < bestCost) {
          bestCost = c;
          bestAngle = a;
        }
      }

      if (!Number.isFinite(bestAngle)) bestAngle = -Math.PI / 2;
      return { angle: bestAngle, cost: Number.isFinite(bestCost) ? bestCost : 0 };
    }

    directionCost(a, player, world, horizon, preLines) {
      const st = this.stats;
      if (!player || !Number.isFinite(a) ||
          !Number.isFinite(player.x) || !Number.isFinite(player.y)) {
        return 1e9;
      }
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const boss = world.boss;
      let cost = 0;

      const px = player.x + dx * st.speed * horizon * 0.75;
      const py = player.y + dy * st.speed * horizon * 0.75;
      const pad = 26;

      if (px < pad) cost += (pad - px) * 30;
      if (px > world.w - pad) cost += (px - (world.w - pad)) * 30;
      if (py < 110) cost += (110 - py) * 28;
      if (py > world.h - 90) cost += (py - (world.h - 90)) * 45;

      const safety = st.hitR + 5 + st.reaction * 16;
      const bullets = this.nearBullets;
      const sensorLim = st.sensor + 18;
      const vpx = dx * st.speed * 0.9;
      const vpy = dy * st.speed * 0.9;
      const horizonT = 1.35;

      for (let i = 0; i < bullets.length; i++) {
        const b = bullets[i];
        const relx = b.x - player.x;
        const rely = b.y - player.y;
        const lim = sensorLim + b.r;
        if (relx * relx + rely * rely > lim * lim) continue;

        const br = b.r + safety;
        const rvx = b.vx - vpx;
        const rvy = b.vy - vpy;
        const vv = rvx * rvx + rvy * rvy;
        let t = 0;

        if (vv > 1e-4) {
          t = -(relx * rvx + rely * rvy) / vv;
          if (t < 0) t = 0;
        }
        if (t > horizonT || b.life < t) continue;

        const cx = relx + rvx * t;
        const cy = rely + rvy * t;
        const d = Math.sqrt(cx * cx + cy * cy);

        if (d < br) {
          const q = br - d;
          const urgency = 1 + (1 - t / horizonT) * 1.2;
          cost += q * q * urgency;
        }
      }

      // ИИ 6-10 ур.: просчёт на 0.6-0.8 с вперёд. Ищем не просто
      // «подальше от пуль», а безопасный карман между двумя рядами
      // и плавно ведём корпус в его центр.
      if (st.aiLevel >= 6) {
        cost += this.predictiveCost(dx, dy, player, bullets, st);
      }

      if (boss && !boss.dead) {
        const ex = player.x + dx * st.speed * horizon * 0.68;
        const ey = player.y + dy * st.speed * horizon * 0.68;
        const bdx = ex - boss.x;
        const bdy = ey - boss.y;
        const bd = Math.sqrt(bdx * bdx + bdy * bdy) || 1;

        if (bd < boss.radius + 34) cost += (boss.radius + 34 - bd) * 90;
        cost += Math.abs(bd - st.preferredDist) * 0.32;

        // Лазерные линии босса — опасные зоны. Пока идёт прицеливание,
        // ИИ уходит перпендикулярно линии огня; после выстрела — экстренно.
        const lines = preLines || this.laserLines(world);
        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          const ca = Math.cos(line.angle);
          const sa = Math.sin(line.angle);
          const nx = -sa;
          const ny = ca;
          const width = (line.width || 28) * 0.5;
          const relx = px - line.x;
          const rely = py - line.y;
          const perpNew = Math.abs(relx * nx + rely * ny);
          const alongNew = relx * ca + rely * sa;
          const firing = line.state === 'fire';
          const danger = width + st.hitR + (firing ? 6 : 14);

          if (alongNew > -60 && perpNew < danger) {
            cost += (danger - perpNew) * (firing ? 120 : 58);
          }

          const prx = player.x - line.x;
          const pry = player.y - line.y;
          const perpNow = Math.abs(prx * nx + pry * ny);
          const alongNow = prx * ca + pry * sa;

          if (!firing && alongNow > -60 && perpNow < danger * 2.4) {
            const approach = perpNew - perpNow;
            if (approach < 0) cost += (-approach) * 48;
            const perpMove = Math.abs(dx * nx + dy * ny);
            cost += Math.max(0, 0.62 - perpMove) * 30;
          }
        }

        // ОМЕГА: стена пуль — тянемся к центру узкого прохода.
        if (boss.wall && !boss.wall.fired) {
          const wl = boss.wall;
          const off = Math.abs(px - wl.gapX);
          const half = wl.gapW / 2;
          if (off > half - 8) cost += (off - half + 8) * 7;
        }
      }

      cost += Math.abs(px - world.w / 2) * 0.018;

      const diff = normAngle(a - this.angle);
      cost += Math.abs(diff) * 3.2;

      // NaN/Infinity из физики не должны попадать в сравнение стоимостей.
      return Number.isFinite(cost) ? cost : 1e9;
    }

    // Оценка «кармана»: для трёх срезов 0.6 / 0.7 / 0.8 с считаем
    // две ближайшие пули вокруг будущей точки корпуса. Если зазор
    // между ними шире хитбокса — направление получает бонус.
    predictiveCost(dx, dy, player, bullets, st) {
      const times = [0.6, 0.7, 0.8];
      const speed = finite(st.speed, 200) * 0.92;
      const safe = st.hitR + 6.5;
      let cost = 0;

      for (let ti = 0; ti < times.length; ti++) {
        const t = times[ti];
        const px = player.x + dx * speed * t;
        const py = player.y + dy * speed * t;
        let d1 = Infinity;
        let d2 = Infinity;

        for (let i = 0; i < bullets.length; i++) {
          const b = bullets[i];
          if (b.life < t) continue;
          const bx = b.x + b.vx * t;
          const by = b.y + b.vy * t;
          const ddx = px - bx;
          const ddy = py - by;
          const d = Math.sqrt(ddx * ddx + ddy * ddy) - b.r;
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }

        if (!Number.isFinite(d1)) continue;
        if (d1 < safe) {
          const q = safe - d1;
          cost += q * q * 190;
        } else {
          // Чем симметричнее пули по бокам, тем ближе центр кармана.
          const pocket = Math.min(64, d2 - d1);
          cost -= Math.min(6, pocket * 0.075);
          if (d2 < safe * 2.2) cost += (safe * 2.2 - d2) * 2.4;
        }
      }

      return Number.isFinite(cost) ? cost : 0;
    }

    pickDashDirection(player, world) {
      const st = this.stats;
      const dist = clamp(finite(st.dashSpeed, 320) * finite(st.dashTime, 0.16), 10, 400);
      const margin = 58;
      const steps = 24;
      let bestA = null;
      let bestScore = Infinity;
      const lines = this.laserLines(world);

      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const lx = player.x + ca * dist;
        const ly = player.y + sa * dist;

        if (lx < margin || lx > world.w - margin) continue;
        if (ly < 140 || ly > world.h - margin) continue;

        let score = Math.abs(lx - world.w / 2) * 0.08;
        score += Math.abs(ly - (world.h - 230)) * 0.05;

        const diff = normAngle(a - this.angle);
        score += Math.abs(diff) * 1.2;

        const tEnd = finite(st.dashTime, 0.16) + 0.14;
        const spd = finite(st.speed, 200);
        for (let k = 0; k < this.nearBullets.length; k++) {
          const b = this.nearBullets[k];
          if (b.life < tEnd) continue;
          const bx = b.x + b.vx * tEnd;
          const by = b.y + b.vy * tEnd;
          const px = lx + ca * spd * 0.14;
          const py = ly + sa * spd * 0.14;
          const ddx = bx - px;
          const ddy = by - py;
          const d = Math.sqrt(ddx * ddx + ddy * ddy);
          const r = b.r + st.hitR + 6;
          if (d < r) {
            const q = r - d;
            score += q * q * 24;
          }
        }

        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          const ca2 = Math.cos(line.angle);
          const sa2 = Math.sin(line.angle);
          const rx = lx - line.x;
          const ry = ly - line.y;
          const along = rx * ca2 + ry * sa2;
          if (along < -20) continue;
          const perp = Math.abs(-rx * sa2 + ry * ca2);
          const lim = (line.width || 28) * 0.5 + st.hitR + 12;
          if (perp < lim) score += (lim - perp) * 30;
        }

        if (Number.isFinite(score) && score < bestScore) {
          bestScore = score;
          bestA = a;
        }
      }

      return bestA;
    }

    checkDash(player, world) {
      if (!this.stats.dashUnlocked) return;
      if (!player.alive || player.dashCd > 0 || player.dashT > 0) return;

      const st = this.stats;
      const range = Math.max(90, finite(st.sensor, 260) * 1.15);
      let threat = null;
      let threatTime = Infinity;

      for (let i = 0; i < this.nearBullets.length; i++) {
        const b = this.nearBullets[i];
        const dx = b.x - player.x;
        const dy = b.y - player.y;
        if (Math.abs(dx) > range || Math.abs(dy) > range) continue;

        const rvx = b.vx - player.vx;
        const rvy = b.vy - player.vy;
        const vv = rvx * rvx + rvy * rvy;
        if (vv < 4) continue;

        let t = -(dx * rvx + dy * rvy) / vv;
        if (t < 0) t = 0;
        if (t > 0.55) continue;

        const cx = dx + rvx * t;
        const cy = dy + rvy * t;
        const dmin = Math.sqrt(cx * cx + cy * cy);

        if (dmin < st.hitR + b.r + 2 && t < threatTime) {
          threatTime = t;
          threat = b;
        }
      }

      let laserThreat = false;
      const lines = this.laserLines(world);

      for (let li = 0; li < lines.length && !laserThreat; li++) {
        const line = lines[li];
        const ldx = Math.cos(line.angle);
        const ldy = Math.sin(line.angle);
        const vx = player.x - line.x;
        const vy = player.y - line.y;
        const proj = vx * ldx + vy * ldy;

        if (proj > 0) {
          const perp = Math.abs(-vx * ldy + vy * ldx);
          const lim = (line.width || 28) * 0.5 + st.hitR + 2;
          if (perp < lim) {
            if (line.state === 'fire') laserThreat = true;
            else if (line.state === 'aim' && line.t > line.aimDur - (st.reaction * 0.8 + 0.12)) {
              laserThreat = true;
            }
          }
        }
      }

      if (!threat && !laserThreat) return;

      const window = 0.06 + st.reaction * 0.4;
      if (threat && threatTime > window) return;

      // Крест ПРИЗМЫ: рывок по касательной в сторону вращения —
      // корпус проходит сквозь луч и выходит в следующий безопасный сектор.
      if (laserThreat) {
        const info = this.crossInfo(world);
        if (info) {
          const boss = info.boss;
          const rel = Math.atan2(player.y - (boss.y + 18), player.x - boss.x);
          const a = rel + info.spin * Math.PI / 2;
          const dashDist = clamp(finite(st.dashSpeed, 320) * finite(st.dashTime, 0.16), 10, 400);
          const landX = player.x + Math.cos(a) * dashDist;
          const landY = player.y + Math.sin(a) * dashDist;
          if (landX > 54 && landX < world.w - 54 && landY > 100 && landY < world.h - 54) {
            if (world.requestDash(a)) {
              this.lastDashAt = world.time;
              this.angle = a;
              this.lastPlan = a;
              this.desired.x = Math.cos(a);
              this.desired.y = Math.sin(a);
              this.decideIn = Math.max(this.decideIn, 0.16);
              return;
            }
          }
        }
      }

      const a = this.pickDashDirection(player, world);
      if (a === null) return;
      const dashDist = clamp(finite(st.dashSpeed, 320) * finite(st.dashTime, 0.16), 10, 400);
      const landX = player.x + Math.cos(a) * dashDist;
      const landY = player.y + Math.sin(a) * dashDist;
      const m = 54;

      if (landX < m || landX > world.w - m || landY < 100 || landY > world.h - m) return;

      if (world.requestDash(a)) {
        this.lastDashAt = world.time;
        this.angle = a;
        this.lastPlan = a;
        this.desired.x = Math.cos(a);
        this.desired.y = Math.sin(a);
        this.decideIn = Math.max(this.decideIn, 0.16);
      }
    }
  }

  G.AIController = AIController;
})();
