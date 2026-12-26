const { test, expect } = require("bun:test");
const { syncOnce, dayKey, inMyDay } = require("./trello-sync.js");

const NOW = new Date(2026, 11, 26, 12);
const names = ["📥 Необходимо сделать", "🎯 Главные цели месяца", "🔥 Сегодня", "⏰ Завтра", "✅ Сделано"];
function fake(cards = []) {
  const lists = names.map((name, i) => ({ id: "list" + i, name }));
  const writes = [];
  const api = async (method, path, body) => {
    if (path === "/api/boards") return [{ id: "board12", name: "🎄 Декабрь 2026" }];
    if (path.endsWith("/lists")) return lists;
    if (method === "GET") return structuredClone(cards);
    writes.push([method, path, body]);
    if (method === "POST") { const c = { id: "new" + cards.length, due: null, dueComplete: false, ...body }; cards.push(c); return c; }
    const c = cards.find((c) => path.endsWith(c.id)); Object.assign(c, body); return c;
  };
  return { api, cards, writes };
}
const context = (over = {}) => ({ store: {}, planned: [], state: { since: NOW.getTime() - 1000, dismissed: [] }, persist() {}, newDay: () => ({ habits: {}, tasks: [] }), ...over });
const card = (id, list, extra = {}) => ({ id, name: id, idList: "list" + list, due: null, dueComplete: false, ...extra });
const today = dayKey(NOW);

test("import: lists and due dates land on the right day, no duplicates on repeat", async () => {
  const t = fake([card("inbox", 0), card("goal", 1), card("now", 2), card("tmr", 3), card("old", 4), card("dated", 0, { due: new Date(2026, 11, 30, 9).toISOString() })]);
  const ctx = context();
  await syncOnce(t.api, ctx, NOW);
  await syncOnce(t.api, ctx, NOW);
  expect(ctx.store[today].tasks.map((x) => x.t)).toEqual(["now"]);
  expect(ctx.store["2026-12-27"].tasks.map((x) => x.t)).toEqual(["tmr"]);
  expect(ctx.store["2026-12-30"].tasks.map((x) => x.t)).toEqual(["dated"]);
  expect(ctx.planned.map((x) => x.t)).toEqual(["inbox"]);
  expect(t.writes).toEqual([]);
});
test("new app task is created once; default and old tasks are not sent", async () => {
  const t = fake();
  const ctx = context({ store: { [today]: { tasks: [{ id: "task-" + NOW.getTime(), t: "milk" }, { id: "task-" + today + "-0", t: "default" }, { id: "task-1600000000000", t: "history" }] } }, planned: [{ t: "kept", local: true }, { t: "idea" }] });
  const milk = ctx.store[today].tasks[0];
  await syncOnce(t.api, ctx, NOW);
  expect(ctx.store[today].tasks[0]).toBe(milk); // stays on screen, same object (keeps its timer)
  expect(ctx.planned.map((x) => x.t)).toEqual(["kept", "idea"]);
  await syncOnce(t.api, ctx, NOW);
  expect(t.writes.map(([m, , b]) => [m, b.name, b.idList])).toEqual([["POST", "milk", "list2"], ["POST", "idea", "list0"]]);
  expect(ctx.store[today].tasks.length).toBe(3);
});
test("done in app moves card to Done; done in Trello ticks the task", async () => {
  const t = fake([card("a", 2), card("b", 2)]);
  const ctx = context();
  await syncOnce(t.api, ctx, NOW);
  ctx.store[today].tasks[0].done = true;
  t.cards[1].idList = "list4";
  await syncOnce(t.api, ctx, NOW);
  expect(t.writes).toEqual([["PATCH", "/api/cards/a", { dueComplete: true, idList: "list4" }]]);
  expect(ctx.store[today].tasks.map((x) => x.done)).toEqual([true, true]);
  ctx.store[today].tasks[0].done = false;
  await syncOnce(t.api, ctx, NOW);
  expect(t.cards[0].idList).toBe("list2");
});
test("planner item scheduled to a day moves the same card", async () => {
  const t = fake([card("p", 0)]);
  const ctx = context();
  await syncOnce(t.api, ctx, NOW);
  const item = ctx.planned.splice(0, 1)[0];
  ctx.store[today] = { tasks: [{ id: "task-" + NOW.getTime(), t: item.t, done: false, trelloId: item.trelloId, trelloBoard: item.trelloBoard, syncedPlace: item.syncedPlace }] };
  await syncOnce(t.api, ctx, NOW);
  expect(t.writes).toEqual([["PATCH", "/api/cards/p", { idList: "list2", due: null }]]);
  expect(ctx.planned).toEqual([]);
});
test("archived in Trello disappears from the app; dismissed cards stay away", async () => {
  const t = fake([card("gone", 2), card("skip", 0)]);
  const ctx = context();
  ctx.state.dismissed.push("skip");
  await syncOnce(t.api, ctx, NOW);
  t.cards.splice(0, 1);
  await syncOnce(t.api, ctx, NOW);
  expect(ctx.store[today].tasks).toEqual([]);
  expect(ctx.planned).toEqual([]);
});

