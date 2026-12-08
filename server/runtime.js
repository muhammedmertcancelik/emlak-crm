"use strict";
const fs = require("node:fs");
const path = require("node:path");

function validateProductionConfig() {
  if (process.env.NODE_ENV !== "production") return;
  const errors = [];
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 ||
      process.env.JWT_SECRET === "replace-with-at-least-32-random-characters")
    errors.push("JWT_SECRET en az 32 karakter olmalı");
  if ((process.env.HOST || "127.0.0.1") !== "127.0.0.1")
    errors.push("HOST üretimde 127.0.0.1 olmalı; dış erişim ters vekilden yapılmalı");
  if (!/^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL || ""))
    errors.push("DATABASE_URL bir PostgreSQL bağlantı adresi olmalı");
  for (const name of ["CRM_UPLOAD_DIR", "CRM_BACKUP_DIR"]) {
    if (!path.isAbsolute(process.env[name] || "")) errors.push(name + " mutlak bir yol olmalı");
  }
  if (errors.length) throw new Error("Üretim ayarları geçersiz: " + errors.join("; "));
  for (const name of ["CRM_UPLOAD_DIR", "CRM_BACKUP_DIR"]) {
    const directory = process.env[name];
    try {
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
    } catch {
      throw new Error(`${name} için yazılabilir bir konum gerekli`);
    }
  }
}

function installGracefulShutdown(server, closeResources = async () => {}) {
  let closing = false;
  const shutdown = (signal) => {
    if (closing) return;
    closing = true;
    console.log(`Payidar CRM kapanıyor (${signal})`);
    const force = setTimeout(() => process.exit(1), 10000);
    force.unref();
    server.close(async () => {
      try { await closeResources(); process.exit(0); }
      catch (error) { console.error("Kapanış temizliği başarısız:", error); process.exit(1); }
    });
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

module.exports = { validateProductionConfig, installGracefulShutdown };
