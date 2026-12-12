// Share relay for the Nearest Bus Stop app.
// Static pages come from the assets folder. The /api routes keep the live
// position of one person in D1 so another phone can open the share link.

const TTL_MS = 10 * 60 * 1000; // A share dies after 10 minutes without updates.
const MAX_BODY = 2048;
const GEOCODE_TTL_S = 60 * 60 * 24; // Google answers for a place change rarely: keep it 1 day.

let tableReady = null;

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function ensureTable(env) {
  if (!tableReady) {
    tableReady = env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS locations (" +
        "id TEXT PRIMARY KEY, " +
        "lat REAL, lng REAL, accuracy REAL, " +
        "updated_at INTEGER NOT NULL)"
    ).run();
  }
  return tableReady;
}

function newShareId() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 8);
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) {
    throw new Error("body too large");
  }
  return JSON.parse(text || "{}");
}

function validNumber(value, min, max) {
  return typeof value === "number" && isFinite(value) && value >= min && value <= max;
}

async function handleShare(request, env) {
  if (request.method !== "POST") {
    return json({ error: "method not allowed" }, 405);
  }

  await ensureTable(env);

  const id = newShareId();
  await env.DB.prepare(
    "INSERT INTO locations (id, lat, lng, accuracy, updated_at) VALUES (?, NULL, NULL, NULL, ?)"
  ).bind(id, Date.now()).run();

  return json({ id: id });
}

async function handleLocation(request, env, id) {
  await ensureTable(env);

  if (request.method === "POST") {
    let body;
    try {
      body = await readBody(request);
    } catch (error) {
      return json({ error: "bad body" }, 400);
    }

    if (!validNumber(body.lat, -90, 90) || !validNumber(body.lng, -180, 180)) {
      return json({ error: "bad position" }, 400);
    }

    const accuracy = validNumber(body.accuracy, 0, 100000) ? body.accuracy : null;

    const result = await env.DB.prepare(
      "UPDATE locations SET lat = ?, lng = ?, accuracy = ?, updated_at = ? WHERE id = ?"
    ).bind(body.lat, body.lng, accuracy, Date.now(), id).run();

    if (!result.meta || result.meta.changes === 0) {
      return json({ error: "share not found" }, 404);
    }
    return json({ ok: true });
  }

  if (request.method === "GET") {
    const row = await env.DB.prepare(
      "SELECT lat, lng, accuracy, updated_at FROM locations WHERE id = ?"
    ).bind(id).first();

    if (!row || row.lat === null || row.lng === null) {
      return json({ error: "share not found" }, 404);
    }

    const ageMs = Date.now() - row.updated_at;
    if (ageMs > TTL_MS) {
      await env.DB.prepare("DELETE FROM locations WHERE id = ?").bind(id).run();
      return json({ error: "share not found" }, 404);
    }

    return json({
      lat: row.lat,
      lng: row.lng,
      accuracy: row.accuracy,
      ageMs: ageMs
    });
  }

  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM locations WHERE id = ?").bind(id).run();
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  }

  return json({ error: "method not allowed" }, 405);
}

// Place name to coordinates through Google Geocoding.
// The API key stays on the server as the secret GOOGLE_MAPS_KEY.
async function handleGeocode(request, env, url) {
  const query = (url.searchParams.get("q") || "").trim();

  if (!query || query.length > 120) {
    return json({ error: "bad query", places: [] }, 400);
  }

  const key = env.GOOGLE_MAPS_KEY;
  if (!key) {
    return json({ error: "no key", places: [] }, 503);
  }

  const googleUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  googleUrl.searchParams.set("address", query);
  googleUrl.searchParams.set("language", "en");
  googleUrl.searchParams.set("region", "bd");
  googleUrl.searchParams.set("key", key);

  let data;
  try {
    const res = await fetch(googleUrl.toString());
    data = await res.json();
  } catch (error) {
    return json({ error: "google unreachable", places: [] }, 502);
  }

  if (data.status !== "OK" && data.status !== "ZERO_RESULTS") {
    return json({ error: data.status || "google error", places: [] }, 200);
  }

  const places = (data.results || []).slice(0, 5).map(function (result) {
    return {
      lat: result.geometry.location.lat,
      lng: result.geometry.location.lng,
      label: result.formatted_address
    };
  });

  return new Response(JSON.stringify({ places: places }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=" + GEOCODE_TTL_S
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (path === "/api/share") {
      return handleShare(request, env);
    }

    if (path === "/api/geocode") {
      try {
        return await handleGeocode(request, env, url);
      } catch (error) {
        return json({ error: "geocode failed", places: [] }, 500);
      }
    }

    const match = path.match(/^\/api\/location\/([A-Za-z0-9]{1,64})$/);
    if (match) {
      return handleLocation(request, env, match[1]);
    }

    return json({ error: "not found" }, 404);
  }
};
