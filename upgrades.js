/* ============================================================
   СЕКТОР-01 // upgrades.js
   Профили боевых моделей, экономика данных, модули, протоколы,
   спецмодули (ульты) и расчёт боевых характеристик.
   ============================================================ */
(function () {
  'use strict';

  window.Game = window.Game || {};
  const G = window.Game;

  const SAVE_KEY = 'sector01_ai_profile_v1';
  const EXCHANGE_VALUE = 60;
  const XP_NEED = 3;

  const MODELS = [
    { id: 'striker', code: 'МОДЕЛЬ-01', short: 'СТРЕЛОК', name: 'МОДЕЛЬ-01: СТРЕЛОК', role: 'ИМПУЛЬСНЫЙ ОГОНЬ' },
    { id: 'blade', code: 'МОДЕЛЬ-02', short: 'КЛИНОК', name: 'МОДЕЛЬ-02: КЛИНОК', role: 'ОТРАЖЕНИЕ КАТАНОЙ' },
    { id: 'phantom', code: 'МОДЕЛЬ-03', short: 'ФАНТОМ', name: 'МОДЕЛЬ-03: ФАНТОМ', role: 'ВЗРЫВНЫЕ ГОЛОГРАММЫ' }
  ];

  // Цепочка боссов полигона. Этап 4 — финальный, после него
  // открывается МОДЕЛЬ-02 и запускаются круги усложнения.
  const BOSSES = [
    { id: 'sector', stage: 1, code: 'СЕКТОР-01', short: 'СЕКТОР-01',
      name: 'СЕКТОР-01', role: 'ШЕСТИУГОЛЬНЫЙ РЕАКТОР',
      hint: 'ДВОЙНАЯ СПИРАЛЬ // ВЕЕР // КОЛЬЦА', hp: 3300, radius: 44, reward: 150 },
    { id: 'prism', stage: 2, code: 'ПРИЗМА', short: 'ПРИЗМА',
      name: 'ПРИЗМА', role: 'КРИСТАЛЛИЧЕСКАЯ РЕШЁТКА', fem: true,
      hint: 'СЕТКИ ЛАЗЕРОВ // ЗВЁЗДЫ // РАЗЛОМ', hp: 4180, radius: 46, reward: 210 },
    { id: 'swarm', stage: 3, code: 'РОЙ', short: 'РОЙ',
      name: 'РОЙ', role: 'МОДУЛЬНЫЙ УЛЕЙ',
      hint: 'ОРБИТАЛЬНЫЕ ВОЛНЫ // ДРОНЫ', hp: 5280, radius: 48, reward: 340 },
    { id: 'omega', stage: 4, code: 'ОМЕГА', short: 'ОМЕГА',
      name: 'ОМЕГА', role: 'ФИНАЛЬНЫЙ ПРОТОКОЛ', fem: true,
      hint: 'КАСКАДЫ // СТЕНЫ // ИГЛЫ', hp: 6600, radius: 52, reward: 520 }
  ];
  const TOTAL_STAGES = BOSSES.length;

  // 10 уровней на модуль. Прирост статов растянут так, что 10-й уровень
  // даёт прежнюю силу 5-го, но каждая покупка добавляет половину прежнего шага.
  const UPGRADES = [
    { id: 'reaction', code: 'RT', models: ['striker', 'blade', 'phantom'], name: 'СКОРОСТЬ РЕАКЦИИ',
      base: 45, step: 1.55, max: 10,
      desc: 'Пауза между решениями ИИ и задержка росчерка.',
      value: (s) => s.reaction, format: (v) => Math.round(v * 1000) + ' мс' },
    { id: 'sensors', code: 'SNS', models: ['striker', 'blade', 'phantom'], name: 'ДАЛЬНОСТЬ СЕНСОРОВ',
      base: 40, step: 1.55, max: 10,
      desc: 'Радиус инженерных лучей-радаров.',
      value: (s) => s.sensor, format: (v) => Math.round(v) + ' ед.' },
    { id: 'dash', code: 'DSH', models: ['striker', 'blade', 'phantom'], name: 'ПРИВОД РЫВКА',
      base: 50, step: 1.55, max: 10,
      desc: 'Рывок сквозь пули. Общий старт с 1-го уровня; у Фантома доступен с 0-го.',
      value: (s) => s.dashUnlocked ? s.dashCd : 0,
      format: (v) => v > 0 ? v.toFixed(1) + ' с' : 'ОТКЛЮЧЁН' },
    { id: 'damage', code: 'DMG', models: ['striker'], name: 'КОНТУР УРОНА',
      base: 55, step: 1.55, max: 10,
      desc: 'Урон импульсного оружия.',
      value: (s) => s.damage, format: (v) => v.toFixed(1) + ' HP' },
    { id: 'blade', code: 'BLD', models: ['blade'], name: 'РАДИУС И СКОРОСТЬ КЛИНКА',
      base: 55, step: 1.55, max: 10,
      desc: 'Радиус взмаха и темп росчерка катаной.',
      value: (s) => s.bladeRadius, format: (v) => Math.round(v) + ' ед.' },
    { id: 'phantomGen', code: 'GEN', models: ['phantom'], name: 'ГЕНЕРАТОР ФАНТОМОВ',
      base: 55, step: 1.55, max: 10,
      desc: 'Урон и плотность взрывных голограмм при рывках и NEAR MISS.',
      value: (s) => s.phantomDamage, format: (v) => v.toFixed(1) + ' HP' }
  ];

  const ULTS = [
    { id: 'emp', model: 'striker', name: 'ЭМИ-ИМПУЛЬС', tag: 'ЗАЩИТА', cd: 12,
      desc: 'При скоплении 4+ пуль рядом выпускает волну, уничтожающую ближайшие снаряды.' },
    { id: 'blink', model: 'striker', name: 'ВЕКТОРНЫЙ СКАЧОК', tag: 'МАНЕВР', cd: 10,
      desc: 'Если пуля входит в опасную близость, а рывок перезаряжается, мгновенно смещает корпус на 75 px в самом безопасном направлении.' },
    { id: 'salvo', model: 'striker', name: 'ЗАЛП-ПЕРЕГРУЗКА', tag: 'ОГОНЬ', cd: 9,
      desc: 'Когда рядом нет угроз, выпускает веер из 7 самонаводящихся игл в босса.' },
    { id: 'whirl', model: 'blade', name: 'ВИХРЬ ОТРАЖЕНИЯ', tag: 'КЛИНОК', cd: 11,
      desc: 'При плотном обстреле на 1.5 с раскручивает клинок на 360° и массово отражает пули в босса.' },
    { id: 'tele', model: 'blade', name: 'ТЕЛЕПОРТ-УДАР', tag: 'РЫВОК', cd: 10,
      desc: 'Неуязвимый рывок к боссу, сильный разрез и отскок назад.' },
    { id: 'shadow', model: 'blade', name: 'СЛЕД ФАНТОМА', tag: 'МАНЕВР', cd: 12,
      desc: 'Создаёт призрачного двойника на 3 с: отвлекает огонь босса и рубит пули рядом с собой.' },
    { id: 'cascade', model: 'phantom', name: 'КАСКАД-ПРОРЫВ', tag: 'РЫВОК', cd: 11,
      desc: 'Совершает 3 быстрых неуязвимых зигзаг-рывка со спавном серии голограмм и возвратом в безопасную точку.' },
    { id: 'singularity', model: 'phantom', name: 'СИНГУЛЯРНОСТЬ', tag: 'КОНТРОЛЬ', cd: 13,
      desc: 'Стягивает вражеские пули в воронку на арене и взрывает их, нанося боссу урон за каждый поглощённый снаряд.' },
    { id: 'ghoststorm', model: 'phantom', name: 'ПРИЗРАЧНЫЙ ШКВАЛ', tag: 'ОГОНЬ', cd: 10,
      desc: 'Мгновенно выпускает кольцо из 8 фантомных копий, атакующих босса со всех сторон.' }
  ];

  // Каждый протокол прокачивается до 3 ранга: повторный выбор
  // усиливает эффект, поэтому пул не заканчивается на 2-м боссе.
  const PROTOCOL_RANK_MAX = 3;
  const PROTOCOLS = [
    { id: 'phantom', name: 'ФАНТОМНЫЙ ШАГ', tag: 'МАНЕВР',
      desc: 'Двойник после рывка: перетягивает прицел и гасит пули. Ранг продлевает его жизнь.' },
    { id: 'greedy', name: 'ЖАДНЫЙ АЛГОРИТМ', tag: 'ЛОГИКА',
      desc: 'NEAR MISS сбрасывает откат рывка. Ранг сокращает внутренний кулдаун сброса.' },
    { id: 'kamikaze', name: 'КАМИКАДЗЕ', tag: 'ОГОНЬ',
      desc: 'До x2.2 урона вблизи цели, но радар короче на 30%. Ранг усиливает ближний бонус.' },
    { id: 'shield', name: 'АВАРИЙНЫЙ КОНТУР', tag: 'ЗАЩИТА',
      desc: 'Одноразовые энергощиты: 1–2 за бой. Ранг продлевает неуязвимость после разряда.' },
    { id: 'micro', name: 'МИКРО-ХИТБОКС', tag: 'МАНЕВР',
      desc: 'Радиус поражения бойца меньше на 12% за ранг: пули проходят в миллиметрах.' },
    { id: 'superconductor', name: 'СВЕРХПРОВОДНИК', tag: 'ЛОГИКА',
      desc: 'Каждый NEAR MISS ускоряет откат спецмодуля. Ранг усиливает заряд.' },
    { id: 'shard', name: 'ОСКОЛОЧНЫЙ ЗАЛП', tag: 'ОГОНЬ',
      desc: 'Каждая 5-я атака — веер игл/волн. Ранг добавляет снаряды и урон.' },
    { id: 'spectral', name: 'СПЕКТРАЛЬНЫЙ РАДАР', tag: 'СЕНСОР',
      desc: 'Шире и дальше обзор: +25% сенсоров и зона NEAR MISS за ранг.' },
    { id: 'kinetic', name: 'КИНЕТИЧЕСКИЙ РАЗГОН', tag: 'МАНЕВР',
      desc: 'После рывка боец разгоняется. Ранг усиливает скорость и время разгона.' },
    { id: 'resonance', name: 'РЕЗОНАНС', tag: 'СЕНСОР',
      desc: '+10% очков данных за ранг: каждый NEAR MISS превращается в поток данных.' },
    { id: 'cold', name: 'ХОЛОДНЫЙ РАСЧЁТ', tag: 'ЛОГИКА',
      desc: '+20% очков данных и +8% дальности сенсоров за ранг (эффект растёт).' },
    { id: 'capacitor', name: 'ИМПУЛЬСНЫЙ НАКОПИТЕЛЬ', tag: 'ОГОНЬ',
      desc: 'Каждый 8-й выстрел — тяжёлый, с тройным уроном. Ранг ускоряет накопление.' }
  ];

  // СИНТЕЗ ПРОТОКОЛОВ: если оба протокола пары прокачаны до УР. 3/3,
  // при следующем повышении уровня в драфте выпадает легендарная
  // эволюция. Она объединяет пару и освобождает оба слота.
  const EVOLUTIONS = [
    { id: 'shadowarmy', name: 'АРМИЯ ТЕНЕЙ', tag: 'ЛЕГЕНДАРНАЯ ЭВОЛЮЦИЯ',
      pair: ['phantom', 'shard'],
      desc: 'Фантомный шаг + Осколочный залп: призрачные двойники после рывка сами выпускают веера осколков по боссу.' },
    { id: 'perpetual', name: 'ВЕЧНЫЙ ДВИГАТЕЛЬ', tag: 'ЛЕГЕНДАРНАЯ ЭВОЛЮЦИЯ',
      pair: ['greedy', 'superconductor'],
      desc: 'Жадный алгоритм + Сверхпроводник: каждый NEAR MISS мгновенно откатывает и обычный рывок, и спецмодуль.' },
    { id: 'nuclear', name: 'ЯДЕРНЫЙ РАЗРЯД', tag: 'ЛЕГЕНДАРНАЯ ЭВОЛЮЦИЯ',
      pair: ['kamikaze', 'shield'],
      desc: 'Камикадзе + Аварийный контур: пробитие энергощита вызывает взрыв на всю арену — все пули стираются, босс теряет 15% HP.' }
  ];

  // ПАКТ СЛОЖНОСТИ: добровольные утяжелители перед боем.
  const PACTS = [
    { id: 'turbo', name: 'ТУРБО-ПУЛИ', bonus: 0.4,
      desc: '+35% скорость снарядов босса' },
    { id: 'blind', name: 'СЛЕПОЙ СЕКТОР', bonus: 0.35,
      desc: 'Отключает 4 луча радара сзади' },
    { id: 'noreset', name: 'БЕЗ СБРОСА', bonus: 0.5,
      desc: 'Отключает кнопку ЭКСТРЕННЫЙ СБРОС' }
  ];

  function clampInt(v, min, max) {
    v = Math.round(Number(v));
    if (!isFinite(v)) v = min;
    return Math.max(min, Math.min(max, v));
  }

  function getModelDef(id) {
    for (let i = 0; i < MODELS.length; i++) if (MODELS[i].id === id) return MODELS[i];
    return null;
  }

  function bossByStage(stage) {
    const st = clampInt(stage, 1, TOTAL_STAGES);
    for (let i = 0; i < BOSSES.length; i++) if (BOSSES[i].stage === st) return BOSSES[i];
    return BOSSES[0];
  }

  function bossDef(id) {
    for (let i = 0; i < BOSSES.length; i++) if (BOSSES[i].id === id) return BOSSES[i];
    return BOSSES[0];
  }

  function currentBoss(model) {
    if (!model) return BOSSES[0];
    return bossByStage(model.selectedBoss || 1);
  }

  function selectBoss(model, stage) {
    if (!model) return false;
    const st = clampInt(stage, 1, TOTAL_STAGES);
    if (st > (model.bossStage || 1)) return false;
    model.selectedBoss = st;
    return true;
  }

  function listUpgrades(modelId) {
    return UPGRADES.filter(function (u) {
      return !u.models || u.models.indexOf(modelId) !== -1;
    });
  }

  function getUpgrade(id) {
    for (let i = 0; i < UPGRADES.length; i++) if (UPGRADES[i].id === id) return UPGRADES[i];
    return null;
  }

  function getProtocol(id) {
    for (let i = 0; i < PROTOCOLS.length; i++) if (PROTOCOLS[i].id === id) return PROTOCOLS[i];
    return null;
  }

  function getUlt(id) {
    for (let i = 0; i < ULTS.length; i++) if (ULTS[i].id === id) return ULTS[i];
    return null;
  }

  function getEvolution(id) {
    for (let i = 0; i < EVOLUTIONS.length; i++) if (EVOLUTIONS[i].id === id) return EVOLUTIONS[i];
    return null;
  }

  function ultsFor(modelId) {
    return ULTS.filter(function (u) { return u.model === modelId; });
  }

  function defaultUlt(modelId) {
    const list = ultsFor(modelId);
    return list.length ? list[0].id : '';
  }

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function defModel(modelId) {
    const levels = {};
    UPGRADES.forEach(function (u) { levels[u.id] = 0; });
    return {
      model: modelId,
      data: 0, totalData: 0,
      levels: levels,
      protocols: [], protocolRanks: {}, draftChoices: [], evolutions: [],
      aiLevel: 1, xp: 0, xpNeed: XP_NEED, pendingDrafts: 0,
      battles: 0, wins: 0, bestScore: 0,
      bossLevel: 1,
      bossStage: 1,
      selectedBoss: 1,
      rushMode: false,
      circle: 1,
      maxCircle: 1,
      clears: 0,
      ult: defaultUlt(modelId)
    };
  }

  function defProfile() {
    const models = {};
    MODELS.forEach(function (m) { models[m.id] = defModel(m.id); });
    return {
      version: 4,
      activeModel: 'striker',
      bladeUnlocked: false,
      phantomUnlocked: false,
      rushUnlocked: false,
      eliteSkin: false,
      pacts: { turbo: false, blind: false, noreset: false },
      models: models,
      speed: 1,
      muted: false
    };
  }

  function normalizeModel(raw, modelId) {
    const base = defModel(modelId);
    if (!raw || typeof raw !== 'object') {
      ensureDrafts(base);
      return base;
    }

    base.data = clampInt(raw.data, 0, 9999999);
    base.totalData = clampInt(raw.totalData, base.data, 99999999);

    const levels = raw.levels && typeof raw.levels === 'object' ? raw.levels : {};
    listUpgrades(modelId).forEach(function (u) {
      base.levels[u.id] = clampInt(levels[u.id], 0, u.max);
    });

    if (Array.isArray(raw.protocols)) {
      const seen = {};
      base.protocols = raw.protocols.filter(function (id) {
        if (seen[id] || !getProtocol(id)) return false;
        seen[id] = true;
        return true;
      });
    }

    // Ранги протоколов: старые профили получают УР. 1 за каждый модуль.
    base.protocolRanks = {};
    const rawRanks = raw.protocolRanks && typeof raw.protocolRanks === 'object'
      ? raw.protocolRanks : {};
    base.protocols.forEach(function (id) {
      base.protocolRanks[id] = clampInt(rawRanks[id], 1, PROTOCOL_RANK_MAX);
    });

    base.evolutions = [];
    if (Array.isArray(raw.evolutions)) {
      const seenEvo = {};
      raw.evolutions.forEach(function (id) {
        if (seenEvo[id] || !getEvolution(id)) return;
        seenEvo[id] = true;
        base.evolutions.push(id);
      });
    }
    base.rushMode = raw.rushMode === true;

    base.aiLevel = clampInt(raw.aiLevel, 1, 99);
    base.xpNeed = XP_NEED;
    base.xp = clampInt(raw.xp, 0, XP_NEED - 1);
    base.pendingDrafts = clampInt(raw.pendingDrafts, 0, 99);
    base.draftChoices = Array.isArray(raw.draftChoices)
      ? raw.draftChoices.filter(function (id) { return typeof id === 'string'; })
      : [];

    base.battles = clampInt(raw.battles, 0, 999999);
    base.wins = clampInt(raw.wins, 0, base.battles);
    base.bestScore = clampInt(raw.bestScore, 0, 99999999);
    base.bossLevel = clampInt(raw.bossLevel, 1, 99);
    base.bossStage = clampInt(raw.bossStage, 1, TOTAL_STAGES);
    base.selectedBoss = clampInt(raw.selectedBoss, 1, base.bossStage);
    base.circle = clampInt(raw.circle, 1, 99);
    base.maxCircle = clampInt(raw.maxCircle, base.circle, 99);
    base.clears = clampInt(raw.clears, 0, 99999);

    // Старый ХРОНО-СДВИГ заменён ВЕКТОРНЫМ СКАЧКОМ: сохраняем выбор игрока.
    const savedUlt = raw.ult === 'chrono' ? 'blink' : raw.ult;
    const ult = getUlt(savedUlt);
    base.ult = ult && ult.model === modelId ? savedUlt : defaultUlt(modelId);

    if (base.pendingDrafts > 0) ensureDrafts(base);
    return base;
  }

  function normalize(raw) {
    const p = defProfile();
    if (!raw || typeof raw !== 'object') return p;

    p.speed = raw.speed === 2 ? 2 : 1;
    p.muted = !!raw.muted;
    p.rushUnlocked = raw.rushUnlocked === true;
    p.eliteSkin = raw.eliteSkin === true;
    const rawPacts = raw.pacts && typeof raw.pacts === 'object' ? raw.pacts : {};
    p.pacts = {
      turbo: rawPacts.turbo === true,
      blind: rawPacts.blind === true,
      noreset: rawPacts.noreset === true
    };

    if (raw.models && typeof raw.models === 'object') {
      MODELS.forEach(function (m) {
        p.models[m.id] = normalizeModel(raw.models[m.id], m.id);
      });
      p.bladeUnlocked = raw.bladeUnlocked === true || p.models.blade.wins > 0;
      p.phantomUnlocked = raw.phantomUnlocked === true || p.models.phantom.wins > 0;
      if (raw.activeModel === 'phantom' && p.phantomUnlocked) p.activeModel = 'phantom';
      else if (raw.activeModel === 'blade' && p.bladeUnlocked) p.activeModel = 'blade';
      else p.activeModel = 'striker';
    } else {
      // Миграция старого профиля v1: всё наследует МОДЕЛЬ-01.
      const legacy = raw;
      const m = p.models.striker;
      m.data = clampInt(legacy.data, 0, 9999999);
      m.totalData = clampInt(legacy.totalData, m.data, 99999999);
      const oldLevels = legacy.levels && typeof legacy.levels === 'object' ? legacy.levels : {};
      m.levels.reaction = clampInt(oldLevels.reaction, 0, 10);
      m.levels.sensors = clampInt(oldLevels.sensors, 0, 10);
      m.levels.dash = clampInt(oldLevels.dash, 0, 10);
      m.levels.damage = clampInt(oldLevels.damage, 0, 10);
      if (Array.isArray(legacy.protocols)) {
        m.protocols = legacy.protocols.filter(function (id) { return !!getProtocol(id); });
        m.protocols.forEach(function (id) { m.protocolRanks[id] = 1; });
      }
      m.aiLevel = clampInt(legacy.aiLevel, 1, 99);
      m.xp = clampInt(legacy.xp, 0, XP_NEED - 1);
      m.pendingDrafts = clampInt(legacy.pendingDrafts, 0, 99);
      m.draftChoices = Array.isArray(legacy.draftChoices)
        ? legacy.draftChoices.filter(function (id) { return typeof id === 'string'; })
        : [];
      m.battles = clampInt(legacy.battles, 0, 999999);
      m.wins = clampInt(legacy.wins, 0, m.battles);
      m.bestScore = clampInt(legacy.bestScore, 0, 99999999);
      // Уровень цели растёт строго за победы: 1 + число побед.
      m.bossLevel = clampInt(m.wins + 1, 1, 99);
      p.bladeUnlocked = m.wins > 0;
      p.activeModel = 'striker';
      if (m.pendingDrafts > 0) ensureDrafts(m);
    }

    return p;
  }

  function load() {
    try {
      if (typeof localStorage === 'undefined') return defProfile();
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return defProfile();
      const profile = normalize(JSON.parse(raw));
      save(profile);
      return profile;
    } catch (err) {
      return defProfile();
    }
  }

  function save(profile) {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(SAVE_KEY, JSON.stringify(profile));
      return true;
    } catch (err) {
      return false;
    }
  }

  function active(profile) {
    if (!profile || !profile.models) return defModel('striker');
    let id = 'striker';
    if (profile.activeModel === 'phantom' && profile.phantomUnlocked) id = 'phantom';
    else if (profile.activeModel === 'blade' && profile.bladeUnlocked) id = 'blade';
    if (id !== profile.activeModel) profile.activeModel = id;
    return profile.models[id] || profile.models.striker;
  }

  function cost(model, id) {
    const def = getUpgrade(id);
    if (!def) return null;
    const lvl = model.levels[id] || 0;
    if (lvl >= def.max) return null;
    return Math.round((def.base * Math.pow(def.step, lvl)) / 5) * 5;
  }

  function buy(model, id) {
    const def = getUpgrade(id);
    if (!def) return { ok: false, reason: 'unknown' };
    if (def.models && def.models.indexOf(model.model) === -1) {
      return { ok: false, reason: 'model' };
    }
    const lvl = model.levels[id] || 0;
    if (lvl >= def.max) return { ok: false, reason: 'max' };
    const price = cost(model, id);
    if (model.data < price) return { ok: false, reason: 'data' };
    model.data -= price;
    model.levels[id] = lvl + 1;
    return { ok: true, spent: price };
  }

  function cloneProfile(profile) { return JSON.parse(JSON.stringify(profile)); }

  function preview(model, id) {
    const def = getUpgrade(id);
    if (!def) return null;
    const lvl = model.levels[id] || 0;
    const maxed = lvl >= def.max;
    const cur = def.value(computeStats(model));
    let next = null;
    if (!maxed) {
      const copy = cloneProfile(model);
      copy.levels[id] = lvl + 1;
      next = def.value(computeStats(copy));
    }
    return {
      def: def, level: lvl, max: def.max, maxed: maxed,
      cost: cost(model, id),
      current: def.format(cur),
      next: next === null ? null : def.format(next)
    };
  }

  function computeStats(profile) {
    const lv = profile.levels || {};
    const owned = {};
    (profile.protocols || []).forEach(function (id) { owned[id] = true; });
    const aiLv = Math.max(0, (profile.aiLevel || 1) - 1);
    const isBlade = profile.model === 'blade';
    const isPhantom = profile.model === 'phantom';
    const rl = lv.reaction || 0;
    const sl = lv.sensors || 0;
    const dl = lv.dash || 0;
    const bl = lv.blade || 0;

    let reaction = 0.9 * Math.pow(0.62, rl * 0.5) * Math.pow(0.985, aiLv);
    let sensor = 45 + 27.5 * sl + Math.min(aiLv * 4, 48);
    let dashCd = 3.05 - 0.185 * dl - Math.min(aiLv * 0.05, 0.5);
    const dashUnlocked = dl >= 1 || isPhantom;
    let damage = 5 + 1.55 * (lv.damage || 0) + Math.min(aiLv * 0.65, 9);
    let fireRate = 4.9;
    let speed = 182 * (0.7 + 0.0225 * (rl + sl + dl) + Math.min(aiLv, 20) * 0.008);
    let grazeR = 24;
    let speedMul = 1;
    let preferredDist = 600;
    // КЛИНОК воюет вплотную и собирает много NEAR MISS/отражений:
    // базовый поток данных снижен, чтобы на 0-м уровне поражение давало
    // ~85–100 данных, а не 200+. Протоколы данных добавляются сверху.
    let dataMult = isBlade ? 0.35 : 1;
    let shieldHits = 0;
    let shieldInvuln = 0;
    let decoy = false;
    let greed = false;
    let kamikaze = false;
    let heavyEvery = 0;
    let bladeRadius = 0;
    let bladeCd = 0;
    let bladeDelay = 0;
    let reflectMult = 1;
    let hitR = 6;
    let kamikazeBonus = 1.2;
    let greedCd = 1.1;
    let ultRefund = 0;
    let shardRank = 0;
    let shardEvery = 5;
    let kineticRank = 0;
    let kineticBoost = 0;
    let kineticTime = 0;
    let phantomRank = 0;
    let spectralRank = 0;
    let phantomDamage = 0;
    let phantomEvery = 0;
    let phantomBurst = 0;
    let shadowArmy = false;
    let perpetualEngine = false;
    let nuclearBurst = false;

    const ranks = profile.protocolRanks && typeof profile.protocolRanks === 'object'
      ? profile.protocolRanks : {};

    const evolutions = Array.isArray(profile.evolutions) ? profile.evolutions : [];
    shadowArmy = evolutions.indexOf('shadowarmy') !== -1;
    perpetualEngine = evolutions.indexOf('perpetual') !== -1;
    nuclearBurst = evolutions.indexOf('nuclear') !== -1;

    // Эволюция «объединяет пару»: оба сгоревших протокола продолжают
    // работать на максимальном ранге, иначе синтез отнимал бы эффекты,
    // которые игрок уже прокачал (например, щит у «ЯДЕРНОГО РАЗРЯДА»
    // или осколочный залп у «АРМИИ ТЕНЕЙ»).
    function rankOf(id) {
      if (shadowArmy && (id === 'phantom' || id === 'shard')) return PROTOCOL_RANK_MAX;
      if (perpetualEngine && (id === 'greedy' || id === 'superconductor')) return PROTOCOL_RANK_MAX;
      if (nuclearBurst && (id === 'kamikaze' || id === 'shield')) return PROTOCOL_RANK_MAX;
      if (!owned[id]) return 0;
      return clampInt(ranks[id] || 1, 1, PROTOCOL_RANK_MAX);
    }

    spectralRank = rankOf('spectral');
    if (spectralRank) {
      sensor *= 1.25 + 0.12 * (spectralRank - 1);
      grazeR += 6 * spectralRank;
    }
    if (rankOf('cold')) {
      const coldRank = rankOf('cold');
      sensor *= 1.08 + 0.02 * (coldRank - 1);
      dataMult += 0.2 + 0.08 * (coldRank - 1);
    }
    const kamikazeRank = rankOf('kamikaze');
    if (kamikazeRank) {
      sensor *= 0.7;
      kamikaze = true;
      kamikazeBonus = 1.2 + 0.3 * (kamikazeRank - 1);
    }
    const shieldRank = rankOf('shield');
    if (shieldRank) {
      shieldHits = Math.min(2, shieldRank);
      shieldInvuln = 0.75 + 0.15 * shieldRank;
    }
    const microRank = rankOf('micro');
    if (microRank) hitR *= Math.max(0.55, 1 - 0.12 * microRank);
    shardRank = rankOf('shard');
    if (shardRank) {
      damage *= 1 + 0.15 * shardRank;
      fireRate *= 1 + 0.08 * shardRank;
    }
    phantomRank = rankOf('phantom');
    if (phantomRank) decoy = true;
    const greedRank = rankOf('greedy');
    if (greedRank) {
      greed = true;
      greedCd = Math.max(0.35, 1.3 - 0.3 * (greedRank - 1));
    }
    const superRank = rankOf('superconductor');
    if (superRank) ultRefund = 0.6 + 0.5 * (superRank - 1);
    kineticRank = rankOf('kinetic');
    if (kineticRank) {
      kineticBoost = 0.06 + 0.04 * (kineticRank - 1);
      kineticTime = 1.1 + 0.35 * (kineticRank - 1);
    }
    const resonanceRank = rankOf('resonance');
    if (resonanceRank) dataMult += 0.1 * resonanceRank;
    const capacitorRank = rankOf('capacitor');
    if (capacitorRank) heavyEvery = Math.max(5, 9 - capacitorRank);

    if (isBlade) {
      bladeRadius = 64 + 6 * bl + Math.min(aiLv * 1.6, 20);
      bladeCd = Math.max(0.2, 0.6 - 0.026 * bl - Math.min(aiLv * 0.007, 0.1));
      bladeDelay = reaction * 0.35;
      reflectMult = 1.85 + 0.075 * bl + Math.min(aiLv * 0.02, 0.45);
      if (shardRank) reflectMult *= 1 + 0.1 * shardRank;
      fireRate = 0;
      grazeR += 6;
      speedMul = 1.06;
      preferredDist = 230;
    }

    if (isPhantom) {
      const gl = lv.phantomGen || 0;
      // Голограммы — единственный источник урона: генератор повышает
      // урон каждой заряженной копии и плотность серии за рывок.
      // Финальный тюнинг: урон голограмм снижен на 30%, чтобы бой с
      // боссами длился 15–22 с, а не заканчивался за ~7 с.
      phantomDamage = (26 + 9 * gl + Math.min(aiLv * 1.6, 32)) * 0.7;
      if (shardRank) phantomDamage *= 1 + 0.15 * shardRank;
      phantomEvery = Math.max(0.026, 0.06 - 0.0032 * gl);
      phantomBurst = 1 + Math.floor(gl / 4);
      damage = phantomDamage * 0.5;
      fireRate = 0;
      grazeR += 10;
      speedMul = 1.08;
      preferredDist = 300;
      // Чуть мягче стартовый откат: на 0-м уровне Фантом не должен
      // влетать в первую же волну раньше 4 секунд боя.
      dashCd *= 0.66;
    }

    if (kamikaze) preferredDist = Math.min(preferredDist, isBlade ? 190 : 280);
    speed *= speedMul;
    sensor = Math.min(380, sensor);
    speed = Math.max(126, Math.min(286, speed));
    reaction = Math.max(0.06, reaction);
    dashCd = Math.max(0.85, dashCd);

    return {
      model: profile.model || 'striker',
      reaction: reaction,
      sensor: sensor,
      dashCd: dashCd,
      dashUnlocked: dashUnlocked,
      damage: damage,
      fireRate: fireRate,
      canShoot: !isBlade && !isPhantom,
      speed: speed,
      hitR: hitR,
      grazeR: grazeR,
      dashSpeed: 960,
      dashTime: 0.16,
      preferredDist: preferredDist,
      dashMargin: 0.1,
      maxHp: 1,
      shieldHits: shieldHits,
      shieldInvuln: shieldInvuln,
      decoy: decoy,
      greed: greed,
      greedCd: greedCd,
      kamikaze: kamikaze,
      kamikazeBonus: kamikazeBonus,
      heavyEvery: heavyEvery,
      dataMult: dataMult,
      ultRefund: ultRefund,
      shardRank: shardRank,
      shardEvery: shardEvery,
      spectralRank: spectralRank,
      kineticRank: kineticRank,
      kineticBoost: kineticBoost,
      kineticTime: kineticTime,
      phantomRank: phantomRank,
      phantomDamage: phantomDamage,
      phantomEvery: phantomEvery,
      phantomBurst: phantomBurst,
      shadowArmy: shadowArmy,
      perpetualEngine: perpetualEngine,
      nuclearBurst: nuclearBurst,
      aiLevel: profile.aiLevel || 1,
      bladeRadius: bladeRadius,
      bladeCd: bladeCd,
      bladeDelay: bladeDelay,
      reflectMult: reflectMult
    };
  }

  function protocolRank(model, id) {
    if (!model || !model.protocols || model.protocols.indexOf(id) === -1) return 0;
    const ranks = model.protocolRanks && typeof model.protocolRanks === 'object'
      ? model.protocolRanks : {};
    return clampInt(ranks[id] || 1, 1, PROTOCOL_RANK_MAX);
  }

  function isEvolutionOwned(model, id) {
    if (!model || !Array.isArray(model.evolutions)) return false;
    return model.evolutions.indexOf(id) !== -1;
  }

  // Эволюция доступна, когда оба протокола пары стоят на максимуме.
  function evolutionCandidates(model) {
    if (!model) return [];
    return EVOLUTIONS.filter(function (evo) {
      if (isEvolutionOwned(model, evo.id)) return false;
      for (let i = 0; i < evo.pair.length; i++) {
        if (protocolRank(model, evo.pair[i]) < PROTOCOL_RANK_MAX) return false;
      }
      return true;
    });
  }

  function draftAvailable(model) {
    return protocolPool(model).length > 0 || evolutionCandidates(model).length > 0;
  }

  function pactDataMult(pacts) {
    const p = pacts && typeof pacts === 'object' ? pacts : {};
    let mult = 1;
    for (let i = 0; i < PACTS.length; i++) {
      if (p[PACTS[i].id] === true) mult += PACTS[i].bonus;
    }
    return mult;
  }

  // Пул не заканчивается: протоколы с рангом ниже 3 продолжают
  // предлагаться и усиливаются при повторном выборе.
  function protocolPool(model) {
    return PROTOCOLS.filter(function (p) {
      return protocolRank(model, p.id) < PROTOCOL_RANK_MAX;
    });
  }

  function ensureDrafts(model) {
    if (model.pendingDrafts <= 0) {
      model.draftChoices = [];
      return [];
    }
    const evoIds = evolutionCandidates(model).map(function (e) { return e.id; });
    const poolIds = protocolPool(model).map(function (p) { return p.id; });
    const ids = evoIds.concat(poolIds);
    if (ids.length === 0) {
      model.draftChoices = [];
      return [];
    }

    const picks = [];
    for (let i = 0; i < evoIds.length && picks.length < 3; i++) picks.push(evoIds[i]);

    // Сохраняем уже показанные обычные варианты, чтобы список
    // не пересобирался на каждом кадре/рендере лаборатории.
    const stored = (model.draftChoices || []).filter(function (id) {
      return poolIds.indexOf(id) !== -1;
    });
    for (let i = 0; i < stored.length && picks.length < 3; i++) {
      if (picks.indexOf(stored[i]) === -1) picks.push(stored[i]);
    }

    if (picks.length < Math.min(3, ids.length)) {
      const rest = shuffle(poolIds.filter(function (id) {
        return picks.indexOf(id) === -1;
      }));
      for (let i = 0; i < rest.length && picks.length < Math.min(3, ids.length); i++) {
        picks.push(rest[i]);
      }
    }

    model.draftChoices = picks;
    return picks;
  }

  function claimProtocol(model, id) {
    if (model.pendingDrafts <= 0) return false;
    if (!getProtocol(id)) return false;
    if ((model.draftChoices || []).indexOf(id) === -1) return false;
    const rank = protocolRank(model, id);
    if (rank >= PROTOCOL_RANK_MAX) return false;
    if (!model.protocolRanks || typeof model.protocolRanks !== 'object') {
      model.protocolRanks = {};
    }
    if (rank === 0) model.protocols.push(id);
    model.protocolRanks[id] = rank + 1;
    model.pendingDrafts -= 1;
    model.draftChoices = [];
    ensureDrafts(model);
    return true;
  }

  // Синтез: оба протокола пары сгорают, слоты освобождаются,
  // в профиль записывается легендарная эволюция.
  function claimEvolution(model, id) {
    if (!model || model.pendingDrafts <= 0) return false;
    const evo = getEvolution(id);
    if (!evo || isEvolutionOwned(model, id)) return false;
    if ((model.draftChoices || []).indexOf(id) === -1) return false;
    const ready = evolutionCandidates(model).some(function (e) { return e.id === id; });
    if (!ready) return false;

    evo.pair.forEach(function (pid) {
      const idx = model.protocols.indexOf(pid);
      if (idx !== -1) model.protocols.splice(idx, 1);
      if (model.protocolRanks) delete model.protocolRanks[pid];
    });
    if (!Array.isArray(model.evolutions)) model.evolutions = [];
    model.evolutions.push(id);
    model.pendingDrafts -= 1;
    model.draftChoices = [];
    ensureDrafts(model);
    return true;
  }

  function canExchange(model) {
    return model.pendingDrafts > 0 && !draftAvailable(model);
  }

  function exchangeDraft(model) {
    if (!canExchange(model)) return false;
    model.pendingDrafts -= 1;
    model.data += EXCHANGE_VALUE;
    model.totalData += EXCHANGE_VALUE;
    model.draftChoices = [];
    return true;
  }

  function grantBattleXp(model, won) {
    model.xp += won ? 2 : 1;
    let gained = 0;
    while (model.xp >= XP_NEED) {
      model.xp -= XP_NEED;
      model.aiLevel += 1;
      model.pendingDrafts += 1;
      gained += 1;
      if (gained > 50) break;
    }
    if (gained > 0) ensureDrafts(model);
    return gained;
  }

  // Победа над выбранным боссом двигает цепочку этапов.
  // ОМЕГА завершает круг: открывает КЛИНОК (если закрыт) и КРУГ 2+.
  function registerWin(profile, model, stage) {
    const st = clampInt(stage || model.selectedBoss || 1, 1, TOTAL_STAGES);
    model.bossLevel = clampInt(model.bossLevel + 1, 1, 99);
    model.clears = clampInt((model.clears || 0) + 1, 0, 99999);

    let unlockedNow = false;
    let phantomUnlockedNow = false;
    let circleUp = false;

    if (st >= TOTAL_STAGES) {
      model.circle = clampInt(model.circle + 1, 1, 99);
      model.maxCircle = Math.max(model.maxCircle || 1, model.circle);
      model.selectedBoss = 1;
      circleUp = true;
      if (!profile.rushUnlocked) profile.rushUnlocked = true;
      if (!profile.bladeUnlocked) {
        profile.bladeUnlocked = true;
        unlockedNow = true;
      }
      // Секретный ФАНТОМ открывается только победой КЛИНКА над ОМЕГОЙ.
      if (model.model === 'blade' && !profile.phantomUnlocked) {
        profile.phantomUnlocked = true;
        phantomUnlockedNow = true;
      }
    } else {
      if (st + 1 > model.bossStage) model.bossStage = Math.min(TOTAL_STAGES, st + 1);
      model.selectedBoss = Math.min(TOTAL_STAGES, st + 1);
    }

    return {
      unlockedNow: unlockedNow,
      phantomUnlockedNow: phantomUnlockedNow,
      circleUp: circleUp,
      stage: st,
      nextStage: model.bossStage,
      selectedBoss: model.selectedBoss,
      circle: model.circle
    };
  }

  G.Upgrades = {
    SAVE_KEY: SAVE_KEY,
    EXCHANGE_VALUE: EXCHANGE_VALUE,
    MODELS: MODELS,
    BOSSES: BOSSES,
    TOTAL_STAGES: TOTAL_STAGES,
    UPGRADES: UPGRADES,
    ULTS: ULTS,
    PROTOCOLS: PROTOCOLS,
    EVOLUTIONS: EVOLUTIONS,
    PACTS: PACTS,
    PROTOCOL_RANK_MAX: PROTOCOL_RANK_MAX,
    defModel: defModel,
    defProfile: defProfile,
    load: load,
    save: save,
    normalize: normalize,
    normalizeModel: normalizeModel,
    active: active,
    getModelDef: getModelDef,
    bossByStage: bossByStage,
    bossDef: bossDef,
    currentBoss: currentBoss,
    selectBoss: selectBoss,
    listUpgrades: listUpgrades,
    getUpgrade: getUpgrade,
    getProtocol: getProtocol,
    getUlt: getUlt,
    getEvolution: getEvolution,
    ultsFor: ultsFor,
    defaultUlt: defaultUlt,
    cost: cost,
    buy: buy,
    preview: preview,
    computeStats: computeStats,
    grantBattleXp: grantBattleXp,
    registerWin: registerWin,
    protocolPool: protocolPool,
    protocolRank: protocolRank,
    evolutionCandidates: evolutionCandidates,
    isEvolutionOwned: isEvolutionOwned,
    draftAvailable: draftAvailable,
    pactDataMult: pactDataMult,
    ensureDrafts: ensureDrafts,
    claimProtocol: claimProtocol,
    claimEvolution: claimEvolution,
    canExchange: canExchange,
    exchangeDraft: exchangeDraft
  };

})();
