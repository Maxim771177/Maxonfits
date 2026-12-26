/**
 * MAX & FITS — Trello proxy for a single owner (Cloudflare Worker).
 *
 * Secrets (Cloudflare → Worker → Settings → Variables and Secrets):
 *   TRELLO_KEY, TRELLO_TOKEN  — Trello API key and token
 *   APP_PASSWORD              — long password the app sends with every request (12+ chars)
 * Optional variable:
 *   FRONTEND_ORIGIN           — defaults to https://maxim771177.github.io
 */
const DEFAULT_ORIGIN = "https://maxim771177.github.io";
const ID = /^[A-Za-z0-9]{8,32}$/;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const digest = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

async function authorized(request, env) {
  if (!env.APP_PASSWORD || env.APP_PASSWORD.length < 12) throw new HttpError(503, "APP_PASSWORD is not configured");
  const header = request.headers.get("Authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  const [a, b] = await Promise.all([digest(given), digest(env.APP_PASSWORD)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function trello(env, method, path, params) {
  if (!env.TRELLO_KEY || !env.TRELLO_TOKEN) throw new HttpError(503, "Trello is not configured");
  const url = new URL("https://api.trello.com/1/" + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const r = await fetch(url, {
    method,
    headers: { authorization: `OAuth oauth_consumer_key="${env.TRELLO_KEY}", oauth_token="${env.TRELLO_TOKEN}"` },
  });
  if (!r.ok) throw new HttpError(502, "Trello error " + r.status);
  return r.json();
}

const needName = (v) => {
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, "Name is empty");
  return v.trim();
};

const needId = (v) => {
  if (typeof v !== "string" || !ID.test(v)) throw new HttpError(400, "Invalid id");
  return v;
};

// Only the fields that were actually sent are forwarded, so a partial update never erases the rest.
function cardFields(body) {
  const out = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) throw new HttpError(400, "Card name is empty");
    out.name = body.name.trim();
  }
  if (body.desc !== undefined) out.desc = String(body.desc);
  if (body.due !== undefined) out.due = body.due === null ? "null" : String(body.due);
  if (body.dueComplete !== undefined) out.dueComplete = String(body.dueComplete === true);
  if (body.closed !== undefined) out.closed = String(body.closed === true);
  if (body.idList !== undefined) out.idList = needId(body.idList);
  return out;
}

async function readBody(request) {
  try {
    const body = await request.json();
    if (body && typeof body === "object") return body;
  } catch {}
  throw new HttpError(400, "Invalid JSON");
}

const CARD = "id,name,desc,due,dueComplete,idList,idBoard,closed,dateLastActivity,url";

async function route(request, env, path) {
  const method = request.method;
  let m;
  if (method === "GET" && path === "/api/status") {
    await trello(env, "GET", "members/me", { fields: "id" });
    return { connected: true };
  }
  if (method === "GET" && path === "/api/boards")
    return trello(env, "GET", "members/me/boards", { filter: "open", fields: "id,name,url" });
  if (method === "GET" && (m = path.match(/^\/api\/boards\/([^/]+)\/lists$/)))
    return trello(env, "GET", `boards/${needId(m[1])}/lists`, { filter: "open", fields: "id,name,pos" });
  if (method === "GET" && (m = path.match(/^\/api\/boards\/([^/]+)\/cards$/)))
    return trello(env, "GET", `boards/${needId(m[1])}/cards`, { filter: "open", fields: CARD });
  if (method === "POST" && path === "/api/cards") {
    const fields = cardFields(await readBody(request));
    if (!fields.name || !fields.idList) throw new HttpError(400, "name and idList are required");
    return trello(env, "POST", "cards", fields);
  }
  if (method === "PATCH" && (m = path.match(/^\/api\/cards\/([^/]+)$/))) {
    const fields = cardFields(await readBody(request));
    if (!Object.keys(fields).length) throw new HttpError(400, "Nothing to update");
    return trello(env, "PUT", `cards/${needId(m[1])}`, fields);
  }
  // Habits: one list per board, one card per habit, one check item per day.
  if (method === "POST" && (m = path.match(/^\/api\/boards\/([^/]+)\/lists$/))) {
    const { name } = await readBody(request);
    return trello(env, "POST", "lists", { idBoard: needId(m[1]), name: needName(name), pos: "bottom" });
  }
  if (method === "GET" && (m = path.match(/^\/api\/boards\/([^/]+)\/checklists$/)))
    return trello(env, "GET", `boards/${needId(m[1])}/checklists`, { fields: "id,idCard,name", checkItem_fields: "name,state" });
  if (method === "POST" && (m = path.match(/^\/api\/cards\/([^/]+)\/checklists$/))) {
    const { name } = await readBody(request);
    return trello(env, "POST", `cards/${needId(m[1])}/checklists`, { name: needName(name) });
  }
  if (method === "POST" && (m = path.match(/^\/api\/checklists\/([^/]+)\/items$/))) {
    const { name } = await readBody(request);
    return trello(env, "POST", `checklists/${needId(m[1])}/checkItems`, { name: needName(name), pos: "bottom" });
  }
  if (method === "PATCH" && (m = path.match(/^\/api\/cards\/([^/]+)\/items\/([^/]+)$/))) {
    const { done } = await readBody(request);
    return trello(env, "PUT", `cards/${needId(m[1])}/checkItem/${needId(m[2])}`, { state: done === true ? "complete" : "incomplete" });
  }
  throw new HttpError(404, "Not found");
}

export default {
  async fetch(request, env) {
    const allowed = env.FRONTEND_ORIGIN || DEFAULT_ORIGIN;
    const cors = { "access-control-allow-origin": allowed, vary: "Origin", "cache-control": "no-store" };
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });

    const origin = request.headers.get("Origin");
    if (origin && origin !== allowed) return json({ error: "Origin not allowed" }, 403);
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
          "access-control-allow-headers": "authorization,content-type",
          "access-control-max-age": "86400",
        },
      });

    const path = new URL(request.url).pathname;
    if (path === "/health") return json({ ok: true, service: "max-fits-trello" });
    try {
      if (!(await authorized(request, env))) return json({ error: "Wrong password" }, 401);
      return json(await route(request, env, path));
    } catch (e) {
      return json({ error: e instanceof HttpError ? e.message : "Internal error" }, e.status || 500);
    }
  },
};
