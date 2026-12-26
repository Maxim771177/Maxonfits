import { test, expect } from "bun:test";
import worker from "./worker.js";

const env = { TRELLO_KEY: "k", TRELLO_TOKEN: "t", APP_PASSWORD: "correct-horse-battery" };
let calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url: String(url), ...init }); return Response.json({ id: "ok" }); };
const call = (path, { method = "GET", body, pass = env.APP_PASSWORD, origin, e = env } = {}) => {
  const headers = {};
  if (pass) headers.authorization = "Bearer " + pass;
  if (origin) headers.origin = origin;
  return worker.fetch(new Request("https://w.example" + path, { method, headers, body: body && JSON.stringify(body) }), e);
};
const id = "6a43113f603b312c19864f2d";

test("no or wrong password never reaches Trello", async () => {
  calls = [];
  expect((await call("/api/boards", { pass: "" })).status).toBe(401);
  expect((await call("/api/boards", { pass: "wrong" })).status).toBe(401);
  expect((await call("/api/boards", { e: { ...env, APP_PASSWORD: "" } })).status).toBe(503);
  expect(calls.length).toBe(0);
});
test("health is open, foreign origin is rejected", async () => {
  expect((await call("/health", { pass: "" })).status).toBe(200);
  expect((await call("/api/boards", { origin: "https://evil.example" })).status).toBe(403);
});
test("status and boards work", async () => {
  expect(await (await call("/api/status")).json()).toEqual({ connected: true });
  expect((await call("/api/boards")).status).toBe(200);
});
test("partial update sends only the given field", async () => {
  calls = [];
  expect((await call("/api/cards/" + id, { method: "PATCH", body: { dueComplete: true } })).status).toBe(200);
  const u = new URL(calls[0].url);
  expect([...u.searchParams.keys()]).toEqual(["dueComplete"]);
  expect(calls[0].method).toBe("PUT");
  expect(calls[0].url).not.toContain("oauth_token");
});
test("create validates input", async () => {
  calls = [];
  expect((await call("/api/cards", { method: "POST", body: { name: "x" } })).status).toBe(400);
  expect((await call("/api/cards/bad!", { method: "PATCH", body: { name: "x" } })).status).toBe(400);
  expect(calls.length).toBe(0);
  expect((await call("/api/cards", { method: "POST", body: { name: "Купить молоко", idList: id } })).status).toBe(200);
});

test("habit routes need the password and map to Trello", async () => {
  calls = [];
  expect((await call(`/api/cards/${id}/items/${id}`, { method: "PATCH", body: { done: true }, pass: "wrong" })).status).toBe(401);
  expect(calls.length).toBe(0);
  expect((await call(`/api/cards/${id}/items/${id}`, { method: "PATCH", body: { done: true } })).status).toBe(200);
  expect(calls[0].url).toContain(`cards/${id}/checkItem/${id}?state=complete`);
  expect((await call(`/api/boards/${id}/lists`, { method: "POST", body: { name: "x" } })).status).toBe(200);
  expect((await call(`/api/checklists/${id}/items`, { method: "POST", body: { name: "" } })).status).toBe(400);
});
