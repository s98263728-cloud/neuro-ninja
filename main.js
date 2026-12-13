/* ============================================================
   СЕКТОР-01 // main.js
   Движок арены, рендер, звук Web Audio, UI лаборатории.
   ============================================================ */
(function () {
  'use strict';

  window.Game = window.Game || {};
  const G = window.Game;
  const U = G.Upgrades;
  const TAU = Math.PI * 2;
  const ROMAN = ['I', 'II', 'III'];
  const MONO = 'ui-monospace, "Cascadia Mono", "Segoe UI Mono", Consolas, monospace';
  const SANS = '"Segoe UI", "Inter", system-ui, -apple-system, Arial, sans-serif';
  const MAX_BULLETS = 900;
  const MAX_PARTICLES = 120;
  const MAX_HOLOS = 90;
  const FIXED_DT = 1 / 60;
  const MAX_STEPS = 5;

  const el = {
    stage: document.getElementById('stage'),
    canvas: document.getElementById('game'),
    hud: document.getElementById('hud'),
    bossName: document.getElementById('bossName'),
    bossFill: document.getElementById('bossFill'),
    phaseLabel: document.getElementById('phaseLabel'),
    lifeWrap: document.getElementById('lifeWrap'),
    lifePip: document.getElementById('lifePip'),
    lifeNum: document.getElementById('lifeNum'),
    shieldTag: document.getElementById('shieldTag'),
    dataNum: document.getElementById('dataNum'),
    speedBtn: document.getElementById('speedBtn'),
    soundBtn: document.getElementById('soundBtn'),
    pauseBtn: document.getElementById('pauseBtn'),
    ultWrap: document.getElementById('ultWrap'),
    ultName: document.getElementById('ultName'),
    ultFill: document.getElementById('ultFill'),
    ultState: document.getElementById('ultState'),
    emergencyBtn: document.getElementById('emergencyBtn'),
    emgCd: document.getElementById('emgCd'),
    emgFill: document.getElementById('emgFill'),
    lab: document.getElementById('lab'),
    labLevel: document.getElementById('labLevel'),
    labData: document.getElementById('labData'),
    labXp: document.getElementById('labXp'),
    labWins: document.getElementById('labWins'),
    resetBtn: document.getElementById('resetBtn'),
    labScroll: document.getElementById('labScroll'),
    modelSwitch: document.getElementById('modelSwitch'),
    bossSwitch: document.getElementById('bossSwitch'),
    labCircle: document.getElementById('labCircle'),
    upgradeList: document.getElementById('upgradeList'),
    ultList: document.getElementById('ultList'),
    protocolArea: document.getElementById('protocolArea'),
    pendingNotice: document.getElementById('pendingNotice'),
    startBtn: document.getElementById('startBtn'),
    footBossName: document.getElementById('footBossName'),
    footBossLvl: document.getElementById('footBossLvl'),
    result: document.getElementById('result'),
    resultCard: document.querySelector('#result .result-card'),
    resultBadge: document.getElementById('resultBadge'),
    rSerial: document.getElementById('rSerial'),
    resultTitle: document.getElementById('resultTitle'),
    resultSub: document.getElementById('resultSub'),
    rData: document.getElementById('rData'),
    rTime: document.getElementById('rTime'),
    rGraze: document.getElementById('rGraze'),
    rDmg: document.getElementById('rDmg'),
    resultNote: document.getElementById('resultNote'),
    toLabBtn: document.getElementById('toLabBtn'),
    pause: document.getElementById('pause'),
    resumeBtn: document.getElementById('resumeBtn'),
    abortBtn: document.getElementById('abortBtn'),
    pactArea: document.getElementById('pactArea'),
    pactNote: document.getElementById('pactNote'),
    rushDraft: document.getElementById('rushDraft'),
    rushDraftInfo: document.getElementById('rushDraftInfo'),
    rushDraftChoices: document.getElementById('rushDraftChoices'),
    toast: document.getElementById('toast')
  };

  const ctx = el.canvas.getContext('2d');

  let profile = U.load();
  let mode = 'lab';
  let paused = false;
  let speed = profile.speed === 2 ? 2 : 1;
  let world = null;
  let ai = null;
  let view = { w: 540, h: 960, scale: 1 };
  let dpr = 1;
  let lastTs = 0;
  let labTime = 0;
  let toastTimer = 0;
  let resultInfo = null;
  let rushHold = false;
  const hudCache = {};

  function curModel() { return U.active(profile); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function finite(v, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }
  // Нормализация угла за O(1): без while, NaN/Infinity больше не могут
  // подвесить кадр в цикле «diff -= TAU».
  function normAngle(a) {
    if (typeof a !== 'number' || !Number.isFinite(a)) return 0;
    a %= TAU;
    if (a > Math.PI) a -= TAU;
    else if (a < -Math.PI) a += TAU;
    return a;
  }
  function pad3(n) { return String(Math.max(0, Math.floor(n))).padStart(3, '0'); }
  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  /* ------------------------------------------------------------
     Звук: синтез через Web Audio API
     ------------------------------------------------------------ */
  const Sound = {
    ctx: null,
    master: null,
    enabled: !profile.muted,
    noiseBuf: null,
    last: {},

    unlock() {
      try {
        const ua = navigator.userActivation;
        if (ua && !ua.isActive && !ua.hasBeenActive) return;
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          this.ctx = new AC();
          this.master = this.ctx.createGain();
          this.master.gain.value = 0.5;
          this.master.connect(this.ctx.destination);
          const len = Math.floor(this.ctx.sampleRate * 1.0);
          this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
          const data = this.noiseBuf.getChannelData(0);
          for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
      } catch (err) {
        this.ctx = null;
      }
    },

    ok() { return !!(this.ctx && this.enabled); },

    gate(key, ms) {
      const n = performance.now();
      if (this.last[key] && n - this.last[key] < ms) return false;
      this.last[key] = n;
      return true;
    },

    tone(type, f0, f1, dur, gain, delay) {
      if (!this.ok()) return;
      const t0 = this.ctx.currentTime + (delay || 0);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(1, f0), t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.02, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    },

    noise(dur, gain, f0, f1, q) {
      if (!this.ok() || !this.noiseBuf) return;
      const t0 = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q || 1;
      bp.frequency.setValueAtTime(Math.max(40, f0), t0);
      bp.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start(t0);
      src.stop(t0 + dur + 0.03);
    },

    play(name) {
      if (!this.ok()) return;
      switch (name) {
        case 'ui':
          this.tone('square', 780, 620, 0.05, 0.035);
          break;
        case 'shot':
          if (!this.gate('shot', 28)) return;
          this.tone('square', 540, 250, 0.05, 0.018);
          break;
        case 'heavy':
          this.tone('sawtooth', 210, 70, 0.12, 0.06);
          break;
        case 'bossShot':
          if (!this.gate('bossShot', 60)) return;
          this.tone('sine', 150, 82, 0.1, 0.02);
          break;
        case 'bossAimed':
          if (!this.gate('bossAimed', 70)) return;
          this.tone('square', 260, 120, 0.07, 0.018);
          break;
        case 'dash':
          this.noise(0.2, 0.08, 1500, 260, 1.3);
          this.tone('sine', 820, 230, 0.16, 0.018);
          break;
        case 'graze':
          if (!this.gate('graze', 45)) return;
          this.tone('triangle', 1500, 1900, 0.03, 0.02);
          break;
        case 'reset':
          this.tone('square', 1250, 820, 0.05, 0.025);
          break;
        case 'hit':
          this.noise(0.18, 0.15, 900, 120, 0.7);
          this.tone('sine', 110, 45, 0.2, 0.09);
          break;
        case 'shield':
          this.tone('square', 1400, 700, 0.09, 0.03);
          break;
        case 'laserCharge':
          this.tone('sawtooth', 180, 900, 0.9, 0.02);
          break;
        case 'laser':
          this.noise(0.45, 0.13, 2400, 500, 0.9);
          this.tone('sawtooth', 95, 48, 0.45, 0.045);
          break;
        case 'phase':
          this.tone('sine', 280, 140, 0.18, 0.05);
          this.tone('sine', 220, 100, 0.2, 0.04, 0.16);
          break;
        case 'victory':
          this.tone('triangle', 440, 440, 0.12, 0.05);
          this.tone('triangle', 554, 554, 0.12, 0.045, 0.12);
          this.tone('triangle', 660, 660, 0.14, 0.045, 0.24);
          this.tone('triangle', 880, 880, 0.2, 0.04, 0.38);
          break;
        case 'defeat':
          this.tone('sawtooth', 300, 290, 0.16, 0.045);
          this.tone('sawtooth', 230, 220, 0.18, 0.04, 0.16);
          this.tone('sawtooth', 160, 80, 0.3, 0.045, 0.34);
          break;
        case 'start':
          this.tone('square', 660, 660, 0.08, 0.03);
          this.tone('square', 880, 880, 0.1, 0.028, 0.09);
          break;
        case 'slash':
          if (!this.gate('slash', 55)) return;
          this.noise(0.16, 0.075, 3800, 1500, 2.1);
          this.tone('triangle', 2100, 760, 0.12, 0.03);
          break;
        case 'emp':
          this.noise(0.34, 0.11, 240, 1500, 0.8);
          this.tone('sine', 560, 58, 0.3, 0.05);
          break;
        case 'blink':
          this.noise(0.18, 0.07, 2400, 520, 1.4);
          this.tone('triangle', 640, 1180, 0.12, 0.03);
          break;
        case 'salvo':
          this.tone('sawtooth', 320, 70, 0.16, 0.055);
          this.tone('square', 520, 260, 0.1, 0.025, 0.05);
          break;
        case 'whirl':
          this.noise(0.3, 0.09, 900, 3600, 1.6);
          this.tone('triangle', 640, 1280, 0.24, 0.03);
          break;
        case 'teleport':
          this.noise(0.22, 0.08, 2200, 260, 1.2);
          this.tone('sine', 900, 180, 0.2, 0.035);
          break;
        case 'shadow':
          this.tone('triangle', 420, 620, 0.16, 0.03);
          this.tone('sine', 620, 380, 0.18, 0.025, 0.08);
          break;
        case 'holo':
          if (!this.gate('holo', 70)) return;
          this.tone('triangle', 980, 1460, 0.05, 0.018);
          break;
        case 'holoHit':
          if (!this.gate('holoHit', 45)) return;
          this.noise(0.14, 0.06, 1500, 380, 1.3);
          this.tone('square', 420, 150, 0.08, 0.025);
          break;
        case 'cascade':
          if (!this.gate('cascade', 90)) return;
          this.noise(0.18, 0.06, 2400, 700, 1.2);
          this.tone('sawtooth', 760, 320, 0.12, 0.03);
          break;
        case 'singularity':
          this.tone('sine', 90, 420, 0.42, 0.055);
          this.noise(0.36, 0.07, 300, 1800, 0.9);
          break;
        case 'ghoststorm':
          this.noise(0.26, 0.08, 1800, 4200, 1.5);
          this.tone('triangle', 320, 880, 0.22, 0.035);
          break;
        case 'emergency':
          this.noise(0.3, 0.1, 1800, 220, 1.2);
          this.tone('sine', 980, 160, 0.26, 0.04);
          this.tone('square', 620, 310, 0.1, 0.025, 0.05);
          break;
        case 'drone':
          if (!this.gate('drone', 60)) return;
          this.tone('sawtooth', 420, 260, 0.1, 0.02);
          break;
        case 'split':
          if (!this.gate('split', 50)) return;
          this.noise(0.18, 0.06, 1400, 320, 1.4);
          break;
        case 'wall':
          this.tone('sine', 120, 46, 0.3, 0.07);
          this.noise(0.24, 0.06, 600, 140, 0.8);
          break;
        case 'needle':
          if (!this.gate('needle', 70)) return;
          this.tone('triangle', 1600, 520, 0.12, 0.02);
          break;
        default:
          break;
      }
    }
  };


  /* ------------------------------------------------------------
     Масштаб и координатная сетка
     ------------------------------------------------------------ */
  function resize() {
    const rect = el.stage.getBoundingClientRect();
    const cw = Math.max(1, rect.width);
    const ch = Math.max(1, rect.height);
    dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    el.canvas.width = Math.round(cw * dpr);
    el.canvas.height = Math.round(ch * dpr);
    el.canvas.style.width = cw + 'px';
    el.canvas.style.height = ch + 'px';
    const s = cw / 540;
    view.w = 540;
    view.h = ch / s;
    view.scale = s;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
    layoutWorld();
  }

  function layoutWorld() {
    if (!world) return;
    world.w = view.w;
    world.h = view.h;

    if (world.boss) {
      const b = world.boss;
      b.baseY = b.demo ? Math.max(92, view.h * 0.085) : Math.max(160, view.h * 0.19);
      b.x = clamp(b.x, 90, view.w - 90);
      b.y = b.baseY;
    }

    if (world.player) {
      const p = world.player;
      p.x = clamp(p.x, 20, view.w - 20);
      p.y = clamp(p.y, 110, view.h - 20);
    }
  }

  /* ------------------------------------------------------------
     Боец и мир
     ------------------------------------------------------------ */
  function makePlayer(stats, w) {
    const p = {
      x: w.w / 2,
      y: Math.min(w.h - 140, w.h * 0.66),
      vx: 0,
      vy: 0,
      face: -Math.PI / 2,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      stats: stats,
      shield: stats.shieldHits,
      dashT: 0,
      dashCd: 0,
      dashDX: 0,
      dashDY: 1,
      invuln: 0,
      fireT: 0.35,
      shotCount: 0,
      alive: true,
      hitFlash: 0,
      ghostT: 0,
      slashCd: 0,
      slashT: 0,
      slashCenter: 0,
      slashCount: 0,
      whirlT: 0,
      teleT: 0,
      teleHome: null,
      kineticT: 0,
      holoT: 0,
      scarf: [],
      flow: { x: 0, y: 1 }
    };
    for (let i = 0; i < 8; i++) {
      p.scarf.push({ x: p.x, y: p.y + i * 6 });
    }
    return p;
  }

  function attachWorldMethods(w) {
    w.addData = function (n) {
      this.earned += Math.max(0, Math.round(n));
    };

    w.spawnBullet = function (x, y, angle, sp, opts) {
      opts = opts || {};
      // Санитизация: повреждённая математика (NaN/Infinity) не должна
      // плодить «мёртвые» снаряды и отравлять следующие кадры.
      if (!Number.isFinite(x)) x = this.w / 2;
      if (!Number.isFinite(y)) y = 0;
      if (!Number.isFinite(angle)) angle = Math.PI / 2;
      if (!Number.isFinite(sp)) sp = 180;
      sp *= this.bulletSpeedMul || 1;
      sp = Math.max(-2400, Math.min(2400, sp));
      x = Math.max(-80, Math.min(this.w + 80, x));
      if (this.bullets.length >= MAX_BULLETS) return null;
      const b = {
        x: x,
        y: y,
        vx: Math.cos(angle) * sp,
        vy: Math.sin(angle) * sp,
        r: opts.r || 6,
        kind: opts.kind || 'orb',
        color: opts.color || '#E63946',
        dmg: opts.dmg || 12,
        life: opts.life || 12,
        killable: !!opts.hp,
        hp: opts.hp || 0,
        turn: opts.turn || 0,
        data: opts.data || 0,
        splitAt: opts.splitAt !== undefined ? opts.splitAt : -1,
        splitN: opts.splitN || 0,
        splitSpeed: opts.splitSpeed || 0,
        childR: opts.childR || 4,
        childDmg: opts.childDmg || 8,
        childKind: opts.childKind || 'shard',
        childColor: opts.childColor || '#7C1E26',
        splitBase: Math.random() * TAU,
        grazed: false,
        spin: Math.random() * TAU
      };
      this.bullets.push(b);
      return b;
    };

    w.getAimTarget = function () {
      if (this.decoys && this.decoys.length) {
        const d = this.decoys[this.decoys.length - 1];
        return { x: d.x, y: d.y };
      }
      const p = this.player;
      return p ? { x: p.x, y: p.y } : { x: this.w / 2, y: this.h - 120 };
    };

    w.hitPlayer = function (dmg) { hitPlayer(this, dmg); };
    w.onBossDown = function () { onBossDown(this); };
    w.onPhaseChange = function (phase) { onPhaseChange(this, phase); };
    w.requestDash = function (angle) { return playerDash(this.player, angle); };
    w.requestSlash = function () { return bladeSlash(this); };
    w.playSound = function (name) { Sound.play(name); };
    w.spawnRing = function (x, y, opts) { spawnRing(this, x, y, opts); };
    w.spawnShard = function (x, y, opts) { spawnShard(this, x, y, opts); };
  }

  function createBattleWorld(stats, model) {
    const w = {
      w: view.w,
      h: view.h,
      time: 0,
      bullets: [],
      shots: [],
      particles: [],
      labels: [],
      ghosts: [],
      blinks: [],
      decoys: [],
      holos: [],
      ghostVolley: [],
      shadowFans: [],
      cascade: null,
      singularity: null,
      nuclearPending: false,
      holosSpawned: 0,
      holosHit: 0,
      shake: 0,
      banner: null,
      earned: 0,
      dmgAcc: 0,
      grazes: 0,
      shotsFired: 0,
      shotsHit: 0,
      bossDamage: 0,
      greedCd: 0,
      over: null,
      finished: false,
      finishDelay: 0,
      demo: false,
      modelId: model.model,
      ultDef: U.getUlt(model.ult) || U.ultsFor(model.model)[0] || null,
      ultCd: 0,
      safeT: 0,
      whirlT: 0,
      emergencyCd: 0,
      emergencyMax: 12,
      bulletSpeedMul: profile.pacts && profile.pacts.turbo ? 1.35 : 1,
      rush: null,
      bossStage: 1,
      circle: model.circle || 1
    };
    const rush = !!model.rushMode && !!profile.rushUnlocked;
    if (rush) {
      w.rush = { active: true, index: 0, cleared: 0, total: U.TOTAL_STAGES, pending: 0 };
      w.bossStage = 1;
    } else {
      w.bossStage = model.selectedBoss || 1;
    }
    w.player = makePlayer(stats, w);
    const bossDef = U.bossByStage(w.bossStage);
    w.boss = new G.Boss(w, {
      bossId: bossDef.id,
      level: model.bossLevel,
      circle: model.circle || 1
    });
    attachWorldMethods(w);
    return w;
  }

  function buildLabWorld() {
    const w = {
      w: view.w,
      h: view.h,
      time: 0,
      bullets: [],
      shots: [],
      particles: [],
      labels: [],
      ghosts: [],
      blinks: [],
      decoys: [],
      holos: [],
      ghostVolley: [],
      shadowFans: [],
      cascade: null,
      singularity: null,
      holosSpawned: 0,
      holosHit: 0,
      shake: 0,
      banner: null,
      earned: 0,
      dmgAcc: 0,
      grazes: 0,
      shotsFired: 0,
      shotsHit: 0,
      bossDamage: 0,
      greedCd: 0,
      over: null,
      finished: false,
      finishDelay: 0,
      demo: true,
      bulletSpeedMul: 1
    };
    w.player = null;
    const model = curModel();
    const demoStage = model.rushMode && profile.rushUnlocked ? 1 : (model.selectedBoss || 1);
    const bossDef = U.bossByStage(demoStage);
    w.boss = new G.Boss(w, {
      bossId: bossDef.id,
      level: model.bossLevel,
      circle: model.circle || 1,
      demo: true
    });
    attachWorldMethods(w);
    world = w;
    ai = null;
  }

  /* ------------------------------------------------------------
     Обновление бойца
     ------------------------------------------------------------ */
  function updateScarf(p, dt, time) {
    if (!p.scarf.length) return;
    const pts = p.scarf;
    pts[0].x = p.x;
    pts[0].y = p.y - 2;

    const spd = Math.hypot(p.vx, p.vy);
    let fx;
    let fy;
    if (spd > 20) {
      fx = -p.vx / spd;
      fy = -p.vy / spd;
    } else {
      fx = Math.cos(p.face + Math.PI - 0.35);
      fy = Math.sin(p.face + Math.PI - 0.35);
    }

    const kf = 1 - Math.exp(-dt * 7);
    p.flow.x += (fx - p.flow.x) * kf;
    p.flow.y += (fy - p.flow.y) * kf;

    const fl = Math.hypot(p.flow.x, p.flow.y) || 1;
    const ux = p.flow.x / fl;
    const uy = p.flow.y / fl;
    const pxv = -uy;
    const pyv = ux;

    let ax = pts[0].x;
    let ay = pts[0].y;

    for (let i = 1; i < pts.length; i++) {
      const sway = Math.sin(time * 6 - i * 0.85) * (0.8 + i * 0.7)
        + Math.sin(time * 2.3 + i * 1.7) * 1.4;
      const tx = ax + ux * 4.8 + pxv * sway * 0.8;
      const ty = ay + uy * 4.8 + pyv * sway * 0.8;
      const k = 1 - Math.exp(-dt * Math.max(7, 17 - i * 1.1));
      pts[i].x += (tx - pts[i].x) * k;
      pts[i].y += (ty - pts[i].y) * k;
      ax = pts[i].x;
      ay = pts[i].y;
    }
  }

  function pushShot(w, x, y, vx, vy, opts) {
    opts = opts || {};
    const shot = {
      x: x,
      y: y,
      vx: vx,
      vy: vy,
      r: opts.r || 3.2,
      dmg: opts.dmg || 1,
      heavy: !!opts.heavy,
      homing: !!opts.homing,
      reflect: !!opts.reflect,
      wave: !!opts.wave,
      life: opts.life || 2.5
    };
    w.shots.push(shot);
    w.shotsFired += 1;
    return shot;
  }

  /* ------------------------------------------------------------
     МОДЕЛЬ-03: ФАНТОМ — взрывные голограммы-заряды
     ------------------------------------------------------------ */
  function spawnHolo(w, x, y, opts) {
    opts = opts || {};
    if (!w || !w.holos) return null;
    if (w.holos.length >= MAX_HOLOS) return null;
    const p = w.player;
    let dmg = opts.dmg || (p && p.stats && p.stats.phantomDamage) || 20;
    let heavy = false;
    if (p && p.stats && p.stats.model === 'phantom' && p.stats.heavyEvery > 0) {
      p.holoCount = (p.holoCount || 0) + 1;
      if (p.holoCount % p.stats.heavyEvery === 0) {
        heavy = true;
        dmg *= 3;
      }
    }
    const h = {
      x: x,
      y: y,
      t: 0,
      fuse: 0.4,
      state: 'charge',
      dmg: dmg,
      heavy: heavy,
      vx: 0,
      vy: 0,
      spin: Math.random() * TAU
    };
    w.holos.push(h);
    w.holosSpawned = (w.holosSpawned || 0) + 1;
    if (w.holos.length > MAX_HOLOS) w.holos.splice(0, w.holos.length - MAX_HOLOS);
    Sound.play('holo');
    return h;
  }

  function spawnPhantomBurst(w, x, y, n) {
    const count = Math.max(1, Math.min(5, Math.round(n || 1)));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rand(-0.3, 0.3);
      spawnHolo(w, x + Math.cos(a) * rand(11, 21), y + Math.sin(a) * rand(11, 21), {});
    }
  }

  // Общий урон голограмм: тот же контур данных, что и у обычных
  // попаданий, чтобы прогресс Фантома был сопоставим с другими моделями.
  function dealPhantomDamage(w, x, y, dmg) {
    const boss = w.boss;
    const p = w.player;
    if (!boss || boss.dead) return 0;

    let amount = dmg;
    if (p && p.stats && p.stats.kamikaze) {
      const pd = Math.hypot(p.x - boss.x, p.y - boss.y);
      const bonus = p.stats.kamikazeBonus || 1.2;
      amount *= 1 + bonus * clamp(1 - pd / 230, 0, 1);
    }

    const dealt = boss.takeDamage(amount);
    if (dealt > 0) {
      w.bossDamage += dealt;
      w.holosHit = (w.holosHit || 0) + 1;
      w.dmgAcc += dealt * 0.12 * (p && p.stats.dataMult ? p.stats.dataMult : 1);
      const gain = Math.floor(w.dmgAcc);
      if (gain > 0) {
        w.dmgAcc -= gain;
        w.addData(gain);
      }
      for (let k = 0; k < 4; k++) {
        spawnShard(w, x, y, {
          color: Math.random() < 0.55 ? '#C1121F' : '#2B2F33',
          speed: rand(60, 180), life: rand(0.18, 0.38), size: rand(1.2, 2.8),
          type: 'line'
        });
      }
      spawnRing(w, x, y, {
        color: 'rgba(193,18,31,.55)', r: 5, vr: 210, life: 0.26, width: 1.2
      });
      Sound.play('holoHit');
    } else {
      spawnShard(w, x, y, { color: '#FFFFFF', speed: 55, size: 1.5, life: 0.2 });
    }
    return dealt;
  }

  function updateHoloCharges(dt, w) {
    if (!w.holos || !w.holos.length) return;
    const boss = w.boss;

    for (let i = w.holos.length - 1; i >= 0; i--) {
      const h = w.holos[i];
      h.t += dt;
      h.spin += dt * 3.1;

      if (h.state === 'charge') {
        if (h.t >= h.fuse) {
          if (!boss || boss.dead) {
            w.holos.splice(i, 1);
            continue;
          }
          h.state = 'fly';
          h.t = 0;
          const a = Math.atan2(boss.y - h.y, boss.x - h.x);
          const sp = 760;
          h.vx = Math.cos(a) * sp;
          h.vy = Math.sin(a) * sp;
          spawnRing(w, h.x, h.y, {
            color: 'rgba(193,18,31,.5)', r: 4, vr: 170, life: 0.22, width: 1.1
          });
        }
        continue;
      }

      if (!boss || boss.dead) {
        w.holos.splice(i, 1);
        continue;
      }

      const dx = boss.x - h.x;
      const dy = boss.y - h.y;
      const d = Math.hypot(dx, dy);
      const sp = Math.hypot(h.vx, h.vy) || 760;
      if (d > 0.01) {
        h.x += dx / d * sp * dt;
        h.y += dy / d * sp * dt;
      }
      if (d <= boss.radius * 0.95 + 5) {
        dealPhantomDamage(w, h.x, h.y, h.dmg);
        w.holos.splice(i, 1);
        continue;
      }
      if (h.t > 2.4) w.holos.splice(i, 1);
    }
  }

  /* ЭВОЛЮЦИЯ «АРМИЯ ТЕНЕЙ»: после рывка призрачные двойники
     сами выпускают веера осколков по боссу. */
  function spawnShadowArmy(w, p) {
    if (!w || !p || !p.stats || !p.stats.shadowArmy) return;
    const boss = w.boss;
    const base = boss && !boss.dead
      ? Math.atan2(boss.y - p.y, boss.x - p.x)
      : p.face;
    if (!Array.isArray(w.shadowFans)) w.shadowFans = [];

    for (let i = 0; i < 3; i++) {
      const a = p.face + Math.PI + (i - 1) * 0.62;
      const x = clamp(p.x + Math.cos(a) * 24, 14, w.w - 14);
      const y = clamp(p.y + Math.sin(a) * 24, 104, w.h - 14);
      w.shadowFans.push({ x: x, y: y, t: 0, delay: 0.12 + i * 0.08 });
      w.ghosts.push({ x: x, y: y, face: base, life: 0.5, max: 0.5 });
      spawnRing(w, x, y, {
        color: 'rgba(193,18,31,.4)', r: 5, vr: 150, life: 0.24, width: 1
      });
    }
    spawnLabel(w, 'АРМИЯ ТЕНЕЙ', 'ДВОЙНИКИ // ВЕЕРА ОСКОЛКОВ',
      p.x + rand(-10, 16), p.y - 40, '#B3262E', 'sys');
  }

  function updateShadowFans(dt, w) {
    if (!w.shadowFans || !w.shadowFans.length) return;
    const boss = w.boss;
    const p = w.player;

    for (let i = w.shadowFans.length - 1; i >= 0; i--) {
      const f = w.shadowFans[i];
      f.t += dt;
      if (f.t < f.delay) continue;
      if (!boss || boss.dead || !p) {
        w.shadowFans.splice(i, 1);
        continue;
      }

      const base = Math.atan2(boss.y - f.y, boss.x - f.x);
      const dmg = Math.max(8, (p.stats.damage || p.stats.phantomDamage || 10) * 0.9);
      const n = 5;
      for (let k = 0; k < n; k++) {
        const a = base + (k - (n - 1) / 2) * 0.12;
        pushShot(w,
          f.x + Math.cos(a) * 8,
          f.y + Math.sin(a) * 8,
          Math.cos(a) * 780,
          Math.sin(a) * 780,
          { r: 2.6, dmg: dmg, life: 2.1 });
      }
      Sound.play('shot');
      w.shadowFans.splice(i, 1);
    }
  }

  function updateGhostVolley(dt, w) {
    if (!w.ghostVolley || !w.ghostVolley.length) return;
    const boss = w.boss;

    for (let i = w.ghostVolley.length - 1; i >= 0; i--) {
      const g = w.ghostVolley[i];
      g.t += dt;
      if (!boss || boss.dead) {
        w.ghostVolley.splice(i, 1);
        continue;
      }
      const dx = boss.x - g.x;
      const dy = boss.y - g.y;
      const d = Math.hypot(dx, dy) || 1;
      const sp = 640;
      g.x += dx / d * sp * dt;
      g.y += dy / d * sp * dt;
      g.face = Math.atan2(dy, dx);
      if (d <= boss.radius + 12) {
        dealPhantomDamage(w, g.x, g.y, g.dmg);
        w.ghostVolley.splice(i, 1);
      } else if (g.t > 2.2) {
        w.ghostVolley.splice(i, 1);
      }
    }
  }

  function updateCascade(dt, w) {
    const c = w.cascade;
    if (!c) return;
    const p = w.player;
    if (!p || !p.alive) {
      w.cascade = null;
      return;
    }
    c.t += dt;

    while (c.step < c.spots.length && c.t >= c.nextAt + c.step * c.gap) {
      const spot = c.spots[c.step];
      const fromX = p.x;
      const fromY = p.y;
      for (let k = 1; k <= 6; k++) {
        const f = k / 6;
        w.ghosts.push({
          x: fromX + (spot.x - fromX) * f,
          y: fromY + (spot.y - fromY) * f,
          face: p.face,
          life: 0.34,
          max: 0.34
        });
      }
      p.x = spot.x;
      p.y = spot.y;
      p.vx = 0;
      p.vy = 0;
      p.invuln = Math.max(p.invuln, 0.42);
      spawnPhantomBurst(w, spot.x, spot.y, 2);
      spawnRing(w, spot.x, spot.y, {
        color: 'rgba(193,18,31,.55)', r: 10, vr: 260, life: 0.3, width: 1.5
      });
      w.shake = Math.max(w.shake, 3.2);
      Sound.play('cascade');
      c.step += 1;
    }

    if (c.t >= c.doneAt) {
      const fromX = p.x;
      const fromY = p.y;
      for (let k = 1; k <= 7; k++) {
        const f = k / 7;
        w.ghosts.push({
          x: fromX + (c.origin.x - fromX) * f,
          y: fromY + (c.origin.y - fromY) * f,
          face: p.face,
          life: 0.38,
          max: 0.38
        });
      }
      p.x = c.origin.x;
      p.y = c.origin.y;
      p.vx = 0;
      p.vy = 0;
      p.invuln = Math.max(p.invuln, 0.5);
      spawnPhantomBurst(w, p.x, p.y, 1);
      spawnRing(w, p.x, p.y, {
        color: 'rgba(43,47,51,.45)', r: 12, vr: 240, life: 0.36, width: 1.4
      });
      spawnLabel(w, 'КАСКАД-ПРОРЫВ', 'ВОЗВРАТ // БЕЗОПАСНАЯ ТОЧКА',
        p.x + rand(-8, 16), p.y - 40, '#B3262E', 'sys');
      w.cascade = null;
    }
  }

  function updateSingularity(dt, w) {
    const s = w.singularity;
    if (!s) return;
    s.t += dt;

    const R = 260;
    for (let i = w.bullets.length - 1; i >= 0; i--) {
      const b = w.bullets[i];
      const dx = s.x - b.x;
      const dy = s.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d > R) continue;

      if (d <= 18 + b.r) {
        w.bullets.splice(i, 1);
        s.absorbed += 1;
        w.addData(2);
        for (let k = 0; k < 3; k++) {
          spawnShard(w, b.x, b.y, {
            color: Math.random() < 0.5 ? '#C1121F' : '#FFFFFF',
            speed: rand(40, 140), life: rand(0.14, 0.32), size: rand(1.1, 2.4)
          });
        }
        continue;
      }

      const pull = 1 - d / R;
      const acc = 150 + 1000 * pull;
      if (d > 0.01) {
        b.vx += dx / d * acc * dt;
        b.vy += dy / d * acc * dt;
      }
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 680) {
        b.vx = b.vx / sp * 680;
        b.vy = b.vy / sp * 680;
      }
    }

    if (s.t < s.dur) return;

    const boss = w.boss;
    const p = w.player;
    const n = s.absorbed;
    if (boss && !boss.dead && n > 0) {
      const per = 13 + (p && p.stats ? (p.stats.phantomDamage || 20) * 0.5 : 6);
      const dealt = boss.takeDamage(n * per);
      if (dealt > 0) {
        w.bossDamage += dealt;
        w.dmgAcc += dealt * 0.12 * (p && p.stats.dataMult ? p.stats.dataMult : 1);
        const gain = Math.floor(w.dmgAcc);
        if (gain > 0) {
          w.dmgAcc -= gain;
          w.addData(gain);
        }
      }
      w.shake = Math.max(w.shake, 9);
      spawnRing(w, s.x, s.y, {
        color: 'rgba(193,18,31,.6)', r: 16, vr: 520, life: 0.55, width: 2.4
      });
      spawnLabel(w, 'СИНГУЛЯРНОСТЬ',
        'ПОГЛОЩЕНО // ' + n + ' СНАРЯДОВ',
        s.x + rand(-10, 12), s.y - 34, '#B3262E', 'sys');
      Sound.play('singularity');
    } else {
      spawnRing(w, s.x, s.y, {
        color: 'rgba(43,47,51,.4)', r: 10, vr: 240, life: 0.35, width: 1.2
      });
      spawnLabel(w, 'СИНГУЛЯРНОСТЬ', 'ВОРОНКА ПУСТА', s.x, s.y - 30, '#2B2F33', 'sys');
    }
    w.singularity = null;
  }

  function updatePhantomFx(dt, w) {
    updateCascade(dt, w);
    updateSingularity(dt, w);
    updateHoloCharges(dt, w);
    updateGhostVolley(dt, w);
    updateShadowFans(dt, w);
  }

  function fireShot(w) {
    const p = w.player;
    const s = p.stats;
    const boss = w.boss;
    if (!boss || boss.dead || !s.canShoot) return;

    const dist = Math.hypot(boss.x - p.x, boss.y - p.y);
    const travel = dist / 900;
    const aimX = boss.x + (boss.vx || 0) * travel * 0.7;
    const aimY = boss.y + 10;
    const a = Math.atan2(aimY - p.y, aimX - p.x) + rand(-0.015, 0.015);

    p.shotCount += 1;
    let heavy = false;
    if (s.heavyEvery > 0 && p.shotCount % s.heavyEvery === 0) heavy = true;

    const shot = pushShot(w,
      p.x + Math.cos(a) * 14,
      p.y + Math.sin(a) * 14,
      Math.cos(a) * 900,
      Math.sin(a) * 900,
      { r: heavy ? 5.5 : 3.2, dmg: s.damage * (heavy ? 3 : 1), heavy: heavy, life: 2.5 });
    Sound.play(heavy ? 'heavy' : 'shot');

    if (heavy) {
      spawnShard(w, shot.x, shot.y, {
        color: '#E63946', speed: 60, size: 2, life: 0.22, type: 'line', dir: a
      });
    }

    // ОСКОЛОЧНЫЙ ЗАЛП: каждая 5-я атака — веер игл.
    if (s.shardRank > 0 && p.shotCount % s.shardEvery === 0) {
      const n = 3 + 2 * s.shardRank;
      const spread = 0.42 + 0.08 * s.shardRank;
      const fanDmg = s.damage * (0.55 + 0.05 * s.shardRank);
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0.5 : i / (n - 1);
        const fa = a + (f - 0.5) * spread;
        pushShot(w,
          p.x + Math.cos(fa) * 12,
          p.y + Math.sin(fa) * 12,
          Math.cos(fa) * 820,
          Math.sin(fa) * 820,
          { r: 2.6, dmg: fanDmg, life: 2.2 });
      }
      spawnLabel(w, 'ОСКОЛОЧНЫЙ ЗАЛП', 'ВЕЕР // ' + n + ' ИГЛ',
        p.x + rand(-8, 16), p.y - 34, '#B3262E', 'sys');
    }
  }

  function playerDash(p, angle) {
    if (!p || !p.alive || p.dashCd > 0 || p.dashT > 0) return false;
    const s = p.stats;
    if (!s.dashUnlocked) return false;
    if (world && world.cascade) return false;
    p.dashT = s.dashTime;
    p.dashCd = s.dashCd;
    p.dashDX = Math.cos(angle);
    p.dashDY = Math.sin(angle);
    p.face = angle;
    p.invuln = Math.max(p.invuln, s.dashTime + 0.13);
    p.ghostT = 0;
    if (s.kineticRank > 0) p.kineticT = s.kineticTime;
    if (s.model === 'phantom') p.holoT = s.phantomEvery || 0.06;
    Sound.play('dash');

    if (world) {
      world.shake = Math.max(world.shake, 2.4);
      if (s.model === 'phantom') {
        spawnHolo(world, p.x, p.y, { dmg: s.phantomDamage });
      }
      if (s.decoy) {
        const pr = s.phantomRank || 1;
        spawnDecoy(world, p.x, p.y, {
          kind: 'phantom',
          life: 1.1 + 0.4 * pr,
          cap: 6 + 3 * pr
        });
      }
      if (s.shadowArmy) spawnShadowArmy(world, p);
      for (let i = 0; i < 5; i++) {
        spawnShard(world,
          p.x - p.dashDX * rand(0, 18),
          p.y - p.dashDY * rand(0, 18),
          {
            color: '#2B2F33', speed: rand(40, 90), life: 0.24,
            size: rand(1.2, 2.4), type: 'line',
            dir: angle + Math.PI + rand(-0.5, 0.5)
          });
      }
    }
    return true;
  }

  function updatePlayer(dt, w, controller) {
    const p = w.player;
    const s = p.stats;

    p.invuln = Math.max(0, p.invuln - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.hitFlash = Math.max(0, p.hitFlash - dt * 3);
    p.slashCd = Math.max(0, p.slashCd - dt);
    p.slashT = Math.max(0, p.slashT - dt);
    p.whirlT = Math.max(0, p.whirlT - dt);
    p.kineticT = Math.max(0, p.kineticT - dt);
    w.greedCd = Math.max(0, w.greedCd - dt);

    if (p.teleT > 0) {
      p.teleT = Math.max(0, p.teleT - dt);
      if (p.teleT <= 0 && p.teleHome) {
        p.x = clamp(p.teleHome.x, 20, w.w - 20);
        p.y = clamp(p.teleHome.y, 110, w.h - 20);
        p.vx = 0;
        p.vy = 0;
        p.invuln = Math.max(p.invuln, 0.3);
        spawnRing(w, p.x, p.y, {
          color: 'rgba(43,47,51,.45)', r: 10, vr: 180, life: 0.4, width: 1.5
        });
        p.teleHome = null;
      }
    }

    if (p.alive && !w.over) {
      if (w.cascade) {
        p.vx = 0;
        p.vy = 0;
      } else if (p.dashT > 0) {
        p.dashT = Math.max(0, p.dashT - dt);
        p.vx = p.dashDX * s.dashSpeed;
        p.vy = p.dashDY * s.dashSpeed;
        p.ghostT -= dt;
        if (p.ghostT <= 0) {
          p.ghostT = 0.03;
          if (w.ghosts.length < 40) {
            w.ghosts.push({ x: p.x, y: p.y, face: p.face, life: 0.34, max: 0.34 });
          }
        }
        if (s.model === 'phantom') {
          p.holoT = (p.holoT || 0) - dt;
          if (p.holoT <= 0) {
            p.holoT = s.phantomEvery || 0.06;
            spawnHolo(w, p.x, p.y, { dmg: s.phantomDamage });
          }
        }
      } else if (p.teleT <= 0) {
        const dir = controller ? controller.desired : { x: 0, y: 0 };
        const boost = p.kineticT > 0 ? 1 + (s.kineticBoost || 0) : 1;
        const k = 1 - Math.exp(-dt * 11);
        p.vx += (dir.x * s.speed * boost - p.vx) * k;
        p.vy += (dir.y * s.speed * boost - p.vy) * k;
      } else {
        p.vx = 0;
        p.vy = 0;
      }
    } else {
      const k = Math.exp(-dt * 3);
      p.vx *= k;
      p.vy *= k;
    }

    if (p.alive) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      const pad = 16;
      if (p.x < pad) { p.x = pad; if (p.vx < 0) p.vx = 0; }
      if (p.x > w.w - pad) { p.x = w.w - pad; if (p.vx > 0) p.vx = 0; }
      if (p.y < 100) { p.y = 100; if (p.vy < 0) p.vy = 0; }
      if (p.y > w.h - pad) { p.y = w.h - pad; if (p.vy > 0) p.vy = 0; }

      const b = w.boss;
      if (b && !b.dead) {
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        const d = Math.hypot(dx, dy);
        const minD = b.radius + 16;
        if (d > 0.01 && d < minD) {
          p.x = b.x + dx / d * minD;
          p.y = b.y + dy / d * minD;
        }
      }

      const spd = Math.hypot(p.vx, p.vy);
      if (spd > 30) p.face = Math.atan2(p.vy, p.vx);
      else if (b && !b.dead) p.face = Math.atan2(b.y - p.y, b.x - p.x);

      if (!w.over && s.canShoot && p.teleT <= 0) {
        p.fireT -= dt;
        if (p.fireT <= 0) {
          const rate = 1 / Math.max(0.5, s.fireRate);
          p.fireT = rate;
          if (b && !b.dead) fireShot(w);
        }
      }
    }

    updateScarf(p, dt, w.time);
    updateGhosts(dt, w);
  }

  /* ------------------------------------------------------------
     Частицы, подписи и выстрелы
     ------------------------------------------------------------ */
  function spawnShard(w, x, y, opts) {
    opts = opts || {};
    if (w.particles.length >= MAX_PARTICLES) return;
    const a = opts.dir !== undefined ? opts.dir + rand(-0.5, 0.5) : Math.random() * TAU;
    const sp = opts.speed !== undefined ? opts.speed * rand(0.5, 1.25) : rand(40, 150);
    const life = opts.life || rand(0.35, 0.85);
    w.particles.push({
      type: opts.type || (Math.random() < 0.28 ? 'line' : 'shard'),
      x: x,
      y: y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      rot: Math.random() * TAU,
      vr: rand(-6, 6),
      size: opts.size || rand(1.8, 5),
      life: life,
      max: life,
      color: opts.color || (Math.random() < 0.5 ? '#E63946' : '#2B2F33'),
      drag: opts.drag !== undefined ? opts.drag : 3
    });
  }

  function spawnRing(w, x, y, opts) {
    opts = opts || {};
    if (w.particles.length >= MAX_PARTICLES) return;
    const life = opts.life || 0.5;
    w.particles.push({
      type: 'ring',
      x: x,
      y: y,
      r: opts.r || 6,
      vr: opts.vr || 260,
      life: life,
      max: life,
      color: opts.color || 'rgba(43,47,51,.35)',
      width: opts.width || 1.5
    });
  }

  function spawnLabel(w, title, sub, x, y, color, kind) {
    if (kind === 'graze') {
      let count = 0;
      for (let i = 0; i < w.labels.length; i++) {
        if (w.labels[i].kind === 'graze') count++;
      }
      if (count >= 3) return;
    }
    const life = kind === 'graze' ? 0.9 : 1.05;
    w.labels.push({
      title: title,
      sub: sub,
      x: x,
      y: y,
      color: color || '#B3262E',
      kind: kind || 'sys',
      life: life,
      max: life,
      vx: rand(-6, 6),
      vy: -(16 + Math.random() * 12)
    });
  }

  function spawnDecoy(w, x, y, opts) {
    opts = opts || {};
    w.decoys.push({
      x: x, y: y, t: 0,
      life: opts.life || 1.6,
      absorbed: 0,
      cap: opts.cap || 8,
      kind: opts.kind || 'phantom'
    });
    if (w.decoys.length > 3) w.decoys.shift();
  }

  function destroyHostileBullet(w, index, gain) {
    const b = w.bullets[index];
    if (!b) return null;
    w.bullets.splice(index, 1);
    w.addData(gain || 1);
    for (let k = 0; k < 6; k++) {
      spawnShard(w, b.x, b.y, {
        color: Math.random() < 0.45 ? '#E63946' : '#2B2F33',
        speed: rand(50, 170), life: rand(0.16, 0.4), size: rand(1.2, 2.6),
        type: 'line'
      });
    }
    spawnRing(w, b.x, b.y, {
      color: 'rgba(43,47,51,.45)', r: 4, vr: 150, life: 0.24, width: 1.2
    });
    return b;
  }

  function updateShots(dt, w) {
    const boss = w.boss;
    const p = w.player;

    for (let i = w.shots.length - 1; i >= 0; i--) {
      const s = w.shots[i];

      if (s.homing && boss && !boss.dead) {
        const sp = Math.hypot(s.vx, s.vy) || 1;
        const cur = Math.atan2(s.vy, s.vx);
        const want = Math.atan2(boss.y - s.y, boss.x - s.x);
        const diff = normAngle(want - cur);
        const na = cur + clamp(diff, -7 * dt, 7 * dt);
        s.vx = Math.cos(na) * sp;
        s.vy = Math.sin(na) * sp;
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;

      if (s.life <= 0 || s.y < -40 || s.x < -40 || s.x > w.w + 40 || s.y > w.h + 40) {
        w.shots.splice(i, 1);
        continue;
      }

      // Дроны РОЯ уничтожаются выстрелами.
      let smacked = false;
      for (let k = w.bullets.length - 1; k >= 0; k--) {
        const b = w.bullets[k];
        if (!b.killable) continue;
        const dr = Math.hypot(s.x - b.x, s.y - b.y);
        if (dr > b.r + s.r + 2) continue;

        b.hp -= s.dmg;
        w.shotsHit += 1;

        if (b.hp <= 0) {
          destroyHostileBullet(w, k, b.data || 2);
          spawnLabel(w, 'ДРОН', 'УНИЧТОЖЕН', b.x + rand(-8, 16), b.y - 14, '#B3262E', 'sys');
          Sound.play('split');
        } else {
          for (let q = 0; q < 3; q++) {
            spawnShard(w, b.x, b.y, {
              color: '#E63946', speed: rand(40, 130), life: rand(0.14, 0.3), size: rand(1.2, 2.4)
            });
          }
          w.addData(Math.max(1, Math.round(s.dmg * 0.4)));
        }

        w.shots.splice(i, 1);
        smacked = true;
        break;
      }
      if (smacked) continue;

      if (!boss || boss.dead) continue;

      const d = Math.hypot(s.x - boss.x, s.y - boss.y);
      if (d < boss.radius * 0.92 + s.r) {
        let dmg = s.dmg;

        if (p && p.stats.kamikaze) {
          const pd = Math.hypot(p.x - boss.x, p.y - boss.y);
          const bonus = p.stats.kamikazeBonus || 1.2;
          dmg *= 1 + bonus * clamp(1 - pd / 230, 0, 1);
        }

        const dealt = boss.takeDamage(dmg);
        w.shotsHit += 1;

        if (dealt > 0) {
          w.bossDamage += dealt;
          w.dmgAcc += dealt * 0.12 * (p && p.stats.dataMult ? p.stats.dataMult : 1);
          const gain = Math.floor(w.dmgAcc);
          if (gain > 0) {
            w.dmgAcc -= gain;
            w.addData(gain);
          }
          for (let k = 0; k < 3; k++) {
            spawnShard(w, s.x, s.y, {
              speed: rand(40, 130), size: rand(1.2, 2.8), life: rand(0.18, 0.4)
            });
          }
        } else {
          spawnShard(w, s.x, s.y, {
            color: '#FFFFFF', speed: 60, size: 1.6, life: 0.22
          });
        }

        w.shots.splice(i, 1);
      }
    }
  }

  function updateBullets(dt, w) {
    const p = w.player;

    for (let i = w.bullets.length - 1; i >= 0; i--) {
      const b = w.bullets[i];
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y) ||
          !Number.isFinite(b.vx) || !Number.isFinite(b.vy)) {
        w.bullets.splice(i, 1);
        continue;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      b.spin += dt * 2.6;

      // Самонаведение игл ОМЕГИ и дронов РОЯ.
      if (b.turn > 0 && p && p.alive) {
        const cur = Math.atan2(b.vy, b.vx);
        const want = Math.atan2(p.y - b.y, p.x - b.x);
        let diff = normAngle(want - cur);
        const maxTurn = Math.max(0, b.turn * dt);
        if (diff > maxTurn) diff = maxTurn;
        else if (diff < -maxTurn) diff = -maxTurn;
        const na = cur + diff;
        const speed = Math.hypot(b.vx, b.vy);
        b.vx = Math.cos(na) * speed;
        b.vy = Math.sin(na) * speed;
      }

      // Разрывные снаряды ПРИЗМЫ делятся на осколки.
      if (b.splitAt > 0) {
        b.splitAt -= dt;
        if (b.splitAt <= 0) {
          let n = Math.round(finite(b.splitN, 6)) || 6;
          n = Math.max(1, Math.min(12, n));
          for (let k = 0; k < n; k++) {
            const a = b.splitBase + k * TAU / n;
            w.spawnBullet(b.x, b.y, a, b.splitSpeed || 150, {
              r: b.childR, dmg: b.childDmg, kind: b.childKind,
              color: b.childColor, life: 5
            });
          }
          for (let k = 0; k < 8; k++) {
            spawnShard(w, b.x, b.y, {
              color: '#7C1E26', speed: rand(50, 160),
              life: rand(0.2, 0.45), size: rand(1.2, 2.6)
            });
          }
          spawnRing(w, b.x, b.y, {
            color: 'rgba(230,57,70,.5)', r: 8, vr: 220, life: 0.32, width: 1.3
          });
          w.shake = Math.max(w.shake, 2.2);
          Sound.play('split');
          w.bullets.splice(i, 1);
          continue;
        }
      }

      if (b.life <= 0 || b.x < -12 || b.x > w.w + 12 || b.y < -12 || b.y > w.h + 12) {
        w.bullets.splice(i, 1);
        continue;
      }

      let absorbed = false;
      for (let k = 0; k < w.decoys.length; k++) {
        const d = w.decoys[k];
        const dd = Math.hypot(b.x - d.x, b.y - d.y);
        const reach = (d.kind === 'shadow' ? (d.shred || 62) : 20) + b.r;
        if (dd < reach) {
          d.absorbed += 1;
          w.addData(d.kind === 'shadow' ? 2 : 1);
          for (let q = 0; q < 2; q++) {
            spawnShard(w, b.x, b.y, {
              color: d.kind === 'shadow' ? '#2B2F33' : '#C1121F',
              speed: rand(30, 90), life: 0.25, size: rand(1.2, 2.4)
            });
          }
          w.bullets.splice(i, 1);
          absorbed = true;
          break;
        }
      }
      if (absorbed) continue;

      if (!p || !p.alive) continue;

      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const dist = Math.hypot(dx, dy);
      const hitDist = b.r + p.stats.hitR;
      const grazeDist = b.r + p.stats.grazeR;

      if (dist <= hitDist) {
        if (p.invuln <= 0) {
          hitPlayer(w, b.dmg);
          if (b.kind === 'drone') {
            for (let k = 0; k < 10; k++) {
              spawnShard(w, b.x, b.y, {
                color: Math.random() < 0.5 ? '#E63946' : '#2B2F33',
                speed: rand(70, 220), life: rand(0.2, 0.5), size: rand(1.4, 3)
              });
            }
            spawnRing(w, b.x, b.y, {
              color: 'rgba(230,57,70,.55)', r: 6, vr: 260, life: 0.3, width: 1.6
            });
            w.shake = Math.max(w.shake, 5);
          }
          w.bullets.splice(i, 1);
          continue;
        }
        if (!b.grazed) tryGraze(w, b, dist);
      } else if (!b.grazed && dist <= grazeDist) {
        tryGraze(w, b, dist);
      }
    }
  }

  function tryGraze(w, b, dist) {
    const p = w.player;
    if (!p) return;
    b.grazed = true;
    w.grazes += 1;

    const gain = Math.max(1, Math.round(7 * (p.stats.dataMult || 1)));
    w.addData(gain);

    const gap = Math.max(0, Math.round(dist - b.r - p.stats.hitR));
    spawnLabel(w, 'NEAR MISS', '+' + gain + ' ДАННЫХ // ' + gap + ' PX',
      p.x + rand(-14, 22), p.y - rand(22, 40), '#B3262E', 'graze');

    spawnShard(w, b.x, b.y, {
      color: '#E63946', speed: 50, size: 1.5, life: 0.18, type: 'line'
    });
    Sound.play('graze');

    // ФАНТОМ: близкий пролёт пули — ещё одна серия голограмм.
    if (p.stats.model === 'phantom') {
      spawnPhantomBurst(w, b.x, b.y, p.stats.phantomBurst || 1);
    }

    if (p.stats.greed && w.greedCd <= 0 && p.dashCd > 0.15) {
      p.dashCd = Math.min(p.dashCd, 0.12);
      w.greedCd = p.stats.greedCd || 1.1;
      spawnLabel(w, 'RTG RESET', 'DASH // ГОТОВ', p.x + 18, p.y - 42, '#2B2F33', 'sys');
      Sound.play('reset');
    }

    // ВЕЧНЫЙ ДВИГАТЕЛЬ: NEAR MISS полностью откатывает и рывок, и ульту.
    if (p.stats.perpetualEngine && (p.dashCd > 0.02 || w.ultCd > 0.02)) {
      p.dashCd = 0;
      w.ultCd = 0;
      spawnLabel(w, 'ВЕЧНЫЙ ДВИГАТЕЛЬ', 'DASH + СПЕЦМОДУЛЬ // ОТКАТ СБРОШЕН',
        p.x + rand(-6, 20), p.y - 46, '#A00F1A', 'sys');
      Sound.play('reset');
    }

    // СВЕРХПРОВОДНИК: каждый NEAR MISS подзаряжает спецмодуль.
    if (p.stats.ultRefund > 0 && w.ultCd > 0) {
      w.ultCd = Math.max(0, w.ultCd - p.stats.ultRefund);
    }
  }

  function hitPlayer(w, dmg) {
    const p = w.player;
    if (!p || !p.alive || w.over) return;
    if (p.invuln > 0) return;

    if (p.shield > 0) {
      p.shield -= 1;
      p.invuln = p.stats.shieldInvuln || 0.8;
      w.shake = Math.max(w.shake, 6);
      if (p.stats.nuclearBurst) w.nuclearPending = true;
      spawnRing(w, p.x, p.y, {
        color: 'rgba(255,255,255,.9)', vr: 140, life: 0.35, width: 2
      });
      spawnLabel(w, 'ЩИТ', 'РАЗРЯД ПОГЛОЩЁН', p.x + 16, p.y - 30, '#2B2F33', 'sys');
      Sound.play('shield');
      return;
    }

    p.hp = Math.max(0, p.hp - dmg);
    p.invuln = 1.0;
    p.hitFlash = 1;
    w.shake = Math.max(w.shake, 9);

    for (let i = 0; i < 12; i++) {
      spawnShard(w, p.x, p.y, {
        speed: rand(60, 200), life: rand(0.3, 0.6), size: rand(1.5, 3.5)
      });
    }
    spawnLabel(w, '-' + dmg, 'ПОПАДАНИЕ', p.x + 14, p.y - 30, '#E63946', 'hit');
    Sound.play('hit');

    if (p.hp <= 0) {
      p.alive = false;
      w.over = 'lose';
      w.finishDelay = 1.35;
      w.shake = 16;
      w.banner = {
        title: 'ПРОТОТИП УНИЧТОЖЕН',
        sub: 'СИГНАЛ ПОТЕРЯН // ДАННЫЕ СОХРАНЕНЫ',
        t: 2,
        max: 2
      };
      for (let i = 0; i < 40; i++) {
        spawnShard(w, p.x, p.y, {
          speed: rand(40, 260), life: rand(0.4, 1.0), size: rand(1.5, 4)
        });
      }
      spawnRing(w, p.x, p.y, {
        color: 'rgba(230,57,70,.6)', vr: 280, life: 0.6, width: 2
      });
      Sound.play('defeat');
    }
  }

  /* ЭВОЛЮЦИЯ «ЯДЕРНЫЙ РАЗРЯД»: пробитие щита выжигает арену. */
  function nuclearBurst(w) {
    const p = w.player;
    const boss = w.boss;
    if (!p) return;

    const count = Math.min(w.bullets.length, 90);
    for (let i = 0; i < count; i++) {
      const b = w.bullets[i];
      spawnShard(w, b.x, b.y, {
        color: Math.random() < 0.5 ? '#C9A227' : '#E63946',
        speed: rand(80, 260), life: rand(0.22, 0.55), size: rand(1.4, 3.2),
        type: 'line'
      });
    }
    w.bullets.length = 0;

    if (boss && !boss.dead) {
      const dealt = boss.takeDamage(Math.max(1, boss.maxHp * 0.15));
      if (dealt > 0) {
        w.bossDamage += dealt;
        w.dmgAcc += dealt * 0.12 * (p.stats.dataMult || 1);
        const gain = Math.floor(w.dmgAcc);
        if (gain > 0) {
          w.dmgAcc -= gain;
          w.addData(gain);
        }
      }
    }

    w.shake = Math.max(w.shake, 18);
    spawnRing(w, p.x, p.y, {
      color: 'rgba(255,215,94,.85)', r: 24, vr: 900, life: 0.7, width: 3
    });
    spawnRing(w, p.x, p.y, {
      color: 'rgba(230,57,70,.7)', r: 10, vr: 620, life: 0.55, width: 2.2
    });
    spawnLabel(w, 'ЯДЕРНЫЙ РАЗРЯД', 'АРЕНА ОЧИЩЕНА // -15% HP БОССА',
      p.x + rand(-8, 16), p.y - 46, '#A00F1A', 'sys');
    Sound.play('emp');
  }

  function updateDecoys(dt, w) {
    for (let i = w.decoys.length - 1; i >= 0; i--) {
      const d = w.decoys[i];
      d.t += dt;
      if (d.t >= d.life || d.absorbed >= d.cap) {
        spawnRing(w, d.x, d.y, {
          color: d.kind === 'shadow' ? 'rgba(43,47,51,.45)' : 'rgba(193,18,31,.5)',
          r: d.kind === 'shadow' ? 26 : 14,
          vr: 90, life: 0.3, width: 1.2
        });
        w.decoys.splice(i, 1);
      }
    }
  }

  function updateGhosts(dt, w) {
    for (let i = w.ghosts.length - 1; i >= 0; i--) {
      w.ghosts[i].life -= dt;
      if (w.ghosts[i].life <= 0) w.ghosts.splice(i, 1);
    }
    if (w.blinks && w.blinks.length) {
      for (let i = w.blinks.length - 1; i >= 0; i--) {
        w.blinks[i].life -= dt;
        if (w.blinks[i].life <= 0) w.blinks.splice(i, 1);
      }
    }
  }

  function updateParticles(dt, w) {
    for (let i = w.particles.length - 1; i >= 0; i--) {
      const pt = w.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        w.particles.splice(i, 1);
        continue;
      }
      if (pt.type === 'ring') {
        pt.r += pt.vr * dt;
        continue;
      }
      const drag = Math.exp(-(pt.drag || 3) * dt);
      pt.vx *= drag;
      pt.vy *= drag;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rot += pt.vr * dt;
    }
  }

  function updateLabels(dt, w) {
    for (let i = w.labels.length - 1; i >= 0; i--) {
      const l = w.labels[i];
      l.life -= dt;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      l.vy *= Math.exp(-dt * 1.5);
      if (l.life <= 0) w.labels.splice(i, 1);
    }
  }

  /* ------------------------------------------------------------
     МОДЕЛЬ-02: КЛИНОК — росчерк и отражение
     ------------------------------------------------------------ */
  function reflectBullet(w, b, heavy) {
    const p = w.player;
    const boss = w.boss;
    if (!p || !boss || boss.dead) return false;

    const s = p.stats;
    const a = Math.atan2(boss.y - b.y, boss.x - b.x);
    let dmg = b.dmg * (s.reflectMult || 1) + s.damage * 0.5;

    if (heavy) dmg *= 3;

    pushShot(w, b.x, b.y, Math.cos(a) * 840, Math.sin(a) * 840, {
      r: heavy ? 5.5 : 3.6,
      dmg: dmg,
      heavy: heavy,
      reflect: true,
      life: 2.4
    });

    for (let k = 0; k < 3; k++) {
      spawnShard(w, b.x, b.y, {
        color: Math.random() < 0.5 ? '#E63946' : '#FFFFFF',
        speed: rand(50, 160), life: rand(0.16, 0.34), size: rand(1.2, 2.6),
        type: 'line', dir: a
      });
    }
    return true;
  }

  function bladeSlash(w) {
    const p = w.player;
    if (!p || !p.alive || p.slashCd > 0 || p.slashT > 0) return false;

    const s = p.stats;
    const boss = w.boss;
    const aimBoss = boss && !boss.dead
      ? Math.atan2(boss.y - p.y, boss.x - p.x)
      : (Math.hypot(p.vx, p.vy) > 30 ? Math.atan2(p.vy, p.vx) : p.face);

    p.slashT = 0.22;
    p.slashCd = s.bladeCd;
    p.slashCenter = aimBoss;
    p.slashCount += 1;
    p.face = aimBoss;

    const heavy = s.heavyEvery > 0 && p.slashCount % s.heavyEvery === 0;
    const radius = s.bladeRadius;
    let reflected = 0;
    let destroyed = 0;

    for (let i = w.bullets.length - 1; i >= 0; i--) {
      const b = w.bullets[i];
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d > radius + b.r) continue;

      if (b.killable) {
        destroyHostileBullet(w, i, b.data || 2);
        destroyed += 1;
        continue;
      }

      if (reflectBullet(w, b, heavy)) {
        w.bullets.splice(i, 1);
        reflected += 1;
      }
    }

    // Серповидный энерго-разрез летит в босса даже без пуль:
    // лазерные фазы больше не блокируют урон Самурая.
    if (boss && !boss.dead) {
      const bd = Math.hypot(boss.x - p.x, boss.y - p.y);
      if (bd <= 150 + radius + boss.radius * 0.5) {
        const waveDmg = Math.max(20, boss.maxHp * 0.012) +
          (s.damage || 0) * 0.9 + (s.reflectMult || 1) * 4;
        pushShot(w,
          p.x + Math.cos(aimBoss) * 20,
          p.y + Math.sin(aimBoss) * 20,
          Math.cos(aimBoss) * 840,
          Math.sin(aimBoss) * 840,
          { r: 6.5, dmg: waveDmg, wave: true, life: 1.35 });
      }
    }

    // ОСКОЛОЧНЫЙ ЗАЛП для клинка: каждая 5-я атака — веер волн.
    if (s.shardRank > 0 && p.slashCount % s.shardEvery === 0) {
      const n = 3 + 2 * s.shardRank;
      const spread = 0.7 + 0.08 * s.shardRank;
      const waveDmg = Math.max(8, (s.damage || 0) * 0.5);
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0.5 : i / (n - 1);
        const fa = aimBoss + (f - 0.5) * spread;
        pushShot(w,
          p.x + Math.cos(fa) * 16,
          p.y + Math.sin(fa) * 16,
          Math.cos(fa) * 760,
          Math.sin(fa) * 760,
          { r: 4.5, dmg: waveDmg, wave: true, life: 1.2 });
      }
      spawnLabel(w, 'ОСКОЛОЧНЫЙ ЗАЛП', 'ВЕЕР // ' + n + ' ВОЛН',
        p.x + rand(-8, 16), p.y - 34, '#B3262E', 'sys');
    }

    w.shake = Math.max(w.shake, reflected > 0 || destroyed > 0 ? 3.6 : 1.6);
    spawnRing(w, p.x, p.y, {
      color: 'rgba(230,57,70,.45)', r: radius * 0.35, vr: radius * 1.6,
      life: 0.28, width: 1.4
    });
    if (reflected > 0 || destroyed > 0) {
      spawnLabel(w, 'РОССЧЕРК',
        destroyed > 0 ? 'ДРОНОВ // ' + destroyed : 'ОТРАЖЕНО // ' + reflected,
        p.x + rand(-8, 20), p.y - 36, '#B3262E', 'sys');
    }
    Sound.play('slash');
    return true;
  }

  function countBulletsNear(w, x, y, radius) {
    let n = 0;
    for (let i = 0; i < w.bullets.length; i++) {
      const b = w.bullets[i];
      const dx = b.x - x;
      const dy = b.y - y;
      const rr = radius + b.r;
      if (dx * dx + dy * dy <= rr * rr) n++;
    }
    return n;
  }

  function nearestBullet(w, x, y, radius) {
    let best = null;
    let bestD = radius * radius;
    for (let i = 0; i < w.bullets.length; i++) {
      const b = w.bullets[i];
      const dx = b.x - x;
      const dy = b.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD) {
        bestD = d2;
        best = b;
      }
    }
    return best;
  }

  /* ------------------------------------------------------------
     Спецмодули (ульты): автосрабатывание по обстановке
     ------------------------------------------------------------ */
  function ultEmp(w) {
    const p = w.player;
    const radius = 190;
    let n = 0;

    for (let i = w.bullets.length - 1; i >= 0; i--) {
      const b = w.bullets[i];
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d > radius + b.r) continue;
      for (let k = 0; k < 2; k++) {
        spawnShard(w, b.x, b.y, {
          color: Math.random() < 0.55 ? '#E63946' : '#FFFFFF',
          speed: rand(60, 190), life: rand(0.18, 0.4), size: rand(1.2, 2.8)
        });
      }
      w.bullets.splice(i, 1);
      n++;
    }

    w.addData(n * 2);
    w.shake = Math.max(w.shake, 6);
    spawnRing(w, p.x, p.y, {
      color: 'rgba(230,57,70,.55)', r: 18, vr: 620, life: 0.5, width: 2.4
    });
    spawnRing(w, p.x, p.y, {
      color: 'rgba(43,47,51,.4)', r: 8, vr: 420, life: 0.4, width: 1.2
    });
    spawnLabel(w, 'ЭМИ-ИМПУЛЬС', 'СНАРЯДОВ УНИЧТОЖЕНО // ' + n,
      p.x + rand(-10, 16), p.y - 40, '#B3262E', 'sys');
    Sound.play('emp');
  }

  // ВЕКТОРНЫЙ СКАЧОК: перебираем 16 направлений и ищем точку в 75 px
  // от корпуса, максимально удалённую от снарядов и их траекторий.
  function findBlinkSpot(w, p, dist) {
    const steps = 16;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < steps; i++) {
      const a = i * TAU / steps;
      const tx = clamp(p.x + Math.cos(a) * dist, 20, w.w - 20);
      const ty = clamp(p.y + Math.sin(a) * dist, 110, w.h - 20);
      let score = 0;

      for (let k = 0; k < w.bullets.length; k++) {
        const b = w.bullets[k];
        const dx = tx - b.x;
        const dy = ty - b.y;
        const d = Math.hypot(dx, dy) - b.r;
        if (d < 140) score += (140 - d) * (140 - d) * 0.035;

        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 1 && dx * b.vx + dy * b.vy > 0 && d < 170) {
          score += 90 + (170 - d) * 0.8;
        }
      }

      const boss = w.boss;
      if (boss && !boss.dead) {
        const bd = Math.hypot(tx - boss.x, ty - boss.y);
        if (bd < boss.radius + 34) score += 500;
      }
      if (tx <= 20.5 || tx >= w.w - 20.5 || ty <= 110.5 || ty >= w.h - 20.5) score += 30;

      if (score < bestScore) {
        bestScore = score;
        best = { x: tx, y: ty, angle: a };
      }
    }
    return best;
  }

  function ultBlink(w) {
    const p = w.player;
    if (!p || !p.alive) return false;

    const spot = findBlinkSpot(w, p, 75);
    if (!spot) return false;

    const fromX = p.x;
    const fromY = p.y;
    const fromFace = p.face;

    p.x = spot.x;
    p.y = spot.y;
    p.vx = 0;
    p.vy = 0;
    p.face = spot.angle;
    // Короткая фаза неуязвимости: только чтобы не получить урон в момент переноса.
    p.invuln = Math.max(p.invuln, 0.12);

    if (!Array.isArray(w.blinks)) w.blinks = [];
    w.blinks.push({ x: fromX, y: fromY, face: fromFace, life: 0.55, max: 0.55 });

    for (let i = 0; i < 7; i++) {
      const k = i / 6;
      spawnShard(w, fromX + (p.x - fromX) * k, fromY + (p.y - fromY) * k, {
        color: i % 2 ? '#2B2F33' : '#E63946',
        speed: rand(10, 46), life: rand(0.12, 0.26), size: rand(1, 2.2),
        type: 'line', dir: spot.angle
      });
    }
    spawnRing(w, fromX, fromY, {
      color: 'rgba(43,47,51,.5)', r: 12, vr: 240, life: 0.34, width: 1.2
    });
    spawnRing(w, p.x, p.y, {
      color: 'rgba(230,57,70,.45)', r: 10, vr: 200, life: 0.3, width: 1.4
    });
    spawnLabel(w, 'ВЕКТОРНЫЙ СКАЧОК', 'ДИСТАНЦИЯ // 75 PX',
      fromX + rand(-8, 14), fromY - 32, '#2B2F33', 'sys');
    w.shake = Math.max(w.shake, 2.2);
    Sound.play('blink');
    return true;
  }

  function ultSalvo(w) {
    const p = w.player;
    const boss = w.boss;
    if (!boss || boss.dead) return;

    const base = Math.atan2(boss.y - p.y, boss.x - p.x);
    const dmg = Math.max(10, boss.maxHp * 0.01);

    for (let i = 0; i < 7; i++) {
      const a = base + (i - 3) * 0.12;
      pushShot(w,
        p.x + Math.cos(a) * 14,
        p.y + Math.sin(a) * 14,
        Math.cos(a) * 640,
        Math.sin(a) * 640,
        { r: 2.8, dmg: dmg, homing: true, life: 3.2 });
    }

    for (let k = 0; k < 12; k++) {
      spawnShard(w, p.x, p.y, {
        color: '#E63946', speed: rand(60, 150), life: rand(0.15, 0.3),
        size: rand(1.2, 2.4), type: 'line', dir: base
      });
    }
    w.shake = Math.max(w.shake, 4);
    spawnLabel(w, 'ЗАЛП-ПЕРЕГРУЗКА', '7 ИГЛ // НАВЕДЕНИЕ',
      p.x + rand(-10, 16), p.y - 40, '#B3262E', 'sys');
    Sound.play('salvo');
  }

  function whirlReflect(w) {
    const p = w.player;
    if (!p || !p.alive) return;
    const radius = (p.stats.bladeRadius || 64) * 1.65 + 18;
    let reflected = 0;

    for (let i = w.bullets.length - 1; i >= 0; i--) {
      const b = w.bullets[i];
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d > radius + b.r) continue;

      if (b.killable) {
        destroyHostileBullet(w, i, b.data || 2);
        reflected += 1;
        continue;
      }

      if (reflectBullet(w, b, false)) {
        w.bullets.splice(i, 1);
        reflected += 1;
      }
    }
    if (reflected > 0) w.shake = Math.max(w.shake, 3);
  }

  function ultWhirl(w) {
    const p = w.player;
    w.whirlT = 1.5;
    p.whirlT = 1.5;
    p.invuln = Math.max(p.invuln, 0.2);
    w.shake = Math.max(w.shake, 5);
    spawnRing(w, p.x, p.y, {
      color: 'rgba(230,57,70,.5)', r: 24, vr: 420, life: 0.45, width: 2
    });
    spawnLabel(w, 'ВИХРЬ ОТРАЖЕНИЯ', '360° // 1.5 С',
      p.x + rand(-10, 16), p.y - 42, '#B3262E', 'sys');
    Sound.play('whirl');
  }

  function ultTele(w) {
    const p = w.player;
    const boss = w.boss;
    if (!boss || boss.dead) return;

    const home = { x: p.x, y: p.y };
    const dx = p.x - boss.x;
    const dy = p.y - boss.y;
    const d = Math.hypot(dx, dy) || 1;
    const stop = boss.radius + 58;

    p.teleHome = home;
    p.teleT = 0.26;
    p.x = clamp(boss.x + dx / d * stop, 20, w.w - 20);
    p.y = clamp(boss.y + dy / d * stop, 110, w.h - 20);
    p.vx = 0;
    p.vy = 0;
    p.invuln = Math.max(p.invuln, 0.7);
    p.face = Math.atan2(boss.y - p.y, boss.x - p.x);
    p.slashT = 0.26;
    p.slashCenter = p.face;

    spawnRing(w, home.x, home.y, {
      color: 'rgba(43,47,51,.45)', r: 14, vr: 260, life: 0.35, width: 1.4
    });
    spawnRing(w, p.x, p.y, {
      color: 'rgba(230,57,70,.55)', r: 16, vr: 340, life: 0.4, width: 2
    });

    for (let i = w.bullets.length - 1; i >= 0; i--) {
      const b = w.bullets[i];
      const d1 = Math.hypot(b.x - p.x, b.y - p.y);
      const d2 = Math.hypot(b.x - home.x, b.y - home.y);
      if (d1 < 96 + b.r || d2 < 40 + b.r) {
        w.addData(2);
        w.bullets.splice(i, 1);
        spawnShard(w, b.x, b.y, {
          color: '#E63946', speed: rand(40, 120), life: 0.24, size: rand(1.2, 2.6)
        });
      }
    }

    const dmg = Math.max(45, boss.maxHp * 0.045) + p.stats.damage * 2;
    const dealt = boss.takeDamage(dmg);
    if (dealt > 0) {
      w.bossDamage += dealt;
      w.dmgAcc += dealt * 0.12 * (p.stats.dataMult || 1);
      const gain = Math.floor(w.dmgAcc);
      if (gain > 0) {
        w.dmgAcc -= gain;
        w.addData(gain);
      }
    }

    w.shake = Math.max(w.shake, 9);
    spawnLabel(w, 'ТЕЛЕПОРТ-УДАР',
      dealt > 0 ? 'РАЗРЕЗ // -' + Math.round(dealt) : 'ФАЗОВЫЙ ЩИТ',
      p.x + rand(-6, 18), p.y - 40, '#B3262E', 'sys');
    Sound.play('teleport');
  }

  function ultShadow(w) {
    const p = w.player;
    spawnDecoy(w, p.x, p.y);
    const d = w.decoys[w.decoys.length - 1];
    if (d) {
      d.kind = 'shadow';
      d.life = 3;
      d.t = 0;
      d.cap = 40;
      d.shred = 64;
    }
    w.shake = Math.max(w.shake, 3);
    spawnRing(w, p.x, p.y, {
      color: 'rgba(43,47,51,.45)', r: 18, vr: 240, life: 0.4, width: 1.4
    });
    spawnLabel(w, 'СЛЕД ФАНТОМА', 'ДВОЙНИК // 3 С',
      p.x + rand(-10, 16), p.y - 42, '#2B2F33', 'sys');
    Sound.play('shadow');
  }

  function ultCascade(w) {
    const p = w.player;
    const boss = w.boss;
    if (!p || !p.alive || !boss || boss.dead) return false;

    const origin = { x: p.x, y: p.y };
    const base = Math.atan2(boss.y - p.y, boss.x - p.x);
    const spots = [];
    let sx = p.x;
    let sy = p.y;

    for (let i = 0; i < 3; i++) {
      const a = base + (i % 2 === 0 ? 1 : -1) * (0.78 + 0.12 * i);
      const dist = 92 + 14 * i;
      sx = clamp(sx + Math.cos(a) * dist, 30, w.w - 30);
      sy = clamp(sy + Math.sin(a) * dist, 120, w.h - 30);
      const bd = Math.hypot(sx - boss.x, sy - boss.y);
      if (bd < boss.radius + 34) {
        const ux = (sx - boss.x) / (bd || 1);
        const uy = (sy - boss.y) / (bd || 1);
        sx = clamp(boss.x + ux * (boss.radius + 34), 30, w.w - 30);
        sy = clamp(boss.y + uy * (boss.radius + 34), 120, w.h - 30);
      }
      spots.push({ x: sx, y: sy });
    }

    w.cascade = {
      t: 0,
      step: 0,
      origin: origin,
      spots: spots,
      nextAt: 0.14,
      gap: 0.17,
      doneAt: 0.14 + 3 * 0.17 + 0.16
    };
    p.vx = 0;
    p.vy = 0;
    p.invuln = Math.max(p.invuln, 0.95);
    w.shake = Math.max(w.shake, 5);
    spawnRing(w, p.x, p.y, {
      color: 'rgba(193,18,31,.5)', r: 16, vr: 300, life: 0.38, width: 1.6
    });
    spawnLabel(w, 'КАСКАД-ПРОРЫВ', '3 РЫВКА // ГОЛОГРАММЫ',
      p.x + rand(-10, 14), p.y - 40, '#B3262E', 'sys');
    Sound.play('cascade');
    return true;
  }

  function ultSingularity(w) {
    const p = w.player;
    const boss = w.boss;
    if (!p || !p.alive || !boss || boss.dead) return false;

    const x = clamp((p.x + boss.x) * 0.5, 60, w.w - 60);
    const y = clamp((p.y + boss.y) * 0.5, 150, w.h - 130);

    w.singularity = { x: x, y: y, t: 0, dur: 1.05, absorbed: 0 };
    p.invuln = Math.max(p.invuln, 1.0);
    w.shake = Math.max(w.shake, 4);
    spawnRing(w, x, y, {
      color: 'rgba(193,18,31,.45)', r: 24, vr: 300, life: 0.5, width: 1.8
    });
    spawnLabel(w, 'СИНГУЛЯРНОСТЬ', 'ВОРОНКА // ЗАХВАТ СНАРЯДОВ',
      x + rand(-10, 12), y - 34, '#B3262E', 'sys');
    Sound.play('singularity');
    return true;
  }

  function ultGhostStorm(w) {
    const p = w.player;
    const boss = w.boss;
    if (!p || !p.alive || !boss || boss.dead) return false;

    const n = 8;
    const dmg = (p.stats.phantomDamage || 20) * 1.25;
    const ring = boss.radius + 92;

    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rand(-0.08, 0.08);
      const x = boss.x + Math.cos(a) * ring;
      const y = boss.y + Math.sin(a) * ring;
      w.ghostVolley.push({
        x: x,
        y: y,
        t: 0,
        dmg: dmg,
        face: Math.atan2(boss.y - y, boss.x - x)
      });
      w.ghosts.push({
        x: x, y: y,
        face: Math.atan2(boss.y - y, boss.x - x),
        life: 0.4, max: 0.4
      });
    }

    w.shake = Math.max(w.shake, 5);
    spawnRing(w, boss.x, boss.y, {
      color: 'rgba(193,18,31,.5)', r: boss.radius + 40, vr: 260, life: 0.5, width: 1.8
    });
    spawnLabel(w, 'ПРИЗРАЧНЫЙ ШКВАЛ', 'КОЛЬЦО // 8 КОПИЙ',
      p.x + rand(-10, 14), p.y - 40, '#B3262E', 'sys');
    Sound.play('ghoststorm');
    return true;
  }

  function updateUlt(dt, w) {
    if (w.whirlT > 0) {
      w.whirlT = Math.max(0, w.whirlT - dt);
      whirlReflect(w);
    }

    if (w.ultCd > 0) {
      w.ultCd = Math.max(0, w.ultCd - dt);
      return;
    }

    const p = w.player;
    const def = w.ultDef;
    if (!p || !p.alive || w.over || !def) return;
    if (w.cascade || w.singularity) return;

    const fire = function () { w.ultCd = def.cd; };

    switch (def.id) {
      case 'emp':
        if (countBulletsNear(w, p.x, p.y, 150) >= 4) {
          fire();
          ultEmp(w);
        }
        break;
      case 'blink': {
        // Рывок недоступен (перезарядка или ещё не открыт) — включаем скачок.
        const dashBusy = !p.stats.dashUnlocked || p.dashCd > 0.05;
        if (p.dashT <= 0 && dashBusy && nearestBullet(w, p.x, p.y, 74)) {
          fire();
          ultBlink(w);
        }
        break;
      }
      case 'salvo': {
        const threat = countBulletsNear(w, p.x, p.y, 150) > 0;
        w.safeT = threat ? 0 : (w.safeT || 0) + dt;
        if (!threat && w.safeT > 0.35 && w.boss && !w.boss.dead) {
          fire();
          ultSalvo(w);
        }
        break;
      }
      case 'whirl':
        if (countBulletsNear(w, p.x, p.y, 170) >= 6) {
          fire();
          ultWhirl(w);
        }
        break;
      case 'tele':
        if (w.boss && !w.boss.dead && w.boss.phaseInvuln <= 0 && w.time > 0.7) {
          fire();
          ultTele(w);
        }
        break;
      case 'shadow':
        if (countBulletsNear(w, p.x, p.y, 170) >= 5) {
          fire();
          ultShadow(w);
        }
        break;
      case 'cascade':
        if (w.boss && !w.boss.dead && w.time > 0.8) {
          fire();
          ultCascade(w);
        }
        break;
      case 'singularity':
        if (countBulletsNear(w, p.x, p.y, 260) >= 4) {
          fire();
          ultSingularity(w);
        }
        break;
      case 'ghoststorm':
        if (w.boss && !w.boss.dead && w.time > 0.7) {
          fire();
          ultGhostStorm(w);
        }
        break;
      default:
        break;
    }
  }

  function onPhaseChange(w, phase) {
    if (!w || w.over) return;
    w.addData(40);
    w.shake = Math.max(w.shake, 10);
    w.banner = {
      title: 'ФАЗА ' + ROMAN[phase - 1],
      sub: 'ПЕРЕСТРОЕНИЕ СЕКТОРА // +40 ДАННЫХ',
      t: 1.5,
      max: 1.5
    };

    for (let i = 0; i < w.bullets.length; i++) {
      const b = w.bullets[i];
      spawnShard(w, b.x, b.y, {
        color: '#8E2029', speed: rand(30, 90), life: rand(0.2, 0.5), size: rand(1.2, 2.6)
      });
    }
    w.bullets.length = 0;

    if (w.boss) {
      spawnRing(w, w.boss.x, w.boss.y, {
        color: 'rgba(230,57,70,.55)', r: 24, vr: 300, life: 0.6, width: 2
      });
    }
    Sound.play('phase');
  }

  function onBossDown(w) {
    if (!w || w.over) return;
    const boss = w.boss;
    const def = boss ? boss.def : null;
    const reward = (def && def.reward) || 180;
    const code = (def && def.code) || 'СЕКТОР-01';
    const defeat = def && def.fem ? 'НЕЙТРАЛИЗОВАНА' : 'НЕЙТРАЛИЗОВАН';

    // БОСС-РАШ: промежуточный босс не завершает бой — даётся
    // передышка и один бесплатный протокол перед следующей целью.
    if (w.rush && w.rush.active && w.rush.index < w.rush.total - 1) {
      w.rush.cleared += 1;
      w.addData(reward);
      w.shake = 18;
      w.banner = {
        title: 'РАШ ' + w.rush.cleared + '/' + w.rush.total + ' // ' + code + ' ' + defeat,
        sub: 'ПЕРЕДЫШКА // БЕСПЛАТНЫЙ ПРОТОКОЛ',
        t: 1.6,
        max: 1.6
      };
      const bx0 = w.boss ? w.boss.x : w.w / 2;
      const by0 = w.boss ? w.boss.y : w.h * 0.2;
      for (let i = 0; i < 60; i++) {
        spawnShard(w, bx0 + rand(-30, 30), by0 + rand(-30, 30), {
          speed: rand(40, 300), life: rand(0.5, 1.1), size: rand(1.5, 4.6)
        });
      }
      spawnRing(w, bx0, by0, {
        color: 'rgba(230,57,70,.65)', r: 30, vr: 420, life: 0.8, width: 2.5
      });
      w.bullets.length = 0;
      w.rush.pending = 1.2;
      Sound.play('victory');
      return;
    }

    if (w.rush && w.rush.active) {
      w.rush.cleared = Math.min(w.rush.total, w.rush.cleared + 1);
      w.rush.completed = w.rush.cleared >= w.rush.total;
    }

    w.over = 'win';
    w.finishDelay = 1.6;
    w.addData(reward);
    w.shake = 18;
    w.banner = {
      title: code + ' ' + defeat,
      sub: 'СБОР ДАННЫХ // +' + reward,
      t: 2.2,
      max: 2.2
    };

    const bx = w.boss ? w.boss.x : w.w / 2;
    const by = w.boss ? w.boss.y : w.h * 0.2;
    for (let i = 0; i < 70; i++) {
      spawnShard(w, bx + rand(-30, 30), by + rand(-30, 30), {
        speed: rand(40, 320), life: rand(0.5, 1.2), size: rand(1.5, 5)
      });
    }
    spawnRing(w, bx, by, {
      color: 'rgba(230,57,70,.65)', r: 30, vr: 420, life: 0.8, width: 2.5
    });
    spawnRing(w, bx, by, {
      color: 'rgba(43,47,51,.45)', r: 12, vr: 260, life: 0.6, width: 1.5
    });
    w.bullets.length = 0;
    Sound.play('victory');
  }

  /* ------------------------------------------------------------
     БОСС-РАШ: передышка, бесплатный протокол, следующая цель.
     ------------------------------------------------------------ */
  function refreshBattleStats() {
    const model = curModel();
    const stats = U.computeStats(model);
    stats.blindSector = !!(profile.pacts && profile.pacts.blind);
    if (world && world.player) {
      world.player.stats = stats;
      if (stats.shieldHits > world.player.shield) world.player.shield = stats.shieldHits;
    }
    if (ai) ai.stats = stats;
  }

  function draftCardHtml(model, id) {
    const evo = U.getEvolution(id);
    if (evo) {
      return '<button type="button" class="draft legendary" data-evolution="' + evo.id + '">' +
        '<span class="tag">' + evo.tag + '</span>' +
        '<b>' + evo.name + '</b><p>' + evo.desc + '</p></button>';
    }
    const p = U.getProtocol(id);
    if (!p) return '';
    const rank = U.protocolRank(model, id);
    const rankTxt = rank > 0
      ? 'УР. ' + rank + ' → ' + (rank + 1)
      : 'НОВЫЙ // УР. 1';
    return '<button type="button" class="draft" data-protocol="' + p.id + '">' +
      '<span class="tag">' + p.tag + ' // ' + rankTxt + '</span>' +
      '<b>' + p.name + '</b><p>' + p.desc + '</p></button>';
  }

  function enterRushDraft(w) {
    if (!w || !w.rush || !w.rush.active) return;
    const model = curModel();
    model.pendingDrafts += 1;
    U.ensureDrafts(model);
    U.save(profile);

    let choices = U.ensureDrafts(model);
    if (!choices.length) {
      if (U.canExchange(model)) U.exchangeDraft(model);
      U.save(profile);
      spawnNextRushBoss(w);
      showToast('ВСЕ ПРОТОКОЛЫ МАКСИМАЛЬНЫ // +' + U.EXCHANGE_VALUE + ' ДАННЫХ');
      return;
    }

    rushHold = true;
    if (el.rushDraftInfo) {
      el.rushDraftInfo.textContent = 'БОСС ' + w.rush.cleared + '/' + w.rush.total +
        ' уничтожен. Выберите 1 протокол — следующая цель выйдет сразу, без лаборатории.';
    }
    el.rushDraftChoices.innerHTML = choices.map(function (id) {
      return draftCardHtml(model, id);
    }).join('');
    el.rushDraft.classList.remove('hidden');
    Sound.play('ui');
  }

  function spawnNextRushBoss(w) {
    if (!w || !w.rush) return;
    w.rush.index += 1;
    const stage = Math.min(w.rush.total, w.rush.index + 1);
    const model = curModel();
    const def = U.bossByStage(stage);
    w.bossStage = stage;
    w.boss = new G.Boss(w, {
      bossId: def.id,
      level: model.bossLevel,
      circle: model.circle || 1
    });
    w.over = null;
    w.finished = false;
    w.finishDelay = 0;
    w.bullets.length = 0;
    w.nuclearPending = false;
    w.cascade = null;
    if (w.player && w.player.alive) {
      w.player.invuln = Math.max(w.player.invuln, 0.9);
    }
    w.banner = {
      title: 'РАШ ' + stage + '/' + w.rush.total + ' // ' + def.code,
      sub: 'СЛЕДУЮЩАЯ ЦЕЛЬ // ' + def.role,
      t: 1.4,
      max: 1.4
    };
    if (el.rushDraft) el.rushDraft.classList.add('hidden');
    rushHold = false;
    hudCache.boss = null;
    hudCache.bossName = null;
    hudCache.phase = null;
    hudCache.shield = null;
    updateHud();
    Sound.play('start');
  }

  function claimRushDraft(id) {
    const model = curModel();
    let claimed = null;
    if (U.claimEvolution(model, id)) {
      claimed = U.getEvolution(id);
    } else if (U.claimProtocol(model, id)) {
      claimed = U.getProtocol(id);
    }
    if (!claimed) return false;
    U.save(profile);
    refreshBattleStats();
    showToast('ПРОТОКОЛ: ' + claimed.name + ' // РАШ ПРОДОЛЖАЕТСЯ');
    if (world) spawnNextRushBoss(world);
    return true;
  }

  /* ЭКСТРЕННЫЙ СБРОС: поиск безопасной точки и рывок игрока
     ------------------------------------------------------------ */
  function findSafePoint(w) {
    const p = w.player;
    if (!p) return null;

    const padX = 42;
    const top = Math.max(140, w.h * 0.16);
    const bottom = w.h - 100;
    const cols = 9;
    const rows = 12;
    const boss = w.boss;
    const lines = boss && typeof boss.getAimLines === 'function' ? boss.getAimLines() : [];

    let best = null;
    let bestScore = Infinity;

    for (let gy = 0; gy <= rows; gy++) {
      const y = top + (bottom - top) * (gy / rows);
      for (let gx = 0; gx <= cols; gx++) {
        const x = padX + (w.w - padX * 2) * (gx / cols);
        let score = 0;

        if (boss && !boss.dead) {
          const bd = Math.hypot(x - boss.x, y - boss.y);
          if (bd < boss.radius + 46) score += (boss.radius + 46 - bd) * 70;
          score += Math.max(0, 240 - bd) * 0.4;
        }

        for (let i = 0; i < w.bullets.length; i++) {
          const b = w.bullets[i];
          const nx = b.x + b.vx * 0.35;
          const ny = b.y + b.vy * 0.35;
          const d = Math.min(Math.hypot(x - b.x, y - b.y), Math.hypot(x - nx, y - ny));
          const reach = b.r + 52;
          if (d < reach) {
            const q = reach - d;
            score += q * q * 2.2;
          }
        }

        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          const ca = Math.cos(line.angle);
          const sa = Math.sin(line.angle);
          const rx = x - line.x;
          const ry = y - line.y;
          const along = rx * ca + ry * sa;
          if (along < 0) continue;
          const perp = Math.abs(-rx * sa + ry * ca);
          const lim = (line.width || 28) * 0.5 + 46;
          if (perp < lim) {
            score += (lim - perp) * (line.state === 'fire' ? 160 : 40);
          }
        }

        if (boss && boss.wall) {
          const wl = boss.wall;
          const off = Math.abs(x - wl.gapX);
          if (off > wl.gapW / 2 - 10) score += (off - wl.gapW / 2 + 10) * 6;
        }

        score += Math.hypot(x - p.x, y - p.y) * 0.22;

        if (score < bestScore) {
          bestScore = score;
          best = { x: x, y: y };
        }
      }
    }

    return best;
  }

  function emergencyJump() {
    const w = world;
    if (mode !== 'battle' || !w || w.over || !w.player || !w.player.alive) return false;
    if (rushHold) return false;

    const p = w.player;
    if (profile.pacts && profile.pacts.noreset) {
      showToast('ПАКТ «БЕЗ СБРОСА» // ЭКСТРЕННЫЙ СБРОС ОТКЛЮЧЕН', true);
      Sound.play('ui');
      return false;
    }
    if ((w.emergencyCd || 0) > 0.001) {
      showToast('ЭКСТРЕННЫЙ СБРОС ПЕРЕЗАРЯЖАЕТСЯ', true);
      Sound.play('ui');
      return false;
    }

    const point = findSafePoint(w);
    if (!point) return false;

    const fromX = p.x;
    const fromY = p.y;

    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      w.ghosts.push({
        x: fromX + (point.x - fromX) * t,
        y: fromY + (point.y - fromY) * t,
        face: p.face,
        life: 0.34,
        max: 0.34
      });
    }

    p.x = point.x;
    p.y = point.y;
    p.vx = 0;
    p.vy = 0;
    if (w.boss && !w.boss.dead) p.face = Math.atan2(w.boss.y - p.y, w.boss.x - p.x);
    p.invuln = Math.max(p.invuln, 1.05);
    p.dashT = 0;
    p.dashCd = 0;

    w.emergencyCd = w.emergencyMax || 12;
    w.shake = Math.max(w.shake, 7);

    for (let i = 0; i < 16; i++) {
      spawnShard(w, point.x, point.y, {
        color: i % 3 === 0 ? '#E63946' : '#2B2F33',
        speed: rand(70, 240), life: rand(0.25, 0.55), size: rand(1.2, 3),
        type: 'line'
      });
    }
    spawnRing(w, fromX, fromY, {
      color: 'rgba(43,47,51,.5)', r: 12, vr: 260, life: 0.38, width: 1.6
    });
    spawnRing(w, point.x, point.y, {
      color: 'rgba(230,57,70,.6)', r: 16, vr: 320, life: 0.45, width: 2.2
    });

    if (w.boss && typeof w.boss.dropLaserLock === 'function') w.boss.dropLaserLock();

    // Сброс наведения самонаводящихся игл ОМЕГИ.
    for (let i = 0; i < w.bullets.length; i++) {
      const b = w.bullets[i];
      if (b.turn > 0) {
        b.turn = 0;
        b.vx *= 0.9;
        b.vy *= 0.9;
      }
    }

    spawnLabel(w, 'ЭКСТРЕННЫЙ СБРОС', 'БЕЗОПАСНАЯ ТОЧКА // НАВЕДЕНИЕ СБРОШЕНО',
      point.x + rand(-6, 14), point.y - 34, '#B3262E', 'sys');
    Sound.play('emergency');
    hudCache.emgState = null;
    hudCache.emgTxt = null;
    hudCache.emgPct = null;
    return true;
  }

  function updateBattle(dt) {
    const w = world;
    if (!w) return;
    // Жёсткая санитизация шага: NaN/Infinity и отрицательный dt
    // не должны попадать в физику и в предохранитель главного цикла.
    if (!Number.isFinite(dt) || dt <= 0) dt = 0;
    if (dt > 0.1) dt = 0.1;
    w.time += dt;
    if (!Number.isFinite(w.time)) w.time = 0;
    if (w.emergencyCd > 0) w.emergencyCd = Math.max(0, w.emergencyCd - dt);

    if (!w.over) {
      updateUlt(dt, w);
      updatePhantomFx(dt, w);
      if (ai) ai.update(dt, w.player, w);
      updatePlayer(dt, w, ai);
      w.boss.update(dt);
      updateBullets(dt, w);
      updateShots(dt, w);
      if (w.nuclearPending) {
        w.nuclearPending = false;
        nuclearBurst(w);
      }
      if (w.rush && w.rush.pending > 0) {
        w.rush.pending -= dt;
        if (w.rush.pending <= 0) {
          w.rush.pending = 0;
          enterRushDraft(w);
        }
      }
    } else {
      updatePlayer(dt, w, null);
    }

    updateDecoys(dt, w);
    updateParticles(dt, w);
    updateLabels(dt, w);

    w.shake *= Math.exp(-dt * 7);
    if (w.shake < 0.15) w.shake = 0;

    if (w.banner) {
      w.banner.t -= dt;
      if (w.banner.t <= 0) w.banner = null;
    }

    if (w.finishDelay > 0) {
      w.finishDelay -= dt;
      if (w.finishDelay <= 0) {
        w.finishDelay = 0;
        finishBattle(w.over || 'abort');
      }
    }

    updateHud();
  }

  function updateScene(dt) {
    if (!world) return;
    world.time += dt;

    if (mode === 'lab') {
      labTime += dt;
      if (world.boss) world.boss.updateVisual(dt);
      updateParticles(dt, world);
      updateLabels(dt, world);
      world.shake *= Math.exp(-dt * 7);
      return;
    }

    if (mode === 'result') {
      if (world.boss && !world.boss.dead) world.boss.updateVisual(dt * 0.5);
      updateParticles(dt, world);
      updateLabels(dt, world);
      updateGhosts(dt, world);
      world.shake *= Math.exp(-dt * 7);
      if (world.banner) {
        world.banner.t -= dt;
        if (world.banner.t <= 0) world.banner = null;
      }
    }
  }

  function finishBattle(outcome) {
    const w = world;
    if (!w || w.finished) return;
    w.finished = true;
    if (!w.over) w.over = outcome;

    w.addData(Math.floor(w.time * 4.5));
    const pactMult = U.pactDataMult(profile.pacts);
    const gained = Math.round(w.earned * pactMult);
    const model = curModel();

    model.data += gained;
    model.totalData += gained;
    model.battles += 1;
    if (outcome === 'win') model.wins += 1;

    let levels = 0;
    let winInfo = {
      unlockedNow: false,
      phantomUnlockedNow: false,
      circleUp: false,
      stage: w.boss ? w.boss.stage : 1,
      nextStage: model.bossStage,
      selectedBoss: model.selectedBoss,
      circle: model.circle
    };
    if (outcome === 'win' || outcome === 'lose') {
      levels = U.grantBattleXp(model, outcome === 'win');
    }
    if (outcome === 'win') {
      winInfo = U.registerWin(profile, model, w.boss ? w.boss.stage : model.selectedBoss);
    }

    const wasElite = !!profile.eliteSkin;
    const rushCompleted = outcome === 'win' && !!w.rush && !!w.rush.completed;
    if (rushCompleted) {
      profile.rushUnlocked = true;
      profile.eliteSkin = true;
      model.rushMode = false;
    }
    const eliteSkinNow = !wasElite && !!profile.eliteSkin;

    model.bestScore = Math.max(model.bestScore, gained);
    U.ensureDrafts(model);
    U.save(profile);

    const modelDef = U.getModelDef(model.model);
    resultInfo = {
      outcome: outcome,
      earned: gained,
      time: w.time,
      grazes: w.grazes,
      bossDamage: Math.round(w.bossDamage),
      shotsFired: w.shotsFired,
      shotsHit: w.shotsHit,
      holos: w.holosSpawned || 0,
      holosHit: w.holosHit || 0,
      levels: levels,
      phase: w.boss ? w.boss.phase : 1,
      bossLevel: w.boss ? w.boss.level : model.bossLevel,
      bossCode: w.boss ? w.boss.def.code : 'СЕКТОР-01',
      bossStage: w.boss ? w.boss.stage : 1,
      bossFem: w.boss ? !!w.boss.def.fem : false,
      finalWin: outcome === 'win' && !!w.boss && w.boss.stage >= U.TOTAL_STAGES,
      circle: winInfo.circle || model.circle || 1,
      circleUp: !!winInfo.circleUp,
      nextStage: winInfo.nextStage || model.bossStage,
      selectedBoss: winInfo.selectedBoss || model.selectedBoss,
      modelId: model.model,
      modelName: modelDef ? modelDef.name : '',
      ultName: w.ultDef ? w.ultDef.name : '',
      unlockedNow: !!winInfo.unlockedNow,
      phantomUnlockedNow: !!winInfo.phantomUnlockedNow,
      rush: !!w.rush,
      rushCompleted: rushCompleted,
      rushCleared: w.rush ? w.rush.cleared : 0,
      rushTotal: w.rush ? w.rush.total : 0,
      pactMult: pactMult,
      eliteSkinNow: eliteSkinNow
    };

    paused = false;
    rushHold = false;
    if (el.rushDraft) el.rushDraft.classList.add('hidden');
    mode = 'result';
    el.hud.classList.add('hidden');
    el.lab.classList.add('hidden');
    el.pause.classList.add('hidden');
    fillResult(resultInfo);
    el.result.classList.remove('hidden');
    Sound.play('ui');
  }

  /* ------------------------------------------------------------
     Интерфейс: отчёт, лаборатория, HUD
     ------------------------------------------------------------ */
  function showToast(text, warn) {
    el.toast.textContent = text;
    el.toast.classList.toggle('warn', !!warn);
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.add('hidden');
    }, 1900);
  }

  function fillResult(info) {
    const win = info.outcome === 'win';
    const aborted = info.outcome === 'abort';
    const finalWin = !!info.finalWin;
    const rushCompleted = !!info.rushCompleted;
    const phaseIndex = clamp((info.phase || 1) - 1, 0, 2);
    const model = curModel();
    const blade = info.modelId === 'blade';
    const phantom = info.modelId === 'phantom';
    const accWord = blade ? 'Точность отражений '
      : (phantom ? 'Голограмм выпущено ' : 'Точность огня ');
    const bossCode = info.bossCode || 'СЕКТОР-01';
    const defeat = info.bossFem ? 'НЕЙТРАЛИЗОВАНА' : 'НЕЙТРАЛИЗОВАН';
    const stage = info.bossStage || 1;
    const circle = info.circle || model.circle || 1;
    const nextBoss = U.bossByStage(Math.min(U.TOTAL_STAGES, stage + 1));

    el.resultTitle.textContent = rushCompleted ? 'БОСС-РАШ ПРОЙДЕН'
      : (finalWin ? 'ПОЛИГОН ПРОЙДЕН'
        : (win ? bossCode + ' ' + defeat
          : (aborted ? 'ТЕСТ ПРЕРВАН' : 'ПРОТОТИП УНИЧТОЖЕН')));
    el.resultTitle.classList.toggle('win', win);
    el.resultCard.classList.toggle('final', finalWin || rushCompleted);
    el.resultSub.textContent = bossCode + ' // ЭТАП ' + stage + ' // ФАЗА ' + ROMAN[phaseIndex] +
      (circle > 1 ? ' // КРУГ ' + circle : '') +
      (info.rush ? ' // БОСС-РАШ ' + info.rushCleared + '/' + info.rushTotal : '');
    el.rSerial.textContent = pad3(model.battles);
    el.rData.textContent = '+' + info.earned;
    el.rTime.textContent = fmtTime(info.time);
    el.rGraze.textContent = String(info.grazes);
    el.rDmg.textContent = String(info.bossDamage);

    const acc = info.shotsFired > 0
      ? Math.round(info.shotsHit / info.shotsFired * 100)
      : 0;
    const accTxt = phantom ? String(info.holos || 0) : acc + '%';

    const badge = [];
    if (rushCompleted) {
      badge.push('БОСС-РАШ // 4/4 ПРОЙДЕН');
      badge.push('ЗОЛОТО-АЛЫЙ ЭЛИТНЫЙ ОБЛИК ОТКРЫТ');
    }
    if (finalWin) {
      badge.push('КРУГ ' + Math.max(1, circle - 1) + ' ЗАВЕРШЁН');
      badge.push('ДОСТУПЕН КРУГ ' + circle + '+');
      if (info.unlockedNow) badge.push('МОДЕЛЬ-02: КЛИНОК ОТКРЫТ');
      if (info.phantomUnlockedNow) badge.push('МОДЕЛЬ-03: ФАНТОМ ОТКРЫТ');
    }
    el.resultBadge.innerHTML = badge.map(function (line) {
      return '<span>' + line + '</span>';
    }).join('');
    el.resultBadge.classList.toggle('hidden', badge.length === 0);

    let note;
    if (win) {
      if (rushCompleted) {
        note = (info.modelName || 'МОДЕЛЬ') + ': БОСС-РАШ пройден — СЕКТОР-01, ПРИЗМА, РОЙ и ОМЕГА ' +
          'нейтрализованы подряд. ' + accWord + accTxt + '.';
        note += ' // ЭЛИТНЫЙ ЗОЛОТО-АЛЫЙ ОБЛИК АКТИВИРОВАН.';
      } else if (finalWin) {
        note = (info.modelName || 'МОДЕЛЬ') + ': полигон пройден, ОМЕГА нейтрализована. ' +
          accWord + accTxt + '.';
        note += ' // Следующая цель: КРУГ ' + circle + ', этап 1.';
      } else {
        note = (info.modelName || 'МОДЕЛЬ') + ': этап ' + stage + ' пройден. ' + accWord + accTxt + '.';
        note += ' // ОТКРЫТ ЭТАП ' + Math.min(U.TOTAL_STAGES, stage + 1) +
          ': ' + (nextBoss ? nextBoss.code : '') + '.';
      }
    } else if (aborted) {
      note = 'Тест остановлен оператором. Опыт не начислен, цепочка этапов не изменена, данные сохранены.';
    } else {
      note = 'Боец уничтожен на этапе ' + stage + ', фаза ' + ROMAN[phaseIndex] + '. ' +
        accWord + accTxt + '. Этап не засчитан — нужна победа.';
    }
    if (info.levels > 0) {
      note += ' // УРОВЕНЬ ИИ +' + info.levels + ': доступен выбор протокола.';
    }
    if (info.unlockedNow) {
      note += ' // ОТКРЫТА МОДЕЛЬ-02: КЛИНОК.';
    } else if (!win && !aborted && !profile.bladeUnlocked) {
      note += ' // КЛИНОК открывается после победы над ОМЕГОЙ (этап 4).';
    }
    if (info.phantomUnlockedNow) {
      note += ' // СЕКРЕТНАЯ МОДЕЛЬ-03: ФАНТОМ ОТКРЫТА.';
    }
    if (info.pactMult > 1.001) {
      note += ' // ПАКТ СЛОЖНОСТИ: ДАННЫЕ x' + info.pactMult.toFixed(2) + '.';
    }
    el.resultNote.textContent = note;

    el.toLabBtn.textContent = rushCompleted
      ? 'ЗАБРАТЬ ЭЛИТНЫЙ ОБЛИК // КРУГ ' + circle
      : (finalWin
        ? (info.phantomUnlockedNow ? 'ЗАБРАТЬ ФАНТОМ // КРУГ ' + circle
          : (info.unlockedNow ? 'ЗАБРАТЬ КЛИНОК // КРУГ ' + circle : 'НАЧАТЬ КРУГ ' + circle))
        : 'В ЛАБОРАТОРИЮ');
  }

  function renderLab(preserveScroll) {
    const scrollTop = preserveScroll ? el.labScroll.scrollTop : 0;
    const model = curModel();

    el.labLevel.textContent = String(model.aiLevel);
    el.labData.textContent = String(model.data);
    el.labXp.textContent = model.xp + '/' + model.xpNeed;
    el.labWins.textContent = String(model.wins);
    const target = U.currentBoss(model);
    if (model.rushMode && profile.rushUnlocked) {
      el.footBossName.textContent = 'БОСС-РАШ';
      el.footBossLvl.textContent = '4 ПОДРЯД';
    } else {
      el.footBossName.textContent = target.code;
      el.footBossLvl.textContent = 'ЭТАП ' + target.stage;
    }

    if (el.pactArea) {
      const pacts = profile.pacts || {};
      el.pactArea.innerHTML = U.PACTS.map(function (p) {
        return '<label class="pact"><input type="checkbox" data-pact="' + p.id + '"' +
          (pacts[p.id] ? ' checked' : '') + '>' +
          '<span class="pact-main"><b>' + p.name + '</b><span>' + p.desc + '</span></span>' +
          '<em>+' + Math.round(p.bonus * 100) + '% ДАННЫХ</em></label>';
      }).join('');
      const mult = U.pactDataMult(pacts);
      if (el.pactNote) {
        el.pactNote.textContent = mult > 1.001
          ? 'АКТИВНЫЙ МНОЖИТЕЛЬ НАГРАДЫ: x' + mult.toFixed(2) +
            ' // ВЛИЯЕТ НА ИТОГОВЫЕ ДАННЫЕ ЗА БОЙ'
          : 'УТЯЖЕЛИТЕЛИ ДОБРОВОЛЬНЫ // ЧЕМ ТЯЖЕЛЕЕ БОЙ, ТЕМ БОЛЬШЕ ДАННЫХ';
      }
    }
    el.modelSwitch.innerHTML = U.MODELS.map(function (def) {
      let locked = false;
      let lockText = '';
      if (def.id === 'blade' && !profile.bladeUnlocked) {
        locked = true;
        lockText = 'ЗАБЛОКИРОВАНО // ПРОЙДИТЕ ОМЕГУ';
      } else if (def.id === 'phantom' && !profile.phantomUnlocked) {
        locked = true;
        lockText = 'ЗАБЛОКИРОВАНО // ОМЕГА ПРОТИВ КЛИНКА';
      }
      const selected = profile.activeModel === def.id;
      const role = locked
        ? lockText
        : def.role + ' // ' + (selected ? 'АКТИВНА' : 'В РЕЗЕРВЕ');
      return '<button type="button" class="model-btn' + (selected ? ' selected' : '') +
        (locked ? ' locked' : '') + '" data-model="' + def.id + '" aria-pressed="' + selected + '">' +
        '<span class="m-code">' + def.code + ':</span>' +
        '<b>' + def.short + '</b>' +
        '<span class="m-role">' + role + '</span></button>';
    }).join('');

    el.labCircle.textContent = 'КРУГ ' + (model.circle || 1);
    let bossHtml = U.BOSSES.map(function (def) {
      const locked = def.stage > (model.bossStage || 1);
      const selected = !model.rushMode && (model.selectedBoss || 1) === def.stage;
      const hint = locked
        ? 'ЗАКРЫТ // ПРОЙДИТЕ ЭТАП ' + (def.stage - 1)
        : def.hint;
      return '<button type="button" class="boss-btn' + (selected ? ' selected' : '') +
        (locked ? ' locked' : '') + '" data-boss="' + def.stage + '" aria-pressed="' + selected + '">' +
        '<span class="b-stage">ЭТАП ' + def.stage + '</span>' +
        '<b>' + def.short + '</b>' +
        '<span class="b-hint">' + hint + '</span></button>';
    }).join('');
    bossHtml += '<button type="button" class="boss-btn rush' +
      (model.rushMode ? ' selected' : '') +
      (profile.rushUnlocked ? '' : ' locked') + '" data-boss="rush" aria-pressed="' +
      (model.rushMode ? 'true' : 'false') + '">' +
      '<span class="b-stage">РЕЖИМ</span><b>БОСС-РАШ</b>' +
      '<span class="b-hint">' + (profile.rushUnlocked
        ? '4 ПОДРЯД // ПРОТОКОЛ МЕЖДУ БОССАМИ'
        : 'ЗАКРЫТ // ПОБЕДИТЕ ОМЕГУ') + '</span></button>';
    el.bossSwitch.innerHTML = bossHtml;

    el.upgradeList.innerHTML = U.listUpgrades(model.model).map(function (def) {
      const prev = U.preview(model, def.id);
      let pips = '';
      for (let i = 0; i < def.max; i++) {
        pips += '<i class="' + (i < prev.level ? 'on' : '') + '"></i>';
      }

      let button;
      if (prev.maxed) {
        button = '<button type="button" class="buy" disabled>' +
          '<span class="cost">MAX</span><span class="cost-label">ПРЕДЕЛ</span></button>';
      } else {
        const afford = model.data >= prev.cost;
        button = '<button type="button" class="buy' + (afford ? ' can' : '') + '"' +
          ' data-buy="' + def.id + '"' + (afford ? '' : ' disabled') + '>' +
          '<span class="cost">' + prev.cost + ' Д</span>' +
          '<span class="cost-label">УЛУЧШИТЬ</span></button>';
      }

      const values = prev.maxed
        ? '<b>' + prev.current + '</b>'
        : '<b>' + prev.current + ' → ' + prev.next + '</b>';

      return '<div class="up-row">' +
        '<div class="up-code">' + def.code + '</div>' +
        '<div class="up-main">' +
          '<div class="up-name"><span>' + def.name + '</span>' +
            '<span class="up-lvl">' + prev.level + '/' + def.max + '</span></div>' +
          '<div class="up-desc">' + def.desc + ' ' + values + '</div>' +
          '<div class="pips">' + pips + '</div>' +
        '</div>' + button +
      '</div>';
    }).join('');

    el.ultList.innerHTML = U.ultsFor(model.model).map(function (u) {
      const selected = model.ult === u.id;
      return '<button type="button" class="ult-card' + (selected ? ' selected' : '') + '"' +
        ' data-ult="' + u.id + '" aria-pressed="' + selected + '">' +
        '<span class="ult-top"><b>' + u.name + '</b>' +
        '<span class="ult-cd">CD ' + u.cd + ' С</span></span>' +
        '<span class="ult-tag">' + u.tag + '</span>' +
        '<p>' + u.desc + '</p></button>';
    }).join('');

    const pending = model.pendingDrafts > 0;
    const evolutions = Array.isArray(model.evolutions) ? model.evolutions : [];
    let protoHtml = '';

    let ownedLine = '';
    if (pending && (model.protocols.length > 0 || evolutions.length > 0)) {
      const names = model.protocols.map(function (id) {
        const p = U.getProtocol(id);
        if (!p) return '';
        return p.name + ' ' + U.protocolRank(model, id) + '/' + U.PROTOCOL_RANK_MAX;
      }).filter(Boolean);
      const evoNames = evolutions.map(function (id) {
        const e = U.getEvolution(id);
        return e ? e.name + ' ЭВО' : '';
      }).filter(Boolean);
      ownedLine = '<div class="owned-line">УСТАНОВЛЕНО // ' +
        names.concat(evoNames).join(' · ') + '</div>';
    }

    if (pending) {
      if (!U.draftAvailable(model)) {
        protoHtml = ownedLine + '<div class="draft-note">ВСЕ ПРОТОКОЛЫ УСТАНОВЛЕНЫ // ОЖИДАЕТ: ' +
          model.pendingDrafts + '</div>' +
          '<button type="button" class="btn ghost big" data-exchange="1">' +
          'ОБМЕНЯТЬ НА ' + U.EXCHANGE_VALUE + ' ДАННЫХ</button>';
      } else {
        const choices = U.ensureDrafts(model);
        protoHtml = ownedLine + '<div class="draft-note">ПОВЫШЕНИЕ УРОВНЯ // ВЫБЕРИТЕ 1 ИЗ ' +
          choices.length + '</div><div class="draft-grid">' +
          choices.map(function (id) {
            return draftCardHtml(model, id);
          }).join('') + '</div>';
      }
    } else if (model.protocols.length === 0 && evolutions.length === 0) {
      protoHtml = '<div class="empty">Протоколы открываются при повышении уровня ИИ. ' +
        'Проведите краш-тест, чтобы получить опыт.</div>';
    } else {
      const evoItems = evolutions.map(function (id) {
        const e = U.getEvolution(id);
        if (!e) return '';
        return '<div class="owned-item evolution"><b>' + e.name + '</b><p>' +
          e.tag + ' · ' + e.desc + '</p></div>';
      }).join('');
      const protoItems = model.protocols.map(function (id) {
        const p = U.getProtocol(id);
        if (!p) return '';
        const rank = U.protocolRank(model, id);
        return '<div class="owned-item"><b>' + p.name + '</b><p>УР. ' + rank +
          ' / ' + U.PROTOCOL_RANK_MAX + ' · ' + p.desc + '</p></div>';
      }).join('');
      protoHtml = '<div class="owned">' + evoItems + protoItems + '</div>';
    }

    el.protocolArea.innerHTML = protoHtml;

    el.pendingNotice.classList.toggle('hidden', !pending);
    el.startBtn.disabled = pending;
    el.startBtn.textContent = pending
      ? 'СНАЧАЛА ВЫБЕРИТЕ ПРОТОКОЛ'
      : (model.rushMode && profile.rushUnlocked ? 'ЗАПУСТИТЬ БОСС-РАШ' : 'ЗАПУСТИТЬ КРАШ-ТЕСТ');

    el.labScroll.scrollTop = scrollTop;
  }

  function resetProgress() {
    const ok = window.confirm('СБРОСИТЬ ПРОГРЕСС?\nТри боевые модели, цепочка этапов, круги, уровни ИИ, данные и протоколы вернутся к нулю.');
    if (!ok) return;

    profile = U.defProfile();
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(U.SAVE_KEY);
    } catch (err) { /* локальное хранилище недоступно */ }
    U.save(profile);
    speed = 1;
    Sound.enabled = !profile.muted;
    buildLabWorld();
    renderLab(false);
    updateButtons();
    showToast('ПРОГРЕСС СБРОШЕН');
    Sound.play('reset');
  }

  function openLab() {
    el.result.classList.add('hidden');
    el.pause.classList.add('hidden');
    el.hud.classList.add('hidden');
    if (el.rushDraft) el.rushDraft.classList.add('hidden');
    rushHold = false;
    el.lab.classList.remove('hidden');
    mode = 'lab';
    paused = false;
    buildLabWorld();
    renderLab(false);
    updateButtons();
    if (curModel().pendingDrafts > 0) {
      setTimeout(function () {
        if (mode !== 'lab' || curModel().pendingDrafts <= 0) return;
        const block = document.getElementById('blockProtocols');
        if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 140);
    }
    Sound.play('ui');
  }

  function startBattle() {
    const model = curModel();
    if (model.pendingDrafts > 0) {
      showToast('СНАЧАЛА ВЫБЕРИТЕ ПРОТОКОЛ', true);
      Sound.play('ui');
      return;
    }
    Sound.unlock();

    if (model.rushMode && !profile.rushUnlocked) model.rushMode = false;
    const stats = U.computeStats(model);
    stats.blindSector = !!(profile.pacts && profile.pacts.blind);
    world = createBattleWorld(stats, model);
    ai = new G.AIController(world, stats);
    mode = 'battle';
    paused = false;
    rushHold = false;
    if (el.rushDraft) el.rushDraft.classList.add('hidden');

    el.lab.classList.add('hidden');
    el.result.classList.add('hidden');
    el.pause.classList.add('hidden');
    el.hud.classList.remove('hidden');

    const modelDef = U.getModelDef(model.model);
    const ult = world.ultDef;
    const bossDef = world.boss.def;
    world.banner = {
      title: world.rush ? 'БОСС-РАШ ЗАПУЩЕН' : 'КРАШ-ТЕСТ ЗАПУЩЕН',
      sub: (world.rush ? '4 БОССА ПОДРЯД // ' : '') +
        (modelDef ? modelDef.name : 'МОДЕЛЬ') + ' // ' + (ult ? ult.name : '') +
        ' // ' + bossDef.code + ' ЭТАП ' + world.boss.stage +
        (world.boss.circle > 1 ? ' КРУГ ' + world.boss.circle : ''),
      t: 1.6,
      max: 1.6
    };

    hudCache.boss = null;
    hudCache.bossName = null;
    hudCache.life = null;
    hudCache.shield = null;
    hudCache.phase = null;
    hudCache.data = null;
    hudCache.ultName = null;
    hudCache.ultPct = null;
    hudCache.ultState = null;
    hudCache.ultReady = null;
    hudCache.emgState = null;
    hudCache.emgTxt = null;
    hudCache.emgPct = null;
    updateHud();
    updateButtons();
    Sound.play('start');
  }

  function setPaused(value) {
    if (mode !== 'battle' || !world || world.finished) return;
    if (rushHold) return;
    paused = !!value;
    el.pause.classList.toggle('hidden', !paused);
    lastTs = performance.now();
    Sound.play('ui');
  }

  function updateHud() {
    const w = world;
    if (!w || !w.player || !w.boss) return;

    const bossTxt = w.boss.def.short + ' // ЭТАП ' + w.boss.stage +
      (w.boss.circle > 1 ? ' · КРУГ ' + w.boss.circle : '') +
      (w.rush ? ' · РАШ ' + Math.min(w.rush.total, w.rush.index + 1) + '/' + w.rush.total : '');
    if (hudCache.bossName !== bossTxt) {
      hudCache.bossName = bossTxt;
      el.bossName.textContent = bossTxt;
    }

    const bossPct = Math.max(0, w.boss.hp / w.boss.maxHp) * 100;
    if (hudCache.boss !== bossPct) {
      hudCache.boss = bossPct;
      el.bossFill.style.width = bossPct.toFixed(1) + '%';
    }

    const alive = w.player.alive && w.player.hp > 0;
    if (hudCache.life !== alive) {
      hudCache.life = alive;
      el.lifeWrap.classList.toggle('lost', !alive);
      el.lifeNum.textContent = alive ? '1 ЖИЗНЬ' : '0 ЖИЗНЕЙ';
    }

    const shieldUp = alive && w.player.shield > 0;
    if (hudCache.shield !== shieldUp) {
      hudCache.shield = shieldUp;
      el.shieldTag.classList.toggle('hidden', !shieldUp);
    }

    const phaseTxt = 'ФАЗА ' + ROMAN[clamp(w.boss.phase - 1, 0, 2)];
    if (hudCache.phase !== phaseTxt) {
      hudCache.phase = phaseTxt;
      el.phaseLabel.textContent = phaseTxt;
    }

    if (hudCache.data !== w.earned) {
      hudCache.data = w.earned;
      el.dataNum.textContent = String(w.earned).padStart(4, '0');
    }

    const def = w.ultDef;
    if (def) {
      if (hudCache.ultName !== def.id) {
        hudCache.ultName = def.id;
        el.ultName.textContent = def.name;
      }
      const cd = Math.max(0, w.ultCd || 0);
      const ready = cd <= 0.001;
      const pct = ready ? 100 : Math.max(0, Math.min(100, (1 - cd / def.cd) * 100));
      if (hudCache.ultPct !== pct) {
        hudCache.ultPct = pct;
        el.ultFill.style.width = pct.toFixed(1) + '%';
      }
      const stateText = ready ? 'ГОТОВ' : cd.toFixed(1) + ' С';
      if (hudCache.ultState !== stateText) {
        hudCache.ultState = stateText;
        el.ultState.textContent = stateText;
      }
      if (hudCache.ultReady !== ready) {
        hudCache.ultReady = ready;
        el.ultWrap.classList.toggle('ready', ready);
      }
    }

    updateEmergencyHud(w);
  }

  function updateEmergencyHud(w) {
    if (!el.emergencyBtn) return;

    if (profile.pacts && profile.pacts.noreset) {
      if (hudCache.emgState !== 'disabled') {
        hudCache.emgState = 'disabled';
        el.emergencyBtn.classList.remove('ready', 'cool');
        el.emergencyBtn.classList.add('down');
        el.emergencyBtn.disabled = true;
      }
      if (hudCache.emgTxt !== 'ОТКЛ.') {
        hudCache.emgTxt = 'ОТКЛ.';
        el.emgCd.textContent = 'ОТКЛ.';
      }
      if (hudCache.emgPct !== 0) {
        hudCache.emgPct = 0;
        el.emgFill.style.width = '0%';
      }
      return;
    }

    const cd = Math.max(0, w.emergencyCd || 0);
    const max = w.emergencyMax || 12;
    const ready = cd <= 0.001 && w.player && w.player.alive && !w.over;
    const state = ready ? 'ready' : (cd > 0 ? 'cool' : 'down');

    if (hudCache.emgState !== state) {
      hudCache.emgState = state;
      el.emergencyBtn.classList.toggle('cool', state === 'cool');
      el.emergencyBtn.classList.toggle('down', state === 'down');
      el.emergencyBtn.classList.toggle('ready', state === 'ready');
      el.emergencyBtn.disabled = state !== 'ready';
    }

    const txt = ready ? 'ГОТОВ' : Math.ceil(cd) + ' С';
    if (hudCache.emgTxt !== txt) {
      hudCache.emgTxt = txt;
      el.emgCd.textContent = txt;
    }

    const pct = ready ? 100 : Math.max(0, Math.min(100, (1 - cd / max) * 100));
    if (hudCache.emgPct !== pct) {
      hudCache.emgPct = pct;
      el.emgFill.style.width = pct.toFixed(1) + '%';
    }
  }

  function updateButtons() {
    el.speedBtn.textContent = speed === 2 ? '2x' : '1x';
    el.speedBtn.classList.toggle('on', speed === 2);
    el.soundBtn.textContent = 'ЗВК';
    el.soundBtn.classList.toggle('muted', !Sound.enabled);
    el.soundBtn.setAttribute('aria-pressed', String(Sound.enabled));
  }

  /* ------------------------------------------------------------
     Фон и сцены
     ------------------------------------------------------------ */
  function drawBackground() {
    const w = view.w;
    const h = view.h;
    const minor = 27;
    const major = 135;

    ctx.fillStyle = '#F2F3F5';
    ctx.fillRect(0, 0, w, h);

    ctx.lineWidth = 1;
    ctx.strokeStyle = '#E4E7EB';
    ctx.beginPath();
    for (let x = 0; x <= w; x += minor) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = 0; y <= h; y += minor) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = '#D9DDE2';
    ctx.beginPath();
    for (let x = major; x < w; x += major) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = major; y < h; y += major) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    ctx.fillStyle = '#A9AFB6';
    ctx.font = '7px ' + MONO;
    for (let y = major; y < h; y += major) {
      ctx.textAlign = 'left';
      ctx.fillText(String(y), 4, y - 3);
      ctx.textAlign = 'right';
      ctx.fillText(String(y), w - 4, y - 3);
    }
    ctx.textAlign = 'center';
    for (let x = major; x < w; x += major) {
      ctx.fillText(String(x), x, 9);
    }

    ctx.save();
    ctx.setLineDash([2, 7]);
    ctx.strokeStyle = 'rgba(43,47,51,.12)';
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = 'rgba(43,47,51,.35)';
    ctx.lineWidth = 1.5;
    const c = 22;
    const corners = [
      [8, 8, 1, 1],
      [w - 8, 8, -1, 1],
      [8, h - 8, 1, -1],
      [w - 8, h - 8, -1, -1]
    ];
    for (let i = 0; i < corners.length; i++) {
      const p = corners[i];
      ctx.beginPath();
      ctx.moveTo(p[0] + p[2] * c, p[1]);
      ctx.lineTo(p[0], p[1]);
      ctx.lineTo(p[0], p[1] + p[3] * c);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(43,47,51,.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(8.5, 8.5, w - 17, h - 17);

    ctx.fillStyle = 'rgba(43,47,51,.32)';
    ctx.font = '700 7px ' + MONO;
    ctx.textAlign = 'left';
    ctx.fillText('CRASH-TEST // AI-CORE 0.1', 14, h - 14);
    ctx.textAlign = 'right';
    ctx.fillText('GRID 27 / 135 // 9:16', w - 14, h - 14);

    ctx.save();
    ctx.translate(w - 26, h * 0.52);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = 'rgba(30,33,36,.045)';
    ctx.font = '700 40px ' + SANS;
    ctx.textAlign = 'center';
    ctx.fillText('SECTOR-01', 0, 0);
    ctx.restore();
  }

  function drawBattle() {
    const w = world;
    if (!w) return;

    ctx.save();
    if (w.shake > 0.2) {
      ctx.translate(
        (Math.random() * 2 - 1) * w.shake,
        (Math.random() * 2 - 1) * w.shake
      );
    }

    drawDecoys(w);
    if (w.boss) w.boss.draw(ctx);
    drawBullets(w);
    drawShots(w);
    drawGhosts(w);
    drawBlinkMarks(w);
    drawPhantomFx(w);
    if (w.player) drawPlayer(w.player, w);
    drawBeam(w);
    drawParticles(w);
    drawLabels(w);
    drawBanner(w);

    ctx.restore();
  }

  function drawLab() {
    const b = world && world.boss;
    const model = curModel();
    if (b) b.draw(ctx, false);

    const sheetY = view.h * 0.2;
    ctx.save();
    ctx.strokeStyle = 'rgba(43,47,51,.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 8]);
    ctx.beginPath();
    ctx.moveTo(view.w / 2, 14);
    ctx.lineTo(view.w / 2, Math.min(sheetY - 8, view.h * 0.18));
    ctx.stroke();
    ctx.setLineDash([]);

    const y = b ? b.y : view.h * 0.09;
    const infoY = Math.min(Math.max(40, y + 112), sheetY - 12);
    const bDef = b ? b.def : U.currentBoss(model);
    ctx.fillStyle = 'rgba(43,47,51,.55)';
    ctx.font = '700 8px ' + MONO;
    ctx.textAlign = 'left';
    ctx.fillText('ЦЕЛЬ // ' + bDef.code + ' // ЭТАП ' + bDef.stage +
      (b && b.circle > 1 ? ' // КРУГ ' + b.circle : ''),
      18, Math.max(26, y - 30));
    ctx.textAlign = 'right';
    ctx.fillText('СТАТУС: ОЖИДАНИЕ', view.w - 18, Math.max(26, y - 30));

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(124,30,38,.75)';
    let protoRankTotal = 0;
    model.protocols.forEach(function (id) { protoRankTotal += U.protocolRank(model, id); });
    ctx.fillText('ИИ УР. ' + model.aiLevel + ' // ПРОТОКОЛОВ ' + model.protocols.length +
      ' // РАНГОВ ' + protoRankTotal +
      ' // ЭВО ' + ((model.evolutions && model.evolutions.length) || 0), 18, infoY);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(43,47,51,.45)';
    const st = U.computeStats(model);
    const statsTxt = model.model === 'blade'
      ? 'КЛИНОК ' + Math.round(st.bladeRadius) + ' // RT ' + Math.round(st.reaction * 1000)
      : (model.model === 'phantom'
        ? 'HOLO ' + Math.round(st.phantomDamage) + ' HP // DASH ' + st.dashCd.toFixed(1)
        : 'RT ' + Math.round(st.reaction * 1000) + ' МС // DMG ' + st.damage.toFixed(1));
    ctx.fillText(statsTxt, view.w - 18, infoY);

    if (b) {
      const r = 82;
      ctx.strokeStyle = 'rgba(230,57,70,.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const pts = [
        [b.x - r, b.y - r, 1, 1],
        [b.x + r, b.y - r, -1, 1],
        [b.x - r, b.y + r, 1, -1],
        [b.x + r, b.y + r, -1, -1]
      ];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        ctx.moveTo(p[0] + p[2] * 12, p[1]);
        ctx.lineTo(p[0], p[1]);
        ctx.lineTo(p[0], p[1] + p[3] * 12);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBanner(w) {
    const b = w.banner;
    if (!b) return;
    const prog = 1 - b.t / b.max;
    const alpha = Math.max(0, Math.min(1, Math.min(prog * 7, (1 - prog) * 6)));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(view.w / 2, view.h * 0.36);

    ctx.fillStyle = 'rgba(242,243,245,.82)';
    ctx.fillRect(-168, -27, 336, 54);

    ctx.strokeStyle = 'rgba(230,57,70,.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-168, -27);
    ctx.lineTo(168, -27);
    ctx.moveTo(-168, 27);
    ctx.lineTo(168, 27);
    ctx.stroke();

    ctx.fillStyle = '#1E2124';
    ctx.font = '700 15px ' + MONO;
    ctx.textAlign = 'center';
    ctx.fillText(b.title, 0, 0);

    ctx.fillStyle = 'rgba(43,47,51,.6)';
    ctx.font = '600 7.5px ' + MONO;
    ctx.fillText(b.sub, 0, 15);
    ctx.restore();
  }

  /* ------------------------------------------------------------
     Отрисовка сущностей
     ------------------------------------------------------------ */
  function drawDecoys(w) {
    for (let i = 0; i < w.decoys.length; i++) {
      const d = w.decoys[i];
      const a = 1 - d.t / d.life;

      if (d.kind === 'shadow') {
        const shred = d.shred || 62;
        ctx.save();
        ctx.globalAlpha = 0.2 + 0.45 * a;
        ctx.strokeStyle = 'rgba(43,47,51,.7)';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(d.x, d.y, shred, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.translate(d.x, d.y);
        ctx.beginPath();
        ctx.moveTo(-7, 4);
        ctx.lineTo(-9, -5);
        ctx.lineTo(-4, -10);
        ctx.lineTo(4, -10);
        ctx.lineTo(9, -5);
        ctx.lineTo(7, 4);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -13, 6, 0, TAU);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(230,57,70,.55)';
        ctx.beginPath();
        ctx.moveTo(-14, -6);
        ctx.lineTo(12, 8);
        ctx.moveTo(-12, 9);
        ctx.lineTo(10, -9);
        ctx.stroke();

        ctx.fillStyle = 'rgba(43,47,51,.75)';
        ctx.font = '600 7px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText('СЛЕД ФАНТОМА', 0, shred + 14);
        ctx.restore();
        continue;
      }

      ctx.save();
      ctx.globalAlpha = 0.25 + 0.5 * a;
      ctx.translate(d.x, d.y);

      ctx.strokeStyle = 'rgba(193,18,31,.8)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(-7, 4);
      ctx.lineTo(-9, -5);
      ctx.lineTo(-4, -10);
      ctx.lineTo(4, -10);
      ctx.lineTo(9, -5);
      ctx.lineTo(7, 4);
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -13, 5.5, 0, TAU);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-28, 0); ctx.lineTo(-18, 0);
      ctx.moveTo(18, 0); ctx.lineTo(28, 0);
      ctx.moveTo(0, -28); ctx.lineTo(0, -18);
      ctx.moveTo(0, 18); ctx.lineTo(0, 28);
      ctx.stroke();

      ctx.fillStyle = 'rgba(124,30,38,.8)';
      ctx.font = '600 7px ' + MONO;
      ctx.textAlign = 'center';
      ctx.fillText('ФАНТОМ', 0, 34);

      ctx.restore();
    }
  }

  /* ------------------------------------------------------------
     Отрисовка ФАНТОМА: голограммы, каскад, воронка, копии
     ------------------------------------------------------------ */
  function drawPhantomFx(w) {
    drawCascadePath(w);
    drawGhostVolley(w);
    drawHoloCharges(w);
    drawSingularityFx(w);
  }

  function drawCascadePath(w) {
    const c = w.cascade;
    const p = w.player;
    if (!c || !p) return;

    ctx.save();
    ctx.strokeStyle = 'rgba(193,18,31,.35)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    for (let i = c.step; i < c.spots.length; i++) {
      ctx.lineTo(c.spots[i].x, c.spots[i].y);
    }
    ctx.lineTo(c.origin.x, c.origin.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawGhostVolley(w) {
    if (!w.ghostVolley || !w.ghostVolley.length) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(193,18,31,.72)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i < w.ghostVolley.length; i++) {
      const g = w.ghostVolley[i];
      const ca = Math.cos(g.face);
      const sa = Math.sin(g.face);
      const nx = -sa;
      const ny = ca;
      ctx.moveTo(g.x + ca * 7, g.y + sa * 7);
      ctx.lineTo(g.x - ca * 6 + nx * 5, g.y - sa * 6 + ny * 5);
      ctx.lineTo(g.x - ca * 6 - nx * 5, g.y - sa * 6 - ny * 5);
      ctx.closePath();
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath();
    for (let i = 0; i < w.ghostVolley.length; i++) {
      const g = w.ghostVolley[i];
      const ca = Math.cos(g.face);
      const sa = Math.sin(g.face);
      ctx.moveTo(g.x + ca * 2 + 1.5, g.y + sa * 2);
      ctx.arc(g.x + ca * 2, g.y + sa * 2, 1.5, 0, TAU);
    }
    ctx.fill();
    ctx.restore();
  }

  function drawHoloCharges(w) {
    if (!w.holos || !w.holos.length) return;
    ctx.save();

    const charges = [];
    const flying = [];
    for (let i = 0; i < w.holos.length; i++) {
      const h = w.holos[i];
      if (h.state === 'charge') charges.push(h);
      else flying.push(h);
    }

    if (charges.length) {
      ctx.beginPath();
      for (let i = 0; i < charges.length; i++) {
        const h = charges[i];
        const r = h.heavy ? 8.4 : 6.4;
        const sp = h.spin || 0;
        ctx.moveTo(h.x + Math.cos(sp) * r, h.y + Math.sin(sp) * r);
        ctx.lineTo(h.x + Math.cos(sp + 1.57) * r, h.y + Math.sin(sp + 1.57) * r);
        ctx.lineTo(h.x + Math.cos(sp + 3.14) * r, h.y + Math.sin(sp + 3.14) * r);
        ctx.lineTo(h.x + Math.cos(sp + 4.71) * r, h.y + Math.sin(sp + 4.71) * r);
        ctx.closePath();
      }
      ctx.fillStyle = 'rgba(193,18,31,.16)';
      ctx.fill();
      ctx.strokeStyle = '#C1121F';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < charges.length; i++) {
        const h = charges[i];
        const k = Math.max(0, Math.min(1, h.t / h.fuse));
        const r = 10 + 8 * k;
        ctx.moveTo(h.x + r, h.y);
        ctx.arc(h.x, h.y, r, -Math.PI * 0.5, -Math.PI * 0.5 + TAU * k);
      }
      ctx.strokeStyle = 'rgba(230,57,70,.62)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    if (flying.length) {
      ctx.beginPath();
      for (let i = 0; i < flying.length; i++) {
        const h = flying[i];
        const sp = Math.hypot(h.vx, h.vy) || 1;
        ctx.moveTo(h.x, h.y);
        ctx.lineTo(h.x - h.vx / sp * 15, h.y - h.vy / sp * 15);
      }
      ctx.strokeStyle = 'rgba(193,18,31,.42)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < flying.length; i++) {
        const h = flying[i];
        const r = h.heavy ? 7 : 5.4;
        ctx.moveTo(h.x + r, h.y);
        ctx.lineTo(h.x, h.y + r);
        ctx.lineTo(h.x - r, h.y);
        ctx.lineTo(h.x, h.y - r);
        ctx.closePath();
      }
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.fill();
      ctx.strokeStyle = '#C1121F';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawSingularityFx(w) {
    const s = w.singularity;
    if (!s) return;
    const k = Math.max(0, Math.min(1, s.t / s.dur));
    const r = 22 + 18 * Math.sin(k * Math.PI);

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.t * 7.5);
    ctx.strokeStyle = 'rgba(193,18,31,.55)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const a0 = i * TAU / 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + i * 4, a0, a0 + 1.7);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 5 + 4 * (1 - k), 0, TAU);
    ctx.fillStyle = 'rgba(30,33,36,.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,57,70,.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  // Батч-рендер снарядов: один beginPath() и один fill/stroke на группу
  // одинаковых снарядов. Без save/restore, shadowBlur и поворотов канвы.
  function drawBullets(w) {
    if (!w.bullets.length) return;
    const groups = new Map();

    for (let i = 0; i < w.bullets.length; i++) {
      const b = w.bullets[i];
      const key = b.kind + '|' + b.color + '|' + Math.round(b.r * 2);
      let g = groups.get(key);
      if (!g) {
        g = { kind: b.kind, color: b.color, list: [] };
        groups.set(key, g);
      }
      g.list.push(b);
    }

    groups.forEach(function (g) {
      const kind = g.kind;
      const list = g.list;
      ctx.beginPath();

      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (kind === 'block') {
          const half = b.r * 0.95;
          ctx.rect(b.x - half, b.y - half, half * 2, half * 2);
        } else if (kind === 'drone') {
          const rot = b.spin * 0.7;
          for (let k = 0; k < 6; k++) {
            const a = rot + k * TAU / 6;
            const px = b.x + Math.cos(a) * b.r;
            const py = b.y + Math.sin(a) * b.r;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        } else if (kind === 'burster') {
          const c = Math.cos(b.spin);
          const s = Math.sin(b.spin);
          const r1 = b.r * 1.1;
          const r2 = b.r * 0.85;
          ctx.moveTo(b.x + c * r1, b.y + s * r1);
          ctx.lineTo(b.x - s * r2, b.y + c * r2);
          ctx.lineTo(b.x - c * r1, b.y - s * r1);
          ctx.lineTo(b.x + s * r2, b.y - c * r2);
          ctx.closePath();
        } else if (kind === 'needle' || kind === 'shard') {
          const a = Math.atan2(b.vy, b.vx);
          const c = Math.cos(a);
          const s = Math.sin(a);
          const len = (kind === 'needle' ? 2.3 : 1.7) * b.r;
          const wid = b.r * (kind === 'needle' ? 0.62 : 0.85);
          ctx.moveTo(b.x + c * len, b.y + s * len);
          ctx.lineTo(b.x - c * b.r - s * wid, b.y - s * b.r + c * wid);
          ctx.lineTo(b.x - c * b.r + s * wid, b.y - s * b.r - c * wid);
          ctx.closePath();
        } else if (kind === 'star') {
          for (let k = 0; k < 8; k++) {
            const a = b.spin + k * TAU / 8;
            const rr = k % 2 === 0 ? b.r * 1.15 : b.r * 0.46;
            const px = b.x + Math.cos(a) * rr;
            const py = b.y + Math.sin(a) * rr;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        } else {
          ctx.moveTo(b.x + b.r, b.y);
          ctx.arc(b.x, b.y, b.r, 0, TAU);
        }
      }

      ctx.fillStyle = g.color;
      ctx.fill();
      ctx.strokeStyle = kind === 'orb' ? '#7C1E26' : 'rgba(255,255,255,.88)';
      ctx.lineWidth = kind === 'orb' ? 1.5 : (kind === 'needle' ? 0.9 : 1.1);
      ctx.stroke();

      if (kind === 'orb') {
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          const cx = b.x - b.r * 0.25;
          const cy = b.y - b.r * 0.25;
          const cr = b.r * 0.34;
          ctx.moveTo(cx + cr, cy);
          ctx.arc(cx, cy, cr, 0, TAU);
        }
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.fill();

        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          const rr = b.r + 2.2;
          ctx.moveTo(b.x + Math.cos(b.spin) * rr, b.y + Math.sin(b.spin) * rr);
          ctx.arc(b.x, b.y, rr, b.spin, b.spin + 1.4);
        }
        ctx.strokeStyle = 'rgba(43,47,51,.3)';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (kind === 'drone') {
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          ctx.moveTo(b.x + b.r * 0.42, b.y);
          ctx.arc(b.x, b.y, b.r * 0.42, 0, TAU);
        }
        ctx.fillStyle = '#E63946';
        ctx.fill();
      }
    });
  }

  function drawShots(w) {
    for (let i = 0; i < w.shots.length; i++) {
      const s = w.shots[i];

      if (s.wave) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(Math.atan2(s.vy, s.vx));
        ctx.strokeStyle = 'rgba(230,57,70,.8)';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.arc(0, 0, 13, -1.15, 1.15);
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 13, -1.05, 1.05);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(230,57,70,.45)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, 19, -0.85, 0.85);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const speed = Math.hypot(s.vx, s.vy) || 1;
      const nx = s.vx / speed;
      const ny = s.vy / speed;
      const len = s.reflect ? 15 : (s.heavy ? 16 : 11);

      ctx.save();
      ctx.strokeStyle = s.reflect ? 'rgba(230,57,70,.85)'
        : (s.heavy ? 'rgba(230,57,70,.7)' : 'rgba(43,47,51,.5)');
      ctx.lineWidth = s.reflect ? 2.6 : (s.heavy ? 3 : 1.6);
      ctx.beginPath();
      ctx.moveTo(s.x - nx * len, s.y - ny * len);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();

      ctx.translate(s.x, s.y);
      ctx.rotate(Math.atan2(ny, nx));
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.lineTo(-2, 2.4);
      ctx.lineTo(-2, -2.4);
      ctx.closePath();
      ctx.fillStyle = s.reflect ? '#FFFFFF' : (s.heavy ? '#E63946' : '#1E2124');
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      if (s.homing) {
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, TAU);
        ctx.strokeStyle = 'rgba(230,57,70,.6)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawGhosts(w) {
    for (let i = 0; i < w.ghosts.length; i++) {
      const g = w.ghosts[i];
      const a = Math.max(0, g.life / g.max);
      ctx.save();
      ctx.globalAlpha = a * 0.45;
      ctx.translate(g.x, g.y);
      ctx.rotate(g.face + Math.PI / 2);

      ctx.strokeStyle = '#2B2F33';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-8, 4);
      ctx.lineTo(-9, -5);
      ctx.lineTo(-4, -10);
      ctx.lineTo(4, -10);
      ctx.lineTo(9, -5);
      ctx.lineTo(8, 4);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -13, 6, 0, TAU);
      ctx.stroke();

      ctx.strokeStyle = '#C1121F';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(-3, 6);
      ctx.lineTo(-6, 14);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBeam(w) {
    const boss = w.boss;
    if (!boss) return;

    const beams = typeof boss.getLaserBeams === 'function' ? boss.getLaserBeams() : [];
    if (!beams.length) return;

    for (let i = 0; i < beams.length; i++) {
      const beam = beams[i];
      if (beam.state !== 'fire') continue;

      const len = beam.len || 1600;
      const half = (beam.width || 28) * 0.5;

      ctx.save();
      ctx.translate(beam.x, beam.y);
      ctx.rotate(beam.angle);

      ctx.fillStyle = '#7C1E26';
      ctx.fillRect(0, -half, len, half * 2);
      ctx.fillStyle = '#E63946';
      ctx.fillRect(0, -half * 0.5, len, half);
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.fillRect(0, -half * 0.14, len, half * 0.28);

      ctx.fillStyle = 'rgba(255,255,255,.32)';
      for (let d = 40; d < len; d += 70) {
        ctx.fillRect(d, -half, 2, half * 2);
      }

      ctx.strokeStyle = 'rgba(30,33,36,.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0, -half - 0.5, len, half * 2 + 1);
      ctx.restore();
    }
  }

  function drawParticles(w) {
    for (let i = 0; i < w.particles.length; i++) {
      const p = w.particles[i];
      const a = Math.max(0, p.life / p.max);
      ctx.save();
      ctx.globalAlpha = a;

      if (p.type === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.width;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.stroke();
      } else if (p.type === 'line') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.8, p.size * 0.4);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.stroke();
      } else {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.size, 0);
        ctx.lineTo(0, p.size * 0.7);
        ctx.lineTo(-p.size * 0.7, p.size * 0.2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawLabels(w) {
    for (let i = 0; i < w.labels.length; i++) {
      const l = w.labels[i];
      const a = Math.max(0, Math.min(1, l.life / (l.max * 0.55)));
      if (a <= 0) continue;

      ctx.save();
      ctx.globalAlpha = a;

      ctx.font = '700 8.5px ' + MONO;
      const tw = ctx.measureText(l.title).width;
      ctx.font = '600 6.5px ' + MONO;
      const sw = ctx.measureText(l.sub).width;
      const bw = Math.max(tw, sw) + 8;

      ctx.fillStyle = 'rgba(242,243,245,.88)';
      ctx.fillRect(l.x - 3, l.y - 9, bw, 20);
      ctx.strokeStyle = 'rgba(43,47,51,.18)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(l.x - 3, l.y - 9, bw, 20);

      ctx.fillStyle = l.color;
      ctx.font = '700 8.5px ' + MONO;
      ctx.textAlign = 'left';
      ctx.fillText(l.title, l.x + 1, l.y);

      ctx.fillStyle = 'rgba(43,47,51,.6)';
      ctx.font = '600 6.5px ' + MONO;
      ctx.fillText(l.sub, l.x + 1, l.y + 8);

      ctx.strokeStyle = l.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(l.x - 7, l.y - 4);
      ctx.lineTo(l.x - 3, l.y - 4);
      ctx.stroke();

      ctx.restore();
    }
  }

  /* ------------------------------------------------------------
     Ниндзя: лучи-сенсоры, вектор уклонения, шарф
     ------------------------------------------------------------ */
  function drawPlayer(p, w) {
    if (!p.alive) return;
    const elite = !!profile.eliteSkin;

    drawSensors(p, w);
    drawDodgeVector(p, w);
    drawScarf(p, elite);

    const blink = (p.invuln > 0 && p.dashT <= 0 && p.shield <= 0)
      ? (0.45 + 0.55 * Math.abs(Math.sin(w.time * 26)))
      : 1;

    ctx.save();
    ctx.translate(p.x, p.y + 8);
    ctx.fillStyle = 'rgba(30,33,36,.08)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 5.5, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(43,47,51,.35)';
    ctx.lineWidth = 0.8;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = blink;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.face + Math.PI / 2);

    ctx.beginPath();
    ctx.moveTo(-8.5, 4);
    ctx.lineTo(-10, -5);
    ctx.lineTo(-4.5, -10.5);
    ctx.lineTo(4.5, -10.5);
    ctx.lineTo(10, -5);
    ctx.lineTo(8.5, 4);
    ctx.closePath();
    ctx.fillStyle = elite ? '#7A1218' : '#2B2F33';
    ctx.fill();
    ctx.strokeStyle = elite ? '#E8C547' : 'rgba(255,255,255,.92)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(0, 2);
    ctx.strokeStyle = 'rgba(255,255,255,.28)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = elite ? '#7A1218' : '#1E2124';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, -4);
    ctx.lineTo(-12, 3);
    ctx.moveTo(8, -4);
    ctx.lineTo(12, 3);
    ctx.stroke();

    ctx.strokeStyle = elite ? '#E8C547' : 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-13, 2);
    ctx.lineTo(-16, 9);
    ctx.moveTo(13, 2);
    ctx.lineTo(16, 9);
    ctx.stroke();

    ctx.strokeStyle = elite ? '#E8C547' : '#C1121F';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-6, 1.5);
    ctx.lineTo(6, 1.5);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, -13, 6.4, 0, TAU);
    ctx.fillStyle = elite ? '#4A0B0F' : '#1E2124';
    ctx.fill();
    ctx.strokeStyle = elite ? '#E8C547' : 'rgba(255,255,255,.92)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-3.4, -14.2);
    ctx.lineTo(3.4, -14.2);
    ctx.strokeStyle = elite ? '#FFD75E' : '#F2F3F5';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = elite ? '#FFD75E' : '#C1121F';
    ctx.fillRect(-2, -7.5, 4, 3);

    ctx.restore();

    if (elite) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(w.time * 0.9);
      ctx.strokeStyle = 'rgba(232,197,71,.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(201,162,39,.9)';
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4;
        ctx.fillRect(Math.cos(a) * 23 - 1.5, Math.sin(a) * 23 - 1.5, 3, 3);
      }
      ctx.restore();
    }

    if (p.stats.model === 'blade') {
      drawBladeRange(p, w);
      drawKatana(p, w);
    } else if (p.stats.model === 'phantom') {
      drawPhantomField(p, w);
    }

    if (!w.over) {
      ctx.save();
      ctx.fillStyle = 'rgba(43,47,51,.42)';
      ctx.font = '700 7.5px ' + MONO;
      ctx.textAlign = 'left';
      ctx.fillText('RT ' + Math.round(p.stats.reaction * 1000), p.x + 17, p.y + 17);
      if (p.stats.model === 'blade') {
        ctx.fillText('BLD ' + Math.round(p.stats.bladeRadius), p.x + 17, p.y + 27);
      } else if (p.stats.model === 'phantom') {
        ctx.fillText('HOLO ' + Math.round(p.stats.phantomDamage || 0), p.x + 17, p.y + 27);
      } else {
        ctx.fillText('RNG ' + Math.round(p.stats.sensor), p.x + 17, p.y + 27);
      }
      ctx.restore();
    }

    if (p.shield > 0) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(w.time * 1.4);
      ctx.strokeStyle = 'rgba(30,33,36,.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, 0.75);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.fillStyle = 'rgba(30,33,36,.7)';
      ctx.font = '700 6.5px ' + MONO;
      ctx.textAlign = 'center';
      ctx.fillText('ЩИТ // ' + p.shield, p.x, p.y + 34);
      ctx.restore();
    }

    if (p.hitFlash > 0) {
      ctx.save();
      ctx.globalAlpha = p.hitFlash * 0.45;
      ctx.fillStyle = '#E63946';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 17, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPhantomField(p, w) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(w.time * 1.6);
    ctx.strokeStyle = 'rgba(193,18,31,.5)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3;
      const x = Math.cos(a) * 22;
      const y = Math.sin(a) * 22;
      const s = 3.4;
      ctx.beginPath();
      ctx.moveTo(x + s, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s, y);
      ctx.lineTo(x, y - s);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(43,47,51,.2)';
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawBladeRange(p, w) {
    if (!p.stats.bladeRadius) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(230,57,70,.13)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 9]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.stats.bladeRadius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawKatana(p, w) {
    const base = p.face;
    let ang = base - 0.55;
    if (p.whirlT > 0) {
      ang = w.time * 11;
    } else if (p.slashT > 0) {
      const k = 1 - p.slashT / 0.22;
      ang = p.slashCenter - 1.25 + 2.5 * Math.min(1, k * 1.8);
    }

    const hx = p.x + Math.cos(ang) * 9;
    const hy = p.y + Math.sin(ang) * 9;
    const tx = p.x + Math.cos(ang) * 36;
    const ty = p.y + Math.sin(ang) * 36;

    ctx.save();
    ctx.lineCap = 'round';

    ctx.strokeStyle = '#1E2124';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(ang) * 2, p.y + Math.sin(ang) * 2);
    ctx.lineTo(hx, hy);
    ctx.stroke();

    ctx.strokeStyle = '#C1121F';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hx - Math.sin(ang) * 4, hy + Math.cos(ang) * 4);
    ctx.lineTo(hx + Math.sin(ang) * 4, hy - Math.cos(ang) * 4);
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(43,47,51,.7)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.restore();

    if (p.slashT > 0) {
      const k = 1 - p.slashT / 0.22;
      const r = p.stats.bladeRadius * 0.92;
      const a0 = p.slashCenter - 1.35;
      const a1 = a0 + 2.7 * Math.min(1, k * 2);

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k * 0.8);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, a0, a1);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(230,57,70,.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r - 7, a0, a1);
      ctx.stroke();
      ctx.restore();
    }

    if (p.whirlT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.whirlT / 0.3) * 0.75;
      for (let i = 0; i < 3; i++) {
        const a0 = w.time * 12 + i * TAU / 3;
        ctx.strokeStyle = i === 0 ? '#FFFFFF' : 'rgba(230,57,70,.7)';
        ctx.lineWidth = i === 0 ? 2.6 : 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.stats.bladeRadius * 1.25, a0, a0 + 1.9);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Лёгкий геометрический след на месте ВЕКТОРНОГО СКАЧКА.
  function drawBlinkMarks(w) {
    if (!w.blinks || !w.blinks.length) return;

    for (let i = 0; i < w.blinks.length; i++) {
      const g = w.blinks[i];
      const a = Math.max(0, Math.min(1, finite(g.life, 0) / (g.max || 0.55)));

      ctx.save();
      ctx.globalAlpha = a * 0.55;
      ctx.strokeStyle = '#2B2F33';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(g.x, g.y, 16, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(g.x - 9, g.y - 9);
      ctx.lineTo(g.x + 9, g.y + 9);
      ctx.moveTo(g.x + 9, g.y - 9);
      ctx.lineTo(g.x - 9, g.y + 9);
      ctx.stroke();
      ctx.globalAlpha = a * 0.75;
      ctx.fillStyle = '#2B2F33';
      ctx.font = '700 8px ' + MONO;
      ctx.textAlign = 'center';
      ctx.fillText('BLINK', g.x, g.y - 24);
      ctx.restore();
    }
  }

  function drawSensors(p, w) {
    const rays = ai && ai.rays ? ai.rays : [];
    if (rays.length === 0) return;

    ctx.save();
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      const hot = r.heat > 0;
      const ex = p.x + Math.cos(r.a) * r.len;
      const ey = p.y + Math.sin(r.a) * r.len;
      const nx = -Math.sin(r.a);
      const ny = Math.cos(r.a);

      ctx.strokeStyle = hot ? 'rgba(230,57,70,.85)' : 'rgba(43,47,51,.17)';
      ctx.lineWidth = hot ? 1.2 : 0.75;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(ex - nx * 2.5, ey - ny * 2.5);
      ctx.lineTo(ex + nx * 2.5, ey + ny * 2.5);
      ctx.stroke();

      if (hot) {
        ctx.fillStyle = 'rgba(230,57,70,.9)';
        ctx.fillRect(r.hx - 2, r.hy - 2, 4, 4);
        ctx.strokeStyle = 'rgba(230,57,70,.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(r.hx, r.hy, 4 + r.heat * 5, 0, TAU);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawDodgeVector(p, w) {
    if (!ai || w.over) return;

    const a = Math.atan2(ai.desired.y, ai.desired.x);
    const len = 40 + p.stats.speed * 0.08;
    const x1 = p.x + Math.cos(a) * 13;
    const y1 = p.y + Math.sin(a) * 13;
    const x2 = p.x + Math.cos(a) * len;
    const y2 = p.y + Math.sin(a) * len;

    ctx.save();
    ctx.strokeStyle = 'rgba(230,57,70,.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - Math.cos(a - 0.4) * 7, y2 - Math.sin(a - 0.4) * 7);
    ctx.lineTo(x2 - Math.cos(a + 0.4) * 7, y2 - Math.sin(a + 0.4) * 7);
    ctx.closePath();
    ctx.fillStyle = 'rgba(230,57,70,.7)';
    ctx.fill();

    ctx.fillStyle = 'rgba(43,47,51,.45)';
    ctx.font = '700 6.5px ' + MONO;
    ctx.textAlign = 'center';
    ctx.fillText('VEC', p.x + Math.cos(a) * (len + 12), p.y + Math.sin(a) * (len + 12) + 2);
    ctx.restore();
  }

  function drawScarf(p, elite) {
    const pts = p.scarf;
    if (!pts || pts.length < 2) return;

    const left = [];
    const right = [];

    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      let nx = -(b.y - a.y);
      let ny = b.x - a.x;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      const wdt = 4.2 * (1 - i / (pts.length + 1)) + 0.9;
      left.push({ x: pts[i].x + nx * wdt, y: pts[i].y + ny * wdt });
      right.push({ x: pts[i].x - nx * wdt, y: pts[i].y - ny * wdt });
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
    ctx.closePath();
    ctx.fillStyle = elite ? '#C9A227' : '#C1121F';
    ctx.fill();
    ctx.strokeStyle = elite ? '#7A1218' : 'rgba(255,255,255,.9)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = 'rgba(30,33,36,.22)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }

  /* ------------------------------------------------------------
     События и запуск
     ------------------------------------------------------------ */
  function bindEvents() {
    document.addEventListener('pointerdown', function () { Sound.unlock(); }, { passive: true });
    document.addEventListener('keydown', function () { Sound.unlock(); });

    el.speedBtn.addEventListener('click', function () {
      Sound.unlock();
      speed = speed === 1 ? 2 : 1;
      profile.speed = speed;
      U.save(profile);
      updateButtons();
      Sound.play('ui');
    });

    el.soundBtn.addEventListener('click', function () {
      Sound.unlock();
      profile.muted = !profile.muted;
      Sound.enabled = !profile.muted;
      U.save(profile);
      updateButtons();
      if (!profile.muted) Sound.play('ui');
    });

    el.pauseBtn.addEventListener('click', function () {
      if (mode === 'battle' && world && !world.finished && !world.over) setPaused(true);
    });

    el.emergencyBtn.addEventListener('click', function () {
      Sound.unlock();
      emergencyJump();
    });

    el.resumeBtn.addEventListener('click', function () { setPaused(false); });

    el.abortBtn.addEventListener('click', function () {
      paused = false;
      el.pause.classList.add('hidden');
      if (mode === 'battle' && world && !world.finished) finishBattle('abort');
    });

    el.startBtn.addEventListener('click', startBattle);
    el.toLabBtn.addEventListener('click', openLab);
    el.resetBtn.addEventListener('click', resetProgress);

    el.pendingNotice.addEventListener('click', function () {
      const block = document.getElementById('blockProtocols');
      if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
      Sound.play('ui');
    });

    el.lab.addEventListener('click', function (e) {
      const modelBtn = e.target.closest('[data-model]');
      if (modelBtn) {
        const id = modelBtn.getAttribute('data-model');
        if (id === 'blade' && !profile.bladeUnlocked) {
          showToast('КЛИНОК ЗАБЛОКИРОВАН // ПРОЙДИТЕ ОМЕГУ', true);
          Sound.play('ui');
        } else if (id === 'phantom' && !profile.phantomUnlocked) {
          showToast('ФАНТОМ ЗАБЛОКИРОВАН // ПОБЕДИТЕ ОМЕГУ КЛИНКОМ', true);
          Sound.play('ui');
        } else if (U.getModelDef(id) && profile.activeModel !== id) {
          profile.activeModel = id;
          U.save(profile);
          buildLabWorld();
          renderLab(true);
          const def = U.getModelDef(id);
          showToast('АКТИВНА ' + (def ? def.name : ''));
          Sound.play('ui');
        }
        return;
      }

      const bossBtn = e.target.closest('[data-boss]');
      if (bossBtn) {
        const rawBoss = bossBtn.getAttribute('data-boss');
        const model = curModel();
        if (rawBoss === 'rush') {
          if (!profile.rushUnlocked) {
            showToast('БОСС-РАШ ЗАКРЫТ // ПОБЕДИТЕ ОМЕГУ', true);
            Sound.play('ui');
          } else if (model.pendingDrafts > 0) {
            showToast('СНАЧАЛА ВЫБЕРИТЕ ПРОТОКОЛ', true);
            Sound.play('ui');
          } else if (!model.rushMode) {
            model.rushMode = true;
            U.save(profile);
            buildLabWorld();
            renderLab(true);
            showToast('РЕЖИМ: БОСС-РАШ // 4 ПОДРЯД');
            Sound.play('ui');
          }
          return;
        }
        const stage = parseInt(rawBoss, 10) || 1;
        const def = U.bossByStage(stage);
        if (stage > (model.bossStage || 1)) {
          showToast('ЭТАП ЗАКРЫТ // ПРОЙДИТЕ ЭТАП ' + (stage - 1), true);
          Sound.play('ui');
        } else if (U.selectBoss(model, stage)) {
          model.rushMode = false;
          U.save(profile);
          buildLabWorld();
          renderLab(true);
          showToast('ЦЕЛЬ: ' + def.code + ' // ЭТАП ' + stage);
          Sound.play('ui');
        }
        return;
      }

      const buy = e.target.closest('[data-buy]');
      if (buy) {
        const id = buy.getAttribute('data-buy');
        const res = U.buy(curModel(), id);
        if (res.ok) {
          U.save(profile);
          renderLab(true);
          showToast('МОДУЛЬ ОБНОВЛЁН');
          Sound.play('ui');
        } else if (res.reason === 'data') {
          showToast('НЕДОСТАТОЧНО ДАННЫХ', true);
        }
        return;
      }

      const ultBtn = e.target.closest('[data-ult]');
      if (ultBtn) {
        const id = ultBtn.getAttribute('data-ult');
        const u = U.getUlt(id);
        const model = curModel();
        if (u && u.model === model.model) {
          model.ult = id;
          U.save(profile);
          renderLab(true);
          showToast('СПЕЦМОДУЛЬ: ' + u.name);
          Sound.play('ui');
        }
        return;
      }

      const proto = e.target.closest('[data-protocol]');
      if (proto) {
        const id = proto.getAttribute('data-protocol');
        if (U.claimProtocol(curModel(), id)) {
          U.save(profile);
          const p = U.getProtocol(id);
          const rank = U.protocolRank(curModel(), id);
          renderLab(true);
          showToast('ПРОТОКОЛ: ' + (p ? p.name : '') + ' // УР. ' + rank + ' / ' + U.PROTOCOL_RANK_MAX);
          Sound.play('ui');
        }
        return;
      }

      const evoBtn = e.target.closest('[data-evolution]');
      if (evoBtn) {
        const id = evoBtn.getAttribute('data-evolution');
        if (U.claimEvolution(curModel(), id)) {
          U.save(profile);
          const evo = U.getEvolution(id);
          renderLab(true);
          showToast('ЭВОЛЮЦИЯ: ' + (evo ? evo.name : '') + ' // ПАРА ОБЪЕДИНЕНА');
          Sound.play('victory');
        }
        return;
      }

      const ex = e.target.closest('[data-exchange]');
      if (ex) {
        if (U.exchangeDraft(curModel())) {
          U.save(profile);
          renderLab(true);
          showToast('+ ' + U.EXCHANGE_VALUE + ' ДАННЫХ');
          Sound.play('ui');
        }
      }
    });

    el.lab.addEventListener('change', function (e) {
      const input = e.target.closest('[data-pact]');
      if (!input) return;
      const id = input.getAttribute('data-pact');
      if (!profile.pacts) profile.pacts = { turbo: false, blind: false, noreset: false };
      profile.pacts[id] = !!input.checked;
      U.save(profile);
      renderLab(true);
      const pact = U.PACTS.filter(function (p) { return p.id === id; })[0];
      showToast((pact ? pact.name : 'ПАКТ') + (input.checked ? ' ВКЛЮЧЁН' : ' ВЫКЛЮЧЕН'));
      Sound.play('ui');
    });

    if (el.rushDraft) {
      el.rushDraft.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-protocol], [data-evolution]');
        if (!btn) return;
        const id = btn.getAttribute('data-protocol') || btn.getAttribute('data-evolution');
        if (id) claimRushDraft(id);
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mode === 'battle') {
        setPaused(!paused);
        return;
      }
      if ((e.key === 'd' || e.key === 'D' || e.key === ' ') && mode === 'battle' && !paused) {
        e.preventDefault();
        emergencyJump();
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && mode === 'battle' && world && !world.finished) {
        setPaused(true);
      }
    });

    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () {
      setTimeout(resize, 120);
    });

    if (window.ResizeObserver) {
      const ro = new ResizeObserver(function () { resize(); });
      ro.observe(el.stage);
    }

    el.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function draw() {
    const k = dpr * view.scale;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);

    drawBackground();
    if (mode === 'lab') drawLab();
    else drawBattle();
  }

  let frameErrors = 0;

  function reportFrameError(err) {
    frameErrors += 1;
    if (frameErrors <= 5 && window.console && console.error) {
      console.error('[СЕКТОР-01] кадр прерван:', err);
    }
  }

  function frame(ts) {
    if (!Number.isFinite(ts)) ts = performance.now();
    const raw = lastTs && Number.isFinite(ts - lastTs) ? (ts - lastTs) / 1000 : 0;
    lastTs = ts;
    let dt = Math.max(0, Math.min(raw, 1 / 30));
    if (!Number.isFinite(dt)) dt = 0;

    // Ошибка в логике кадра не должна убивать requestAnimationFrame:
    // раньше любое исключение оставляло игру «намертво зависшей».
    try {
      if (mode === 'battle') {
        if (!paused && !rushHold) {
          let remaining = dt * speed;
          if (!Number.isFinite(remaining) || remaining <= 0) remaining = 0;
          // Жёсткий предохранитель: не больше MAX_STEPS фиксированных шагов
          // за кадр, чтобы перегрузка не «зацикливала» while.
          const maxBudget = FIXED_DT * MAX_STEPS;
          if (remaining > maxBudget) remaining = maxBudget;
          let guard = 0;
          while (remaining > 0.0001 && guard < MAX_STEPS) {
            const step = Math.min(remaining, FIXED_DT);
            if (!(step > 0) || !Number.isFinite(step)) break;
            updateBattle(step);
            remaining -= step;
            guard += 1;
            if (mode !== 'battle') break;
          }
        }
      } else {
        updateScene(dt);
      }
    } catch (err) {
      reportFrameError(err);
    }

    try {
      draw();
    } catch (err) {
      reportFrameError(err);
    }

    requestAnimationFrame(frame);
  }

  function boot() {
    resize();
    bindEvents();
    buildLabWorld();
    renderLab(false);
    updateButtons();

    mode = 'lab';
    el.lab.classList.remove('hidden');
    el.hud.classList.add('hidden');
    el.result.classList.add('hidden');
    el.pause.classList.add('hidden');

    lastTs = performance.now();
    requestAnimationFrame(frame);

    setTimeout(function () {
      if (mode === 'lab') showToast('СИСТЕМА ГОТОВА // НАСТРОЙТЕ МОДУЛИ');
      if (mode === 'lab' && curModel().pendingDrafts > 0) {
        const block = document.getElementById('blockProtocols');
        if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 700);
  }

  boot();














})();
