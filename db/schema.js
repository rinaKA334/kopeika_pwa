// db/schema.js
(function (global) {
  'use strict';

  const DB_KEY       = 'kopeechka_db';
  const DB_VERSION   = 3;
  const LEGACY_KEYS  = ['kopeechka_app_state', 'kopeechka_user'];

  // Категории — единый источник правды (ключ -> label).
  // Иконки остаются в index.html, здесь только метаданные.
  const CATEGORIES = {
    apartment:     { label: 'Квартира',            group: 'housing' },
    groceries:     { label: 'Продукты',            group: 'food' },
    food:          { label: 'Еда',                 group: 'food' },
    coffee:        { label: 'Кофе',                group: 'food' },
    taxi:          { label: 'Такси',               group: 'transport' },
    transport:     { label: 'Транспорт',           group: 'transport' },
    shopping:      { label: 'Покупки',             group: 'shopping' },
    entertainment: { label: 'Развлечения',         group: 'leisure' },
    health:        { label: 'Здоровье',            group: 'health' },
    telecom:       { label: 'Телесвязь / Интернет', group: 'utilities' },
    other:         { label: 'Другое',              group: 'other' }
  };

  const ALIASES = {
    home: 'apartment',
    housing: 'apartment',
    internet: 'telecom',
    mobile: 'telecom'
  };

  const COMPANIONS = ['purple-female', 'purple-male', 'green-female', 'green-male'];
  const GENDERS    = ['female', 'male'];

  const DEFAULT_TEMPLATES = [
    { categoryKey: 'apartment', amount: 65000 },
    { categoryKey: 'groceries', amount: 500 },
    { categoryKey: 'taxi',      amount: 1083 }
  ];

  function uuid() {
    if (global.crypto && crypto.randomUUID) {
      try { return crypto.randomUUID(); } catch (_) {}
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function nowISO() { return new Date().toISOString(); }

  function defaultDB() {
    const userId = uuid();
    return {
      version: DB_VERSION,
      meta: { createdAt: nowISO(), updatedAt: nowISO(), schemaName: 'kopeechka' },
      user: {
        id: userId,
        gender: null,
        companion: null,
        preferredCategories: [],
        onboardingDone: false,
        createdAt: nowISO()
      },
      wallets: [
        { id: 'main', name: 'Основной', balance: 0, isDefault: true, createdAt: nowISO() }
      ],
      transactions: [],   // { id, walletId, categoryKey, amount, note, createdAt }
      templates: DEFAULT_TEMPLATES.map((t, i) => ({
        id: 'tpl-' + (i + 1), ...t, createdAt: nowISO()
      })),
      settings: {
        monthlyLimit: null,
        currency: 'RUB',
        theme: 'default'
      }
    };
  }

  global.DB_SCHEMA = {
    DB_KEY, DB_VERSION, LEGACY_KEYS, CATEGORIES, ALIASES,
    COMPANIONS, GENDERS, DEFAULT_TEMPLATES,
    uuid, nowISO, defaultDB
  };
})(window);