(() => {
  'use strict';
  const K = window.Kvak ||= {};
  const prefix = 'kvak.direct.pair.';
  const seedId = 'd:@mira|@yan';
  const volatilePairs = new Set();

  function handle(value) {
    if (typeof value !== 'string' || !/^@?[a-z0-9][A-Za-z0-9_-]*$/.test(value)) return null;
    return value.startsWith('@') ? value : '@' + value;
  }

  function pairOf(first, second) {
    const a = handle(first);
    const b = handle(second);
    if (!a || !b || a === b) return null;
    const [left, right] = a < b ? [a, b] : [b, a];
    return { id: 'd:' + left + '|' + right, a: left, b: right };
  }

  function accessible(pair, actor) {
    return pair && (pair.a === actor || pair.b === actor) &&
      K.account(pair.a)?.handle === pair.a && K.account(pair.b)?.handle === pair.b;
  }

  K.directId = (a, b) => pairOf(a, b)?.id ?? null;

  K.directUrl = function (peer) {
    const actor = K.me();
    const pair = pairOf(actor, peer);
    if (!accessible(pair, actor)) return null;
    return 'direct.html?' + new URLSearchParams({ a: pair.a, b: pair.b });
  };

  // A key per pair makes simultaneous visits independent of writes for other pairs.
  function register(id) {
    if (id === seedId) return;
    try {
      if (window.localStorage.getItem(prefix + id) === '1') return;
      window.localStorage.setItem(prefix + id, '1');
      volatilePairs.delete(id);
    } catch {
      if (volatilePairs.has(id)) return;
      volatilePairs.add(id);
    }
    window.dispatchEvent(new Event('kvak:change'));
  }

  K.currentDirect = function () {
    if (!window.location.pathname.endsWith('/direct.html')) return null;
    const params = new URLSearchParams(window.location.search);
    const a = params.getAll('a');
    const b = params.getAll('b');
    if (a.length !== 1 || b.length !== 1) return null;
    const pair = pairOf(a[0], b[0]);
    if (!accessible(pair, K.me())) return null;
    register(pair.id);
    return pair;
  };

  K.directs = function (viewer = K.me()) {
    const actor = K.me();
    if (!actor || handle(viewer) !== actor) return [];
    const ids = new Set([seedId, ...volatilePairs]);
    try {
      const storage = window.localStorage;
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(prefix) && storage.getItem(key) === '1') {
          ids.add(key.slice(prefix.length));
        }
      }
    } catch {
      // Browsers that block local storage retain this page's active pairs in memory.
    }
    const result = [];
    for (const id of ids) {
      const [a, b] = id.slice(2).split('|');
      const pair = pairOf(a, b);
      if (pair?.id === id && accessible(pair, actor)) result.push(pair);
    }
    return result;
  };

  document.addEventListener('DOMContentLoaded', K.currentDirect);
})();
