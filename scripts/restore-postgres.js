"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { openPostgres } = require("../server/postgres");
const { readSnapshot, validateFiles, copyFiles } = require("./snapshot");

async function restore() {
  const source = process.argv[2];
  if (!source || !process.env.DATABASE_URL || !process.env.CRM_UPLOAD_DIR) {
    throw new Error("Yedek klasörü, DATABASE_URL ve CRM_UPLOAD_DIR gerekli.");
  }
  const uploads = path.join(source, "uploads");
  const destination = path.resolve(process.env.CRM_UPLOAD_DIR);
  const data = readSnapshot(path.join(source, "database.json"));
  const ids = validateFiles(data, uploads);
  if (fs.existsSync(destination)) {
    throw new Error("CRM_UPLOAD_DIR henüz oluşturulmamış bir klasör olmalı.");
  }
  const postgres = openPostgres(process.env.DATABASE_URL);
  try {
    await postgres.importSnapshot(data, () => {
      copyFiles(ids, uploads, destination);
      validateFiles(data, destination);
    });
    console.log(JSON.stringify({
      files: ids.length,
      records: Object.fromEntries(Object.entries(data).filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, value.length])),
    }));
  } finally {
    await postgres.close();
  }
}

restore().catch((error) => {
  console.error("Geri yükleme tamamlanamadı:", error.code || error.message);
  process.exitCode = 1;
});
