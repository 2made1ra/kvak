(() => {
  'use strict';
  const K = window.Kvak ||= {};
  const connectionKey = 'kvak.transport.offline';
  function tabOnline() {
    try { return sessionStorage.getItem(connectionKey) !== '1' && navigator.onLine !== false; }
    catch { return navigator.onLine !== false; }
  }
  let online = tabOnline();
  K.online = () => online;
  K.setOnline = value => {
    if (typeof value !== 'boolean' || value === online) return;
    online = value;
    try {
      if (value) sessionStorage.removeItem(connectionKey);
      else sessionStorage.setItem(connectionKey, '1');
    } catch { /* The current document still has its transport state. */ }
    window.dispatchEvent(new Event('kvak:connection'));
  };
  window.addEventListener('offline', () => K.setOnline(false));
  window.addEventListener('online', () => K.setOnline(true));
  window.addEventListener('pageshow', event => {
    if (event.persisted) K.setOnline(tabOnline());
  });

  const byId = id => document.getElementById(id);
  const profileUrl = handle => 'profile.html?user=' + encodeURIComponent(handle);
  const pageSize = 8;
  const recoverySize = 3;
  const recoveryDelay = 650;
  const timeFormat = new Intl.DateTimeFormat('ru-RU', {hour: '2-digit', minute: '2-digit'});
  const dateFormat = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', year: 'numeric'});
  const plurals = new Intl.PluralRules('ru');
  const messageWords = {one: 'сообщение', few: 'сообщения', many: 'сообщений', other: 'сообщения'};

  function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function setText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }
  function avatar(handle) {
    const nick = handle.slice(1);
    const face = el('span', 'avatar');
    face.setAttribute('aria-hidden', 'true');
    if (['mira', 'yan', 'lev'].includes(nick)) {
      face.classList.add(nick);
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'portrait');
      const use = document.createElementNS(ns, 'use');
      use.setAttribute('href', '#pix-' + nick);
      use.setAttribute('width', '100%');
      use.setAttribute('height', '100%');
      svg.append(use);
      face.append(svg);
    } else {
      face.textContent = Array.from(nick)[0] || '@';
    }
    return face;
  }
  // Keep unchanged rows (and their focused links) mounted during live updates.
  function reconcile(parent, children) {
    const keep = new Set(children);
    for (const old of Array.from(parent.children)) {
      if (!keep.has(old)) old.remove();
    }
    let next = parent.firstChild;
    for (const child of children) {
      if (child === next) next = next.nextSibling;
      else parent.insertBefore(child, next);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const page = document.body.dataset.threadPage;
    if (page !== 'direct' && page !== 'group') return;
    const groupPage = page === 'group';
    const viewport = byId(groupPage ? 'thread' : 'transcript');
    const timeline = groupPage ? viewport : byId('timeline');
    const count = byId(groupPage ? 'thread-count' : 'message-count');
    const older = byId('older');
    const latest = byId('latest');
    const incoming = byId('incoming');
    const toggle = byId('connection-toggle');
    const feedback = byId('history-feedback');
    if (!timeline || !viewport || !toggle) return;
    const genericTitle = groupPage ? 'Групповой чат' : 'Личный диалог';
    let thread = null;
    let viewer = null;
    let initialized = false;
    let oldest = null; // Inclusive lower boundary; null means the beginning was reached.
    let saved = [];
    let rows = new Map();
    let days = new Map();
    let emptyNode;
    let peopleKey = '';
    let hasPeer = false;
    let recoveredLater = false;
    let recovering = false;
    let timer = null;
    let unread = 0;
    let offlineIncoming = 0;
    let renderedTitle = '';

    function activeId() {
      if (K.accessState?.() !== 'active') return null;
      const id = K.currentThread();
      return id && K.canRead(id) ? id : null;
    }
    function canUse() {
      return thread !== null && viewer === K.me() && activeId() === thread;
    }
    function stopRecovery() {
      clearTimeout(timer);
      timer = null;
      recovering = false;
    }
    function say(text) {
      setText(feedback, text);
      feedback.hidden = !text;
    }
    function clearView() {
      stopRecovery();
      initialized = false;
      oldest = null;
      saved = [];
      unread = 0;
      offlineIncoming = 0;
      rows.clear();
      days.clear();
      timeline.replaceChildren();
      setText(count, '');
      say('');
    }
    function accountNav(handle) {
      const url = handle ? profileUrl(handle) : 'profile.html';
      const account = document.querySelector('.account');
      const profile = document.querySelector('nav a[href^="profile.html"]');
      if (account) account.href = url;
      if (profile) profile.href = url;
      setText(byId('account-name'), handle || '');
    }
    function resetPeople() {
      peopleKey = '';
      hasPeer = false;
      if (groupPage) {
        byId('roster')?.replaceChildren();
        setText(byId('member-count'), '');
        byId('members-link')?.removeAttribute('href');
      } else {
        byId('contact-avatar')?.replaceChildren();
        setText(byId('peer-name'), '');
        setText(byId('peer-handle'), '');
        byId('peer-name')?.removeAttribute('href');
        byId('peer-profile')?.removeAttribute('href');
      }
    }
    function showTitle(title) {
      setText(byId('thread-name'), title);
      setText(byId('thread-crumb'), title);
      document.title = title + ' — квак';
      renderedTitle = title;
    }
    function clearTitle() {
      for (const slot of [byId('thread-name'), byId('thread-crumb')]) {
        if (slot?.textContent === renderedTitle) setText(slot, genericTitle);
      }
      if (document.title === renderedTitle + ' — квак') document.title = genericTitle + ' — квак';
      renderedTitle = '';
    }
    function people() {
      if (!canUse()) return;
      if (!groupPage) {
        const pair = K.currentDirect();
        if (!pair || pair.id !== thread) return;
        const peer = pair.a === viewer ? pair.b : pair.a;
        const label = K.label(peer, viewer);
        hasPeer = true;
        showTitle(label);
        byId('peer-name').href = byId('peer-profile').href = profileUrl(peer);
        setText(byId('peer-name'), label);
        setText(byId('peer-handle'), peer);
        byId('peer-handle').hidden = label === peer;
        if (peopleKey !== peer) {
          const slot = byId('contact-avatar');
          const portrait = avatar(peer);
          slot.className = portrait.className;
          slot.replaceChildren(...portrait.childNodes);
          peopleKey = peer;
        }
        return;
      }
      const group = K.group(thread.slice(2));
      if (!group) return;
      showTitle(group.name);
      byId('members-link').href = 'members.html?group=' + encodeURIComponent(group.id);
      const members = group.members.map(handle => [handle, K.label(handle, viewer)]);
      const key = JSON.stringify([group.owner, members]);
      hasPeer = group.members.some(handle => handle !== viewer);
      if (peopleKey === key) return;
      peopleKey = key;
      setText(byId('member-count'), String(members.length).padStart(2, '0'));
      byId('roster').replaceChildren(...members.map(([handle, label]) => {
        const li = el('li', 'person');
        const link = el('a', 'od-field sender');
        link.href = profileUrl(handle);
        link.append(el('strong', '', label));
        if (label !== handle) link.append(el('span', 'handle', handle));
        li.append(avatar(handle), link);
        if (group.owner === handle) li.append(el('span', 'owner-mark', 'Владелец'));
        return li;
      }));
    }

    // The shared API returns canonical ascending order, including its tie order.
    // Admit at most one page of older records or one batch of missing records.
    function readPage(mode) {
      if (!online || !canUse()) return false;
      const all = K.messages(thread);
      let start = oldest === null ? 0 : Math.max(0, all.findIndex(item => item.id === oldest));
      if (!initialized) {
        start = Math.max(0, all.length - pageSize);
        saved = all.slice(start);
        initialized = true;
      } else if (mode === 'older') {
        const before = Math.max(0, start - pageSize);
        saved = all.slice(before, start).concat(saved);
        start = before;
      } else {
        const known = new Set(saved.map(item => item.id));
        let added = 0;
        let more = false;
        saved = all.slice(start).filter(item => {
          if (known.has(item.id)) return true;
          if (added < recoverySize) { added++; return true; }
          more = true;
          return false;
        });
        return more;
      }
      oldest = start ? all[start].id : null;
      return false;
    }

    function makeRow(item, label) {
      const mine = item.from === viewer;
      const state = item.state || 'saved';
      const row = el(groupPage ? 'article' : 'li', 'message' + (mine ? ' mine' : ''));
      row.dataset.id = row.dataset.key = item.id;
      row.dataset.own = String(mine);
      row.dataset.state = state;
      const body = el('div', 'msg-body');
      const bubble = groupPage ? body : el('div', 'bubble');
      const meta = el('div', groupPage ? 'line-meta' : 'meta');
      const author = el('a', groupPage ? 'sender' : 'author', label);
      author.href = profileUrl(item.from);
      meta.append(author);
      if (label !== item.from) meta.append(el('span', 'handle', item.from));
      if (mine && groupPage) meta.append(el('span', 'me', 'вы'));
      const time = el('time', '', timeFormat.format(item.at));
      time.dateTime = new Date(item.at).toISOString();
      meta.append(time);
      if (mine) {
        const status = {pending: 'Ожидает подтверждения', failed: 'Нет подтверждения', saved: 'Сохранено'};
        meta.append(el('span', state === 'failed' ? 'delivery fail' : 'delivery', status[state]));
      }
      bubble.append(meta, el('p', groupPage ? 'words' : 'msg-text', item.text));
      if (!groupPage) body.append(bubble);
      if (mine && state === 'failed') {
        if (item.error) body.append(el('p', 'delivery fail', item.error));
        const retry = el('button', groupPage ? 'tiny-button retry' : 'retry', 'Повторить');
        retry.type = 'button';
        retry.dataset.retry = item.id;
        retry.disabled = !online;
        body.append(retry);
      }
      row.append(avatar(item.from), body);
      return row;
    }

    const atBottom = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 2;
    const viewportTop = () => viewport.getBoundingClientRect().top + viewport.clientTop;
    function readingAnchor() {
      const top = viewportTop();
      for (const {node} of rows.values()) {
        const rect = node.getBoundingClientRect();
        if (rect.bottom > top) return {id: node.dataset.id, offset: rect.top - top};
      }
      return null;
    }
    function restore(anchor) {
      const row = rows.get(anchor?.id)?.node;
      if (!row) return;
      viewport.scrollTop += row.getBoundingClientRect().top - viewportTop() - anchor.offset;
      // Previously the top margin could contain a date heading. Do not let
      // a newly prepended message take that spot as the first visible row.
      if (anchor.offset > 0) {
        let previous = row.previousElementSibling;
        while (previous && !previous.dataset.id) previous = previous.previousElementSibling;
        if (previous) viewport.scrollTop += Math.max(0, previous.getBoundingClientRect().bottom - viewportTop());
      }
    }
    function render(mode) {
      if (!canUse()) return;
      const merged = new Map(saved.map(item => [item.id, item]));
      for (const local of K.pending(thread)) {
        if (local.from === viewer) {
          const stored = merged.get(local.id);
          merged.set(local.id, stored ? {...stored, state: local.state, error: local.error} : local);
        }
      }
      const items = Array.from(merged.values()).sort((a, b) => a.at - b.at);
      const follow = mode !== 'older' && atBottom();
      const anchor = follow ? null : readingAnchor();
      const focused = document.activeElement;
      const focusRow = focused?.closest('.message')?.dataset.id;
      const wasRetry = focused?.dataset.retry !== undefined;
      const nextRows = new Map();
      const children = [];
      const labels = new Map();
      let previousDay;
      let added = 0;
      for (const item of items) {
        const date = dateFormat.format(item.at);
        if (date !== previousDay) {
          if (!days.has(date)) days.set(date, el(groupPage ? 'h3' : 'li', groupPage ? 'date-row' : 'day', date));
          children.push(days.get(date));
          previousDay = date;
        }
        if (!labels.has(item.from)) labels.set(item.from, K.label(item.from, viewer));
        const label = labels.get(item.from);
        const key = JSON.stringify([item.from, label, item.at, item.text, item.state, item.error,
          item.state === 'failed' && online]);
        let rendered = rows.get(item.id);
        if (!rendered) added++;
        if (!rendered || rendered.key !== key) rendered = {key, node: makeRow(item, label)};
        nextRows.set(item.id, rendered);
        children.push(rendered.node);
      }
      if (!items.length) {
        emptyNode ||= el(groupPage ? 'p' : 'li', 'empty-history');
        setText(emptyNode, initialized ? 'Здесь пока нет сообщений. Напишите первым.' :
          'История появится после подключения.');
        children.push(emptyNode);
      }
      reconcile(timeline, children);
      rows = nextRows;
      if (follow) {
        viewport.scrollTop = viewport.scrollHeight;
        unread = 0;
      } else {
        restore(anchor);
        if (mode !== 'older') unread += added;
      }
      if (focusRow && !focused.isConnected) {
        const node = rows.get(focusRow)?.node;
        (node?.querySelector(wasRetry ? '.retry:not(:disabled)' : 'a') || viewport).focus({preventScroll: true});
      }
      setText(count, items.length + ' ' + messageWords[plurals.select(items.length)]);
      setText(byId('latest-text'), unread ? 'К новым (' + unread + ')' : 'К новым');
    }

    function updateTools(allowed) {
      older.disabled = !allowed || !online || recovering || !oldest;
      latest.disabled = !allowed || !rows.size;
      toggle.disabled = !allowed;
      incoming.disabled = !allowed || !hasPeer;
      const earlier = groupPage ? 'Ранние сообщения' : 'Загрузить раньше';
      setText(byId(groupPage ? 'older-label' : 'older-text'), allowed && initialized && !oldest ? 'Начало переписки' : earlier);
      setText(toggle, online ? 'Отключить связь' : 'Восстановить связь');
      const status = recovering ? 'Обновляем историю' : online ? 'Связь установлена' : 'Нет связи';
      setText(byId('connection-status'), allowed ? status : '');
      setText(byId('footer-connection'), allowed ? status : '');
      byId('connection-led')?.classList.toggle('offline', !allowed || !online);
      const singleMember = 'В группе пока нет собеседника.';
      const incomingFeedback = byId('incoming-feedback');
      if (allowed && !hasPeer) setText(incomingFeedback, singleMember);
      else if (incomingFeedback?.textContent === singleMember) setText(incomingFeedback, '');
    }
    function refresh(mode = 'change') {
      const id = activeId();
      const actor = K.me?.() || null;
      accountNav(actor);
      if (!id || !actor) {
        stopRecovery();
        const frozen = groupPage && thread && viewer === actor && K.accessState?.() === 'revoked'
          && thread === 'g:' + new URLSearchParams(location.search).get('group');
        if (!frozen && thread) {
          clearTitle();
          clearView();
          thread = viewer = null;
        }
        resetPeople();
        setText(byId('incoming-feedback'), '');
        recoveredLater = Boolean(frozen);
        updateTools(false);
        return;
      }
      if (id !== thread || viewer !== actor) {
        clearView();
        resetPeople();
        thread = id;
        viewer = actor;
        recoveredLater = false;
      }
      people();
      if (!online) {
        stopRecovery();
        recoveredLater = true;
      } else if (recoveredLater) {
        recovering = true;
        recoveredLater = false;
      }
      if (online && (!recovering || mode === 'batch')) recovering = readPage(mode);
      render(mode);
      updateTools(true);
      if (recovering && timer === null) {
        timer = setTimeout(() => {
          timer = null;
          if (!online || !canUse()) { refresh(); return; }
          refresh('batch');
        }, recoveryDelay);
      }
    }

    older.addEventListener('click', () => {
      if (!canUse() || older.disabled) return;
      const before = saved.length;
      refresh('older');
      if (canUse()) say('Загружено ранее: ' + (saved.length - before) + '.');
    });
    latest.addEventListener('click', () => {
      if (!canUse()) return;
      viewport.scrollTop = viewport.scrollHeight;
      unread = 0;
      setText(byId('latest-text'), 'К новым');
      say('Вы у последних сообщений.');
    });
    viewport.addEventListener('scroll', () => {
      if (unread && atBottom() && canUse()) {
        unread = 0;
        setText(byId('latest-text'), 'К новым');
      }
    });
    toggle.addEventListener('click', () => { if (canUse()) K.setOnline(!online); });
    incoming.addEventListener('click', () => {
      if (!canUse() || !hasPeer) return;
      const result = K.demoIncoming(thread);
      if (!canUse()) return;
      const text = result === false || result === null ? 'Не удалось добавить входящее.' :
        !online ? 'После подключения появятся входящие: ' + (++offlineIncoming) + '.' :
        recovering ? 'Входящее добавлено и появится при догрузке.' : 'Входящее добавлено в переписку.';
      setText(byId('incoming-feedback'), text);
    });
    timeline.addEventListener('click', event => {
      const button = event.target.closest('button[data-retry]');
      if (!button || !online || !canUse()) return;
      const id = button.dataset.retry;
      if (K.pending(thread).some(item => item.id === id && item.from === viewer && item.state === 'failed') && canUse()) {
        K.retry(thread, id);
      }
    });
    window.addEventListener('kvak:connection', () => {
      stopRecovery();
      recoveredLater = true;
      offlineIncoming = 0;
      setText(byId('incoming-feedback'), '');
      refresh();
    });
    for (const event of ['kvak:change', 'kvak:access', 'storage', 'focus', 'pageshow', 'popstate']) {
      window.addEventListener(event, () => refresh());
    }
    window.addEventListener('pagehide', () => { clearTimeout(timer); timer = null; });
    refresh();
  }, {once: true});
})();
