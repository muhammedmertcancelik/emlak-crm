"use strict";
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { openPostgres } = require("../server/postgres");
const { hashPassword } = require("../server/auth");

const sourceUrl = process.env.CRM_TEST_DATABASE_URL;
const restoredUrl = process.env.CRM_TEST_RESTORE_URL;
if (!sourceUrl || !restoredUrl || sourceUrl === restoredUrl)
  throw new Error("İki ayrı, boş PostgreSQL test veritabanı gerekli.");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "payidar-postgres-"));
const assets = path.join(directory, "uploads");
const backups = path.join(directory, "backups");
const env = {
  ...process.env, PORT: "0", HOST: "127.0.0.1", NODE_ENV: "production",
  DATABASE_URL: sourceUrl, CRM_UPLOAD_DIR: assets, CRM_BACKUP_DIR: backups,
  JWT_SECRET: crypto.randomBytes(32).toString("hex"),
};
let server;
const source = openPostgres(sourceUrl);
const restored = openPostgres(restoredUrl);
async function startServer(options = env) {
  server = spawn(process.execPath, ["server/index.js"], { env: options, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  return new Promise((resolve, reject) => {
    server.stderr.on("data", (chunk) => { output += chunk; });
    server.stdout.on("data", (chunk) => {
      output += chunk;
      const address = output.match(/http:\/\/localhost:(\d+)/);
      if (address) resolve("http://127.0.0.1:" + address[1]);
    });
    server.once("exit", (code) => reject(new Error("Test server exit " + code + ": " + output)));
    server.once("error", reject);
  });
}
async function stopServer() {
  if (server?.exitCode === null && server.signalCode === null) {
    const exit = once(server, "exit");
    server.kill();
    await exit;
  }
}
function request(base, route, body, token) {
  const headers = token ? { Authorization: "Bearer " + token } : {};
  if (body) headers["Content-Type"] = Buffer.isBuffer(body) ? "application/octet-stream" : "application/json";
  return fetch(base + "/api" + route, {
    method: body ? "POST" : "GET", headers,
    body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body),
  });
}

async function main() {
  const credentials = { email: "office@example.test", password: "Test-account-2026!", fullName: "Deneme", companyName: "Test Ofisi" };
  const fixture = {
    companies: [{ id: "office", name: credentials.companyName, status: "active" }],
    users: [{ id: "owner", email: credentials.email, fullName: credentials.fullName, passwordHash: hashPassword(credentials.password), status: "active" }],
    companyMemberships: [{ id: "membership", userId: "owner", companyId: "office", role: "owner", status: "active" }],
    invitations: [], properties: [], customers: [], followUps: [], auditLogs: [],
  };
  await source.importSnapshot(fixture);
  const base = await startServer();
  assert.equal((await request(base, "/health")).status, 200);
  const refused = await request(base, "/auth/register", { ...credentials, email: "outsider@example.test" });
  assert.equal(refused.status, 403);
  assert.equal((await source.read()).users.length, 1);
  const signedIn = await request(base, "/auth/login", { email: credentials.email, password: credentials.password });
  assert.equal(signedIn.status, 200);
  assert.match(signedIn.headers.get("set-cookie"), /HttpOnly; SameSite=Strict.*; Secure/);
  const { token } = await signedIn.json();
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1cAAAAASUVORK5CYII=", "base64");
  const upload = await request(base, "/media?kind=image", image, token);
  assert.equal(upload.status, 201);
  const { url } = await upload.json();
  const rows = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    request(base, "/properties", { title: "Portföy " + index, price: 5475000, images: [url] }, token),
  ));
  assert.ok(rows.every((response) => response.status === 201));
  assert.equal((await source.read()).properties.length, 6);
  assert.equal((await request(base, "/auth/logout", {}, token)).status, 200);
  await stopServer();
  const restarted = await startServer();
  assert.equal((await request(restarted, "/auth/me", null, token)).status, 401);
  const login = await request(restarted, "/auth/login", { email: credentials.email, password: credentials.password });
  assert.equal(login.status, 200);
  const newToken = (await login.json()).token;
  await stopServer();
  const { backup } = JSON.parse(execFileSync(process.execPath, ["scripts/backup-local.js"], { env, encoding: "utf8" }));
  const restoreEnv = { ...env, DATABASE_URL: restoredUrl, CRM_UPLOAD_DIR: path.join(directory, "restored") };
  execFileSync(process.execPath, ["scripts/restore-postgres.js", backup], { env: restoreEnv, encoding: "utf8" });
  assert.deepEqual(await restored.read(), await source.read());
  const restoredBase = await startServer(restoreEnv);
  const media = await request(restoredBase, url.slice(4), null, newToken);
  assert.equal(media.status, 200);
  assert.deepEqual(Buffer.from(await media.arrayBuffer()), image);
  assert.equal((await request(restoredBase, "/auth/me", null, token)).status, 401);
  await assert.rejects(restored.importSnapshot(fixture), /Hedef veritabanında CRM kaydı var/);
  console.log("PASS: PostgreSQL, eşzamanlı yazma, üretim çerezi, kalıcı oturum iptali ve tam geri yükleme.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await stopServer();
  await Promise.all([source.close(), restored.close()]);
});
