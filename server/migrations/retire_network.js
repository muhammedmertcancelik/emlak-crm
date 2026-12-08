"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { removeRetiredNetwork, DATA_FILE } = require("../db");

// Run with the application stopped. Preserve the exact original before migration.
function migrate(file = DATA_FILE) {
  const original = fs.readFileSync(file, "utf8");
  const data = JSON.parse(original);
  const before = JSON.stringify(data);
  removeRetiredNetwork(data);
  let clearedAssignments = 0;
  for (const kind of ["properties", "customers"]) {
    for (const record of data[kind] || []) {
      if (
        record.assignedToUserId &&
        !(data.companyMemberships || []).some(
          (m) =>
            m.companyId === record.companyId &&
            m.userId === record.assignedToUserId &&
            m.role === "agent" &&
            m.status === "active",
        )
      ) {
        record.assignedToUserId = null;
        clearedAssignments++;
      }
    }
  }
  if (JSON.stringify(data) === before)
    return { changed: false, clearedAssignments: 0 };
  const directory = path.join(path.dirname(file), "backups");
  fs.mkdirSync(directory, { recursive: true });
  const backup = path.join(
    directory,
    "before-network-retirement-" + crypto.randomUUID() + ".json",
  );
  fs.writeFileSync(backup, original, { flag: "wx", mode: 0o600 });
  const temporary = file + ".migration-" + crypto.randomUUID();
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temporary, file);
  return { changed: true, clearedAssignments, backup };
}
if (require.main === module) console.log(JSON.stringify(migrate()));
module.exports = { migrate };
