// db/migrate.js
(function (global) {
  'use strict';
  const S = global.DB_SCHEMA;

  // Приводим "грязные" входные данные к нормальной схеме.
  function normalizeCategory(value) {
    if (!value) return 'other';
    if (S.ALIASES[value]) return S.ALIASES[value];
    if (S.CATEGORIES[value]) return value;
    const byLabel = Object.keys(S.CATEGORIES)
      .find(k => S.CATEGORIES[k].label.toLowerCase() === String(value).toLowerCase());
    return byLabel || 'other';
  }

  function pickAmount(v) {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  // Миграция из старого формата index.html (kopeechka_app_state / kopeechka_user).
  function fromLegacy() {
    const base = S.defaultDB();
    let legacyState = null, legacyUser = null;
    try { legacyState = JSON.parse(localStorage.getItem('kopeechka_app_state') || 'null'); } catch (_) {}
    try { legacyUser  = JSON.parse(localStorage.getItem('kopeechka_user')        || 'null'); } catch (_) {}

    if (legacyUser && typeof legacyUser === 'object') {
      if (S.GENDERS.includes(legacyUser.gender))       base.user.gender = legacyUser.gender;
      if (S.COMPANIONS.includes(legacyUser.companion)) base.user.companion = legacyUser.companion;
      if (Array.isArray(legacyUser.categories))        base.user.preferredCategories = legacyUser.categories.map(normalizeCategory);
      if (legacyUser.username) base.user.username = String(legacyUser.username);
      // В старой версии флаг лежал в отдельном ключе; наличие username тоже значит «анкета пройдена».
      let legacyFlag = false;
      try { legacyFlag = localStorage.getItem('kopeechka_onboarding') === 'true'; } catch (_) {}
      if (typeof legacyUser.onboardingDone === 'boolean') base.user.onboardingDone = legacyUser.onboardingDone;
      else if (legacyFlag || legacyUser.username) base.user.onboardingDone = true;
      if (legacyUser.walletBalance != null) base.wallets[0].balance = pickAmount(legacyUser.walletBalance);
    }

    if (legacyState && typeof legacyState === 'object') {
      if (legacyState.walletBalance != null) base.wallets[0].balance = pickAmount(legacyState.walletBalance);
      if (legacyState.monthlyLimit != null) base.settings.monthlyLimit = pickAmount(legacyState.monthlyLimit) || null;

      if (Array.isArray(legacyState.templates) && legacyState.templates.length) {
        base.templates = legacyState.templates.map((t, i) => ({
          id: 'tpl-' + (i + 1),
          categoryKey: normalizeCategory(t.category),
          amount: pickAmount(t.amount),
          createdAt: S.nowISO()
        }));
      }

      if (Array.isArray(legacyState.transactions)) {
        base.transactions = legacyState.transactions.map(t => ({
          id: S.uuid(),
          walletId: 'main',
          categoryKey: normalizeCategory(t.category),
          amount: pickAmount(t.amount),
          note: String(t.note || ''),
          createdAt: parseLegacyDate(t.date)
        }));
      }
    }

    return base;
  }

  // Старые метки вида "21 окт, 14:05" -> ISO (best effort).
  const MONTHS = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];
  function parseLegacyDate(str) {
    if (!str) return S.nowISO();
    const m = String(str).match(/^(\d{1,2})\s+([а-яё]{3,})[.,]?\s*(\d{1,2})?:?(\d{2})?/i);
    if (!m) {
      const d = new Date(str);
      return isNaN(d) ? S.nowISO() : d.toISOString();
    }
    const day = parseInt(m[1], 10);
    const mi  = MONTHS.findIndex(x => m[2].toLowerCase().startsWith(x));
    const now = new Date();
    const d = new Date(now.getFullYear(), mi >= 0 ? mi : now.getMonth(), day,
      m[3] ? parseInt(m[3], 10) : 0, m[4] ? parseInt(m[4], 10) : 0);
    return isNaN(d) ? S.nowISO() : d.toISOString();
  }

  // Миграции между версиями DB.
  const MIGRATIONS = {
    // из v1 -> v2: добавить settings и preferredCategories
    2(db) {
      db.settings = db.settings || { monthlyLimit: null, currency: 'RUB', theme: 'default' };
      db.user = db.user || {};
      db.user.preferredCategories = db.user.preferredCategories || [];
      return db;
    },
    // из v2 -> v3: добавить meta и стабильные id у транзакций/шаблонов
    3(db) {
      db.meta = db.meta || { createdAt: S.nowISO(), updatedAt: S.nowISO(), schemaName: 'kopeechka' };
      db.transactions = (db.transactions || []).map(t => ({ id: t.id || S.uuid(), walletId: t.walletId || 'main', ...t }));
      db.templates    = (db.templates || []).map(t => ({ id: t.id || S.uuid(), ...t }));
      db.wallets      = db.wallets && db.wallets.length ? db.wallets : S.defaultDB().wallets;
      return db;
    }
  };

  function migrate(db) {
    if (!db || typeof db !== 'object') return fromLegacy();
    let v = Number(db.version) || 1;
    while (v < S.DB_VERSION) {
      v += 1;
      if (MIGRATIONS[v]) db = MIGRATIONS[v](db);
      db.version = v;
    }
    // Гарантируем обязательные поля даже после миграций.
    const def = S.defaultDB();
    db.user      = Object.assign({}, def.user,      db.user || {});
    db.wallets   = Array.isArray(db.wallets) && db.wallets.length ? db.wallets : def.wallets;
    db.transactions = Array.isArray(db.transactions) ? db.transactions : [];
    db.templates    = Array.isArray(db.templates)    ? db.templates    : def.templates;
    db.settings  = Object.assign({}, def.settings, db.settings || {});
    db.meta      = Object.assign({}, def.meta,     db.meta || {});
    // Нормализация категорий во всех сущностях.
    db.transactions.forEach(t => { t.categoryKey = normalizeCategory(t.categoryKey); t.amount = pickAmount(t.amount); });
    db.templates.forEach(t => { t.categoryKey = normalizeCategory(t.categoryKey); t.amount = pickAmount(t.amount); });
    db.user.preferredCategories = (db.user.preferredCategories || []).map(normalizeCategory);
    return db;
  }

  global.DB_MIGRATE = { migrate, fromLegacy, normalizeCategory };
})(window);