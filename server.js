const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const RELEASES_DIR = path.join(ROOT, "releases");
const MANIFEST_PATH = path.join(ROOT, "data", "latest.json");
const APPS_PATH = path.join(ROOT, "data", "apps.json");
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const SESSION_SECRET = process.env.SESSION_SECRET || "change-this-secret-before-production";

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".msi": "application/octet-stream",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".zip": "application/zip"
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        req.destroy();
        reject(new Error("Request body is too large"));
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function readJsonBody(req) {
  const body = await readBody(req);
  return body ? JSON.parse(body) : {};
}

function sendJson(res, statusCode, data, headers = {}) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(body);
}

function sendEmpty(res, statusCode = 204, headers = {}) {
  res.writeHead(statusCode, headers);
  res.end();
}

function sendFile(res, filePath, cacheSeconds = 300) {
  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      sendJson(res, 404, { error: "Not found" });
      return;
    }

    const extension = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
      "Content-Length": stats.size,
      "Cache-Control": `public, max-age=${cacheSeconds}`
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function safeResolve(baseDir, urlPath) {
  const decodedPath = decodeURIComponent(urlPath);
  const resolvedPath = path.resolve(baseDir, `.${decodedPath}`);
  return resolvedPath === baseDir || resolvedPath.startsWith(`${baseDir}${path.sep}`) ? resolvedPath : null;
}

function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function writeJsonFile(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function readManifest() {
  return readJsonFile(MANIFEST_PATH);
}

function readApps() {
  return readJsonFile(APPS_PATH);
}

function writeApps(data) {
  writeJsonFile(APPS_PATH, data);
}

function getOrigin(req) {
  const host = req.headers.host || `localhost:${PORT}`;
  const protocol = req.headers["x-forwarded-proto"] || "http";
  return `${protocol}://${host}`;
}

function absolutizeUrl(req, value) {
  if (!value) {
    return "";
  }
  return new URL(value, getOrigin(req)).toString();
}

function normalizeVersion(req, version) {
  return {
    ...version,
    downloadUrl: absolutizeUrl(req, version.downloadUrl || version.downloadPath),
    sourceUrl: absolutizeUrl(req, version.sourceUrl || version.downloadUrl || version.downloadPath),
    notesUrl: absolutizeUrl(req, version.notesUrl || version.notesPath)
  };
}

function latestVersion(app) {
  const versions = Array.isArray(app.versions) ? [...app.versions] : [];
  versions.sort((a, b) => Number(b.build || 0) - Number(a.build || 0));
  return versions[0] || null;
}

function publicApp(req, app) {
  const latest = latestVersion(app);
  return {
    id: app.id,
    name: app.name,
    description: app.description || "",
    platform: app.platform || "",
    homepage: app.homepage || "",
    latest: latest ? normalizeVersion(req, latest) : null
  };
}

function updatePayload(req, app) {
  const latest = latestVersion(app);
  if (!latest) {
    return null;
  }
  return {
    appId: app.id,
    appName: app.name,
    platform: app.platform || "",
    ...normalizeVersion(req, latest)
  };
}

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function parseCookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      })
  );
}

function sign(value) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(value).digest("hex");
}