function withHabits() {
  const t = fake([]), lists = [], checklists = [];
  const base = t.api;
  let n = 0;
  const api = async (method, path, body) => {
    if (path.endsWith("/checklists") && method === "GET") return structuredClone(checklists);
    if (method === "POST" && path.startsWith("/api/boards/")) { const l = { id: "habits", name: body.name }; lists.push(l); t.writes.push([method, path, body]); return l; }
    if (path.endsWith("/lists")) return [...(await base(method, path)), ...lists];
    if (method === "POST" && path.endsWith("/checklists")) { const c = { id: "cl" + n++, idCard: path.split("/")[3], checkItems: [] }; checklists.push(c); return { id: c.id, idCard: c.idCard }; }
    if (path.startsWith("/api/checklists/")) { const c = checklists.find((c) => c.id === path.split("/")[3]); const i = { id: "i" + n++, name: body.name, state: "incomplete" }; c.checkItems.push(i); t.writes.push([method, path, body]); return i; }
    if (path.includes("/items/")) { t.writes.push([method, path, body]); const i = checklists.flatMap((c) => c.checkItems).find((i) => path.endsWith("/" + i.id)); i.state = body.done ? "complete" : "incomplete"; return i; }
    return base(method, path, body);
  };
  return { api, checklists, writes: t.writes, cards: t.cards };
}

test("habits: one card with every day of the month, ticks go both ways, no duplicates", async () => {
  const t = withHabits();
  const ctx = context({ habits: [["meditation", "Meditation"]], store: { "2026-12-05": { habits: { meditation: true }, tasks: [] } } });
  await syncOnce(t.api, ctx, NOW);
  expect(t.checklists[0].checkItems.length).toBe(31);
  expect(t.checklists[0].checkItems[4].state).toBe("complete"); // earlier local history is kept
  const writes = t.writes.length;
  await syncOnce(t.api, ctx, NOW);
  expect(t.writes.length).toBe(writes);
  expect(t.cards.filter((c) => c.desc === "habit:meditation").length).toBe(1);
  t.checklists[0].checkItems[9].state = "complete"; // ticked in Trello
  await syncOnce(t.api, ctx, NOW);
  expect(ctx.store["2026-12-10"].habits.meditation).toBe(true);
  ctx.store["2026-12-05"].habits.meditation = false; // unticked on the site
  await syncOnce(t.api, ctx, NOW);
  expect(t.checklists[0].checkItems[4].state).toBe("incomplete");
  expect(ctx.planned).toEqual([]);
});

