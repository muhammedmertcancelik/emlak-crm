"use strict";
const { fail } = require("./security");
const responsibleIds = record => Array.isArray(record.assignedUserIds) && record.assignedUserIds.length
  ? record.assignedUserIds : [record.assignedToUserId || record.createdById].filter(Boolean);

function normalizeAssignments(body, existing, kind, auth, db) {
  const multi = kind === "customers";
  const provided = Object.hasOwn(body, "assignedToUserId") || (multi && Object.hasOwn(body, "assignedUserIds"));
  if (existing && !provided) return;
  let ids = multi && Object.hasOwn(body, "assignedUserIds") ? body.assignedUserIds :
    [body.assignedToUserId].filter(Boolean);
  if (!Array.isArray(ids) || ids.some(id => typeof id !== "string" || !id)) fail("Geçerli danışmanlar seçin.");
  ids = [...new Set(ids)];
  if (ids.length > 20) fail("En fazla 20 danışman seçebilirsiniz.");
  for (const id of ids) {
    const member = (db.companyMemberships || []).find(m => m.companyId === auth.companyId && m.userId === id && m.status === "active");
    const user = (db.users || []).find(u => u.id === id && u.status === "active");
    if (!member || !user) fail("Seçilen danışman bu ofiste aktif olmalı.");
    if (id !== auth.user.id && member.role !== "agent" && !responsibleIds(existing || {}).includes(id))
      fail("Kendinizi veya ofisinizdeki danışmanları seçin.");
  }
  if (multi) body.assignedUserIds = ids;
  body.assignedToUserId = ids[0] || null;
}
module.exports = { responsibleIds, normalizeAssignments };
