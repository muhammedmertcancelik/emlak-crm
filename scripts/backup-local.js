"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const { openPostgres } = require("../server/postgres");
const { readSnapshot, validateFiles, copyFiles } = require("./snapshot");

async function backup() {
  const uploadDir = path.resolve(process.env.CRM_UPLOAD_DIR || "data/uploads");
  const targetRoot = path.resolve(process.env.CRM_BACKUP_DIR || "data/backups");
  let data;
  if (process.env.DATABASE_URL) {
    const postgres = openPostgres(process.env.DATABASE_URL);
    try {
      data = await postgres.read();
    } finally {
      await postgres.close();
    }
  } else {
    data = readSnapshot(process.env.CRM_DATA_FILE || "data/database.json");
  }
  const ids = validateFiles(data, uploadDir);
  fs.mkdirSync(targetRoot, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[.:]/g, "-");
  const target = path.join(targetRoot, "payidar-" + stamp + "-" + crypto.randomUUID());
  const partial = target + ".partial";
  fs.mkdirSync(partial, { mode: 0o700 });
  fs.writeFileSync(path.join(partial, "database.json"), JSON.stringify(data), { flag: "wx", mode: 0o600 });
  copyFiles(ids, uploadDir, path.join(partial, "uploads"));
  validateFiles(data, path.join(partial, "uploads"));
  fs.renameSync(partial, target);
  console.log(JSON.stringify({ backup: target, files: ids.length }));
}

backup().catch((error) => {
  console.error("Yedek alınamadı:", error.code || error.message);
  process.exitCode = 1;
});