test("weekly list stays weekly even with a past due date; overdue today cards are carried", async () => {
  const t = fake([card("8 videos", 5, { due: new Date(2026, 11, 20, 9).toISOString() }), card("late", 2, { due: new Date(2026, 11, 24, 9).toISOString() })]);
  const api = async (m, p, b) => (p.endsWith("/lists") ? [...(await t.api(m, p)), { id: "list5", name: "🗓 На этой неделе" }] : t.api(m, p, b));
  const ctx = context();
  await syncOnce(api, ctx, NOW);
  expect(ctx.planned.map((x) => [x.t, x.bucket])).toEqual([["8 videos", "week"]]);
  expect(ctx.store[today].tasks.map((x) => [x.t, x.carriedFrom])).toEqual([["late", "2026-12-24"]]);
  expect(t.writes).toEqual([]);
});
test("yesterday's unfinished task moves to today, stays marked, defaults and done stay", async () => {
  const t = fake();
  const ctx = context({ store: { "2026-12-25": { tasks: [{ id: "task-" + NOW.getTime(), t: "call" }, { id: "task-2026-12-25-0", t: "default" }, { id: "task-1700000000001", t: "did", done: true, trelloId: "x", syncedDone: true }] } } });
  await syncOnce(t.api, ctx, NOW);
  expect(ctx.store[today].tasks.map((x) => [x.t, x.carriedFrom])).toEqual([["call", "2026-12-25"]]);
  expect(ctx.store["2026-12-25"].tasks.map((x) => x.t)).toEqual(["default", "did"]);
});
test("why and category are saved in the card and read back, other text is kept", async () => {
  const t = fake([card("Work With Me 2 edit", 2, { desc: "notes" })]);
  const ctx = context();
  await syncOnce(t.api, ctx, NOW);
  expect(ctx.store[today].tasks[0].cat).toBe("Work With Me 2");
  ctx.store[today].tasks[0].why = "income";
  await syncOnce(t.api, ctx, NOW);
  expect(t.cards[0].desc).toBe("notes\nWhy: income\nCategory: Work With Me 2");
  const other = context();
  await syncOnce(t.api, other, NOW);
  expect(other.store[today].tasks[0].why).toBe("income");
});
test("a stale device does not reopen a card finished elsewhere", async () => {
  const t = fake([card("a", 4, { dueComplete: true })]);
  const ctx = context({ store: { "2026-12-25": { tasks: [{ id: "trello-a", t: "a", trelloId: "a", trelloBoard: "board12", syncedPlace: "2026-12-25", syncedDone: false }] } } });
  await syncOnce(t.api, ctx, NOW);
  expect(t.writes).toEqual([]);
  expect(ctx.store[today].tasks[0].done).toBe(true);
});

test("a Trello card is a suggestion until added to My Day, and the choice reaches other devices", async () => {
  const t = fake([card("a", 2)]);
  const phone = context();
  await syncOnce(t.api, phone, NOW);
  expect(inMyDay(phone.store[today].tasks[0])).toBe(false);
  phone.store[today].tasks[0].added = true;
  await syncOnce(t.api, phone, NOW);
  const desktop = context();
  await syncOnce(t.api, desktop, NOW);
  expect(inMyDay(desktop.store[today].tasks[0])).toBe(true);
});
test("overdue goals do not flood today; English list names work", async () => {
  const past = new Date(2026, 11, 8, 9).toISOString();
  const t = fake([card("goal", 1, { due: past }), card("en", 5)]);
  const api = async (m, p, b) => (p.endsWith("/lists") ? [...(await t.api(m, p)), { id: "list5", name: "🗓 This week" }] : t.api(m, p, b));
  const ctx = context();
  await syncOnce(api, ctx, NOW);
  expect(ctx.store[today]).toBeUndefined();
  expect(ctx.planned.map((x) => [x.t, x.bucket])).toEqual([["en", "week"]]);
});
test("cards finished outside My Day leave today; ones ticked in My Day stay", async () => {
  const old = new Date(2026, 11, 7, 9).toISOString();
  const t = fake([card("stale", 4, { due: old }), card("mine", 4, { due: old, desc: "My Day: yes" })]);
  const item = (id) => ({ id: "trello-" + id, t: id, trelloId: id, trelloBoard: "board12", source: "trello", done: true, syncedDone: true, syncedPlace: today, carriedFrom: "2026-12-07" });
  const ctx = context({ store: { [today]: { tasks: [item("stale"), { ...item("mine"), added: true }] } } });
  await syncOnce(t.api, ctx, NOW);
  await syncOnce(t.api, ctx, NOW);
  expect(ctx.store[today].tasks.map((x) => x.t)).toEqual(["mine"]);
  expect(ctx.store["2026-12-07"].tasks.map((x) => x.t)).toEqual(["stale"]);
  expect(t.writes).toEqual([]);
});
test("unfinished demo tasks are removed; finished, own and Trello ones stay", async () => {
  const demo = "Plan the day's top 3 outcomes";
  const ctx = context({ store: { [today]: { tasks: [{ id: "task-" + today + "-0", t: demo }, { id: "task-" + today + "-1", t: demo, done: true }, { id: "task-1600000000000", t: demo }] } } });
  await syncOnce(fake().api, ctx, NOW);
  expect(ctx.store[today].tasks.map((x) => x.id)).toEqual(["task-" + today + "-1", "task-1600000000000"]);
});
