// db/db.js
(function (global) {
  'use strict';
  const S = global.DB_SCHEMA;
  const M = global.DB_MIGRATE;

  const listeners = new Set();
  let _cache = null;

  function _read() {
    let raw = null;
    try { raw = localStorage.getItem(S.DB_KEY); } catch (_) {}
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        return M.migrate(parsed);
      } catch (e) { console.warn('[DB] corrupt JSON, rebuilding', e); }
    }
    // Пытаемся мигрировать из старого формата.
    const migrated = M.fromLegacy();
    try { localStorage.setItem(S.DB_KEY, JSON.stringify(migrated)); } catch (_) {}
    return migrated;
  }

  function _write(db) {
    db.meta.updatedAt = S.nowISO();
    try {
      localStorage.setItem(S.DB_KEY, JSON.stringify(db));
    } catch (e) {
      // localStorage переполнен или заблокирован.
      // Пробуем выкинуть старые транзакции (> 500 штук), оставив свежие.
      try {
        db.transactions = db.transactions.slice(0, 500);
        localStorage.setItem(S.DB_KEY, JSON.stringify(db));
      } catch (e2) {
        console.error('[DB] write failed', e2);
        throw e2;
      }
    }
    _cache = db;
    _emit();
  }

  function _emit() {
    listeners.forEach(fn => { try { fn(get()); } catch (e) { console.error(e); } });
  }

  function get() {
    if (!_cache) _cache = _read();
    return _cache;
  }

  // ===== Транзакции =====
  function addTransaction({ categoryKey, amount, note = '', walletId = 'main', createdAt }) {
    const db = get();
    const wallet = db.wallets.find(w => w.id === walletId) || db.wallets[0];
    const amt = Number(amount);
    if (!wallet || !(amt > 0)) return null;

    wallet.balance = Number(wallet.balance) - amt;   // баланс может уходить в минус
    const tx = {
      id: S.uuid(),
      walletId: wallet.id,
      categoryKey: M.normalizeCategory(categoryKey),
      amount: amt,
      note: String(note || ''),
      createdAt: createdAt || S.nowISO()
    };
    db.transactions.unshift(tx);
    _write(db);
    return tx;
  }

  function deleteTransaction(id) {
    const db = get();
    const idx = db.transactions.findIndex(t => t.id === id);
    if (idx === -1) return false;
    const [tx] = db.transactions.splice(idx, 1);
    const wallet = db.wallets.find(w => w.id === tx.walletId);
    if (wallet) wallet.balance = Number(wallet.balance) + Number(tx.amount);
    _write(db);
    return true;
  }

  function updateTransaction(id, patch) {
    const db = get();
    const tx = db.transactions.find(t => t.id === id);
    if (!tx) return null;
    // Возврат старой суммы в кошелёк — для корректного пересчёта.
    const wallet = db.wallets.find(w => w.id === tx.walletId);
    if (wallet) wallet.balance = Number(wallet.balance) + Number(tx.amount);
    if (patch.categoryKey != null) tx.categoryKey = M.normalizeCategory(patch.categoryKey);
    if (patch.amount != null && Number(patch.amount) > 0) tx.amount = Number(patch.amount);
    if (patch.note != null) tx.note = String(patch.note);
    if (wallet) wallet.balance = Number(wallet.balance) - Number(tx.amount);
    _write(db);
    return tx;
  }

  // ===== Шаблоны =====
  function addTemplate({ categoryKey, amount }) {
    const db = get();
    const amt = Number(amount);
    if (!(amt > 0)) return null;
    const tpl = { id: S.uuid(), categoryKey: M.normalizeCategory(categoryKey), amount: amt, createdAt: S.nowISO() };
    db.templates.push(tpl);
    _write(db);
    return tpl;
  }

  function deleteTemplate(id) {
    const db = get();
    const idx = db.templates.findIndex(t => t.id === id);
    if (idx === -1) return false;
    db.templates.splice(idx, 1);
    _write(db);
    return true;
  }

  function updateTemplate(id, patch) {
    const db = get();
    const tpl = db.templates.find(t => t.id === id);
    if (!tpl) return null;
    if (patch.categoryKey != null) tpl.categoryKey = M.normalizeCategory(patch.categoryKey);
    if (patch.amount != null && Number(patch.amount) > 0) tpl.amount = Number(patch.amount);
    _write(db);
    return tpl;
  }

  // ===== Кошельки =====
  function addWallet({ name, balance = 0 }) {
    const db = get();
    const w = {
      id: S.uuid(),
      name: String(name || 'Кошелёк'),
      balance: Math.max(0, Number(balance) || 0),
      isDefault: db.wallets.length === 0,
      createdAt: S.nowISO()
    };
    db.wallets.push(w);
    _write(db);
    return w;
  }

  function setDefaultWallet(id) {
    const db = get();
    db.wallets.forEach(w => { w.isDefault = (w.id === id); });
    _write(db);
  }

  function setWalletBalance(id, balance) {
    const db = get();
    const w = db.wallets.find(x => x.id === id);
    if (!w) return null;
    w.balance = Math.max(0, Number(balance) || 0);
    _write(db);
    return w;
  }

  // ===== Пользователь / настройки =====
  function setUser(patch) {
    const db = get();
    Object.assign(db.user, patch || {});
    if (Array.isArray(db.user.preferredCategories)) {
      db.user.preferredCategories = db.user.preferredCategories.map(M.normalizeCategory);
    }
    _write(db);
    return db.user;
  }

  function setSettings(patch) {
    const db = get();
    Object.assign(db.settings, patch || {});
    _write(db);
    return db.settings;
  }

  // ===== Агрегаты =====
  function sumSpent({ from, to, walletId = null } = {}) {
    const db = get();
    const fromTs = from ? new Date(from).getTime() : -Infinity;
    const toTs   = to   ? new Date(to).getTime()   : Infinity;
    return db.transactions.reduce((sum, t) => {
      const ts = new Date(t.createdAt).getTime();
      if (ts < fromTs || ts > toTs) return sum;
      if (walletId && t.walletId !== walletId) return sum;
      return sum + Number(t.amount);
    }, 0);
  }

  function monthSpent(date = new Date()) {
    const from = new Date(date.getFullYear(), date.getMonth(), 1).toISOString();
    const to   = new Date(date.getFullYear(), date.getMonth() + 1, 1).toISOString();
    return sumSpent({ from, to });
  }

  function byCategory({ from, to } = {}) {
    const db = get();
    const fromTs = from ? new Date(from).getTime() : -Infinity;
    const toTs   = to   ? new Date(to).getTime()   : Infinity;
    const map = {};
    for (const t of db.transactions) {
      const ts = new Date(t.createdAt).getTime();
      if (ts < fromTs || ts > toTs) continue;
      map[t.categoryKey] = (map[t.categoryKey] || 0) + Number(t.amount);
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }

  // ===== Подписка на изменения =====
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  // ===== Экспорт / импорт =====
  function exportJSON() {
    return JSON.stringify(get(), null, 2);
  }

  function importJSON(json) {
    const parsed = JSON.parse(json);
    const migrated = M.migrate(parsed);
    _write(migrated);
    return migrated;
  }

  function reset({ keepUser = false } = {}) {
    const db = get();
    const fresh = S.defaultDB();
    if (keepUser) {
      fresh.user = db.user;
      fresh.settings = db.settings;
    }
    _write(fresh);
  }

  // ===== Служебное =====
  function usageBytes() {
    try { return new Blob([localStorage.getItem(S.DB_KEY) || '']).size; }
    catch (_) { return 0; }
  }

  global.DB = {
    get, subscribe,
    addTransaction, deleteTransaction, updateTransaction,
    addTemplate, deleteTemplate, updateTemplate,
    addWallet, setDefaultWallet, setWalletBalance,
    setUser, setSettings,
    sumSpent, monthSpent, byCategory,
    exportJSON, importJSON, reset,
    usageBytes
  };
})(window);