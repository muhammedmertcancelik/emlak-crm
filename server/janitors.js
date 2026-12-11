"use strict";
const { randomUUID } = require("node:crypto");
const { withDBLock } = require("./db");
const { parseBody, jsonResponse, fail, validateFields } = require("./security");

const schema = {
  fullName: "string",
  phone: "string",
  region: "string",
  products: "string",
};
const canAccess = (record, auth) =>
  record.companyId === auth.companyId &&
  (["owner", "admin"].includes(auth.membership.role) ||
    record.createdById === auth.user.id);

function validate(body) {
  validateFields(body, schema, ["fullName", "phone", "region"]);
  const result = {};
  for (const [key, max, title] of [
    ["fullName", 150, "Ad soyad"],
    ["phone", 30, "Telefon"],
    ["region", 250, "Bölge"],
    ["products", 5000, "Ürün bilgileri"],
  ]) {
    result[key] = (body[key] || "").trim();
    if (result[key].length > max)
      fail(`${title} en fazla ${max} karakter olabilir.`);
  }
  if (
    !/^\+?[\d\s().-]+$/.test(result.phone) ||
    !/^\d{10,15}$/.test(result.phone.replace(/\D/g, ""))
  )
    fail("Geçerli bir telefon numarası girin (10–15 rakam).");
  return result;
}

function present(record, db) {
  const member = (db.companyMemberships || []).find(
    (m) => m.companyId === record.companyId && m.userId === record.createdById,
  );
  const department = (db.departments || []).find(
    (d) => d.companyId === record.companyId && d.id === record.departmentId,
  );
  const creator =
    member && (db.users || []).find((u) => u.id === member.userId);
  return {
    ...record,
    createdByName: creator?.fullName || "Eski ekip üyesi",
    departmentName: department?.name || "",
  };
}

async function handle(req, res, auth, db, pathname) {
  const match = pathname.match(/^\/api\/(janitors|realtors)(?:\/([^/]+))?$/);
  if (!match) return false;
  const collection = match[1];
  const title = collection === "realtors" ? "Emlakçı" : "Kapıcı";
  const id = match[2];
  if (req.method === "GET") {
    const visible = (db[collection] || []).filter((record) =>
      canAccess(record, auth),
    );
    if (id) {
      const record = visible.find((row) => row.id === id);
      if (!record) fail(title + " kaydı bulunamadı.", 404);
      jsonResponse(res, 200, present(record, db));
    } else {
      const params = new URL(req.url, "http://localhost").searchParams;
      const query = (params.get("q") || "").trim().toLocaleLowerCase("tr-TR");
      const items = visible
        .map((row) => present(row, db))
        .filter((row) =>
          [
            row.fullName,
            row.phone,
            row.region,
            row.products,
            row.createdByName,
            row.departmentName,
          ]
            .join(" ")
            .toLocaleLowerCase("tr-TR")
            .includes(query),
        );
      const requested = Number(params.get("page"));
      const page = Math.min(
        Number.isSafeInteger(requested) && requested > 0 ? requested : 1,
        Math.max(1, Math.ceil(items.length / 30)),
      );
      jsonResponse(res, 200, {
        items: items.slice((page - 1) * 30, page * 30),
        total: items.length,
        page,
      });
    }
    return true;
  }
  if (!(
    (req.method === "POST" && !id) ||
    (["PUT", "DELETE"].includes(req.method) && id)
  ))
    fail("Bu işlem desteklenmiyor.", 405);
  const body = req.method === "DELETE" ? null : await parseBody(req);
  await withDBLock(async (lockedDb, save) => {
    lockedDb[collection] ||= [];
    const record =
      id &&
      lockedDb[collection].find((row) => row.id === id && canAccess(row, auth));
    if (id && !record) fail(title + " kaydı bulunamadı.", 404);
    if (req.method === "DELETE") {
      lockedDb[collection] = lockedDb[collection].filter((row) => row !== record);
      await save(lockedDb);
      jsonResponse(res, 200, { success: true });
      return;
    }
    const fields = validate(body);
    const now = new Date().toISOString();
    const saved = record || {
      id: collection + "-" + randomUUID(),
      companyId: auth.companyId,
      createdById: auth.user.id,
      departmentId: auth.membership.departmentId || null,
      createdAt: now,
    };
    Object.assign(saved, fields, { updatedAt: now });
    if (!record) lockedDb[collection].unshift(saved);
    await save(lockedDb);
    jsonResponse(res, record ? 200 : 201, present(saved, lockedDb));
  });
  return true;
}

module.exports = { handle };
