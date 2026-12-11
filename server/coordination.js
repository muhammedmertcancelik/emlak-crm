"use strict";
const crypto = require("node:crypto");
const { withDBLock } = require("./db");
const { parseBody, validateFields, fail, jsonResponse } = require("./security");
async function handle(req, res, auth, db, pathname) {
  if (!pathname.startsWith("/api/messages")) return false;
  const companyId = auth.companyId, userId = auth.user.id;
  if (pathname === "/api/messages" && req.method === "GET") {
    const sent = new URL(req.url, "http://localhost").searchParams.get("sent") === "true";
    const names = new Map(db.users.map(u => [u.id, u.fullName]));
    const messages = (db.messages || []).filter(m => m.companyId === companyId &&
      (sent ? m.senderId === userId && !m.senderDeletedAt : m.recipientId === userId && !m.recipientDeletedAt))
      .map(m => ({ ...m, senderName: names.get(m.senderId) || "Eski çalışan",
        recipientName: names.get(m.recipientId) || "Eski çalışan" }))
      .sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    jsonResponse(res, 200, messages);
    return true;
  }
  if (pathname === "/api/messages" && req.method === "POST") {
    if (!["owner", "admin", "agent", "secretary", "coordinator", "department_user"].includes(auth.membership.role)) fail("Mesaj gönderme yetkiniz yok.", 403);
    const body = await parseBody(req);
    validateFields(body, { recipientIds: "array", text: "string", requestId: "string" }, ["recipientIds", "text", "requestId"]);
    if (!body.text.trim() || !body.recipientIds.length) fail("Alıcı ve mesaj seçin.");
    await withDBLock(async (data, save) => {
      data.messages ||= [];
      if (data.messages.some(m => m.companyId === companyId && m.senderId === userId && m.requestId === body.requestId)) return;
      const recipients = [...new Set(body.recipientIds)];
      if (recipients.some(id => !data.companyMemberships.some(m => m.companyId === companyId && m.userId === id && m.status === "active"))) fail("Alıcılar bu ofisten seçilmeli.");
      const createdAt = new Date().toISOString();
      data.messages.push(...recipients.map(recipientId => ({
        id: crypto.randomUUID(), companyId, senderId: userId, recipientId,
        text: body.text.trim(), requestId: body.requestId, createdAt, readAt: null,
      })));
      await save(data);
    });
    jsonResponse(res, 201, { success: true });
    return true;
  }
  const match = pathname.match(/^\/api\/messages\/([^/]+)\/read$/);
  if (match && req.method === "POST") {
    await withDBLock(async (data, save) => {
      const message = (data.messages || []).find(m => m.id === match[1] && m.companyId === companyId && m.recipientId === userId && !m.recipientDeletedAt);
      if (!message) fail("Mesaj bulunamadı.", 404);
      message.readAt ||= new Date().toISOString();
      await save(data);
    });
    jsonResponse(res, 200, { success: true });
    return true;
  }
  const deleteMatch = pathname.match(/^\/api\/messages\/([^/]+)$/);
  if (deleteMatch && req.method === "DELETE") {
    const sent = new URL(req.url, "http://localhost").searchParams.get("sent") === "true";
    await withDBLock(async (data, save) => {
      const message = (data.messages || []).find(m => m.id === deleteMatch[1] && m.companyId === companyId &&
        (sent ? m.senderId === userId : m.recipientId === userId));
      if (!message) fail("Mesaj bulunamadı.", 404);
      const field = sent ? "senderDeletedAt" : "recipientDeletedAt";
      message[field] ||= new Date().toISOString();
      await save(data);
    });
    jsonResponse(res, 200, { success: true });
    return true;
  }
  fail("İşlem desteklenmiyor.", 405);
}
function restrict(req, auth, pathname) {
  // The followup endpoints enforce company membership and self-assignment.
  if (/^\/api\/followups(?:\/[^/]+(?:\/(?:complete|read))?)?$/.test(pathname)) return;
  if (auth.membership.role === "department_user") {
    if (req.method === "GET" && /^\/api\/media\/[^/]+$/.test(pathname)) return;
    if (req.method === "POST" && pathname === "/api/media") return;
    if (req.method === "GET" && /^\/api\/(?:properties(?:\/[^/]+)?|customers(?:\/[^/]+)?|followups|records\/(?:properties|customers)|departments|companies\/members|companies\/current|locations|stats)$/.test(pathname)) return;
    if (req.method === "POST" && (/^\/api\/(?:properties|customers)$/.test(pathname) || /^\/api\/followups\/[^/]+\/read$/.test(pathname))) return;
    fail("Departman panelinde bu işlem için yetkiniz yok.", 403);
  }
  if (auth.membership.role !== "coordinator") return;
  if (req.method === "POST" && ["/api/properties", "/api/customers", "/api/media"].includes(pathname)) return;
  if (req.method === "GET" && /^\/api\/media\/[^/]+$/.test(pathname)) return;
  if (req.method === "GET" && /^\/api\/(?:properties(?:\/[^/]+)?|customers(?:\/[^/]+)?|followups(?:\/[^/]+)?|records\/(?:properties|customers)|departments|companies\/members|companies\/current|locations|stats)$/.test(pathname)) return;
  if (req.method === "POST" && /^\/api\/followups\/[^/]+\/read$/.test(pathname)) return;
  fail("Genel Koordinasyon bu işlemi yapamaz. Bu panel görüntüleme ve mesajlaşma içindir.", 403);
}
module.exports = { handle, restrict };
