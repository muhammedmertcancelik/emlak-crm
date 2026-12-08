"use strict";
const { fail } = require("./security");
const legacySources = new Set([
  "telefon",
  "ilan",
  "whatsapp",
  "ofis",
  "tavsiye",
  "sosyal_medya",
  "diger",
]);
function normalizeLeadSource(value) {
  return !value || legacySources.has(value) ? "emlak" : value;
}
function customerLeadSource(db, companyId, value, existingValue) {
  const source = normalizeLeadSource(value);
  if (source === "emlak") return source;
  const advisorIds = new Set(
    (db.companyMemberships || [])
      .filter(
        (m) =>
          m.companyId === companyId &&
          m.role === "agent" &&
          m.status === "active",
      )
      .map((m) => m.userId),
  );
  const matches = (db.users || []).filter(
    (u) => advisorIds.has(u.id) && (u.id === source || u.fullName === source),
  );
  if (!matches.length && source === existingValue) return source;
  if (matches.length !== 1)
    fail("Hak sahibi olarak Ofis veya ofisinizdeki bir danışmanı seçin.");
  return matches[0].id;
}
module.exports = { normalizeLeadSource, customerLeadSource };