function createSessionToken(username) {
  const payload = Buffer.from(JSON.stringify({ username, issuedAt: Date.now() })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function verifySessionToken(token) {
  const [payload, signature] = String(token || "").split(".");
  if (!payload || !signature || sign(payload) !== signature) {
    return null;
  }
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const maxAgeMs = 1000 * 60 * 60 * 12;
    return Date.now() - Number(session.issuedAt) < maxAgeMs ? session : null;
  } catch (error) {
    return null;
  }
}

function currentSession(req) {
  return verifySessionToken(parseCookies(req).admin_session);
}

function requireAdmin(req, res) {
  if (currentSession(req)) {
    return true;
  }
  sendJson(res, 401, { error: "Unauthorized" });
  return false;
}

function versionFromPayload(payload) {
  return {
    version: String(payload.version || "").trim(),
    build: Number(payload.build || 0),
    releaseDate: String(payload.releaseDate || new Date().toISOString().slice(0, 10)),
    minimumSupportedVersion: String(payload.minimumSupportedVersion || payload.version || "").trim(),
    forceUpdate: Boolean(payload.forceUpdate),
    downloadUrl: String(payload.downloadUrl || payload.sourceUrl || "").trim(),
    sourceUrl: String(payload.sourceUrl || payload.downloadUrl || "").trim(),
    notesUrl: String(payload.notesUrl || "").trim(),
    sha256: String(payload.sha256 || "").trim(),
    sizeBytes: Number(payload.sizeBytes || 0),
    changelog: Array.isArray(payload.changelog)
      ? payload.changelog
      : String(payload.changelog || "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
  };
}

function appFromPayload(payload, existingId) {
  const id = existingId || slugify(payload.id || payload.name);
  return {
    id,
    name: String(payload.name || id).trim(),
    description: String(payload.description || "").trim(),
    platform: String(payload.platform || "windows-x64").trim(),
    homepage: String(payload.homepage || "").trim()
  };
}

async function handleApi(req, res, requestUrl) {
  if (requestUrl.pathname === "/api/apps" && req.method === "GET") {
    const data = readApps();
    sendJson(res, 200, { apps: data.apps.map((app) => publicApp(req, app)) });
    return true;
  }

  const latestMatch = requestUrl.pathname.match(/^\/api\/apps\/([^/]+)\/latest$/);
  if (latestMatch && req.method === "GET") {
    const data = readApps();
    const app = data.apps.find((item) => item.id === latestMatch[1]);
    const payload = app ? updatePayload(req, app) : null;
    sendJson(res, payload ? 200 : 404, payload || { error: "App not found or has no versions" });
    return true;
  }

  if (requestUrl.pathname === "/api/latest" && req.method === "GET") {
    const data = readApps();
    const app = data.apps[0];
    const payload = app ? updatePayload(req, app) : null;
    if (payload) {
      sendJson(res, 200, payload);
      return true;
    }

    try {
      sendJson(res, 200, {
        ...readManifest(),
        downloadUrl: absolutizeUrl(req, readManifest().downloadPath),
        notesUrl: absolutizeUrl(req, readManifest().notesPath)
      });
    } catch (error) {
      sendJson(res, 500, { error: "Release manifest is invalid or missing" });
    }
    return true;
  }

  if (requestUrl.pathname === "/api/admin/login" && req.method === "POST") {
    const payload = await readJsonBody(req);
    if (payload.username === ADMIN_USER && payload.password === ADMIN_PASSWORD) {
      const token = createSessionToken(ADMIN_USER);
      sendJson(res, 200, { ok: true, username: ADMIN_USER }, {
        "Set-Cookie": `admin_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`
      });
      return true;
    }
    sendJson(res, 401, { error: "Invalid username or password" });
    return true;
  }

  if (requestUrl.pathname === "/api/admin/logout" && req.method === "POST") {
    sendEmpty(res, 204, {
      "Set-Cookie": "admin_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"
    });
    return true;
  }

  if (requestUrl.pathname === "/api/admin/me" && req.method === "GET") {
    const session = currentSession(req);
    sendJson(res, session ? 200 : 401, session ? { username: session.username } : { error: "Unauthorized" });
    return true;
  }

  if (requestUrl.pathname === "/api/admin/apps") {
    if (!requireAdmin(req, res)) {
      return true;
    }

    if (req.method === "GET") {
      sendJson(res, 200, readApps());
      return true;
    }

    if (req.method === "POST") {
      const payload = await readJsonBody(req);
      const app = { ...appFromPayload(payload), versions: [] };
      if (!app.id) {
        sendJson(res, 400, { error: "App name or id is required" });
        return true;
      }
      const data = readApps();
      if (data.apps.some((item) => item.id === app.id)) {
        sendJson(res, 409, { error: "App id already exists" });
        return true;
      }
      data.apps.push(app);
      writeApps(data);
      sendJson(res, 201, app);
      return true;
    }
  }

  const adminAppMatch = requestUrl.pathname.match(/^\/api\/admin\/apps\/([^/]+)$/);
  if (adminAppMatch) {
    if (!requireAdmin(req, res)) {
      return true;
    }
    const data = readApps();
    const index = data.apps.findIndex((item) => item.id === adminAppMatch[1]);
    if (index === -1) {
      sendJson(res, 404, { error: "App not found" });
      return true;
    }

    if (req.method === "PUT") {
      const payload = await readJsonBody(req);
      data.apps[index] = { ...data.apps[index], ...appFromPayload(payload, data.apps[index].id) };
      writeApps(data);
      sendJson(res, 200, data.apps[index]);
      return true;
    }

    if (req.method === "DELETE") {
      data.apps.splice(index, 1);
      writeApps(data);
      sendEmpty(res);
      return true;
    }
  }

  const versionMatch = requestUrl.pathname.match(/^\/api\/admin\/apps\/([^/]+)\/versions(?:\/([^/]+))?$/);
  if (versionMatch) {
    if (!requireAdmin(req, res)) {
      return true;
    }
    const data = readApps();
    const app = data.apps.find((item) => item.id === versionMatch[1]);
    if (!app) {
      sendJson(res, 404, { error: "App not found" });
      return true;
    }
    app.versions = Array.isArray(app.versions) ? app.versions : [];

    if (req.method === "POST" && !versionMatch[2]) {
      const version = versionFromPayload(await readJsonBody(req));
      if (!version.version) {
        sendJson(res, 400, { error: "Version is required" });
        return true;
      }
      app.versions = app.versions.filter((item) => item.version !== version.version);
      app.versions.push(version);
      writeApps(data);
      sendJson(res, 201, version);
      return true;
    }

    const versionIndex = app.versions.findIndex((item) => item.version === decodeURIComponent(versionMatch[2] || ""));
    if (versionIndex === -1) {
      sendJson(res, 404, { error: "Version not found" });
      return true;
    }

    if (req.method === "PUT") {
      app.versions[versionIndex] = versionFromPayload(await readJsonBody(req));
      writeApps(data);
      sendJson(res, 200, app.versions[versionIndex]);
      return true;
    }

    if (req.method === "DELETE") {
      app.versions.splice(versionIndex, 1);
      writeApps(data);
      sendEmpty(res);
      return true;
    }
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  try {
    if (await handleApi(req, res, requestUrl)) {
      return;
    }
  } catch (error) {
    sendJson(res, 400, { error: error.message || "Bad request" });
    return;
  }

  if (requestUrl.pathname === "/latest.json") {
    sendFile(res, MANIFEST_PATH, 0);
    return;
  }

  if (requestUrl.pathname.startsWith("/releases/")) {
    const filePath = safeResolve(RELEASES_DIR, requestUrl.pathname.replace(/^\/releases/, ""));
    if (!filePath) {
      sendJson(res, 403, { error: "Forbidden" });
      return;
    }
    sendFile(res, filePath, 86400);
    return;
  }

  const publicPath =
    requestUrl.pathname === "/"
      ? "/index.html"
      : requestUrl.pathname === "/admin" || requestUrl.pathname === "/admin/"
        ? "/admin.html"
        : requestUrl.pathname === "/admin/login.html"
          ? "/admin-login.html"
          : requestUrl.pathname;
  const filePath = safeResolve(PUBLIC_DIR, publicPath);
  if (!filePath) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  sendFile(res, filePath);
});

function start(port = PORT) {
  return server.listen(port, () => {
    console.log(`Release site running at http://localhost:${port}`);
  });
}

if (require.main === module) {
  start();
}

module.exports = { server, start };
