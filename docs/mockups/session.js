(() => {
  'use strict';
  const K = window.Kvak ||= {};
  const tabKey = 'kvak.session.token';
  const grantPrefix = 'kvak.session.grant.';
  const page = location.pathname.split('/').pop() || 'index.html';
  const publicPage = ['index.html', 'register.html', 'profile.html'].includes(page);
  const viewerDependent = !publicPage || page === 'profile.html';
  const guestVisit = new URLSearchParams(location.search).get('guest') === '1';
  const chatPages = ['chats.html', 'direct.html', 'group.html'];
  const handoffLifetime = 15000;
  const handoffChannel = 'kvak.session.handoff.';
  const validKey = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
  let leaving = false;

  function randomKey() {
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function tabToken() {
    try {
      return sessionStorage.getItem(tabKey);
    } catch {
      return null;
    }
  }

  function actorFor(token) {
    try {
      return token ? localStorage.getItem(grantPrefix + token) : null;
    } catch {
      return null;
    }
  }

  function detach(token) {
    // A restored document must never discard a later login in the same tab.
    if (token && token === tabToken()) sessionStorage.removeItem(tabKey);
  }

  // A same-origin opener can give a child tab a copy of its sessionStorage.
  // Entering the guest URL drops only that copy, leaving the shared grant live.
  let documentToken = tabToken();
  if (guestVisit) {
    detach(documentToken);
    documentToken = null;
  }
  K.me = () => !leaving && documentToken === tabToken() ? actorFor(documentToken) : null;
  let previousViewer = K.me();

  function replaceView(control) {
    document.title = control.textContent + ' — квак';
    document.body.replaceChildren(control);
    document.documentElement.hidden = false;
  }

  function leavePage(url) {
    if (leaving) return;
    leaving = true;
    const link = document.createElement('a');
    link.href = url;
    link.textContent = url === 'index.html' ? 'Перейти ко входу' : 'Открыть страницу заново';
    replaceView(link);
    location.replace(url);
  }

  K.login = handle => {
    // The login form authenticates the password before calling this method.
    if (leaving || typeof handle !== 'string') return false;
    const nick = handle.startsWith('@') ? handle : '@' + handle;
    if (K.account(nick)?.handle !== nick) return false;
    const token = randomKey();
    try {
      localStorage.setItem(grantPrefix + token, nick);
      try {
        sessionStorage.setItem(tabKey, token);
      } catch (error) {
        localStorage.removeItem(grantPrefix + token);
        throw error;
      }
    } catch {
      return false;
    }
    // Signing in from an explicit visit to index creates an independent login,
    // even when the tab originally inherited a token from another actor.
    documentToken = token;
    window.dispatchEvent(new Event('kvak:change'));
    return true;
  };

  K.logout = () => {
    if (leaving) return;
    if (documentToken && documentToken === tabToken()) {
      try {
        localStorage.removeItem(grantPrefix + documentToken);
      } catch {
        // Keep the token available for revocation if storage access returns.
        leaving = true;
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Не удалось завершить сеанс. Повторить выход';
        retry.addEventListener('click', () => {
          leaving = false;
          K.logout();
        }, { once: true });
        replaceView(retry);
        return;
      }
      detach(documentToken);
    }
    documentToken = null;
    leavePage('index.html');
    window.dispatchEvent(new Event('kvak:change'));
  };

  function chatRoute(href) {
    try {
      const url = new URL(href, location.href);
      const name = url.pathname.split('/').pop();
      if (!chatPages.includes(name) || url.searchParams.get('guest') === '1') return null;
      const route = name + url.search;
      return new URL(route, location.href).href === url.href ? route : null;
    } catch {
      return null;
    }
  }

  // The issuing document owns the offer in memory. Its event loop selects
  // exactly one claimant, even if two openerless tabs arrive together.
  function offerSession(route) {
    const token = documentToken;
    const id = randomKey();
    const offer = new window.BroadcastChannel(handoffChannel + id);
    const expires = Date.now() + handoffLifetime;
    const timer = setTimeout(close, handoffLifetime);
    function close() {
      offer.onmessage = null;
      offer.close();
      clearTimeout(timer);
      window.removeEventListener('pagehide', close);
    }
    window.addEventListener('pagehide', close);
    offer.onmessage = ({ data }) => {
      if (data?.route !== route || !validKey(data.reply)) return;
      close();
      const reply = new window.BroadcastChannel(handoffChannel + id + '.' + data.reply);
      const active = Date.now() < expires && documentToken === token && K.me();
      reply.postMessage(active ? { token, expires } : null);
      reply.close();
    };
    const relay = new URL('index.html', location.href);
    relay.hash = new URLSearchParams({ 'kvak-tab': id, to: route }).toString();
    return relay.href;
  }

  // Use the public login page as the receiver. The requested chat first loads
  // after its session is installed, so all chat controllers initialize normally.
  function receiveSession() {
    if (!location.hash.startsWith('#kvak-tab=')) return;
    const params = new URLSearchParams(location.hash.slice(1));
    const clean = location.href.split('#')[0];
    try {
      history.replaceState(history.state, '', clean);
    } catch {
      location.replace(clean);
      return;
    }
    const id = params.get('kvak-tab');
    const route = params.get('to');
    if (clean !== new URL('index.html', location.href).href || !validKey(id) ||
        !route || chatRoute(route) !== route || !window.BroadcastChannel) return;

    const status = document.getElementById('session-status');
    if (status) status.textContent = 'Открываем чат в вашем сеансе…';
    const initialToken = tabToken();
    const claimant = randomKey();
    const offer = new window.BroadcastChannel(handoffChannel + id);
    const reply = new window.BroadcastChannel(handoffChannel + id + '.' + claimant);
    const timer = setTimeout(failed, handoffLifetime);
    function close() {
      reply.onmessage = null;
      reply.close();
      clearTimeout(timer);
      window.removeEventListener('pagehide', close);
    }
    function failed() {
      close();
      if (status) status.textContent = 'Не удалось открыть сеанс. Откройте новую вкладку из чата ещё раз.';
    }
    window.addEventListener('pagehide', close);
    reply.onmessage = ({ data }) => {
      const token = data?.token;
      if (!validKey(token) || !Number.isFinite(data.expires) || Date.now() >= data.expires || leaving ||
          tabToken() !== initialToken || !actorFor(token) ||
          (actorFor(initialToken) && initialToken !== token)) return failed();
      try {
        sessionStorage.setItem(tabKey, token);
      } catch {
        return failed();
      }
      close();
      leavePage(route);
    };
    offer.postMessage({ route, reply: claimant });
    offer.close();
  }

  function prepareTabLink(event) {
    if (event.defaultPrevented || event.button > 1 || event.altKey || !K.me() || !window.BroadcastChannel) return;
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    const modified = event.metaKey || event.ctrlKey || event.button === 1;
    if (link.id !== 'kvak-open-tab' && !(page === 'chats.html' && modified)) return;
    const original = link.getAttribute('href');
    const route = chatRoute(link.href);
    if (!route) return;
    // Keep native tab navigation and issue the short-lived URL only at activation.
    const relay = offerSession(route);
    link.href = relay;
    setTimeout(() => {
      if (link.href === relay) link.setAttribute('href', original);
    }, 0);
  }

  function updateControls(viewer) {
    const nav = document.querySelector('header nav');
    if (!nav) return;
    const logout = document.getElementById('kvak-logout');
    if (viewer && !logout) {
      const link = document.createElement('a');
      link.id = 'kvak-logout';
      link.href = 'index.html';
      link.textContent = 'Выйти';
      link.addEventListener('click', event => {
        event.preventDefault();
        K.logout();
      });
      nav.append(link);
      nav.parentElement.style.flexWrap = 'wrap';
    } else if (!viewer && logout) {
      logout.remove();
    }

    const openTab = document.getElementById('kvak-open-tab');
    if (viewer && !openTab && window.BroadcastChannel) {
      const link = document.createElement('a');
      link.id = 'kvak-open-tab';
      link.href = chatRoute(location.href.split('#')[0]) || 'chats.html';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = chatPages.includes(page) ? 'Открыть в новой вкладке' : 'Чаты в новой вкладке';
      const bar = document.querySelector('.subnav, header .secondary') || nav;
      bar.style.flexWrap = 'wrap';
      if (bar !== nav) {
        Object.assign(link.style, {
          display: 'inline-flex', alignItems: 'center', minHeight: '36px', marginInlineStart: 'auto',
          paddingInline: '8px', color: 'inherit', fontSize: '.8125rem', fontWeight: '700',
          textDecoration: 'underline', textUnderlineOffset: '3px'
        });
        bar.insertBefore(link, bar.lastElementChild);
      } else {
        nav.append(link);
      }
    } else if (!viewer && openTab) {
      openTab.remove();
    }

    if (page === 'index.html' && !document.querySelector('a[href*="guest=1"]')) {
      const demo = document.querySelector('.demo-body') || nav;
      const link = document.createElement('a');
      link.href = 'profile.html?user=mira&guest=1';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Открыть профиль @mira как гость';
      if (demo !== nav) {
        link.style.display = 'inline-flex';
        link.style.alignItems = 'center';
        link.style.minHeight = '44px';
        link.style.textDecoration = 'underline';
      }
      demo.append(link);
    }
  }

  function guard(event) {
    if (!leaving) {
      const current = tabToken();
      const viewer = actorFor(current);
      if (!publicPage && !viewer) {
        detach(current);
        leavePage('index.html');
      } else if (viewerDependent && (current !== documentToken || viewer !== previousViewer)) {
        // Rebuild a cached profile or chat before it can run with a new identity.
        // Revoked public profiles reopen with guest visibility at the same URL.
        if (!viewer) detach(current);
        leavePage(location.href);
      } else {
        documentToken = current;
        if (!viewer) {
          detach(current);
          documentToken = null;
        }
        previousViewer = viewer;
        if (document.readyState !== 'loading') updateControls(viewer);
        document.documentElement.hidden = false;
      }
    }
    if (leaving && event && event.type !== 'kvak:change') event.stopImmediatePropagation();
  }

  // Check before the later classic scripts initialize their page controllers.
  receiveSession();
  guard();
  document.addEventListener('click', prepareTabLink, true);
  document.addEventListener('auxclick', prepareTabLink, true);
  document.addEventListener('DOMContentLoaded', guard, true);
  for (const name of ['load', 'focus', 'pageshow', 'storage', 'kvak:change']) {
    window.addEventListener(name, guard);
  }
  window.addEventListener('pagehide', () => {
    if (viewerDependent && !leaving) document.documentElement.hidden = true;
  });
})();
