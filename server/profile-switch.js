"use strict";
const { resolveAuthContext, createToken } = require("./auth");
const { parseBody, validateFields, fail, jsonResponse } = require("./security");
const { withDBLock } = require("./db");
const { randomUUID } = require("node:crypto");
async function handle(req, res, db, pathname) {
  if (pathname !== "/api/auth/profile") return false;
  const admin = resolveAuthContext(req, db, { ignoreProfile: true });
  if (!admin) fail("Oturum açmanız gerekiyor.", 401);
  if (!["owner", "admin"].includes(admin.membership.role) || admin.user.mustChangePassword)
    fail("Profil geçişi yalnızca sistem yöneticisine açıktır.", 403);
  const profiles = (db.companyMemberships || []).filter(m =>
    m.companyId === admin.companyId && m.status === "active" &&
    ["agent", "department_user", "coordinator", "secretary"].includes(m.role))
    .flatMap(m => {
      const user = db.users.find(u => u.id === m.userId && u.status === "active");
      return user ? [{ userId: user.id, fullName: user.fullName, role: m.role }] : [];
    });
  if (req.method === "GET") jsonResponse(res, 200, profiles);
  else if (req.method === "POST") {
    const body = await parseBody(req);
    validateFields(body, { userId: "string" });
    const target = body.userId && profiles.find(p => p.userId === body.userId);
    if (body.userId && !target) fail("Bu profile geçiş yetkiniz yok.", 403);
    await withDBLock(async (data, save) => {
      data.auditLogs ||= [];
      data.auditLogs.push({ id: randomUUID(), companyId: admin.companyId, userId: admin.user.id,
        action: target ? "profile.switch" : "profile.return", recordId: target?.userId || admin.user.id,
        details: target ? target.fullName + " profiline geçildi" : "Yönetici profiline dönüldü", createdAt: new Date().toISOString() });
      await save(data);
    });
    jsonResponse(res, 200, { token: createToken({ userId: admin.user.id, companyId: admin.companyId,
      ...(target ? { profileUserId: target.userId } : {}) }, admin.authVersion) });
  } else fail("İşlem desteklenmiyor.", 405);
  return true;
}
module.exports = { handle };
