/* MAX & FITS <-> Trello sync. Shared by the desktop and mobile apps.
 * The sync core is pure: it works on {store, planned, state} and an api() function. */
(function () {
  "use strict";
  const WORKER = "https://max-fits-trello.m89099993056.workers.dev";
  const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  const LISTS = { today: "сегодня", tomorrow: "завтра", done: "сделано", inbox: "необходимо сделать", habits: "привычки" };
  const BACKLOG = ["необходимо сделать", "на этой неделе", "на следующей неделе", "мяч у меня"];

  const dayKey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const listKind = (list) => (list ? list.name.toLowerCase() : "");

  async function loadBoards(api, now) {
    const all = await api("GET", "/api/boards");
    const found = [];
    for (const shift of [0, 1]) {
      const d = new Date(now.getFullYear(), now.getMonth() + shift, 1);
      const wanted = MONTHS[d.getMonth()] + " " + d.getFullYear();
      const board = all.find((b) => b.name.toLowerCase().includes(wanted));
      if (!board) continue;
      const [lists, cards] = await Promise.all([api("GET", `/api/boards/${board.id}/lists`), api("GET", `/api/boards/${board.id}/cards`)]);
      const find = (part) => lists.find((l) => listKind(l).includes(part));
      found.push({ id: board.id, name: board.name, month: dayKey(d).slice(0, 7), lists, cards, find });
    }
    if (!found.length || found[0].month !== dayKey(now).slice(0, 7)) throw new Error("No Trello board for the current month");
    return found;
  }

  // Where a locally edited task should live in Trello.
  function target(boards, place, today) {
    const board = (place !== "planner" && boards.find((b) => b.month === place.slice(0, 7))) || boards[0];
    let list = board.find(LISTS.inbox), due = null;
    if (place === dayKey(today)) list = board.find(LISTS.today) || list;
    else if (place === dayKey(addDays(today, 1))) list = board.find(LISTS.tomorrow) || list;
    else if (place !== "planner") { const d = fromKey(place); d.setHours(9); due = d.toISOString(); }
    if (!list) throw new Error(`Board "${board.name}" has no "Необходимо сделать" list`);
    return { board, list, due };
  }

  // Where a Trello card should appear in the app: a day key, "planner", or null (not shown).
  function placeOf(card, list, today) {
    const kind = listKind(list);
    if (kind.includes(LISTS.done) || kind.includes(LISTS.habits)) return null;
    if (card.due) return dayKey(new Date(card.due));
    if (kind.includes(LISTS.today)) return dayKey(today);
    if (kind.includes(LISTS.tomorrow)) return dayKey(addDays(today, 1));
    return BACKLOG.some((part) => kind.includes(part)) ? "planner" : null;
  }

  const entries = (store, planned) => [
    ...Object.entries(store).flatMap(([place, day]) => (day.tasks || []).map((task) => ({ task, place }))),
    ...planned.map((task) => ({ task, place: "planner" })),
  ];

  // Only things created after connecting are sent to Trello: history and default tasks stay local.
  const isNew = (task, place, state) => {
    if (place === "planner") return !task.local;
    const m = /^task-(\d{12,})$/.exec(task.id || "");
    return !!m && Number(m[1]) >= state.since;
  };

  async function push(api, boards, ctx, today) {
    for (const { task, place } of entries(ctx.store, ctx.planned)) {
      if (!task.trelloId) {
        if (!isNew(task, place, ctx.state)) continue;
        const to = target(boards, place, today);
        const body = { name: task.t, idList: to.list.id };
        if (to.due) body.due = to.due;
        const card = await api("POST", "/api/cards", body);
        Object.assign(task, { trelloId: card.id, trelloBoard: to.board.id, syncedDone: false, syncedPlace: place });
        // The snapshot was taken before this card existed; without it the pull would drop the task.
        to.board.cards.push({ id: card.id, name: task.t, idList: to.list.id, due: to.due, dueComplete: false });
        ctx.persist();
      }
      const patch = {};
      const done = !!task.done;
      if (done !== !!task.syncedDone) {
        const to = target(boards, place, today);
        const list = done ? to.board.find(LISTS.done) : to.list;
        patch.dueComplete = done;
        if (list) patch.idList = list.id;
      } else if (!done && task.syncedPlace !== place) {
        const to = target(boards, place, today);
        patch.idList = to.list.id;
        patch.due = to.due;
      }
      if (!Object.keys(patch).length) continue;
      try {
        await api("PATCH", `/api/cards/${task.trelloId}`, patch);
      } catch (e) {
        if (!/Trello error 404/.test(e.message)) throw e; // card was deleted in Trello
      }
      Object.assign(task, { syncedDone: done, syncedPlace: place });
      // Reflect the change in the already fetched snapshot so the pull below does not undo it.
      for (const b of boards) {
        const card = b.cards.find((c) => c.id === task.trelloId);
        if (card) Object.assign(card, patch);
      }
      ctx.persist();
    }
  }

  function removeTask(ctx, task, place) {
    const arr = place === "planner" ? ctx.planned : ctx.store[place].tasks;
    const i = arr.indexOf(task);
    if (i >= 0) arr.splice(i, 1);
  }

  function insertTask(ctx, task, place) {
    if (place === "planner") ctx.planned.push(task);
    else (ctx.store[place] || (ctx.store[place] = ctx.newDay())).tasks.push(task);
  }

  function pull(boards, ctx, today) {
    const cards = new Map();
    for (const b of boards) for (const card of b.cards) cards.set(card.id, { card, board: b, list: b.lists.find((l) => l.id === card.idList) });
    const boardIds = new Set(boards.map((b) => b.id));
    const seen = new Set();
    for (const { task, place } of entries(ctx.store, ctx.planned)) {
      if (!task.trelloId) continue;
      if (seen.has(task.trelloId)) { removeTask(ctx, task, place); continue; }
      seen.add(task.trelloId);
      const hit = cards.get(task.trelloId);
      if (!hit) {
        // Archived or deleted in Trello. Finished tasks stay as history.
        if (boardIds.has(task.trelloBoard) && !task.done) removeTask(ctx, task, place);
        continue;
      }
      if (!!task.done !== !!task.syncedDone) continue; // local change still waiting to be sent
      const done = hit.card.dueComplete || listKind(hit.list).includes(LISTS.done);
      task.t = hit.card.name;
      task.trelloBoard = hit.board.id;
      task.done = task.syncedDone = done;
      if (done) continue;
      const next = placeOf(hit.card, hit.list, today);
      if (next === null) { removeTask(ctx, task, place); continue; }
      if (next !== place) { removeTask(ctx, task, place); insertTask(ctx, task, next); }
      task.syncedPlace = next;
    }
    for (const [id, { card, board, list }] of cards) {
      if (seen.has(id) || ctx.state.dismissed.includes(id) || card.dueComplete) continue;
      const place = placeOf(card, list, today);
      if (place === null) continue;
      const task = { t: card.name, trelloId: id, trelloBoard: board.id, syncedPlace: place, syncedDone: false, source: "trello", sourceLabel: list.name };
      if (place !== "planner") Object.assign(task, { id: "trello-" + id, tag: "Trello", done: false, elapsedSec: 0 });
      insertTask(ctx, task, place);
    }
  }

  // Habits live in their own list: a card per habit per month, a check item per day.
  async function syncHabits(api, board, ctx, today) {
    let list = board.find(LISTS.habits);
    if (!list) list = await api("POST", `/api/boards/${board.id}/lists`, { name: "🔁 Привычки" });
    const checklists = await api("GET", `/api/boards/${board.id}/checklists`);
    const month = dayKey(today).slice(0, 7);
    const length = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const pause = ctx.pause || (async () => {}); // Trello limits requests per 10 seconds
    let index = 0;
    for (const [id, title] of ctx.habits) {
      index++;
      const tag = "habit:" + id;
      let card = board.cards.find((c) => c.idList === list.id && c.desc === tag);
      if (!card) { await pause(); card = await api("POST", "/api/cards", { idList: list.id, name: title, desc: tag }); }
      let checklist = checklists.find((c) => c.idCard === card.id);
      if (!checklist) { await pause(); checklist = { ...(await api("POST", `/api/cards/${card.id}/checklists`, { name: "Дни" })), checkItems: [] }; }
      const items = new Map(checklist.checkItems.map((i) => [Number(i.name), i]));
      for (let day = 1; day <= length; day++) {
        if (items.has(day)) continue;
        if (ctx.progress) ctx.progress(`Setting up habits ${index}/${ctx.habits.length}`);
        await pause();
        items.set(day, await api("POST", `/api/checklists/${checklist.id}/items`, { name: String(day).padStart(2, "0") }));
      }
      const synced = ctx.state.habits || (ctx.state.habits = {});
      for (let day = 1; day <= length; day++) {
        const date = month + "-" + String(day).padStart(2, "0"), key = date + "|" + id, item = items.get(day);
        const local = !!ctx.store[date]?.habits?.[id], known = !!synced[key], remote = item.state === "complete";
        if (local !== known) {
          if (local !== remote) { await pause(); await api("PATCH", `/api/cards/${card.id}/items/${item.id}`, { done: local }); }
          synced[key] = local;
        } else if (remote !== local) {
          const entry = ctx.store[date] || (ctx.store[date] = ctx.newDay());
          (entry.habits || (entry.habits = {}))[id] = remote;
          synced[key] = remote;
        }
      }
    }
    ctx.persist();
  }

  async function syncOnce(api, ctx, now) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const boards = await loadBoards(api, now);
    await push(api, boards, ctx, today);
    pull(boards, ctx, today);
    ctx.persist();
    if (ctx.habits) await syncHabits(api, boards[0], ctx, today);
    return boards[0].name;
  }

  if (typeof module !== "undefined") { module.exports = { syncOnce, dayKey }; return; }

  /* ---------- browser wiring ---------- */
  const PASS = "maxfit-trello-pass", STATE = "maxfit-trello-state";
  const readState = () => { try { return JSON.parse(localStorage.getItem(STATE)) || null; } catch { return null; } };
  let state = readState() || { since: 0, dismissed: [] };
  const writeState = () => localStorage.setItem(STATE, JSON.stringify(state));

  async function api(method, path, body) {
    const headers = { authorization: "Bearer " + localStorage.getItem(PASS) };
    if (body) headers["content-type"] = "application/json";
    const r = await fetch(WORKER + path, { method, headers, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || "HTTP " + r.status), { status: r.status });
    return data;
  }

  const localSave = save;
  let running = false, again = false, timer = 0;

  function status(text) {
    const el = document.getElementById("trelloStatus");
    if (el) el.textContent = text;
    document.querySelectorAll("#trelloBtn,#trelloBtn2").forEach((b) => (b.textContent = localStorage.getItem(PASS) ? "Sync Trello" : "Connect Trello"));
  }

  async function sync(manual) {
    if (!localStorage.getItem(PASS)) return status("Not connected");
    if (running) { again = true; return; }
    running = true;
    status("Syncing…");
    const view = () => JSON.stringify([store, plannedTasks]);
    const before = view();
    try {
      const board = await syncOnce(api, { store, planned: plannedTasks, state, persist: () => { localSave(); writeState(); }, habits: habits.map((h) => [h[0], h[1]]), progress: status, pause: () => new Promise((r) => setTimeout(r, 150)), newDay: () => ({ habits: {}, tasks: defaults.map((x) => ({ ...x })) }) }, new Date());
      status("Synced " + new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }));
      if (manual) toast("Synced with " + board);
    } catch (e) {
      if (e.status === 401) localStorage.removeItem(PASS);
      status(e.status === 401 ? "Wrong password" : "Sync error");
      toast("Trello: " + e.message);
    }
    running = false;
    writeState();
    if (view() !== before) render();
    if (again) { again = false; schedule(); }
  }

  const schedule = () => { clearTimeout(timer); timer = setTimeout(sync, 1500); };

  function askPassword() {
    const dialog = document.createElement("dialog");
    dialog.innerHTML = '<form method="dialog" style="display:grid;gap:10px;min-width:240px"><strong>Connect Trello</strong><label>App password<br><input type="password" autocomplete="current-password" style="width:100%;font-size:16px;padding:8px"></label><button class="btn primary" value="ok">Connect</button><button class="btn" value="" formnovalidate>Cancel</button></form>';
    document.body.appendChild(dialog);
    dialog.addEventListener("close", () => {
      const value = dialog.querySelector("input").value;
      if (dialog.returnValue === "ok" && value) {
        localStorage.setItem(PASS, value);
        if (!state.since) {
          state.since = Date.now();
          plannedTasks.forEach((p) => { if (!p.trelloId) p.local = true; });
          localSave();
          writeState();
        }
        sync(true);
      }
      dialog.remove();
    });
    dialog.showModal();
  }

  save = function () { localSave(); schedule(); };

  // A linked planner item removed by the user must not be imported again.
  document.addEventListener("click", (e) => {
    const button = e.target.closest && e.target.closest("[data-remove-planned]");
    const item = button && plannedTasks[+button.dataset.removePlanned];
    if (item && item.trelloId) { state.dismissed.push(item.trelloId); writeState(); }
  }, true);

  document.querySelectorAll("#trelloBtn,#trelloBtn2").forEach((b) => (b.onclick = () => (localStorage.getItem(PASS) ? sync(true) : askPassword())));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden) sync(); }, 60000);
  status("Not connected");
  sync();
})();
