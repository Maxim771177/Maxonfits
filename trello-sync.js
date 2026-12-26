/* MAX & FITS <-> Trello sync. Shared by the desktop and mobile apps.
 * The sync core is pure: it works on {store, planned, state} and an api() function. */
(function () {
  "use strict";
  const WORKER = "https://max-fits-trello.m89099993056.workers.dev";
  const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  const MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  // English list names mean the same as the Russian ones.
  const ALIASES = { today: "сегодня", tomorrow: "завтра", done: "сделано", "this week": "на этой неделе", "next week": "на следующей неделе", "to do": "необходимо сделать", "waiting on me": "мяч у меня", habits: "привычки" };
  const LISTS = { today: "сегодня", tomorrow: "завтра", done: "сделано", week: "на этой неделе", inbox: "необходимо сделать", habits: "привычки" };
  const BACKLOG = ["необходимо сделать", "на этой неделе", "на следующей неделе", "мяч у меня"];

  const dayKey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const listKind = (list) => {
    const name = list ? list.name.toLowerCase() : "";
    return ALIASES[name.replace(/^[^a-zа-яё]+/, "").trim()] || name;
  };

  const CATEGORIES = ["Work With Me 1", "Work With Me 2", "Study With Me 1", "Study With Me 2", "Max and Rise", "Finance", "Health", "Family", "Self-development", "Other"];
  function guessCategory(name) {
    const m = /(work|study) with me\s*#?([12])?/i.exec(name);
    if (m) return (m[1].toLowerCase() === "work" ? "Work" : "Study") + " With Me " + (m[2] || "1");
    return /max (and|&) rise|\bLR\b|личностн/i.test(name) ? "Max and Rise" : "";
  }
  function defaultWhy(cat) {
    if (/With Me/.test(cat)) return "Money: monetizing my YouTube channels";
    return cat === "Max and Rise" ? "Mission: personal growth, for the soul" : "";
  }
  const meta = (task) => JSON.stringify([task.why || "", task.cat || "", ...(task.added ? [1] : [])]);
  function readMeta(desc) {
    const line = (label) => (new RegExp("^" + label + ": *(.*)$", "m").exec(desc || "") || [])[1] || "";
    return { why: line("Why"), cat: line("Category"), added: line("My Day") === "yes" };
  }
  function writeMeta(desc, task) {
    const rest = (desc || "").split("\n").filter((l) => !/^(Why|Category|My Day):/.test(l)).join("\n").trim();
    return [rest, task.why && "Why: " + task.why, task.cat && "Category: " + task.cat, task.added && "My Day: yes"].filter(Boolean).join("\n");
  }

  const DEMO = ["Plan the day's top 3 outcomes", "Move one important project forward"];
  const isDefault = (task) => /^task-\d{4}-/.test(task.id || "");

  // A Trello card planned for a day is only a suggestion until it is added to My Day.
  const inMyDay = (task) => !!(task.added || task.done || task.source !== "trello");

  // Unfinished tasks from the last week move to today and keep the date they were planned for.
  function carryOver(store, today, newDay) {
    let moved = 0;
    const now = dayKey(today), oldest = dayKey(addDays(today, -7));
    // Demo tasks the first version put on every day; finished ones stay as history.
    for (const day of Object.values(store)) {
      if (!day.tasks) continue;
      const kept = day.tasks.filter((t) => t.done || t.trelloId || !isDefault(t) || !DEMO.includes(t.t));
      moved += day.tasks.length - kept.length;
      day.tasks = kept;
    }
    for (const [date, day] of Object.entries(store)) {
      if (date >= now || date < oldest || !day.tasks) continue;
      for (const task of day.tasks.filter((t) => !t.done && !isDefault(t))) {
        day.tasks.splice(day.tasks.indexOf(task), 1);
        task.carriedFrom = task.carriedFrom || date;
        delete task.startedAt;
        (store[now] || (store[now] = newDay())).tasks.unshift(task);
        moved++;
      }
    }
    return moved;
  }

  async function loadBoards(api, now) {
    const all = await api("GET", "/api/boards");
    const found = [];
    for (const shift of [0, 1]) {
      const d = new Date(now.getFullYear(), now.getMonth() + shift, 1);
      const wanted = [MONTHS, MONTHS_EN].map((names) => names[d.getMonth()] + " " + d.getFullYear());
      const board = all.find((b) => wanted.some((w) => b.name.toLowerCase().includes(w)));
      if (!board) continue;
      const [lists, cards] = await Promise.all([api("GET", `/api/boards/${board.id}/lists`), api("GET", `/api/boards/${board.id}/cards`)]);
      const find = (part) => lists.find((l) => listKind(l).includes(part));
      found.push({ id: board.id, name: board.name, month: dayKey(d).slice(0, 7), lists, cards, find });
    }
    if (!found.length || found[0].month !== dayKey(now).slice(0, 7)) throw new Error("No Trello board for the current month");
    return found;
  }

  // Where a locally edited task should live in Trello.
  function target(boards, place, today, bucket) {
    const board = (place !== "planner" && boards.find((b) => b.month === place.slice(0, 7))) || boards[0];
    let list = board.find(LISTS.inbox), due = null;
    if (place === "planner" && bucket !== "later") list = board.find(bucket === "next" ? "на следующей неделе" : LISTS.week) || list;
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
    if (kind.includes(LISTS.week) || kind.includes("на следующей неделе")) return "planner"; // weekly work is never "today" by itself
    if (card.due) {
      const due = dayKey(new Date(card.due));
      if (due >= dayKey(today)) return due;
      // Overdue: only day lists follow you to today, goals and ideas do not.
      if (kind.includes(LISTS.today) || kind.includes(LISTS.tomorrow)) return dayKey(today);
      return BACKLOG.some((part) => kind.includes(part)) ? "planner" : null;
    }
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
        if (place === "planner" && !task.bucket) task.bucket = "week";
        task.cat = task.cat || guessCategory(task.t);
        if (place !== "planner" && task.source !== "trello") task.added = true;
        const to = target(boards, place, today, task.bucket);
        const body = { name: task.t, idList: to.list.id };
        if (to.due) body.due = to.due;
        const desc = writeMeta("", task);
        if (desc) body.desc = desc;
        const card = await api("POST", "/api/cards", body);
        Object.assign(task, { trelloId: card.id, trelloBoard: to.board.id, syncedDone: false, syncedPlace: place, syncedBucket: task.bucket, syncedMeta: meta(task) });
        // The snapshot was taken before this card existed; without it the pull would drop the task.
        to.board.cards.push({ id: card.id, name: task.t, idList: to.list.id, due: to.due, desc, dueComplete: false });
        ctx.persist();
      }
      const patch = {};
      const done = !!task.done;
      if (done !== !!task.syncedDone) {
        const to = target(boards, place, today);
        const list = done ? to.board.find(LISTS.done) : to.list;
        patch.dueComplete = done;
        if (list) patch.idList = list.id;
      } else if (!done && (task.syncedPlace !== place || (place === "planner" && task.bucket !== task.syncedBucket))) {
        const snap = boards.flatMap((x) => x.cards.map((card) => ({ card, list: x.lists.find((l) => l.id === card.idList) }))).find((x) => x.card.id === task.trelloId);
        // Finished elsewhere: a stale copy on this device must not reopen it.
        if (!snap || (!snap.card.dueComplete && !listKind(snap.list).includes(LISTS.done))) {
          const to = target(boards, place, today, task.bucket);
          patch.idList = to.list.id;
          patch.due = task.carriedFrom && place === dayKey(today) ? target(boards, task.carriedFrom, fromKey("2000-01-01")).due : to.due;
        }
      }
      if (task.syncedMeta !== undefined && meta(task) !== task.syncedMeta) {
        const card = boards.flatMap((x) => x.cards).find((c) => c.id === task.trelloId);
        if (card) patch.desc = writeMeta(card.desc, task);
        task.syncedMeta = meta(task);
      }
      if (!Object.keys(patch).length) continue;
      try {
        await api("PATCH", `/api/cards/${task.trelloId}`, patch);
      } catch (e) {
        if (!/Trello error 404/.test(e.message)) throw e; // card was deleted in Trello
      }
      Object.assign(task, { syncedDone: done, syncedPlace: place, syncedBucket: task.bucket });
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
    else {
      if (!task.id) Object.assign(task, { id: "trello-" + task.trelloId, tag: "Trello", done: false, elapsedSec: 0 });
      (ctx.store[place] || (ctx.store[place] = ctx.newDay())).tasks.push(task);
    }
  }

  function annotate(task, card) {
    const found = readMeta(card.desc);
    task.cat = found.cat || guessCategory(card.name);
    task.why = found.why;
    task.added = found.added;
    task.syncedMeta = meta(task);
  }

  function bucketize(task, card, list, place, today) {
    if (place === "planner") {
      task.bucket = task.syncedBucket = listKind(list).includes(LISTS.week) ? "week" : "later";
      task.due = card.due || null;
    } else if (card.due && dayKey(new Date(card.due)) < dayKey(today) && place === dayKey(today)) task.carriedFrom = dayKey(new Date(card.due));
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
      if (task.syncedMeta === undefined || meta(task) === task.syncedMeta) annotate(task, hit.card);
      task.trelloBoard = hit.board.id;
      task.done = task.syncedDone = done;
      if (done) {
        // Finished outside My Day: it belongs to its own date, not to today's score.
        const home = hit.card.due && dayKey(new Date(hit.card.due));
        if (task.source === "trello" && !task.added && place !== "planner" && home && home < place) {
          removeTask(ctx, task, place);
          delete task.carriedFrom;
          task.syncedPlace = home;
          insertTask(ctx, task, home);
        }
        continue;
      }
      const next = placeOf(hit.card, hit.list, today);
      if (next === null) { removeTask(ctx, task, place); continue; }
      if (next !== place) { removeTask(ctx, task, place); insertTask(ctx, task, next); }
      task.syncedPlace = next;
      bucketize(task, hit.card, hit.list, next, today);
    }
    for (const [id, { card, board, list }] of cards) {
      if (seen.has(id) || ctx.state.dismissed.includes(id) || card.dueComplete) continue;
      const place = placeOf(card, list, today);
      if (place === null) continue;
      const task = { t: card.name, trelloId: id, trelloBoard: board.id, syncedPlace: place, syncedDone: false, source: "trello", sourceLabel: list.name };
      if (place !== "planner") Object.assign(task, { id: "trello-" + id, tag: "Trello", done: false, elapsedSec: 0 });
      annotate(task, card);
      bucketize(task, card, list, place, today);
      insertTask(ctx, task, place);
    }
  }

  // Habits live in their own list: a card per habit per month, a check item per day.
  async function syncHabits(api, board, ctx, today) {
    let list = board.find(LISTS.habits);
    if (!list) list = await api("POST", `/api/boards/${board.id}/lists`, { name: "🔁 Habits" });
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
      if (!checklist) { await pause(); checklist = { ...(await api("POST", `/api/cards/${card.id}/checklists`, { name: "Days" })), checkItems: [] }; }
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
    carryOver(ctx.store, today, ctx.newDay);
    await push(api, boards, ctx, today);
    pull(boards, ctx, today);
    ctx.persist();
    if (ctx.pulled) ctx.pulled(); // show tasks now: setting up habits takes a while
    if (ctx.habits) await syncHabits(api, boards[0], ctx, today);
    return boards[0].name;
  }

  if (typeof module !== "undefined") { module.exports = { syncOnce, dayKey, carryOver, guessCategory, inMyDay }; return; }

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
    const day = document.getElementById("trelloBtnDay");
    if (day) day.textContent = !localStorage.getItem(PASS) ? (text === "Wrong password" ? "Wrong password · tap" : "Connect Trello") : /^Synced/.test(text) ? "✓ " + text : text;
  }

  async function sync(manual) {
    if (!localStorage.getItem(PASS)) return status("Not connected");
    if (running) { again = true; return; }
    running = true;
    status("Syncing…");
    const view = () => JSON.stringify([store, plannedTasks]);
    const before = view();
    try {
      const board = await syncOnce(api, { store, planned: plannedTasks, state, persist: () => { localSave(); writeState(); }, habits: habits.map((h) => [h[0], h[1]]), progress: status, pulled: () => view() !== before && render(), pause: () => new Promise((r) => setTimeout(r, 150)), newDay: () => ({ habits: {}, tasks: defaults.map((x) => ({ ...x })) }) }, new Date());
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

  // The password is checked before it is saved, so a wrong one is reported right in the dialog.
  async function checkPassword(value) {
    let r;
    try {
      r = await fetch(WORKER + "/api/status", { headers: { authorization: "Bearer " + value } });
    } catch {
      return "Cannot reach the server. Check the internet connection or VPN.";
    }
    if (r.ok) return "";
    if (r.status === 401) return "Wrong password. Try again.";
    const data = await r.json().catch(() => ({}));
    return "Server error: " + (data.error || "HTTP " + r.status);
  }

  function askPassword() {
    const dialog = document.createElement("dialog");
    dialog.innerHTML = '<form style="display:grid;gap:10px;min-width:240px;max-width:300px"><strong>Connect Trello</strong><label>App password<br><input type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" style="width:100%;font-size:16px;padding:8px"></label><label style="font-size:13px"><input type="checkbox"> Show password</label><div role="alert" style="font-size:13px;font-weight:700;color:#d92d20"></div><button class="btn primary" type="submit">Connect</button><button class="btn" type="button">Cancel</button></form>';
    document.body.appendChild(dialog);
    const form = dialog.querySelector("form"), input = form.querySelector("input"), show = form.querySelector("[type=checkbox]"), note = form.querySelector("[role=alert]"), ok = form.querySelector("[type=submit]");
    show.onchange = () => (input.type = show.checked ? "text" : "password");
    form.querySelector("[type=button]").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove());
    form.onsubmit = async (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) return (note.textContent = "Type the password.");
      ok.disabled = true;
      note.textContent = "Checking…";
      const error = await checkPassword(value);
      ok.disabled = false;
      if (error) return (note.textContent = error);
      if (!dialog.open) return; // cancelled while checking
      localStorage.setItem(PASS, value);
      if (!state.since) {
        state.since = Date.now();
        plannedTasks.forEach((p) => { if (!p.trelloId) p.local = true; });
        localSave();
        writeState();
      }
      dialog.close();
      sync(true);
    };
    dialog.showModal();
  }

  save = function () { localSave(); schedule(); };

  const newDay = () => ({ habits: {}, tasks: defaults.map((x) => ({ ...x })) });
  const shortDate = (k) => fromKey(k).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text) n.textContent = text; return n; };
  const chip = (label, onclick) => { const b = el("button", "mf-chip", label); b.type = "button"; b.onclick = onclick; return b; };
  const changed = () => { save(); render(); };

  const style = document.createElement("style");
  style.textContent = ".mf-why{font-size:12px;opacity:.75;margin-bottom:2px}.mf-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.mf-chip{font:inherit;font-size:12px;padding:4px 10px;border-radius:99px;border:1px solid #9bd8cc;background:transparent;color:inherit;cursor:pointer}.mf-overdue{box-shadow:inset 4px 0 0 #d92d20}.mf-overdue .taskname,.mf-red{color:#d92d20}.mf-date{position:relative;overflow:hidden}html body .mf-date input{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;margin:0!important;opacity:0!important;font-size:16px!important;border-radius:0!important}.mf-date input::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:auto;height:auto;cursor:pointer}.mf-group{font-weight:700;margin:14px 0 6px}.mf-item{padding:10px 0;border-bottom:1px solid rgba(128,128,128,.2)}dialog{border:1px solid #9bd8cc;border-radius:14px}html body #day .card.mf-planner{background:#fff!important;color:#10231f!important;border:1px solid #9bd8cc!important}html body #day .card.mf-planner h2,html body #day .card.mf-planner p,html body #day .card.mf-planner .muted,html body #day .card.mf-planner .mf-why,html body #day .card.mf-planner .mf-group,html body #day .card.mf-planner .taskname,html body #day .card.mf-planner .mf-chip{color:#10231f!important}html body #day .card.mf-planner .mf-overdue .taskname,html body #day .card.mf-planner .mf-red{color:#d92d20!important}#day .day-columns{grid-template-columns:minmax(0,1fr)!important}.mf-mine{margin-top:18px;border-top:1px solid rgba(128,128,128,.2);padding-top:14px}#trelloBtnDay{display:block;margin-top:8px;font-size:12px;padding:4px 10px}";
  document.head.appendChild(style);

  // Move a task between a day and the planner without losing its Trello card or timer.
  function toDay(item, from, date, done) {
    from.splice(from.indexOf(item), 1);
    if (!item.id) Object.assign(item, { id: "task-" + Date.now(), tag: "Planned", done: false, elapsedSec: 0 });
    delete item.carriedFrom;
    item.added = true;
    if (done) item.done = true;
    (store[date] || (store[date] = newDay())).tasks.unshift(item);
    changed();
  }
  function toPlanner(item, from, bucket) {
    from.splice(from.indexOf(item), 1);
    stopTaskTimer(item);
    delete item.carriedFrom;
    item.added = false;
    item.bucket = bucket;
    plannedTasks.push(item);
    changed();
  }
  function datePick(item, from) {
    const box = el("label", "mf-chip mf-date", "📅 Move"), input = el("input", "");
    input.type = "date";
    input.min = dayKey(new Date());
    input.setAttribute("aria-label", "Move to a date");
    input.onchange = () => input.value && toDay(item, from, input.value);
    box.append(input);
    return box;
  }
  function editMeta(item) {
    const dialog = document.createElement("dialog");
    dialog.innerHTML = '<form method="dialog" style="display:grid;gap:10px;min-width:260px"><label>Why do I need this?<br><input name="why" style="width:100%;font-size:16px;padding:8px"></label><label>Category<br><select name="cat" style="width:100%;font-size:16px;padding:8px"><option value="">—</option></select></label><button class="btn primary" value="ok">Save</button><button class="btn" value="">Cancel</button></form>';
    const why = dialog.querySelector("input"), cat = dialog.querySelector("select");
    CATEGORIES.forEach((c) => cat.add(new Option(c, c)));
    why.value = item.why || "";
    cat.value = item.cat || guessCategory(item.t);
    document.body.appendChild(dialog);
    dialog.addEventListener("close", () => {
      if (dialog.returnValue === "ok") { item.why = why.value.trim(); item.cat = cat.value; changed(); }
      dialog.remove();
    });
    dialog.showModal();
  }
  function whyLine(item) {
    const cat = item.cat || guessCategory(item.t);
    const why = item.why || defaultWhy(cat);
    return el("div", "mf-why", [cat, why || "Why? Tap ✎"].filter(Boolean).join(" · "));
  }

  function decorateDay() {
    const day = store[dayKey(selected)];
    if (!day) return;
    document.querySelectorAll("#dayTasks .task").forEach((row) => {
      const id = row.querySelector("[data-timer]")?.dataset.timer;
      const item = day.tasks.find((t) => t.id === id);
      const main = row.querySelector(".task-main");
      if (!item || !main) return;
      main.prepend(whyLine(item));
      const late = !item.done && (item.carriedFrom || dayKey(selected) < dayKey(new Date()));
      if (late) {
        row.classList.add("mf-overdue");
        main.append(el("div", "mf-why mf-red", "Not done · planned for " + shortDate(item.carriedFrom || dayKey(selected))));
      }
      const actions = el("div", "mf-actions");
      actions.append(chip("✎ Why", () => editMeta(item)), chip("→ This week", () => toPlanner(item, day.tasks, "week")), datePick(item, day.tasks));
      main.append(actions);
    });
  }

  function row(item, buttons) {
    const box = el("div", "mf-item");
    const late = !item.done && item.carriedFrom;
    if (late) box.classList.add("mf-overdue");
    box.append(whyLine(item), el("div", "taskname", item.t));
    if (late) box.append(el("div", "mf-why mf-red", "Not done · planned for " + shortDate(item.carriedFrom)));
    const actions = el("div", "mf-actions");
    actions.append(...buttons);
    box.append(actions);
    return box;
  }

  renderPlanner = function () {
    const host = document.getElementById("plannedTasks");
    if (!host) return;
    host.textContent = "";
    const day = store[dayKey(selected)];
    const daily = day ? day.tasks.filter((t) => !inMyDay(t)) : [];
    const weekly = plannedTasks.filter((t) => t.bucket === "week");
    const group = (title, items, empty, buttons) => {
      host.append(el("div", "mf-group", title + " · " + items.length));
      if (!items.length) host.append(el("div", "mf-why", empty));
      items.forEach((item) => host.append(row(item, buttons(item))));
    };
    const off = !localStorage.getItem(PASS) && "Trello is not connected on this device. Tap Connect Trello.";
    // The week runs from Monday to Sunday.
    const monday = addDays(selected, -((selected.getDay() + 6) % 7));
    const range = shortDate(dayKey(monday)) + " – " + shortDate(dayKey(addDays(monday, 6)));
    group("Daily tasks", daily, off || "No tasks for this day.", (item) => [
      chip("Add to My Day", () => { item.added = true; changed(); }),
      datePick(item, day.tasks),
      chip("✓ Done", () => { item.added = item.done = true; stopTaskTimer(item); changed(); }),
      chip("✎ Why", () => editMeta(item))]);
    group("Week tasks (" + range + ")", weekly, off || "No tasks for this week.", (item) => [
      chip("Add to My Day", () => toDay(item, plannedTasks, dayKey(selected))),
      datePick(item, plannedTasks),
      chip("Next week", () => { item.bucket = "next"; changed(); toast("Moved to next week"); }),
      chip("✓ Done", () => toDay(item, plannedTasks, dayKey(new Date()), true)),
      chip("✎ Why", () => editMeta(item))]);
  };

  // One card on top (habits and my tasks), Trello suggestions below it.
  function arrange() {
    const top = document.getElementById("habitList")?.closest(".card");
    const list = document.getElementById("dayTasks");
    const bottom = document.getElementById("plannedTasks")?.closest(".card");
    if (!top || !list || !bottom) return;
    const old = list.closest(".card");
    const head = old.querySelector(".sectionhead");
    head.querySelector("h2").textContent = "My tasks";
    head.classList.add("mf-mine");
    top.append(head, list, old.querySelector(".task-create"));
    old.remove();
    bottom.classList.add("mf-planner");
    bottom.querySelector("h2").textContent = "Tasks";
    bottom.querySelectorAll(".pill, p.muted, .inputrow").forEach((n) => (n.style.display = "none"));
  }
  arrange();
  const baseRender = render;
  render = function () {
    carryOver(store, new Date(new Date().setHours(0, 0, 0, 0)), newDay) && localSave();
    // The page draws and counts only My Day; suggestions go after it, so row indexes stay right.
    const days = Object.values(store).filter((d) => d.tasks).map((d) => [d, d.tasks]);
    days.forEach(([d, tasks]) => (d.tasks = tasks.filter(inMyDay)));
    try {
      baseRender();
    } finally {
      days.forEach(([d, tasks]) => (d.tasks = [...d.tasks, ...tasks.filter((t) => !inMyDay(t))]));
    }
    renderPlanner();
    decorateDay();
  };
  render();

  document.querySelectorAll("#trelloBtn,#trelloBtn2,#trelloBtnDay").forEach((b) => (b.onclick = () => (localStorage.getItem(PASS) ? sync(true) : askPassword())));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden) sync(); }, 60000);
  status("Not connected");
  sync();
})();
