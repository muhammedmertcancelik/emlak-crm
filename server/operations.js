"use strict";
const crypto = require("node:crypto");
const { withDBLock } = require("./db");
const { hashPassword } = require("./auth");
const { normalizeLeadSource } = require("./customer-source");
const accounting = require("./accounting");
const { isResponsible: owns, canViewOfficeRecord } = require("./record-access");
const { parseBody, jsonResponse, fail, validateFields } = require("./security");
const broker = (auth) => ["owner", "admin"].includes(auth.membership.role);
function scope(db, auth) {
  if (broker(auth)) return;
  if (auth.membership.role === "department_user") {
    for (const key of ["properties", "customers"])
      db[key] = (db[key] || []).filter(row => row.companyId === auth.companyId && (row.createdById === auth.user.id ||
        (key === "customers" && (db.departments || []).some(d => d.id === auth.membership.departmentId && d.companyId === auth.companyId && require("./db").isCoordinationName(d.name)))));
    db.followUps = (db.followUps || []).filter(row => row.companyId === auth.companyId && row.assignedToUserId === auth.user.id);
    db.departments = (db.departments || []).filter(row => row.companyId === auth.companyId && row.id === auth.membership.departmentId);
    return;
  }
  if (auth.membership.role === "secretary") return;
  if (auth.membership.role === "coordinator") {
    for (const key of ["properties", "customers", "followUps"])
      db[key] = (db[key] || []).filter(row => row.companyId === auth.companyId);
    return;
  }
  for (const key of ["properties", "customers"])
    db[key] = (db[key] || []).filter(
      (x) => canViewOfficeRecord(key, x, auth, db),
    );
  db.followUps = (db.followUps || []).filter(
    (x) =>
      x.companyId === auth.companyId && x.assignedToUserId === auth.user.id,
  );
}
function amount(value) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1e12
  )
    fail("Geçersiz tutar.");
  return Math.round(value * 100);
}
function members(db, companyId) {
  return (db.companyMemberships || []).filter(
    (m) => m.companyId === companyId && m.status === "active",
  );
}
function requireBroker(auth) {
  if (!broker(auth)) fail("Bu işlem broker yetkisi gerektirir.", 403);
}
async function handle(req, res, auth, db, pathname) {
  if (await require("./janitors").handle(req, res, auth, db, pathname)) return true;
  if (await require("./coordination").handle(req, res, auth, db, pathname)) return true;
  require("./coordination").restrict(req, auth, pathname);
  if (await require("./broker").handle(req, res, auth, db, pathname))
    return true;
  if (await accounting.handle(req, res, auth, db, pathname)) return true;
  if (await require("./media").handle(req, res, auth, db, pathname))
    return true;
  if (pathname === "/api/locations" && req.method === "GET") {
    const locations = require("../data/locations.json");
    const params = new URL(req.url, "http://localhost").searchParams;
    const city = locations.provinces.find((p) => p.name === params.get("city"));
    const district = locations.districts.find(
      (d) => d.provinceId === city?.id && d.name === params.get("district"),
    );
    jsonResponse(res, 200, {
      cities: locations.provinces.map((p) => p.name),
      districts: locations.districts
        .filter((d) => d.provinceId === city?.id)
        .map((d) => d.name),
      neighborhoods: locations.neighborhoods
        .filter((n) => n.districtId === district?.id)
        .map((n) => n.name),
    });
    return true;
  }
  if (!broker(auth) && req.method !== "GET") {
    const match = pathname.match(
      /^\/api\/(properties|customers)\/([^/]+)(?:\/[^/]+)?$/,
    );
    const record =
      match &&
      (db[match[1]] || []).find(
        (x) => x.id === match[2] && x.companyId === auth.companyId,
      );
    if (record && !owns(record, auth))
      fail("Bu kaydı düzenleme yetkiniz yok.", 403);
  }
  if (
    ["POST", "PUT"].includes(req.method) &&
    /^\/api\/(properties|customers)(?:\/[^/]+)?$/.test(pathname)
  ) {
    const body = await parseBody(req);
    const collection = pathname.split("/")[2];
    const id = pathname.split("/")[3];
    const existing =
      id &&
      (db[collection] || []).find(
        (item) => item.id === id && item.companyId === auth.companyId,
      );
    const merged = { ...existing, ...body };
    if (auth.membership.role === "department_user" && body.assignedToUserId && body.assignedToUserId !== auth.user.id)
      fail("Yalnızca kendi adınıza kayıt ekleyebilirsiniz.", 403);
    if (
      collection === "customers" &&
      (merged.preferredFloorTypes || []).some(
        (type) => !["zemin_kat", "ara_kat", "ust_kat"].includes(type),
      )
    )
      fail("Tercih edilen kat konumu geçersiz.");
    if (
      collection === "customers" &&
      !merged.preferredCity &&
      (merged.preferredNeighborhoods || []).length
    )
      fail("Mahalle seçmek için önce il ve ilçe seçin.");
    if (collection === "customers" && merged.preferredCity) {
      const locations = require("../data/locations.json");
      const city = locations.provinces.find(
        (province) => province.name === merged.preferredCity,
      );
      if (!city) fail("Tercih edilen il geçersiz.");
      const allowedDistricts = new Set(
        locations.districts
          .filter((district) => district.provinceId === city.id)
          .map((district) => district.name),
      );
      if (
        (merged.preferredDistricts || []).some(
          (district) => !allowedDistricts.has(district),
        )
      )
        fail("Tercih edilen ilçeler seçilen ile ait olmalı.");
      const selectedDistrictIds = new Set(
        locations.districts
          .filter(
            (district) =>
              district.provinceId === city.id &&
              (merged.preferredDistricts || []).includes(district.name),
          )
          .map((district) => district.id),
      );
      const allowedNeighborhoods = new Set(
        locations.neighborhoods
          .filter((neighborhood) =>
            selectedDistrictIds.has(neighborhood.districtId),
          )
          .map((neighborhood) => neighborhood.name),
      );
      if (
        (merged.preferredNeighborhoods || []).some(
          (neighborhood) => !allowedNeighborhoods.has(neighborhood),
        )
      )
        fail("Tercih edilen mahalleler seçilen ilçelere ait olmalı.");
    }
    const assignedId =
      merged.assignedToUserId;
    const member = members(db, auth.companyId).find(
      (m) => m.userId === assignedId,
    );
    if (assignedId && !member) fail("Sorumlu çalışan bu ofise ait olmalı.");
    const dept = (db.departments || []).find(
      (d) => d.id === member?.departmentId && d.companyId === auth.companyId,
    );
    const criteria = dept?.customCriteria || {};
    if (member?.role === "agent" && dept) {
      const selections =
        collection === "properties"
          ? {
              types: [merged.type || "daire"],
              statuses: [
                { satildi: "satilik", kiralandi: "kiralik" }[merged.status] ||
                  merged.status ||
                  "satilik",
              ],
              rooms: merged.type === "arsa" ? [] : [merged.rooms || "3+1"],
              districts: merged.district ? [merged.district] : [],
            }
          : {
              types: merged.preferredTypes || [],
              statuses: merged.preferredStatuses || [],
              rooms: merged.preferredRooms || [],
              districts: merged.preferredDistricts || [],
            };
      for (const [key, values] of Object.entries(selections))
        if (
          criteria[key]?.length &&
          values.length &&
          !values.some((value) => criteria[key].includes(value))
        )
          fail(
            "Seçilen danışmanın departmanı bu kaydın " +
              {
                types: "ürün",
                statuses: "işlem",
                rooms: "oda",
                districts: "bölge",
              }[key] +
              " kriterine uygun değil.",
          );
    }
  }
  const companyId = auth.companyId;
  const send = (data, status = 200) => {
    jsonResponse(res, status, data);
    return true;
  };
  if (
    ["POST", "PUT"].includes(req.method) &&
    /^\/api\/departments(?:\/[^/]+)?$/.test(pathname)
  ) {
    requireBroker(auth);
    const body = await parseBody(req);
    const criteria = body.customCriteria || {};
    const allowed = {
      types: [
        "daire",
        "villa",
        "mustakil",
        "residans",
        "arsa",
        "isyeri",
        "dukkan",
      ],
      statuses: ["satilik", "kiralik"],
      rooms: ["1+0", "1+1", "2+1", "3+1", "4+1", "5+1", "6+1", "7+1"],
    };
    for (const [key, values] of Object.entries(allowed))
      if (
        criteria[key] !== undefined &&
        (!Array.isArray(criteria[key]) ||
          criteria[key].some((value) => !values.includes(value)))
      )
        fail("Departman kriteri geçersiz.");
    if (
      criteria.districts !== undefined &&
      (!Array.isArray(criteria.districts) ||
        criteria.districts.some((value) => typeof value !== "string"))
    )
      fail("Bölge seçimi geçersiz.");
  }
  if (pathname === "/api/staff" && req.method === "POST") {
    requireBroker(auth);
    const body = await parseBody(req);
    validateFields(
      body,
      {
        username: "string",
        password: "string",
        fullName: "string",
        departmentId: "string",
        role: "string",
      },
      [],
    );
    body.username = body.username?.trim() || "danisman-" + crypto.randomBytes(4).toString("hex");
    body.password ||= crypto.randomBytes(9).toString("base64url");
    body.fullName = body.fullName?.trim() || body.username;
    body.role ||= "agent";
    if (!["agent", "secretary", "coordinator", "department_user"].includes(body.role)) fail("Geçersiz rol.");
    const passwordHash = hashPassword(body.password);
    await withDBLock(async (data, save) => {
      const existingUser = data.users.find(u => [u.username, u.email].some(v => v?.toLowerCase() === body.username.toLowerCase()));
      const existingMemberships = existingUser ? data.companyMemberships.filter(m => m.userId === existingUser.id) : [];
      const restorable = existingMemberships.find(m => m.companyId === companyId && m.status === "inactive" && ["agent", "secretary", "coordinator", "department_user"].includes(m.role));
      const canRestore = restorable && existingMemberships.every(m => m.companyId === companyId && m.status === "inactive" && ["agent", "secretary", "coordinator", "department_user"].includes(m.role));
      if (
        existingUser && !canRestore
      )
        fail("Bu kullanıcı adıyla bir hesap zaten var. Mevcut hesabın panelini Danışmanlar → Düzenle bölümünden değiştirebilir veya farklı bir kullanıcı adı seçebilirsiniz. Kullanıcı adını boş bırakırsanız otomatik oluşturulur.", 409);
      const dept = (data.departments || []).find(
        (d) => (!body.departmentId || d.id === body.departmentId) && d.companyId === companyId,
      );
      if (!dept) fail("Bu ofise ait departman seçin.");
      if (canRestore) {
        existingUser.passwordHash = passwordHash;
        existingUser.authVersion = (existingUser.authVersion || 0) + 1;
        existingUser.mustChangePassword = false;
        existingUser.status = "active";
        existingUser.fullName = body.fullName;
        restorable.status = "active";
        restorable.role = body.role;
        restorable.departmentId = dept.id;
        require("./broker").audit(data, auth, "staff_reactivated", existingUser.id, existingUser.fullName);
        await save(data);
        return;
      }
      const id = crypto.randomUUID();
      data.users.push({
        id,
        username: body.username.toLowerCase(),
        email: id + "@local.invalid",
        fullName: body.fullName.trim(),
        passwordHash,
        status: "active",
        createdAt: new Date().toISOString(),
      });
      data.companyMemberships.push({
        id: crypto.randomUUID(),
        userId: id,
        companyId,
        role: body.role,
        status: "active",
        departmentId: dept.id,
        joinedAt: new Date().toISOString(),
      });
      dept.assignedUserIds = [
        ...new Set([...(dept.assignedUserIds || []), id]),
      ];
      await save(data);
    });
    return send({ success: true, username: body.username, initialPassword: body.password }, 201);
  }
  const passwordMatch = pathname.match(/^\/api\/staff\/([^/]+)\/password$/);
  if (passwordMatch && req.method === "POST") {
    requireBroker(auth);
    const body = await parseBody(req);
    validateFields(body, { password: "string" }, ["password"]);
    const passwordHash = hashPassword(body.password);
    await withDBLock(async (data, save) => {
      const member = members(data, companyId).find(m => m.id === passwordMatch[1] && ["agent", "secretary", "coordinator", "department_user"].includes(m.role));
      if (!member) fail("Danışman bulunamadı.", 404);
      if (data.companyMemberships.some(m => m.userId === member.userId && m.companyId !== companyId && m.status === "active"))
        fail("Birden fazla ofiste çalışan kullanıcı parolasını kendi hesabından değiştirmeli.");
      const user = data.users.find(u => u.id === member.userId);
      if (!user) fail("Kullanıcı bulunamadı.", 404);
      user.passwordHash = passwordHash;
      user.authVersion = (user.authVersion || 0) + 1;
      user.mustChangePassword = false;
      require("./broker").audit(data, auth, "staff_password_reset", member.userId, user.fullName);
      await save(data);
    });
    return send({ success: true });
  }
  const staffMatch = pathname.match(/^\/api\/staff\/([^/]+)$/);
  if (staffMatch && req.method === "PUT") {
    requireBroker(auth);
    const body = await parseBody(req);
    validateFields(body, { fullName: "string", username: "string", email: "string", phone: "string", password: "string", role: "string" }, []);
    if (body.role && !["agent", "secretary", "coordinator", "department_user"].includes(body.role)) fail("Ge?ersiz rol.");
    let fullName = (body.fullName || "").trim();
    let username = (body.username || "").trim().toLowerCase();
    const email = (body.email || "").trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Geçerli bir e-posta girin.");
    const passwordHash = body.password ? hashPassword(body.password) : null;
    await withDBLock(async (data, save) => {
      const member = members(data, companyId).find(m => m.id === staffMatch[1] && ["agent", "secretary", "coordinator", "department_user"].includes(m.role));
      if (!member) fail("Çalışan bulunamadı.", 404);
      if (data.companyMemberships.some(m => m.userId === member.userId && m.companyId !== companyId && m.status === "active"))
        fail("Birden fazla ofiste çalışan kullanıcı bilgilerini kendi hesabından güncellemeli.");
      const user = data.users.find(u => u.id === member.userId);
      if (!user) fail("Kullanıcı bulunamadı.", 404);
      if (!username && !email) username = user.username || "danisman-" + crypto.randomBytes(4).toString("hex");
      fullName ||= user.fullName || username;
      if (body.role) member.role = body.role;
      const identifiers = [username, email].filter(Boolean);
      if (data.users.some(u => u.id !== user.id && [u.username, u.email].some(value => value && identifiers.includes(value.toLowerCase()))))
        fail("Kullanıcı adı veya e-posta başka bir hesapta kullanılıyor.", 409);
      Object.assign(user, { fullName, username, email: email || user.id + "@local.invalid", phone: (body.phone || "").trim() });
      if (passwordHash) {
        user.passwordHash = passwordHash;
        user.authVersion = (user.authVersion || 0) + 1;
        user.mustChangePassword = false;
      }
      require("./broker").audit(data, auth, "staff_updated", user.id, fullName);
      await save(data);
    });
    return send({ success: true });
  }
  if (staffMatch && req.method === "DELETE") {
    requireBroker(auth);
    await withDBLock(async (data, save) => {
      const activeMembers = members(data, companyId);
      if (
        !activeMembers.some(
          (m) => m.userId === auth.user.id && broker({ membership: m }),
        )
      )
        fail("Bu işlem broker yetkisi gerektirir.", 403);
      const advisor = activeMembers.find(
        (m) => m.id === staffMatch[1] && ["agent", "secretary", "coordinator", "department_user"].includes(m.role),
      );
      if (!advisor) fail("Danışman bulunamadı.", 404);
      advisor.status = "inactive";
      advisor.departmentId = null;
      for (const dept of data.departments || []) {
        if (dept.companyId === companyId && dept.leaderUserId === advisor.userId)
          dept.leaderUserId = null;
      }
      for (const collection of ["properties", "customers", "followUps"]) {
        for (const record of data[collection] || []) {
          if (
            record.companyId === companyId &&
            (record.assignedToUserId || record.createdById) === advisor.userId
          )
            record.assignedToUserId = auth.user.id;
        }
      }
      await save(data);
    });
    return send({ success: true });
  }
  if (pathname === "/api/sales" && req.method === "POST") {
    requireBroker(auth);
    const body = await parseBody(req);
    const paymentEntry =
      body.receivedAmount !== undefined || body.receivableAmount !== undefined;
    validateFields(
      body,
      {
        propertyId: "string",
        customerId: "string",
        advisorId: "string",
        customerSourceId: "string",
        propertySourceId: "string",
        gross: "number",
        deductions: "number",
        distributable: "number",
        shares: "array",
        requestId: "string",
        receivedAmount: "number",
        receivableAmount: "number",
        isCredit: "boolean",
      },
      [
        "propertyId",
        "customerId",
        "advisorId",
        ...(paymentEntry
          ? ["receivedAmount", "receivableAmount", "isCredit"]
          : ["gross", "deductions", "distributable"]),
        "requestId",
      ],
    );
    if (
      paymentEntry &&
      ["gross", "deductions", "distributable", "shares"].some(
        (key) => body[key] !== undefined,
      )
    )
      fail(
        "Tahsilat alanlarıyla eski komisyon alanları birlikte kullanılamaz.",
      );
    const receivedAmount = paymentEntry ? amount(body.receivedAmount) : null;
    const receivableAmount = paymentEntry
      ? amount(body.receivableAmount)
      : null;
    const totalAmount = paymentEntry ? receivedAmount + receivableAmount : null;
    const gross = paymentEntry ? totalAmount : amount(body.gross),
      deductions = paymentEntry ? 0 : amount(body.deductions),
      distributable = paymentEntry ? 0 : amount(body.distributable);
    if (deductions > gross || distributable > gross - deductions)
      fail("Kesinti ve dağıtılacak tutar net kazancı aşamaz.");
    let sale;
    await withDBLock(async (data, save) => {
      data.sales ||= [];
      sale = data.sales.find(
        (s) => s.companyId === companyId && s.requestId === body.requestId,
      );
      if (sale) return;
      const prop = data.properties.find(
        (p) => p.id === body.propertyId && p.companyId === companyId,
      );
      const customer = data.customers.find(
        (c) => c.id === body.customerId && c.companyId === companyId,
      );
      const member = members(data, companyId).find(
        (m) => m.userId === body.advisorId,
      );
      if (!prop || !customer || !member)
        fail("Satış kayıtları aynı ofise ait olmalı.");
      const hasSources = paymentEntry;
      if (hasSources) {
        const resolve = value => {
          if (value === "emlak") return "emlak";
          const candidates = members(data, companyId).filter(m => m.role === "agent" &&
            (m.userId === value || data.users.find(u => u.id === m.userId)?.fullName === value));
          if (candidates.length !== 1) fail("Satıştan önce müşteri ve portföy kayıtlarında hak sahibini seçin.");
          return candidates[0].userId;
        };
        body.customerSourceId = resolve(customer.leadSource);
        body.propertySourceId = resolve(prop.portfolioSource);
        if (member.role !== "agent") fail("Satışı bitiren danışmanı seçin.");
      }
      if (
        ["satildi", "kiralandi"].includes(prop.status) ||
        data.sales.some(
          (s) =>
            s.companyId === companyId &&
            s.propertyId === prop.id &&
            !s.cancelledAt,
        )
      )
        fail("Bu portföyün satışı zaten kapatıldı.", 409);
      const departments = (data.departments || []).filter(
        (d) => d.companyId === companyId,
      );
      const targets = [
        { id: "company", name: "Emlak şirketi" },
        ...departments.filter((d) => !d.permanent),
      ];
      const shares = (body.shares || []).map((value) => {
        const split = value.lastIndexOf("=");
        return {
          id: value.slice(0, split),
          percent: Number(value.slice(split + 1)),
        };
      });
      if (
        !paymentEntry &&
        (shares.length !== targets.length ||
          new Set(shares.map((s) => s.id)).size !== targets.length ||
          shares.some(
            (s) =>
              !targets.some((t) => t.id === s.id) ||
              !Number.isFinite(s.percent) ||
              s.percent < 0 ||
              s.percent > 100,
          ) ||
          Math.abs(shares.reduce((sum, s) => sum + s.percent, 0) - 100) >
            0.00001)
      )
        fail("Şirket ve tüm departmanların payı toplam yüzde 100 olmalı.");
      let remaining = distributable;
      const allocations = shares.map((share, i) => {
        const cents =
          i === shares.length - 1
            ? remaining
            : Math.floor((distributable * share.percent) / 100);
        remaining -= cents;
        return {
          ...share,
          name: targets.find((t) => t.id === share.id).name,
          cents,
        };
      });
      sale = {
        id: crypto.randomUUID(),
        requestId: body.requestId,
        companyId,
        propertyId: prop.id,
        propertyTitle: prop.title,
        previousPropertyStatus: prop.status,
        previousCustomerStatus: customer.status,
        previousCustomerPipelineStatus: customer.pipelineStatus,
        transactionType: prop.status === "kiralik" ? "kiralik" : "satilik",
        propertyType: prop.type,
        portfolioSource: prop.portfolioSource || null,
        customerId: customer.id,
        customerName: customer.name,
        customerLeadSource: normalizeLeadSource(customer.leadSource),
        ...(hasSources
          ? {
              distributionRules: accounting.rulesFor(data, companyId),
              customerSourceId: body.customerSourceId,
              propertySourceId: body.propertySourceId,
            }
          : {}),
        advisorId: member.userId,
        departmentId: member.departmentId,
        departmentName:
          departments.find((d) => d.id === member.departmentId)?.name || "",
        ...(paymentEntry
          ? {
              receivedAmount,
              receivableAmount,
              totalAmount,
              isCredit: body.isCredit,
            }
          : {}),
        gross,
        deductions,
        net: gross - deductions,
        distributable,
        companyNet: hasSources
          ? 0
          : paymentEntry
            ? receivedAmount
            : gross -
              deductions -
              distributable +
              (allocations.find((a) => a.id === "company")?.cents || 0),
        allocations,
        createdAt: new Date().toISOString(),
        createdById: auth.user.id,
      };
      data.sales.push(sale);
      prop.status = prop.status === "kiralik" ? "kiralandi" : "satildi";
      prop.updatedAt = sale.createdAt;
      customer.pipelineStatus = customer.status = "kapandi_basarili";
      customer.updatedAt = sale.createdAt;
      await save(data);
    });
    return send(sale, 201);
  }
  if (pathname === "/api/finance" && req.method === "GET") {
    requireBroker(auth);
    const summary = accounting.overview(db, companyId);
    return send({
      accounting: summary,
      sales: (db.sales || [])
        .filter((s) => s.companyId === companyId && !s.cancelledAt)
        .map((sale) => {
          const customer = (db.customers || []).find(
            (c) => c.id === sale.customerId && c.companyId === companyId,
          );
          return {
            ...sale,
            distribution: summary.results.find((r) => r.saleId === sale.id),
            customerName:
              customer?.name || sale.customerName || "Silinmiş müşteri",
            customerLeadSource: normalizeLeadSource(
              customer?.leadSource ?? sale.customerLeadSource,
            ),
          };
        }),
    });
  }
  if (pathname === "/api/reports" && req.method === "GET") {
    requireBroker(auth);
    const month =
      new URL(req.url, "http://localhost").searchParams.get("month") ||
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
      }).format(new Date());
    if (!/^\d{4}-\d{2}$/.test(month)) fail("Geçersiz ay.");
    const dateKey = (date) =>
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(date));
    const sales = (db.sales || []).filter(
      (s) => s.companyId === companyId && !s.cancelledAt,
    );
    const now = new Date();
    const today = dateKey(now);
    const start = new Date(today + "T00:00:00+03:00");
    start.setUTCDate(
      start.getUTCDate() -
        ((new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7),
    );
    const weekStart = dateKey(start);
    const periods = [
      ["Günlük", (s) => dateKey(s.createdAt) === today],
      [
        "Haftalık",
        (s) =>
          dateKey(s.createdAt) >= weekStart && dateKey(s.createdAt) <= today,
      ],
      ["Aylık", (s) => dateKey(s.createdAt).startsWith(month)],
      ["Yıllık", (s) => dateKey(s.createdAt).startsWith(today.slice(0, 4))],
    ].map(([name, filter]) => ({
      name,
      count: sales.filter(filter).length,
      net: sales.filter(filter).reduce((a, s) => a + s.companyNet, 0),
    }));
    const ranking = members(db, companyId)
      .filter((m) => m.role === "agent")
      .map((m) => {
        const user = db.users.find((u) => u.id === m.userId);
        return {
          id: m.userId,
          name: user?.fullName,
          department:
            (db.departments || []).find((d) => d.id === m.departmentId)?.name ||
            "Atanmamış",
          revenue: sales
            .filter(
              (s) =>
                s.advisorId === m.userId &&
                dateKey(s.createdAt).startsWith(month),
            )
            .reduce((a, s) => a + s.companyNet, 0),
          properties: (db.properties || []).filter(
            (p) =>
              p.companyId === companyId &&
              p.createdById === m.userId &&
              p.createdAt &&
              dateKey(p.createdAt).startsWith(month),
          ).length,
          followups: (db.followUps || []).filter(
            (t) =>
              t.companyId === companyId &&
              t.assignedToUserId === m.userId &&
              t.isCompleted &&
              t.completedAt &&
              dateKey(t.completedAt).startsWith(month),
          ).length,
        };
      });
    return send({
      periods,
      ranking,
      month,
    });
  }

  if (
    ["POST", "PUT"].includes(req.method) &&
    /^\/api\/properties(?:\/[^/]+)?$/.test(pathname)
  ) {
    const body = await parseBody(req);
    for (const src of [
      ...(body.images || []),
      ...(body.videos || []),
      ...(body.documents || []),
    ]) {
      if (!src.startsWith("/api/media/")) {
        if ((body.images || []).includes(src) && src.startsWith("https://"))
          continue;
        fail("Dosyayı bu ofise yükleyin.");
      }
      const file = (db.media || []).find(
        (m) => "/api/media/" + m.id === src && m.companyId === companyId,
      );
      if (!file) fail("Dosya bu ofise ait değil.");
    }
  }
  return false;
}
module.exports = { handle, scope };
