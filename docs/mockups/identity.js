(() => {
  'use strict';
  const K = window.Kvak ||= {};

  const fixtures = new Map([
    ['@mira', {name: 'Мира', about: 'Учусь на дизайне. Собираю референсы и слушаю музыку между парами.', password: 'kvak'}],
    ['@yan', {name: 'Ян', about: 'Играю на басу в студенческой группе.', visibility: 'shared', password: 'kvak'}],
    ['@lev', {name: 'Лев', password: 'kvak'}],
    ['@alisa', {name: 'Алиса Морозова'}],
    ['@nika', {name: 'Ника Белова'}],
    ['@tim', {name: 'Тим Соловьёв'}],
    ['@sonya', {name: 'Соня Лукина'}],
    ['@max', {name: 'Макс Ильин'}],
    ['@anya', {name: 'Аня Лисова'}]
  ]);
  const modes = new Set(['self', 'public', 'shared']);
  const handlePattern = /^@[a-z0-9][A-Za-z0-9_-]*$/;

  function identityHandle(value) {
    if (typeof value !== 'string') return null;
    const handle = value.startsWith('@') ? value : '@' + value;
    return handlePattern.test(handle) ? handle : null;
  }

  function read(key) {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  }

  function recordFor(handle) {
    const current = read('kvak.account.' + handle);
    if (current !== null) return current;

    // Older registrations used a shared dictionary keyed by either spelling of the prefix.
    const legacy = read('kvak.accounts');
    if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
      for (const key of [handle, handle.slice(1)]) {
        if (Object.hasOwn(legacy, key)) {
          const record = legacy[key];
          if (typeof record === 'string') return {password: record};
          if (record && typeof record === 'object') return record;
        }
      }
    }
    return fixtures.get(handle) || null;
  }

  K.identityHandle = identityHandle;
  K.account = function account(value) {
    const handle = identityHandle(value);
    if (!handle) return null;
    const record = recordFor(handle);
    if (!record) return null;
    const profile = read('kvak.profile.' + handle) || record.profile || record;
    const seed = fixtures.get(handle) || {};
    const visibility = profile.visibility ?? seed.visibility;
    return {
      handle,
      name: typeof profile.name === 'string' ? profile.name : seed.name || '',
      about: typeof profile.about === 'string' ? profile.about : seed.about || '',
      visibility: modes.has(visibility) ? visibility : 'self'
    };
  };

  K.authenticate = function authenticate(value, password) {
    const handle = identityHandle(value);
    if (!handle || typeof password !== 'string' || !password.length) return false;
    return recordFor(handle)?.password === password;
  };

  K.registerAccount = async function registerAccount(value, password) {
    const handle = identityHandle(value);
    if (!handle || typeof password !== 'string' || !password.length) return false;
    const key = 'kvak.account.' + handle;
    function create() {
      if (recordFor(handle)) return false;
      localStorage.setItem(key, JSON.stringify({password}));
      window.dispatchEvent(new Event('kvak:change'));
      return true;
    }
    return navigator.locks ? navigator.locks.request(key, create) : create();
  };

  K.saveProfile = function saveProfile(owner, fields) {
    if (!owner || owner !== K.me() || !K.account(owner)) return false;
    if (!fields || typeof fields.name !== 'string' || typeof fields.about !== 'string' ||
        !modes.has(fields.visibility)) return false;
    const {name, about, visibility} = fields;
    localStorage.setItem('kvak.profile.' + owner, JSON.stringify({name, about, visibility}));
    window.dispatchEvent(new Event('kvak:change'));
    return true;
  };
})();
