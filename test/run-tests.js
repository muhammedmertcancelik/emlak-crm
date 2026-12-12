const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "payidar-tests-"));
const realDataFile = path.join(__dirname, "../data/database.json");
const original = fs.existsSync(realDataFile) ? fs.readFileSync(realDataFile) : null;
let failed = false;
try {
  for (const name of [
    "test_multitenant_security.js",
    "test_e2e_api.js",
    "test_hardening.js",
    "test_office.js",
    "test_accounting.js",
    "test_broker.js",
    "test_property_visibility.js",
    "test_janitors.js",
    "test_product.js",
    "test_requested_changes.js",
    "test_crm_updates.js",
    "test_frontend.js",
    "test_mobile.js",
    "test_location_filters.js",
    "test_ui.js",
  ]) {
    const args =
      name === "test_hardening.js"
        ? ["--test", path.join(__dirname, name)]
        : [path.join(__dirname, name)];
    const result = spawnSync(process.execPath, args, {
      stdio: "inherit",
      env: {
        ...process.env,
        DATABASE_URL: "",
        CRM_BACKUP_DIR: path.join(dir, "backups"),
        CRM_TRUST_LOCAL_PROXY: "",
        CRM_DATA_FILE: path.join(dir, name + ".json"),
        CRM_UPLOAD_DIR: path.join(dir, "uploads"),
        NODE_ENV: "test",
      },
    });
    if (result.status !== 0) {
      failed = true;
    }
  }
  const after = fs.existsSync(realDataFile) ? fs.readFileSync(realDataFile) : null;
  if (original ? !after?.equals(original) : after !== null)
    throw new Error("Gerçek veritabanı test sırasında değişti.");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
