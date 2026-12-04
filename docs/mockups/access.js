(() => {
  "use strict";
  const K = window.Kvak ||= {};
  const page = location.pathname.split("/").pop();
  const isGroup = page === "group.html";
  const isChat = isGroup || page === "direct.html";
  let suspended = false;

  function mayRead(id, viewer) {
    if (!viewer || suspended || typeof id !== "string") return false;
    if (id.startsWith("g:") && id.length > 2) {
      const group = K.group?.(id.slice(2));
      return group?.id === id.slice(2) && group.members.includes(viewer);
    }
    if (id.startsWith("d:")) {
      return !!K.directs?.(viewer).some(pair =>
        pair.id === id && (pair.a === viewer || pair.b === viewer));
    }
    return false;
  }

  // List, history, send and queued deliveries all check the live domain records.
  K.canRead = id => mayRead(id, K.me?.());
  K.currentThread = () => update() === "active" ? thread : null;
  K.accessState = () => update();

  let state = null;
  let viewer = null;
  let thread = null;
  let directSearch = null;
  if (!isChat) return;

  const byId = id => document.getElementById(id);
  const actionSelector = [
    ":is(main, #chat-actions, .chat-actions) :is(button, input, select, textarea, summary, [role='button'])",
    "main a[href^='#']", "main a[href^='members.html']", "[data-chat-action]",
    "#composer", "#older", "#latest", "#incoming", "#send"
  ].join(", ");
  const restrictions = [];

  function restrict(node, property) {
    if (!node[property]) {
      node[property] = true;
      restrictions.push([node, property]);
    }
  }

  function releaseRestrictions() {
    for (const [node, property] of restrictions) node[property] = false;
    restrictions.length = 0;
  }

  function forgetContent() {
    // Keep the renderer's containers and their listeners for a later grant.
    const timeline = byId("timeline") || byId("transcript");
    for (const node of [timeline, byId("thread"), byId("roster"), byId("message-count"),
      byId("thread-count"), byId("member-count"), byId("announce"), byId("announcement"),
      byId("history-feedback")]) {
      if (node?.firstChild) node.replaceChildren();
    }
    const draft = byId("draft") || byId("message");
    if (draft) draft.value = "";
  }

  function showNotice() {
    const main = document.querySelector("main");
    if (!main) return;
    let notice = byId("notice");
    if (!notice) {
      notice = document.createElement("section");
      notice.id = "notice";
      notice.className = "notice panel";
      const workspace = main.querySelector(".workspace");
      if (workspace) workspace.before(notice);
      else main.prepend(notice);
    }
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
    notice.setAttribute("aria-atomic", "true");
    let title = notice.querySelector("h2");
    if (!title) {
      title = document.createElement("h2");
      title.className = "panel-head panel-title";
      notice.prepend(title);
    }
    if (!title.id) title.id = "notice-title";
    notice.setAttribute("aria-labelledby", title.id);
    let detail = notice.querySelector("p");
    if (!detail) {
      detail = document.createElement("p");
      detail.className = "tools-body";
      notice.append(detail);
    }
    const removed = state === "revoked";
    const heading = removed ? "Вас исключили из группы" : "Чат недоступен";
    const description = removed
      ? "Можно дочитать уже загруженные сообщения. Новые сообщения не поступают. Загрузка истории и отправка недоступны."
      : "Переписка по этой ссылке недоступна. Откройте свой список чатов.";
    if (title.textContent !== heading) title.textContent = heading;
    if (detail.textContent !== description) detail.textContent = description;
    notice.hidden = false;
  }

  function applyState() {
    if (state === "active") {
      releaseRestrictions();
      if (byId("notice")) byId("notice").hidden = true;
      return;
    }
    if (state === "denied") {
      forgetContent();
      const genericTitle = isGroup ? "Групповой чат" : "Личный диалог";
      for (const label of document.querySelectorAll("main .hero h1, .crumb span[aria-current='page'], .crumbs span[aria-current='page']")) {
        label.textContent = genericTitle;
      }
      document.title = genericTitle + " — квак";
      for (const node of document.querySelectorAll(".workspace, #transcript, #timeline, #thread, #composer")) {
        restrict(node, "hidden");
      }
    }
    // On removal leave the mounted message nodes, scroll position and profile links alone.
    for (const node of document.querySelectorAll(".roster, #shortcuts, .keyhint, #field-error")) {
      restrict(node, "hidden");
    }
    for (const control of document.querySelectorAll(actionSelector)) {
      restrict(control, "disabled" in control ? "disabled" : "inert");
    }
    showNotice();
  }

  function update(force = false) {
    if (!isChat) return "denied";
    const actor = suspended ? null : K.me?.() || null;
    let id = null;
    if (actor && isGroup) {
      const groups = new URLSearchParams(location.search).getAll("group");
      if (groups.length === 1 && groups[0]) id = "g:" + groups[0];
    } else if (actor) {
      // Register a valid pair on entry. Subsequent reads only consult current participants.
      const search = location.search;
      id = actor === viewer && directSearch === search && thread ? thread : K.currentDirect?.()?.id || null;
      directSearch = search;
    }
    const sameView = actor === viewer && id === thread;
    const wasOpen = sameView && (state === "active" || state === "revoked");
    let next = "denied";
    if (mayRead(id, actor)) next = "active";
    else if (actor && id && isGroup && wasOpen) next = "revoked";

    const previous = state;
    if (previous === next && sameView && !force) return state;
    viewer = actor;
    thread = id;
    state = next;
    if (previous !== null && !sameView && state === "active") forgetContent();
    applyState();
    if (previous !== null && previous !== next) window.dispatchEvent(new Event("kvak:access"));
    return state;
  }

  // Recheck at activation, including controls inserted after the last access event.
  function guardAction(event) {
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    if (!event.target.closest?.(actionSelector) || update() === "active") return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  for (const type of ["click", "submit", "keydown", "change"]) {
    window.addEventListener(type, guardAction, true);
  }
  for (const type of ["kvak:change", "storage", "focus", "popstate"]) {
    window.addEventListener(type, () => update());
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) update();
  });
  // A back/forward-cache restoration is a new visit. Drop the old viewer's grant on exit.
  window.addEventListener("pagehide", () => { suspended = true; update(); });
  window.addEventListener("pageshow", () => { suspended = false; update(true); });
  document.addEventListener("DOMContentLoaded", () => update(true), { once: true });
  update();
})();
