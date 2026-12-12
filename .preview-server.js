// Small Node server: it serves the app files and relays a shared position.
// No database and no API key. A share id lives for 10 minutes without updates.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = __dirname;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

const SHARE_TTL_MS = 10 * 60 * 1000;
const shares = new Map();

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(body));
}

function readJson(req, callback) {
  let raw = "";
  let tooBig = false;

  req.on("data", (chunk) => {
    raw += chunk;
    if (raw.length > 4096) {
      tooBig = true;
      req.destroy();
    }
  });
  req.on("end", () => {
    if (tooBig) {
      callback(new Error("body too large"));
      return;
    }
    try {
      callback(null, raw ? JSON.parse(raw) : {});
    } catch (error) {
      callback(error);
    }
  });
  req.on("error", callback);
}

function isNumber(value) {
  return typeof value === "number" && isFinite(value);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://" + (req.headers.host || "127.0.0.1"));
  const pathname = decodeURIComponent(url.pathname);

  // New share id.
  if (pathname === "/api/share" && req.method === "POST") {
    const id = crypto.randomBytes(4).toString("hex");
    shares.set(id, { lat: null, lng: null, accuracy: null, updated: 0 });
    sendJson(res, 200, { id });
    return;
  }

  const match = pathname.match(/^\/api\/location\/([a-z0-9]+)$/);
  if (match) {
    const id = match[1];
    const share = shares.get(id);

    if (req.method === "POST") {
      if (!share) {
        sendJson(res, 404, { error: "share not found" });
        return;
      }
      readJson(req, (error, body) => {
        if (error) {
          sendJson(res, 400, { error: "bad json" });
          return;
        }
        if (!isNumber(body.lat) || !isNumber(body.lng) ||
            body.lat < -90 || body.lat > 90 ||
            body.lng < -180 || body.lng > 180) {
          sendJson(res, 400, { error: "bad position" });
          return;
        }
        share.lat = body.lat;
        share.lng = body.lng;
        share.accuracy = isNumber(body.accuracy) ? body.accuracy : null;
        share.updated = Date.now();
        sendJson(res, 200, { ok: true });
      });
      return;
    }

    if (req.method === "GET") {
      if (!share || !share.updated) {
        sendJson(res, 404, { error: "no position yet" });
        return;
      }
      sendJson(res, 200, {
        lat: share.lat,
        lng: share.lng,
        accuracy: share.accuracy,
        updated: share.updated,
        ageMs: Date.now() - share.updated
      });
      return;
    }

    if (req.method === "DELETE") {
      shares.delete(id);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 405, { error: "method not allowed" });
    return;
  }

  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "unknown endpoint" });
    return;
  }

  // Static files.
  const relative = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.join(root, relative);

  if (!filePath.startsWith(root)) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(data);
  });
});

// Drop old shares.
setInterval(() => {
  const now = Date.now();
  for (const [id, share] of shares) {
    if (now - share.updated > SHARE_TTL_MS) {
      shares.delete(id);
    }
  }
}, 60 * 1000).unref();

server.listen(5173, "127.0.0.1", () => console.log("listening 5173"));
