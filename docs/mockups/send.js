(() => {
  'use strict';
  const K = window.Kvak ||= {};
  const direct = 'd:@mira|@yan';
  const group = 'g:practicum';
  const operations = new Map(); // Private to the sending page. Never broadcast drafts or attempts.
  const changed = () => window.dispatchEvent(new Event('kvak:change'));
  const allowed = (threadId, actor) => !!actor && K.me() === actor && K.canRead(threadId);
  const online = () => K.online?.() !== false;
  const prefixFor = threadId => 'kvak.messages.v1/' + encodeURIComponent(threadId) + '/';
  const newId = () => globalThis.crypto?.randomUUID?.() ||
    'msg-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);

  const examples = new Map([
    [direct, [
      ['@yan', 'Привет! Это Ян с семинара.'],
      ['@mira', 'Привет, записала тебя.'],
      ['@yan', 'Если что-то пропустим на паре, обменяемся записями.'],
      ['@mira', 'Договорились. Ты успел записать условие первой задачи?'],
      ['@yan', 'Да, там нужно сравнить два способа решения.'],
      ['@mira', 'Спасибо! Теперь пример сходится.'],
      ['@yan', 'В конспекте с четверга есть разбор второй задачи.'],
      ['@mira', 'Нашла! Теперь поняла переход в третьей строке.'],
      ['@yan', 'Я тоже на этом месте сначала застрял.'],
      ['@mira', 'Давай завтра сверим задачи перед семинаром?'],
      ['@yan', 'Давай. В библиотеке после пары?'],
      ['@mira', 'Удобно, там и встретимся.'],
      ['@mira', 'Возьму тетрадь с нашими примерами.'],
      ['@yan', 'Хорошо. Я как раз освободился.'],
      ['@yan', 'Ты уже в библиотеке?'],
      ['@mira', 'Да! Заняла стол у окна на втором этаже.'],
      ['@yan', 'Захвачу конспект. Тебе взять чай?'],
      ['@mira', 'Буду с мятой! До встречи через пару минут.']
    ]],
    [group, [
      ['@mira', 'Привет! Здесь будем договариваться о встречах по практикуму.'],
      ['@lev', 'Удобно. Добавил чат в закладки.'],
      ['@yan', 'Я на связи! До пятницы закончу макет.'],
      ['@lev', 'Для разбора взять оба примера из задания?'],
      ['@mira', 'Да, интересно сравнить, где получаются разные ответы.'],
      ['@yan', 'Я отмечу эти места в своём варианте.'],
      ['@lev', 'Собрал примеры для разбора. Принесу ноутбук.'],
      ['@yan', 'Добавил свой вариант в общую папку.'],
      ['@mira', 'Посмотрела оба. Завтра сравним их на проекторе.'],
      ['@lev', 'Сколько у нас времени на выступление?'],
      ['@mira', 'По пять минут, потом можно будет задать вопросы.'],
      ['@yan', 'Тогда оставлю два слайда с примерами.'],
      ['@lev', 'Слайды открылись, таблицу хорошо видно.'],
      ['@yan', 'Ребята, где сегодня собираемся на практикум?'],
      ['@mira', 'В 304-й аудитории, на третьем этаже. Начинаем в 14:00.'],
      ['@lev', 'Я захвачу ноутбук. У кого есть переходник для проектора?'],
      ['@yan', 'У меня есть, положил в рюкзак.'],
      ['@mira', 'Отлично, тогда до встречи!']
    ]]
  ]);

  function seed(threadId) {
    return (examples.get(threadId) || []).map(([from, text], index) => ({
      id: 'seed-' + threadId + '-' + index, from, text,
      at: Date.UTC(2026, 11, 1 + Math.floor(index / 6), threadId === direct ? 8 : 10, 2 * (index % 6))
    }));
  }

  function ordered(a, b) {
    return a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }

  function parse(raw) {
    try { return JSON.parse(raw); } catch { return null; }
  }

  // The old pages used different schemas. Only their completed writes are history.
  function oldPrefix(threadId) {
    if (threadId === group) return 'kvak.group.praktikum.message.';
    if (!threadId.startsWith('d:')) return null;
    const pair = threadId.slice(2).split('|').map(handle => encodeURIComponent(handle.slice(1)));
    return 'kvak.direct.v1.' + pair.join(':') + '/messages/';
  }

  function savedRow(raw, id, threadId, legacy) {
    if (!raw || !id || raw.id !== id) return null;
    let {from, text, at} = raw;
    if (legacy) {
      if (threadId.startsWith('d:')) {
        if (raw.state !== 'saved' || !threadId.slice(2).split('|').includes('@' + from)) return null;
        text = raw.body;
      } else {
        from = raw.sender;
        at = raw.time;
      }
      if (typeof from !== 'string' || !from) return null;
      from = '@' + from;
      id = 'legacy-' + id;
    }
    if (typeof from !== 'string' || !from.startsWith('@') || typeof text !== 'string' ||
        !text.trim() || !Number.isSafeInteger(at) || Math.abs(at) > 8.64e15) return null;
    return {id, from, text, at};
  }

  K.messages = function (threadId) {
    if (!K.canRead(threadId)) return [];
    const rows = seed(threadId);
    const prefix = prefixFor(threadId);
    const old = oldPrefix(threadId);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        const legacy = old && key?.startsWith(old);
        if (!legacy && !key?.startsWith(prefix)) continue;
        const id = key.slice(legacy ? old.length : prefix.length);
        const row = savedRow(parse(localStorage.getItem(key)), id, threadId, legacy);
        if (row) rows.push(row);
      }
    } catch { /* Fixtures remain available if storage is blocked. Writes report failure. */ }
    return rows.sort(ordered);
  };

  K.pending = function (threadId) {
    const actor = K.me();
    if (!allowed(threadId, actor)) return [];
    return Array.from(operations.values())
      .filter(op => op.threadId === threadId && op.from === actor)
      .map(({id, from, text, at, state, error}) => ({id, from, text, at, state, error}))
      .sort(ordered);
  };

  function participants(threadId) {
    if (threadId.startsWith('g:')) return K.group(threadId.slice(2))?.members || [];
    return threadId.startsWith('d:') ? threadId.slice(2).split('|') : [];
  }

  function commit(threadId, actor, id, from, text) {
    if (!allowed(threadId, actor)) return null;
    // An independent key per operation lets simultaneous tabs append without overwriting a list.
    const key = prefixFor(threadId) + id;
    const existing = localStorage.getItem(key);
    if (existing !== null) {
      const row = savedRow(parse(existing), id, threadId, false);
      return row?.from === from && row.text === text ? row : null;
    }
    const last = K.messages(threadId).at(-1);
    const row = {id, from, text, at: Math.max(Date.now(), (last?.at || 0) + 1)};
    if (!allowed(threadId, actor) || (from !== actor && !participants(threadId).includes(from))) return null;
    localStorage.setItem(key, JSON.stringify(row));
    return row;
  }

  function fail(op, error) {
    op.state = 'failed';
    op.error = error;
    changed();
  }

  function stillAuthorized(op) {
    if (operations.get(op.id) !== op) return false;
    if (allowed(op.threadId, op.from)) return true;
    operations.delete(op.id);
    return false;
  }

  function attempt(op, outcome) {
    op.state = 'pending';
    op.error = '';
    changed();
    const connectedAtSend = online();
    window.setTimeout(() => {
      if (!stillAuthorized(op)) return;
      if (!connectedAtSend || !online()) {
        fail(op, 'Нет связи. Повторите отправку после подключения.');
        return;
      }
      if (outcome === 'before-save') {
        fail(op, 'Не удалось сохранить сообщение. Повторите отправку.');
        return;
      }
      let saved;
      try { saved = commit(op.threadId, op.from, op.id, op.from, op.text); }
      catch { /* A quota or storage error is a retryable write failure. */ }
      if (!stillAuthorized(op)) return;
      if (!saved) {
        fail(op, 'Не удалось сохранить сообщение. Повторите отправку.');
        return;
      }
      op.at = saved.at;
      changed(); // Readers can see the commit before the sender receives its acknowledgement.
      window.setTimeout(() => {
        if (!stillAuthorized(op)) return;
        if (!online() || outcome === 'lost-ack') {
          fail(op, 'Подтверждение не получено. Повторите отправку.');
          return;
        }
        operations.delete(op.id);
        changed();
      }, 450);
    }, 550);
  }

  K.retry = function (threadId, id) {
    const op = operations.get(id);
    if (!op || op.threadId !== threadId || op.state !== 'failed' || !allowed(threadId, op.from)) return false;
    attempt(op, 'normal');
    return true;
  };

  K.demoIncoming = function (threadId) {
    const actor = K.me();
    if (!allowed(threadId, actor)) return null;
    const members = participants(threadId);
    const peer = members.find(handle => handle !== actor);
    if (!members.includes(actor) || !peer) return null;
    const lines = threadId.startsWith('d:')
      ? ['Я уже у лестницы, скоро поднимусь.', 'У окна есть свободное место.', 'С какой задачи начнём?']
      : ['Я на месте. Кто уже в аудитории?', 'Всё готово к началу практикума.', 'Начнём с примера из конспекта?'];
    const index = K.messages(threadId).length % lines.length;
    let row;
    try { row = commit(threadId, actor, newId(), peer, lines[index]); }
    catch { return null; }
    if (row) changed();
    return row;
  };

  function discardInaccessible() {
    for (const op of operations.values()) stillAuthorized(op);
  }
  for (const event of ['kvak:change', 'kvak:access', 'storage', 'pageshow']) {
    window.addEventListener(event, discardInaccessible);
  }

  function outcomeControls(form) {
    let lost = document.getElementById('fail-next');
    let container = lost?.closest('label')?.parentElement;
    if (!container) {
      const details = document.createElement('details');
      details.className = 'settings';
      details.style.marginTop = '8px';
      const summary = document.createElement('summary');
      summary.textContent = 'Проверка отправки';
      container = document.createElement('div');
      container.className = 'scenario';
      details.append(summary, container);
      form.append(details);
    }
    function checkbox(id, caption) {
      const label = document.createElement('label');
      label.className = 'label';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = id;
      label.append(input, caption);
      container.prepend(label);
      return input;
    }
    lost ||= checkbox('fail-next', 'Сбой подтверждения следующей отправки');
    const before = checkbox('fail-before-save', 'Сбой до сохранения следующего сообщения');
    lost.addEventListener('change', () => { if (lost.checked) before.checked = false; });
    before.addEventListener('change', () => { if (before.checked) lost.checked = false; });
    return function takeOutcome() {
      const outcome = before.checked ? 'before-save' : lost.checked ? 'lost-ack' : 'normal';
      before.checked = false;
      lost.checked = false;
      return outcome;
    };
  }

  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('composer');
    const field = form?.querySelector('#draft, #message');
    if (!field) return;
    const actor = K.me?.();
    const threadId = K.currentThread?.();
    const canCompose = () => !!threadId && allowed(threadId, actor) && K.currentThread() === threadId;
    if (!canCompose()) {
      form.addEventListener('submit', event => event.preventDefault());
      return;
    }
    const takeOutcome = outcomeControls(form);
    const length = document.getElementById('length');
    const error = document.getElementById('field-error');
    const hint = field.getAttribute('aria-describedby');
    const draftKey = 'kvak.draft.v1/' + encodeURIComponent(actor) + '/' + encodeURIComponent(threadId);

    function updateField() {
      if (length && field.maxLength > 0) length.textContent = field.value.length + ' / ' + field.maxLength;
      field.setCustomValidity('');
      field.removeAttribute('aria-invalid');
      if (hint) field.setAttribute('aria-describedby', hint);
      else field.removeAttribute('aria-describedby');
      if (error) error.hidden = true;
    }
    function rememberDraft() {
      try {
        if (field.value) sessionStorage.setItem(draftKey, field.value);
        else sessionStorage.removeItem(draftKey);
      } catch { /* The field still works without browser draft storage. */ }
    }
    try {
      const draft = sessionStorage.getItem(draftKey);
      if (draft !== null) field.value = field.maxLength > 0 ? draft.slice(0, field.maxLength) : draft;
    } catch { /* A private draft is optional. */ }
    updateField();

    function submit(event) {
      event.preventDefault();
      if (field.disabled || !canCompose()) return;
      const text = field.value.trim();
      if (!text) {
        field.setCustomValidity('Введите текст сообщения.');
        field.setAttribute('aria-invalid', 'true');
        field.focus();
        if (error) {
          error.hidden = false;
          field.setAttribute('aria-describedby', [error.id, hint].filter(Boolean).join(' '));
        } else field.reportValidity();
        return;
      }
      const op = {threadId, from: actor, id: newId(), text, at: Date.now()};
      operations.set(op.id, op);
      field.value = '';
      updateField();
      rememberDraft();
      field.focus({preventScroll: true});
      attempt(op, takeOutcome());
    }

    form.addEventListener('submit', submit);
    form.querySelector('#send')?.addEventListener('click', submit);
    field.addEventListener('input', () => {
      updateField();
      if (canCompose()) rememberDraft();
    });
    field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
      if (event.repeat) event.preventDefault();
      else submit(event);
    });
    function clearInaccessibleDraft() {
      if (!allowed(threadId, actor)) {
        field.value = '';
        updateField();
        takeOutcome();
      }
    }
    for (const event of ['kvak:change', 'kvak:access', 'storage', 'pageshow']) {
      window.addEventListener(event, clearInaccessibleDraft);
    }
  });
})();
