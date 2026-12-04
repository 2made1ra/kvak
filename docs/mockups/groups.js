(() => {
  'use strict';
  const K = window.Kvak ||= {};
  const legacyKey = 'kvak.groups';
  const prefix = 'kvak.groups/';
  const practicum = {name: 'Практикум', owner: '@mira', members: ['@mira', '@yan', '@lev']};

  function exactHandle(value) {
    if (typeof value !== 'string' || !value || value === '@') return '';
    return value.startsWith('@') ? value : '@' + value;
  }

  function readRecord(id, value) {
    if (!id || !value || typeof value.name !== 'string' || !value.name.trim() || !Array.isArray(value.members)) return null;
    const owner = exactHandle(value.owner);
    if (!owner) return null;
    return {id, name: value.name, owner, members: [...new Set([owner, ...value.members.map(exactHandle).filter(Boolean)])]};
  }

  function recordKey(id) {
    return prefix + encodeURIComponent(id);
  }

  function parseRecord(text) {
    try { return JSON.parse(text); } catch { return null; }
  }

  // Old group records and the fixture are base rosters. New groups have one
  // immutable creation record. Each subsequent edit touches one handle only,
  // so concurrent edits to different members or groups cannot overwrite each other.
  function readGroups(wantedId) {
    const result = new Map();
    const changes = [];
    try {
      const scope = wantedId === undefined ? prefix : recordKey(wantedId);
      const legacy = parseRecord(localStorage.getItem(legacyKey) ?? '{}');
      if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
        const ids = wantedId === undefined ? new Set(['practicum', ...Object.keys(legacy)]) : [wantedId];
        for (const id of ids) {
          const base = Object.hasOwn(legacy, id) ? legacy[id] : id === 'practicum' ? practicum : null;
          const group = readRecord(id, base);
          if (group) result.set(id, group);
        }
      }
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        if (wantedId !== undefined && key !== scope && !key.startsWith(scope + '/')) continue;
        let parts;
        try { parts = key.slice(prefix.length).split('/').map(decodeURIComponent); } catch { continue; }
        if (parts.length > 2) continue;
        const [id, handle] = parts;
        const value = localStorage.getItem(key);
        if (handle) {
          changes.push({id, handle, present: value === '1'});
        } else {
          const group = readRecord(id, parseRecord(value));
          if (group) result.set(id, group);
        }
      }
    } catch {
      // An unavailable or unreadable store cannot establish membership.
      return new Map();
    }
    for (const {id, handle, present} of changes) {
      const group = result.get(id);
      if (!group || handle === group.owner) continue;
      if (present && !group.members.includes(handle)) group.members.push(handle);
      if (!present) group.members = group.members.filter(member => member !== handle);
    }
    return result;
  }

  K.groups = () => [...readGroups().values()];
  K.group = id => typeof id === 'string' && id ? readGroups(id).get(id) ?? null : null;

  function save(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      throw new Error('Не удалось сохранить изменения. Проверьте доступ к локальному хранилищу и повторите попытку.');
    }
    window.dispatchEvent(new Event('kvak:change'));
  }

  function knownAccount(handle) {
    return Boolean(handle) && K.account?.(handle)?.handle === handle;
  }

  function membershipProblem(group, actor, handle, adding) {
    if (!actor || !group || actor !== group.owner) return 'Состав может менять только владелец группы.';
    if (!handle) return 'Введите ник пользователя.';
    if (adding) {
      if (!knownAccount(handle)) return 'Пользователь не найден. Проверьте ник и регистр букв.';
      if (group.members.includes(handle)) return 'Этот пользователь уже в группе.';
    } else {
      if (handle === group.owner) return 'Владельца нельзя исключить из группы.';
      if (!group.members.includes(handle)) return 'Такого участника нет в группе. Проверьте точное написание ника.';
    }
    return '';
  }

  function changeMember(id, handle, adding) {
    const problem = membershipProblem(K.group(id), K.me?.(), handle, adding);
    if (problem) throw new Error(problem);
    save(recordKey(id) + '/' + encodeURIComponent(handle), adding ? '1' : '0');
  }

  function saveDraft(draft, name) {
    const owner = K.me?.();
    if (!owner || owner !== draft.owner) throw new Error('Сессия изменилась. Откройте создание группы заново.');
    if (!name || name.length > 80) throw new Error('Введите название группы длиной до 80 символов.');
    const members = [...new Set([owner, ...draft.members])];
    if (!members.every(knownAccount)) throw new Error('Один из ников больше не найден. Проверьте состав группы.');
    const id = 'g-' + (globalThis.crypto?.randomUUID?.() ?? (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)));
    if (K.group(id)) throw new Error('Не удалось выбрать адрес группы. Попробуйте ещё раз.');
    save(recordKey(id), JSON.stringify({id, name, owner, members}));
    return id;
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!location.pathname.endsWith('/members.html')) return;
    setupMembers();
  });

  function setupMembers() {
    const byId = id => document.getElementById(id);
    const roster = byId('roster');
    const nick = byId('nick');
    const dialog = byId('confirm');
    const groupName = byId('group-name');
    const fixtureHandles = ['@mira', '@yan', '@alisa', '@lev', '@nika', '@tim', '@sonya', '@max', '@anya'];
    function participantCount(count) {
      const tens = count % 100, ones = count % 10;
      const word = tens >= 11 && tens <= 14 ? 'участников' : ones === 1 ? 'участник' : ones >= 2 && ones <= 4 ? 'участника' : 'участников';
      return count + ' ' + word;
    }
    function make(tag, css, text) {
      const node = document.createElement(tag);
      if (css) node.className = css;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function icon(name) {
      const ns='http://www.w3.org/2000/svg';
      const svg=document.createElementNS(ns,'svg'), use=document.createElementNS(ns,'use');
      svg.setAttribute('class','od-icon');svg.setAttribute('aria-hidden','true');use.setAttribute('href','#i-'+name);svg.append(use);
      return svg;
    }
    // Hand-pixelled portraits use the same 24-unit grid as the little chat keys.
    const portraits = [
      {ground:['#dbdaf0','#a29ac6'],hair:'#3b3043',shine:'#63516b',skin:'#f1c3a5',shade:'#ca906f',shirt:'#8883b4',style:'long'},
      {ground:['#c4e2df','#86b8b3'],hair:'#4d3b32',shine:'#775641',skin:'#eac1a3',shade:'#bf9176',shirt:'#6986ad',style:'glasses'},
      {ground:['#d4dbe9','#98aac9'],hair:'#984d3f',shine:'#bc7153',skin:'#f3c6aa',shade:'#d79a7e',shirt:'#526c8a',style:'fringe'},
      {ground:['#d5dfc8','#9cb3a9'],hair:'#503c35',shine:'#755342',skin:'#dcaf91',shade:'#b28670',shirt:'#446c6c',style:'cap'},
      {ground:['#e4d8d4','#c8b1b1'],hair:'#473b4b',shine:'#695569',skin:'#ebbea0',shade:'#c38e76',shirt:'#94627d',style:'bob'},
      {ground:['#ccdeea','#9ab8c9'],hair:'#7e5238',shine:'#aa7952',skin:'#edc9a8',shade:'#cba27e',shirt:'#74799c',style:'crop'}
    ];
    const haircuts = {
      long:'M7 3h3V2h6v1h2v2h2v12h1v3h-5v-5h2V8h-4V6h-2v2H8v7h1v5H4v-3h1V7h1V5h1z',
      glasses:'M5 6h1V4h2V3h2V2h5v1h3v1h1v2h2v3h-2v3h-2V8h-3V7h-3v1H8v4H6V9H5z',
      fringe:'M5 7h1V5h2V3h7v1h3v2h2v11h-3v-7h-1V8h-2v2h-3V8H8v2H7v9H4v-7h1z',
      cap:'M5 7h14v3h-1v3h-1V9H8v4H6v-3H5z',
      bob:'M7 4h2V3h6v1h3v2h2v4h1v9h-5v-4h2V9h-3V7h-1v3H9V8H8v7h1v4H4v-8h1V7h2z',
      crop:'M5 7h1V5h2V3h2V2h2v1h2V2h3v2h2v2h1v4h-2v2h-1V8h-4v1H9V8H8v4H6V9H5z'
    };
    function portrait(handle) {
      const known = fixtureHandles.indexOf(handle);
      const index = known < 0 ? [...handle].reduce((sum,c) => sum + c.codePointAt(0),0) : known;
      const p = portraits[index % portraits.length];
      const tile = make('span','portrait');
      tile.setAttribute('aria-hidden','true');
      tile.style.setProperty('--av-light',p.ground[0]); tile.style.setProperty('--av-base',p.ground[1]);
      const extras = p.style === 'glasses' ? '<path d="M6 10h6v1h1v-1h6v4h-6v-2h-1v2H7v-3H6z" fill="#303d47"/><path d="M8 11h3v2H8zm6 0h3v2h-3z" fill="#a9cdce"/>' : '';
      const hat = p.style === 'cap' ? '<path d="M5 6h1V4h2V3h8v1h2v2h2v1h2v2H5z" fill="#456b68"/><path d="M7 5h2V4h6v1H9v2H7z" fill="#7fa39a"/><path d="M4 7h16v1h2v1H4z" fill="#354f54"/>' : '';
      // Markup comes exclusively from fixed palette and drawing definitions.
      tile.innerHTML = `<svg viewBox="0 0 24 24" focusable="false" xmlns="http://www.w3.org/2000/svg"><path fill="#34414c" d="M1 24v-3h2v-2h3v-1h4v-2h5v2h4v1h2v2h2v3z"/><path fill="${p.shirt}" d="M2 24v-3h2v-1h3v-1h3l2 2 3-2h3v1h2v1h2v3z"/><path fill="${p.shade}" d="M10 15h5v4h-1v1h-3v-1h-1z"/><path fill="${p.shade}" d="M6 8h13v3h1v3h-2v2h-2v2H9v-1H7v-3H5v-3h1z"/><path fill="${p.skin}" d="M7 7h10v2h1v3h-1v3h-2v2h-5v-1H8v-3H7z"/><path fill="${p.hair}" d="${haircuts[p.style]}"/><path fill="${p.shine}" d="M8 5h2V4h4v1h-3v1H8z"/><path fill="#3c3640" d="M9 11h2v2H9zm5 0h2v2h-2z"/><path fill="${p.shade}" d="M12 12h1v2h-1z"/><path fill="#955e56" d="M11 15h3v1h-3z"/>${extras}${hat}<path fill="#e7ecde" d="M8 19h2v1h1v1H9v-1H8zm7 0h2v1h-1v1h-2v-1h1z"/></svg>`;
      return tile;
    }

    const params = new URLSearchParams(location.search);
    let creating = params.get('new') === '1';
    let groupId = params.get('group') ?? 'practicum';
    let actor;
    let draft = null;
    let mode = 'add';
    let pendingRemoval = null;
    let previousView;

    function visibleGroup(viewer) {
      if (!viewer) return null;
      if (creating) return draft?.owner === viewer ? draft : null;
      const group = K.group(groupId);
      return group?.members.includes(viewer) && K.canRead?.('g:' + groupId) ? group : null;
    }

    function contactHandles() {
      let accounts = [];
      try {
        accounts = Object.keys(JSON.parse(localStorage.getItem('kvak.accounts') ?? '{}')).map(exactHandle);
      } catch { /* Exact lookup through K.account still works. */ }
      return [...new Set([...fixtureHandles, ...accounts])].filter(knownAccount);
    }

    function memberRow(handle, label, owner, viewer) {
      const row = make('li', 'row');
      const who = make('div', 'who od-field');
      const line = make('div', 'name-line');
      const name = make('a', 'name', label);
      name.href = 'profile.html?user=' + encodeURIComponent(handle);
      name.dataset.handle = handle;
      line.append(name);
      if (handle === viewer) line.append(make('span', 'you', 'Вы'));
      who.append(line);
      if (label !== handle) who.append(make('span', 'handle', handle));
      const role = make('span', owner ? 'role owner' : 'role');
      if (owner) role.append(icon('key'));
      role.append(document.createTextNode(owner ? 'Владелец' : 'Участник'));
      row.append(portrait(handle), who, role);
      return row;
    }

    function clearFeedback() {
      byId('nick-error').textContent = '';
      byId('nick-error').hidden = true;
      byId('feedback').textContent = '';
      byId('feedback').hidden = true;
      nick.removeAttribute('aria-invalid');
    }

    function fieldError(input, errorId, message) {
      const error = byId(errorId);
      error.textContent = message;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }

    function render() {
      const viewer = K.me?.() ?? null;
      if (viewer !== actor) {
        actor = viewer;
        draft = creating && viewer ? {id: '', name: '', owner: viewer, members: [viewer]} : null;
        mode = 'add';
        groupName.value = '';
        groupName.removeAttribute('aria-invalid');
        byId('name-error').hidden = true;
        nick.value = '';
        byId('contacts').open = false;
        clearFeedback();
      }
      const group = visibleGroup(viewer);
      const canEdit = !!group && group.owner === viewer;
      const adding = mode === 'add';
      const choices = !canEdit ? [] : adding
        ? contactHandles().filter(handle => !group.members.includes(handle))
        : group.members.filter(handle => handle !== group.owner);
      const labels = (group?.members ?? []).map(handle => K.label?.(handle, viewer) || handle);
      const view = JSON.stringify([group, viewer, creating, mode, labels, choices]);
      if (view === previousView) return;
      previousView = view;

      if (dialog.open) {
        pendingRemoval = null;
        dialog.close();
      }
      clearFeedback();
      const focused = document.activeElement;
      const focusedList = roster.contains(focused) ? roster : byId('picks').contains(focused) ? byId('picks') : null;
      const saved = !!group && !creating;
      const title = !group ? 'Состав недоступен' : creating ? 'Новая группа' : group.name;
      const chatUrl = saved ? 'group.html?group=' + encodeURIComponent(group.id) : '';
      document.title = (saved ? 'Состав группы · ' + title : title) + ' · квак';
      const groupLink = byId('group-link');
      const crumb = byId('crumb-group');
      groupLink.textContent = title;
      if (saved) {
        groupLink.href = chatUrl;
        crumb.href = chatUrl;
      } else {
        groupLink.removeAttribute('href');
        crumb.removeAttribute('href');
      }
      crumb.hidden = !saved;
      crumb.textContent = saved ? title : '';
      byId('second-sep').hidden = !saved;
      byId('crumb-current').textContent = creating ? 'Создание группы' : 'Состав группы';
      byId('back').href = chatUrl || 'chats.html';
      byId('back-label').textContent = saved ? 'Вернуться в чат' : 'К списку чатов';
      byId('session-link').textContent = viewer || '';
      byId('session-link').hidden = !viewer;
      byId('hero-meta').hidden = !group;
      byId('hero-count').textContent = group ? participantCount(group.members.length) : '';
      byId('hero-owner').textContent = group?.owner ?? '';
      byId('roster-panel').hidden = !group;
      byId('roster-count').textContent = group ? String(group.members.length).padStart(2, '0') : '';
      roster.replaceChildren(...(group?.members ?? []).map((handle, i) => memberRow(handle, labels[i], handle === group.owner, viewer)));
      byId('tools').hidden = !canEdit;
      byId('read-only').hidden = canEdit;
      byId('access-label').textContent = group ? 'Только просмотр' : viewer ? 'Нет доступа к составу группы' : 'Для просмотра войдите в аккаунт';
      byId('owner-hint').hidden = !group;
      byId('access-owner').textContent = group?.owner ?? '';
      byId('draft-fields').hidden = !(creating && canEdit);
      byId('draft-bottom').hidden = !(creating && canEdit);
      byId('add-mode').setAttribute('aria-pressed', String(adding));
      byId('remove-mode').setAttribute('aria-pressed', String(!adding));
      byId('action-label').textContent = adding ? 'Добавить в группу' : 'Исключить из группы';
      byId('action-glyph').setAttribute('href', adding ? '#i-plus' : '#i-minus');
      nick.placeholder = choices[0] || '@nickname';
      const contacts = byId('contacts');
      contacts.hidden = !choices.length;
      contacts.querySelector('summary').textContent = adding ? 'Выбрать из контактов' : 'Выбрать участника';
      byId('picks').replaceChildren(...choices.map(handle => {
        const pick = make('button', '', handle);
        pick.type = 'button';
        pick.dataset.handle = handle;
        pick.addEventListener('click', () => {
          nick.value = handle;
          clearFeedback();
          contacts.open = false;
          nick.focus();
        });
        return pick;
      }));
      byId('status-text').textContent = !group ? 'Состав группы недоступен' : creating ? 'Черновик группы' : 'Состав группы загружен';
      if (!canEdit) {
        nick.value = '';
        contacts.open = false;
        byId('confirm-message').textContent = '';
      }
      if (focusedList) {
        const replacement = [...focusedList.querySelectorAll('[data-handle]')].find(item => item.dataset.handle === focused.dataset.handle);
        (replacement || (canEdit ? nick : byId('back'))).focus({preventScroll: true});
      }
    }

    function setMode(next) {
      const viewer = K.me?.();
      if (!viewer || visibleGroup(viewer)?.owner !== viewer) return render();
      if (mode !== next) {
        mode = next;
        nick.value = '';
        byId('contacts').open = false;
        render();
      }
      nick.focus();
    }

    function applyMember(confirmed = null) {
      const viewer = K.me?.();
      const group = visibleGroup(viewer);
      if (!viewer || !group || group.owner !== viewer || viewer !== actor) {
        render();
        byId('back').focus();
        return;
      }
      const adding = mode === 'add';
      if (confirmed && (adding || confirmed.id !== group.id || confirmed.owner !== viewer)) return;
      const handle = confirmed ? confirmed.handle : exactHandle(nick.value);
      clearFeedback();
      const problem = membershipProblem(group, viewer, handle, adding);
      if (problem) return fieldError(nick, 'nick-error', problem);
      if (!adding && !confirmed) {
        pendingRemoval = {handle, id: group.id, owner: viewer};
        byId('confirm-message').textContent = 'Исключить ' + handle + (creating ? ' из состава новой группы?' : ' из группы «' + group.name + '»?');
        dialog.showModal();
        byId('cancel').focus();
        return;
      }
      if (creating) {
        draft.members = adding ? [...draft.members, handle] : draft.members.filter(member => member !== handle);
      } else {
        try {
          changeMember(group.id, handle, adding);
        } catch (error) {
          render();
          if (!byId('tools').hidden) fieldError(nick, 'nick-error', error.message);
          return;
        }
      }
      nick.value = '';
      byId('contacts').open = false;
      render();
      byId('feedback').textContent = handle + (adding ? ' теперь в группе.' : ' исключён из состава группы.');
      byId('feedback').hidden = false;
      byId('status-text').textContent = creating ? 'Черновик группы' : 'Изменения сохранены';
      nick.focus();
    }

    function createGroup() {
      if (!creating || !draft || draft.owner !== K.me?.()) return render();
      let id;
      try {
        id = saveDraft(draft, groupName.value.trim());
      } catch (error) {
        fieldError(groupName, 'name-error', error.message);
        return;
      }
      groupId = id;
      creating = false;
      draft = null;
      mode = 'add';
      nick.value = '';
      byId('contacts').open = false;
      try {
        const url = new URL(location.href);
        url.searchParams.delete('new');
        url.searchParams.set('group', id);
        history.replaceState(null, '', url);
      } catch { /* The heading and return link still carry the saved group's stable URL. */ }
      render();
      byId('status-text').textContent = 'Группа создана';
      byId('group-link').focus();
    }

    byId('add-mode').addEventListener('click', () => setMode('add'));
    byId('remove-mode').addEventListener('click', () => setMode('remove'));
    byId('apply').addEventListener('click', () => applyMember());
    byId('member-form').addEventListener('submit', event => { event.preventDefault(); applyMember(); });
    nick.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); applyMember(); }
    });
    nick.addEventListener('input', clearFeedback);
    byId('cancel').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      pendingRemoval = null;
      byId('confirm-message').textContent = '';
      (byId('tools').hidden ? byId('back') : nick).focus();
    });
    byId('confirm-remove').addEventListener('click', () => {
      if (!dialog.open) return;
      const selection = pendingRemoval;
      pendingRemoval = null;
      dialog.close();
      if (selection) applyMember(selection);
    });
    byId('create').addEventListener('click', createGroup);
    groupName.addEventListener('input', () => {
      byId('name-error').hidden = true;
      groupName.removeAttribute('aria-invalid');
    });
    groupName.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); createGroup(); }
    });
    for (const event of ['kvak:change', 'storage', 'pageshow', 'focus']) window.addEventListener(event, render);
    render();
  }
})();
