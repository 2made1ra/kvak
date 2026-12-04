(() => {
  'use strict';
  const K = window.Kvak ||= {};

  // Keep the effective audience private. Callers receive only permitted fields.
  function readProfile(subject, viewer) {
    if (typeof subject !== 'string' || !subject.startsWith('@')) return null;
    const account = K.account(subject);
    if (!account || account.handle !== subject) return null;

    let audience = null;
    if (account.visibility === 'public') {
      audience = 'public';
    } else if (subject === viewer) {
      audience = account.visibility === 'shared' ? 'shared' : 'self';
    } else if (viewer && account.visibility === 'shared' && K.groups().some(
      group => group.members.includes(viewer) && group.members.includes(subject)
    )) {
      audience = 'shared';
    }
    return {
      audience,
      profile: {
        handle: subject,
        name: audience ? account.name : '',
        about: audience ? account.about : ''
      }
    };
  }

  K.visibleProfile = (subject, viewer = K.me()) => readProfile(subject, viewer)?.profile ?? null;
  K.label = (handle, viewer = K.me()) => K.visibleProfile(handle, viewer)?.name.trim() || handle;

  const byId = id => document.getElementById(id);
  const profileUrl = handle => 'profile.html?user=' + encodeURIComponent(handle);

  function updateLink(link, url) {
    if (url) link.setAttribute('href', url);
    else link.removeAttribute('href');
    link.hidden = !url;
  }

  function watch(render) {
    for (const type of ['kvak:change', 'storage', 'focus', 'pageshow']) {
      window.addEventListener(type, render);
    }
    render();
  }

  function setupProfile() {
    const requested = new URLSearchParams(window.location.search).get('user');
    // Only an absent parameter means "my profile". An unknown link stays unknown.
    let subject = requested;
    if (subject && !subject.startsWith('@')) subject = '@' + subject;
    const shareField = byId('share-url');
    const note = byId('share-note');
    const shareHint = note.textContent;

    byId('copy-profile').addEventListener('click', async () => {
      const url = shareField.value;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        if (shareField.value === url) note.textContent = 'Ссылка скопирована.';
      } catch {
        if (shareField.value !== url) return;
        shareField.focus();
        shareField.select();
        note.textContent = 'Ссылка выделена. Скопируйте её в буфер обмена.';
      }
    });

    watch(() => {
      const viewer = K.me();
      const result = readProfile(subject === null ? viewer : subject, viewer);
      const profile = result?.profile;
      const owner = Boolean(profile && profile.handle === viewer);
      const url = profile ? profileUrl(profile.handle) : '';
      if (subject === null && profile) {
        subject = profile.handle;
        // A copied address identifies the same user even when opened as a guest.
        try { window.history.replaceState(window.history.state, '', url); }
        catch { /* The explicit share link also works in file previews. */ }
      }

      const sessionUrl = viewer ? profileUrl(viewer) : 'index.html';
      byId('session-link').href = sessionUrl;
      byId('session-link').setAttribute('aria-label', viewer ? 'Мой профиль' : 'Войти');
      byId('session-handle').textContent = viewer || 'Войти';
      byId('brand-link').href = viewer ? 'chats.html' : 'index.html';
      byId('brand-link').setAttribute('aria-label', viewer ? 'квак — к списку чатов' : 'квак — вход');
      byId('nav-chats').hidden = !viewer;
      byId('nav-search').hidden = !viewer;
      byId('nav-profile').href = viewer ? sessionUrl : (url || 'profile.html');
      byId('profile-crumb').href = url || (viewer ? sessionUrl : 'profile.html');

      byId('identity-kind').textContent = owner ? 'Мой профиль' : 'Профиль участника';
      byId('profile-handle').textContent = profile?.handle || (subject === null ? 'Профиль' : 'Профиль не найден');
      document.title = byId('profile-handle').textContent + ' · квак';
      byId('privacy-badge').hidden = !profile;
      const badges = {
        public: ['world', 'Публичный профиль'],
        shared: ['group', 'Для участников общих групп'],
        self: ['lock', 'Только мне']
      };
      const [icon, label] = badges[result?.audience] || ['lock', 'Профиль закрыт'];
      byId('privacy-icon').setAttribute('href', '#i-' + icon);
      byId('privacy-label').textContent = label;

      const allowed = Boolean(result?.audience);
      byId('profile-fields').hidden = !profile;
      byId('detail-handle').textContent = profile?.handle || '';
      byId('name-row').hidden = !allowed;
      byId('about-row').hidden = !allowed;
      byId('detail-name').textContent = allowed ? profile.name || 'Не указано' : '';
      byId('detail-about').textContent = allowed ? profile.about || 'Пока без описания' : '';
      byId('locked-details').hidden = allowed;
      byId('locked-title').textContent = profile ? 'Личные данные скрыты' :
        subject === null ? 'Вы не вошли в аккаунт' : 'Пользователь не найден';
      byId('locked-note').textContent = profile ? 'Для просмотра доступен только никнейм.' :
        subject === null ? 'Откройте ссылку на профиль участника или войдите в свой аккаунт.' :
          'Проверьте ник в ссылке, включая регистр букв.';
      updateLink(byId('edit-profile'), owner && 'settings.html');
      updateLink(byId('write-message'), profile && viewer && !owner && K.directUrl(profile.handle));
      updateLink(byId('guest-login'), !viewer && 'index.html');
      updateLink(byId('find-profile'), !profile && viewer && 'search.html');

      const absoluteUrl = url ? new URL(url, window.location.href).href : '';
      byId('share-panel').hidden = !profile;
      if (shareField.value !== absoluteUrl) {
        shareField.value = absoluteUrl;
        note.textContent = shareHint;
      }
    });
  }

  function setupSearch() {
    const field = byId('query');
    const form = byId('search-form');
    const submit = form.querySelector('button[type="submit"]');
    const quickList = byId('quick-list');
    const shortcuts = Array.from(quickList.querySelectorAll('button[data-handle]'));
    const hint = byId('hint').textContent;
    let submitted = null;

    function render() {
      const viewer = K.me();
      if (!viewer) {
        field.value = '';
        submitted = null;
      }
      byId('session-handle').textContent = viewer || 'Войти';
      byId('search-account').href = viewer ? profileUrl(viewer) : 'index.html';
      byId('search-account').setAttribute('aria-label', viewer ? 'Мой профиль' : 'Войти');
      field.disabled = submit.disabled = !viewer;

      const profile = viewer && submitted?.startsWith('@') ? K.visibleProfile(submitted, viewer) : null;
      for (const button of shortcuts) {
        button.hidden = !viewer || !K.visibleProfile(button.dataset.handle, viewer);
        button.setAttribute('aria-pressed', String(profile?.handle === button.dataset.handle));
      }
      quickList.hidden = !shortcuts.some(button => !button.hidden);

      const missing = submitted !== null && !submitted.trim();
      field.setAttribute('aria-invalid', String(missing));
      byId('hint').textContent = missing ? 'Введите ник, например @yan.' : hint;
      byId('match').hidden = !profile;
      byId('feedback').hidden = Boolean(profile);
      const handle = profile?.handle || '';
      const name = profile?.name || '';
      byId('person-name').textContent = name || handle;
      byId('person-handle').textContent = name && name !== handle ? handle : '';
      byId('person-handle').hidden = !byId('person-handle').textContent;
      byId('person-about').textContent = profile?.about || '';
      byId('person-about').hidden = !profile?.about;
      updateLink(byId('open-profile'), profile && profileUrl(handle));
      updateLink(byId('open-dialog'), profile && handle !== viewer && K.directUrl(handle));

      if (profile) {
        const art = shortcuts.find(button => button.dataset.handle === handle)?.querySelector('.avatar');
        byId('result-avatar').style.setProperty('--avatar-color', art?.style.getPropertyValue('--avatar-color') || '#b8c4d4');
        byId('pet-use').setAttribute('href', art?.querySelector('use').getAttribute('href') || '#pet-frog');
        byId('result-count').textContent = '01';
        byId('announcement').textContent = 'Найден пользователь ' + handle + '.';
      } else {
        let title = 'Ожидание поиска';
        let detail = 'Введите полный ник и нажмите «Найти».';
        if (!viewer) {
          title = 'Требуется вход';
          detail = 'Войдите в аккаунт, чтобы найти собеседника.';
        } else if (missing) {
          title = 'Введите ник';
        } else if (submitted !== null) {
          title = 'Совпадений нет';
          detail = 'Проверьте полный ник, знак @ и регистр букв.';
        }
        byId('feedback-title').textContent = title;
        byId('feedback-text').textContent = detail;
        byId('result-count').textContent = submitted && !missing ? '00' : '—';
        byId('announcement').textContent = title + '. ' + detail;
      }
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      submitted = field.value;
      render();
      if (!field.disabled && !field.value.trim()) field.focus();
    });
    field.addEventListener('input', () => {
      submitted = null;
      render();
    });
    quickList.addEventListener('click', event => {
      const button = event.target.closest('button[data-handle]');
      if (!button || button.hidden || !K.me()) return;
      field.value = submitted = button.dataset.handle;
      render();
    });
    watch(render);
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (byId('share-panel')) setupProfile();
    if (byId('search-form') && byId('quick-list')) setupSearch();
  });
})();
