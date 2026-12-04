(() => {
  'use strict';
  const K = window.Kvak ||= {};
  const plural = new Intl.PluralRules('ru');
  const clock = new Intl.DateTimeFormat('ru-RU', {hour: '2-digit', minute: '2-digit'});
  const fullTime = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'long', timeStyle: 'medium'});

  function count(n, one, few, many) {
    return n + ' ' + ({one, few}[plural.select(n)] || many);
  }

  function byActivity(a, b) {
    if (a.last && b.last && a.last.at !== b.last.at) return b.last.at - a.last.at;
    if (Boolean(a.last) !== Boolean(b.last)) return a.last ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  function matches(row, query) {
    if (!query) return true;
    if (row.peer?.includes(query)) return true;
    const needle = query.toLocaleLowerCase('ru');
    return [row.label, row.alias].some(value =>
      value && value !== row.peer && value.toLocaleLowerCase('ru').includes(needle));
  }

  document.addEventListener('DOMContentLoaded', () => {
    const el = id => document.getElementById(id);
    const list = el('chats');
    if (!list || !el('chat-row')) return;

    const filters = Array.from(document.querySelectorAll('[data-filter]'));
    const search = el('chat-search');
    const editor = el('editor');
    const fields = el('edit-fields');
    const editButton = el('edit');
    const toggle = el('connection-toggle');
    const empty = el('list-empty');
    const status = el('status');
    const localPreferences = new Map();
    const previews = new Map();
    let rows = new Map();
    let viewer = null;
    let filter = 'all';

    // Preferences belong to this viewer and thread. Message bodies never go into list storage.
    function prefKey(id) {
      return 'kvak.list.' + JSON.stringify([viewer, id]);
    }

    function preferences(id) {
      const key = prefKey(id);
      let entry = localPreferences.get(key);
      if (!entry) {
        try { entry = JSON.parse(localStorage.getItem(key)); } catch { /* Storage may be unavailable. */ }
      }
      return {
        alias: typeof entry?.alias === 'string' ? entry.alias.trim().slice(0, 60) : '',
        read: Number.isSafeInteger(entry?.read) && entry.read >= 0 ? entry.read : 0
      };
    }

    function store(id, entry) {
      const key = prefKey(id);
      try {
        localStorage.setItem(key, JSON.stringify(entry));
        localPreferences.delete(key);
        return true;
      } catch {
        localPreferences.set(key, entry);
        return false;
      }
    }

    function permitted(id) {
      return Boolean(viewer && K.me() === viewer && K.canRead(id));
    }

    function collect(online) {
      const found = [];
      function add(id, kind, peer, group) {
        if (!permitted(id)) return;
        const href = peer ? K.directUrl(peer) : 'group.html?group=' + encodeURIComponent(group.id);
        if (!href) return;
        if (online) {
          const messages = K.messages(id);
          const last = messages.at(-1) || null;
          const incoming = messages.reduce((n, message) => n + Number(message.from !== viewer), 0);
          previews.set(id, {last, incoming});
        }
        // A disconnect freezes delivery. Access and visibility still follow their current rules.
        const preview = previews.get(id);
        if (!preview || !permitted(id)) return;
        const {alias, read} = preferences(id);
        const label = peer ? K.label(peer, viewer) : group.name;
        found.push({id, kind, peer, href, label, alias, ...preview,
          unread: Math.max(0, preview.incoming - read)});
      }
      for (const {id, a, b} of K.directs(viewer)) {
        if (a !== viewer && b !== viewer) continue;
        const peer = a === viewer ? b : a;
        add(id, 'direct', peer, null);
      }
      for (const group of K.groups()) {
        if (group.members.includes(viewer)) {
          add('g:' + group.id, 'group', null, group);
        }
      }
      return new Map(found.sort(byActivity).map(row => [row.id, row]));
    }

    function paintRow(item, row) {
      const find = selector => item.querySelector(selector);
      item.dataset.chat = row.id;
      find('a').setAttribute('href', row.href);
      find('.avatar use').setAttribute('href', '#avatar-' + row.kind);
      find('.chat-name').textContent = row.alias || row.label;
      const identity = row.peer && row.peer !== row.label ? row.label + ' · ' + row.peer : row.label;
      const kind = row.peer ? (row.label === row.peer ? 'Личный чат' : row.peer) : 'Группа';
      find('.kind').textContent = row.alias ? identity : kind;
      find('a').title = row.alias ? row.alias + ' · ' + identity : identity;
      find('.snippet').textContent = row.last ? row.last.text : 'Сообщений пока нет';
      const author = find('.preview-author');
      author.hidden = row.kind !== 'group' || !row.last;
      author.textContent = author.hidden ? '' : K.label(row.last.from, viewer) + ':';
      const time = find('time');
      time.hidden = !row.last;
      if (row.last) {
        const date = new Date(row.last.at);
        time.dateTime = date.toISOString();
        time.textContent = clock.format(date);
        time.title = fullTime.format(date);
      } else {
        time.removeAttribute('datetime');
        time.textContent = time.title = '';
      }
      const badge = find('.unread');
      badge.hidden = !row.unread;
      if (row.unread) {
        badge.textContent = row.unread;
        badge.setAttribute('aria-label', count(row.unread, 'новое сообщение', 'новых сообщения', 'новых сообщений'));
      } else {
        badge.textContent = '';
        badge.removeAttribute('aria-label');
      }
    }

    function closeEditor() {
      if (editor.open) editor.close();
      fields.replaceChildren();
    }

    function refresh() {
      const actor = K.me?.() || null;
      if (actor !== viewer) {
        closeEditor();
        previews.clear();
        search.value = '';
        filter = 'all';
        viewer = actor;
      }
      const ready = ['canRead', 'directs', 'directUrl', 'groups', 'messages', 'label', 'online', 'setOnline']
        .every(name => typeof K[name] === 'function');
      const online = ready && K.online();
      rows = viewer && ready ? collect(online) : new Map();
      for (const id of previews.keys()) if (!rows.has(id)) previews.delete(id);
      // An open form must drop names immediately when membership or profile visibility changes.
      if (editor.open && (fields.children.length !== rows.size || Array.from(fields.children).some(field =>
        rows.get(field.dataset.chat)?.label !== field.querySelector('[type=text]').placeholder))) {
        closeEditor();
      }
      const all = Array.from(rows.values());
      const matching = all.filter(row => matches(row, search.value.trim()));
      const visible = matching.filter(row => filter === 'all' || row.kind === filter);
      for (const button of filters) {
        const kind = button.dataset.filter;
        button.querySelector('.filter-count').textContent = matching.filter(row => kind === 'all' || row.kind === kind).length;
        button.setAttribute('aria-pressed', String(kind === filter));
      }

      const focused = document.activeElement?.closest('li[data-chat]')?.dataset.chat;
      const mounted = new Map(Array.from(list.children, item => [item.dataset.chat, item]));
      let position = 0;
      for (const row of visible) {
        if (!permitted(row.id)) continue;
        const item = mounted.get(row.id) || el('chat-row').content.firstElementChild.cloneNode(true);
        paintRow(item, row);
        if (item !== list.children[position]) list.insertBefore(item, list.children[position] || null);
        mounted.delete(row.id);
        position++;
      }
      for (const obsolete of mounted.values()) obsolete.remove();
      if (focused && document.activeElement?.closest('li[data-chat]')?.dataset.chat !== focused) {
        const item = Array.from(list.children).find(node => node.dataset.chat === focused);
        (item?.querySelector('a') || search).focus({preventScroll: true});
      }

      el('account-name').textContent = viewer || '';
      el('create-group').hidden = !viewer;
      for (const link of document.querySelectorAll('[data-own-profile]')) {
        link.href = viewer ? 'profile.html?user=' + encodeURIComponent(viewer) : 'index.html';
      }
      el('total').textContent = count(all.length, 'чат', 'чата', 'чатов');
      const unread = all.reduce((sum, row) => sum + row.unread, 0);
      el('unread-total').textContent = unread ? count(unread, 'новое сообщение', 'новых сообщения', 'новых сообщений') :
        (all.length ? 'Всё прочитано' : '');
      editButton.disabled = !rows.size;
      toggle.disabled = !ready || !viewer;
      toggle.textContent = online ? 'Отключиться' : 'Подключиться';
      status.parentElement.dataset.online = String(online);
      status.textContent = !ready ? 'Список недоступен' : online ? 'В сети' : 'Без связи · Обновления при подключении';
      empty.hidden = position > 0;
      if (!ready) empty.textContent = 'Не удалось загрузить список чатов.';
      else if (!viewer) empty.textContent = 'Войдите, чтобы открыть свои чаты.';
      else if (rows.size) empty.textContent = 'Подходящих чатов нет. Измените поиск или фильтр.';
      else if (!online) empty.textContent = 'Подключитесь, чтобы загрузить чаты.';
      else empty.textContent = 'Пока нет чатов. Найдите собеседника или создайте группу.';
    }

    function openEditor() {
      refresh();
      if (!rows.size) return;
      const items = [];
      for (const row of rows.values()) {
        const field = el('edit-item').content.firstElementChild.cloneNode(true);
        field.dataset.chat = row.id;
        field.querySelector('legend').textContent = row.peer && row.peer !== row.label ? row.label + ' · ' + row.peer : row.label;
        const name = field.querySelector('[type=text]');
        name.value = name.defaultValue = row.alias;
        name.placeholder = row.label;
        const read = field.querySelector('[type=checkbox]');
        read.checked = read.defaultChecked = row.unread === 0;
        read.disabled = row.incoming === 0;
        // Mark only records visible when the editor opened, even if delivery continues.
        read.dataset.incoming = String(row.incoming);
        items.push(field);
      }
      fields.replaceChildren(...items);
      editor.showModal();
      fields.querySelector('[type=text]').focus();
    }

    function saveEdits() {
      refresh();
      if (!editor.open) return;
      let changed = false;
      let persisted = true;
      for (const field of fields.children) {
        const id = field.dataset.chat;
        if (!permitted(id)) continue;
        const name = field.querySelector('[type=text]');
        const read = field.querySelector('[type=checkbox]');
        if (name.value === name.defaultValue && read.checked === read.defaultChecked) continue;
        const pref = preferences(id);
        if (name.value !== name.defaultValue) pref.alias = name.value.trim().slice(0, 60);
        if (read.checked !== read.defaultChecked) {
          pref.read = Math.max(0, Number(read.dataset.incoming) - (read.checked ? 0 : 1));
        }
        if (!store(id, pref)) persisted = false;
        changed = true;
      }
      closeEditor();
      if (changed) window.dispatchEvent(new Event('kvak:change'));
      el('list-feedback').textContent = persisted ? 'Список сохранён.' : 'Изменения действуют до закрытия страницы.';
    }

    function onRowAction(event) {
      const item = event.target.closest('li[data-chat]');
      if (!item) return;
      const row = rows.get(item.dataset.chat);
      if (!row || !permitted(row.id)) {
        event.preventDefault();
        refresh();
        return;
      }
      if (event.type === 'click' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && row.unread) {
        store(row.id, {...preferences(row.id), read: row.incoming});
        window.dispatchEvent(new Event('kvak:change'));
      }
    }
    for (const type of ['click', 'auxclick', 'contextmenu']) list.addEventListener(type, onRowAction);
    for (const button of filters) button.addEventListener('click', () => {
      filter = button.dataset.filter;
      refresh();
    });
    search.addEventListener('input', refresh);
    editButton.addEventListener('click', openEditor);
    el('cancel').addEventListener('click', closeEditor);
    editor.querySelector('.close').addEventListener('click', closeEditor);
    editor.addEventListener('close', () => {
      fields.replaceChildren();
      (editButton.disabled ? search : editButton).focus();
    });
    el('edit-form').addEventListener('submit', event => { event.preventDefault(); saveEdits(); });
    toggle.addEventListener('click', () => {
      if (viewer && K.me() === viewer) K.setOnline(!K.online());
    });
    for (const event of ['kvak:change', 'kvak:access', 'kvak:connection', 'storage', 'focus', 'pageshow', 'offline', 'online']) {
      window.addEventListener(event, refresh);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    window.addEventListener('pagehide', () => {
      closeEditor();
      list.replaceChildren();
      el('account-name').textContent = el('unread-total').textContent = el('total').textContent = '';
      el('list-feedback').textContent = '';
    });
    refresh();
  });
})();
