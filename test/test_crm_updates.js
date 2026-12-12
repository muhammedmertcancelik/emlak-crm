"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { pathToFileURL } = require("node:url");
const { JSDOM } = require("jsdom");
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "payidar-updates-"));
Object.assign(process.env, { NODE_ENV: "test", DATABASE_URL: "", PORT: "0",
  CRM_DATA_FILE: path.join(sandbox, "db.json"), CRM_UPLOAD_DIR: path.join(sandbox, "uploads"), CRM_BACKUP_DIR: path.join(sandbox, "backups") });
const server = require("../server/index");
const { withDBLock, readDB } = require("../server/db");
const nativeFetch = global.fetch;
let dom;
(async () => {
  if (!server.listening) await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  async function request(route, token, body, method = body ? "POST" : "GET") {
    const response = await nativeFetch(base + "/api" + route, { method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, data: await response.json() };
  }
  const password = "Local-updates-2026!";
  const register = async email => (await request("/auth/register", null, { email, password, fullName: email, companyName: email, city: "İstanbul" })).data;
  const owner = await register("updates@test.example"), outsider = await register("other-updates@test.example");
  const staff = async (username, role) => {
    assert.equal((await request("/staff", owner.token, { username, role, fullName: username, password })).status, 201);
    return (await request("/auth/login", null, { email: username, password })).data;
  };
  const a = await staff("updates-agent-a", "agent"), b = await staff("updates-agent-b", "agent");
  const coordinator = await staff("updates-coordinator", "coordinator"), department = await staff("updates-department", "department_user");
  const secretary = await staff("updates-secretary", "secretary");
  for (const user of [owner, a, coordinator, department, secretary]) {
    for (const assignedToUserId of [user.user.id, b.user.id]) {
      const result = await request("/properties", user.token, { title: "Atama", price: 2500000.5, doorNumber: "12/A", assignedToUserId });
      assert.equal(result.status, 201, JSON.stringify(result.data));
      assert.equal(result.data.assignedToUserId, assignedToUserId);
      assert.equal((await request("/properties/" + result.data.id, user.token)).data.doorNumber, "12/A");
    }
  }
  assert.equal((await request("/properties", a.token, { title: "Foreign", price: 1, assignedToUserId: outsider.user.id })).status, 400);
  const shared = await request("/customers", coordinator.token, { name: "Ortak müşteri", phone: "05551112233", assignedUserIds: [a.user.id, b.user.id], preferredRooms: ["2+1", "3+1"], minBudget: 2000000, totalBudget: 4000000, minNetArea: 100, maxNetArea: 150 });
  assert.equal(shared.status, 201, JSON.stringify(shared.data));
  const customerId = shared.data.id;
  for (const user of [a, b]) {
    assert.equal((await request("/customers/" + customerId, user.token)).status, 200);
    assert.ok((await request("/records/customers?mine=true", user.token)).data.items.some(row => row.id === customerId));
    assert.equal((await request("/customers/" + customerId, user.token, { notes: user.user.id }, "PUT")).status, 200);
  }
  assert.equal((await request("/customers/" + customerId, outsider.token)).status, 404);
  assert.equal((await request("/customers", a.token, { name: "Invalid", assignedUserIds: [outsider.user.id] })).status, 400);
  assert.equal((await request("/customers", a.token, { name: "Invalid range", minNetArea: 200, maxNetArea: 100 })).status, 400);
  assert.equal((await request("/customers/" + customerId, owner.token, { maxNetArea: 80 }, "PUT")).status, 400);
  const cFilters = "/records/customers?minBudget=3000000&maxBudget=5000000&minArea=120&maxArea=200&rooms=3%2B1";
  assert.ok((await request(cFilters, b.token)).data.items.some(row => row.id === customerId));
  assert.equal((await request("/records/customers?minBudget=5000000", b.token)).data.total, 0);
  assert.equal((await request("/records/customers?maxArea=90", b.token)).data.total, 0);
  assert.equal((await request("/records/customers?minArea=200&maxArea=100", owner.token)).status, 400);
  const p = (await request("/properties", owner.token, { title: "Filtre hedefi", price: 3000000, netArea: 120, grossArea: 150, buildingAge: 0, floor: 0, city: "İstanbul", district: "Kadıköy", neighborhood: "Fenerbahçe", rooms: "3+1", hasElevator: true, assignedToUserId: a.user.id })).data;
  const pFilters = "/records/properties?min=3000000&max=3000000&minArea=120&maxArea=120&maxAge=0&minFloor=0&maxFloor=0&district=" + encodeURIComponent("Kadıköy") + "&hasElevator=true";
  assert.deepEqual((await request(pFilters, a.token)).data.items.map(row => row.id), [p.id]);
  assert.deepEqual((await request(pFilters + "&mine=true", a.token)).data.items.map(row => row.id), [p.id]);
  assert.equal((await request(pFilters + "&mine=true", b.token)).data.total, 0);
  assert.equal((await request("/records/properties?min=NaN", owner.token)).status, 400);
  assert.equal((await request("/records/properties?min=9&max=1", owner.token)).status, 400);
  assert.equal((await request("/records/properties?minArea=1000", owner.token)).data.total, 0);
  const contact = { fullName: "Test Emlakçı", phone: "05551112233", region: "Van", products: "2+1 ve 3+1 daireler" };
  const realtorIds = [];
  for (const user of [owner, a, coordinator, department, secretary]) {
    const r = await request("/realtors", user.token, contact);
    assert.equal(r.status, 201);
    realtorIds.push(r.data.id);
    assert.equal((await request("/realtors", user.token)).data.total, 1);
    assert.equal((await request("/realtors/" + r.data.id, user.token, { ...contact, products: "Güncel" }, "PUT")).status, 200);
  }
  assert.equal((await request("/realtors", owner.token)).data.total, 5);
  assert.equal((await request("/realtors/" + realtorIds[1], b.token)).status, 404);
  assert.equal((await request("/realtors/" + realtorIds[1], b.token, contact, "PUT")).status, 404);
  assert.equal((await request("/realtors", outsider.token)).data.total, 0);
  assert.equal((await request("/realtors/" + realtorIds[1], owner.token, undefined, "DELETE")).status, 200);
  assert.equal((await request("/auth/profile", a.token, { userId: b.user.id })).status, 403);
  assert.equal((await request("/auth/profile", owner.token, { userId: outsider.user.id })).status, 403);
  let switched = (await request("/auth/profile", owner.token, { userId: a.user.id })).data;
  const effective = (await request("/auth/me", switched.token)).data;
  assert.equal(effective.user.id, a.user.id);
  assert.equal(effective.role, "agent");
  assert.equal(effective.actor.id, owner.user.id);
  assert.equal((await request("/staff", switched.token, { username: "forbidden" })).status, 403);
  assert.equal((await request("/auth/switch-company", switched.token, { targetCompanyId: owner.company.id })).status, 403);
  assert.equal((await request("/auth/change-password", switched.token, { currentPassword: password, newPassword: "Another-2026!" })).status, 403);
  const byAdmin = (await request("/customers", switched.token, { name: "Yönetici geçişiyle" })).data;
  assert.ok(readDB().auditLogs.some(log => log.recordId === byAdmin.id && log.actorUserId === owner.user.id && log.userId === a.user.id));
  const returned = (await request("/auth/profile", switched.token, { userId: "" })).data;
  assert.equal((await request("/auth/me", returned.token)).data.user.id, owner.user.id);
  // A revoked manager role invalidates an already-issued profile session.
  await withDBLock(async (db, save) => { db.companyMemberships.find(m => m.userId === owner.user.id).role = "agent"; await save(db); });
  assert.equal((await request("/auth/me", switched.token)).status, 401);
  await withDBLock(async (db, save) => { db.companyMemberships.find(m => m.userId === owner.user.id).role = "owner"; await save(db); });

  // Render and submit the actual forms in every panel against the sandbox API.
  dom = new JSDOM(fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8"), { url: base, pretendToBeVisual: true });
  for (const key of ["window", "document", "location", "history", "localStorage", "FormData"]) global[key] = dom.window[key];
  for (const name of ["style.css", "workspace.css"]) {
    const style = document.createElement("style");
    style.textContent = fs.readFileSync(path.join(__dirname, "../public/css", name), "utf8");
    document.head.append(style);
  }
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  dom.window.HTMLElement.prototype.scrollIntoView = function () {};
  const mod = name => import(pathToFileURL(path.join(__dirname, "../public/js/" + name + ".js")));
  let current = owner;
  global.fetch = (url, init = {}) => nativeFetch(new URL(url, base), { ...init, headers: { ...init.headers, Authorization: "Bearer " + current.token } });
  const { state, loadData } = await mod("core");
  const { openForm, submitRecord, closeDialog } = await mod("forms");
  const { properties, customers, shell } = await mod("views");
  const { parseNumeric } = await mod("numbers");
  assert.equal(parseNumeric("1.250.000,50"), 1250000.5);
  assert.equal(parseNumeric("-2"), -2);
  assert.throws(() => parseNumeric("1.2.3"));
  for (const user of [owner, a, coordinator, department, secretary]) {
    current = user;
    state.session = (await request("/auth/me", user.token)).data;
    await loadData();
    state.page = "properties";
    document.getElementById("root").innerHTML = shell();
    await openForm("property");
    const select = document.querySelector('[name="assignedToUserId"]');
    assert.ok([...select.options].some(o => o.value === user.user.id));
    assert.ok([...select.options].some(o => o.value === b.user.id));
    const number = document.querySelector('[name="netArea"]');
    number.value = "1234567,50";
    number.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    assert.equal(number.value, "1.234.567,50");
    assert.ok(document.querySelector('[name="doorNumber"]'));
    closeDialog();
    await openForm("customer");
    const selected = [...document.querySelectorAll('[name="assignedUserIds"]')];
    assert.ok(selected.some(el => el.value === user.user.id));
    assert.ok(selected.some(el => el.value === b.user.id));
    for (const el of selected) el.checked = [a.user.id, b.user.id].includes(el.value);
    // Filtering advisers must not discard an already selected, hidden adviser.
    const search = document.querySelector('[data-choice-search="customer-advisor-options"]');
    const filterAdvisors = value => {
      search.value = value;
      search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };
    filterAdvisors("updates-agent-a");
    assert.equal(selected.find(el => el.value === a.user.id).closest("label").hidden, false);
    const hiddenAdvisor = selected.find(el => el.value === b.user.id);
    assert.equal(hiddenAdvisor.checked, true);
    assert.equal(dom.window.getComputedStyle(hiddenAdvisor.closest("label")).display, "none");
    filterAdvisors("no-matching-advisor");
    assert.equal(document.querySelector(".choice-search-empty").hidden, false);
    filterAdvisors("");
    assert.ok(selected.every(el => !el.closest("label").hidden));
    assert.equal(document.querySelector(".choice-search-empty").hidden, true);
    filterAdvisors("updates-agent-a");
    // Choices stay in document flow, and short preference lists are always exposed.
    assert.equal(dom.window.getComputedStyle(document.querySelector(".advisor-options")).position, "static");
    assert.equal(dom.window.getComputedStyle(document.querySelector(".dialog-head")).position, "static");
    for (const name of ["preferredRooms", "preferredTypes", "preferredStatuses", "preferredFloorTypes", "minNetArea", "maxNetArea"]) {
      assert.equal(document.querySelector('[name="' + name + '"]').closest("details"), null);
    }
    for (const [name,value] of Object.entries({ name: "Form müşteri " + user.user.id, phone: "05551112233", minBudget: "2.000.000", totalBudget: "5.000.000,50", minNetArea: "100", maxNetArea: "200", leadSource: "emlak", preferredCity: "İstanbul" }))
      document.querySelector('[name="' + name + '"]').value = value;
    await submitRecord(document.getElementById("record-form"));
    const saved = readDB().customers.find(c => c.name === "Form müşteri " + user.user.id);
    assert.deepEqual(saved.assignedUserIds.sort(), [a.user.id, b.user.id].sort());
    assert.equal(saved.totalBudget, 5000000.5);
    assert.equal(saved.maxNetArea, 200);
    closeDialog();
    state.filters = { mine: true, minArea: 100, maxArea: 200 };
    assert.match(await properties(), /data-filter="minArea"/);
    assert.match(await properties(), /data-filter="maxAge"/);
    state.filters = {};
    assert.match(await customers(), /data-filter="maxBudget"/);
    state.filters = { section: "realtors" };
    assert.match(await properties(), /<h1>Emlakçılar<\/h1>/);
  }
  current = { ...owner };
  state.filters = {};
  location.hash = "dashboard";
  Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.scrollTo = () => {};
  global.confirm = () => true;
  global.fetch = async (url, init = {}) => {
    const response = await nativeFetch(new URL(url, base), { ...init, headers: { ...init.headers, Authorization: "Bearer " + current.token } });
    const cookie = response.headers.get("set-cookie");
    if (cookie) current.token = cookie.split(";")[0].slice("crm_session=".length);
    return response;
  };
  const nativeInterval = global.setInterval;
  global.setInterval = () => 0;
  await mod("app");
  global.setInterval = nativeInterval;
  async function until(fn, message) {
    for (let i = 0; i < 200; i++) {
      if (fn()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("UI timeout: " + message);
  }
  await until(() => document.querySelector('[data-action="profile-menu"]') && document.querySelector(".metrics"), "admin dashboard");
  document.querySelector('[data-action="profile-menu"]').click();
  await until(() => document.querySelector('[data-action="profile-switch"][data-id="' + a.user.id + '"]'), "profile picker");
  document.querySelector('[data-action="profile-switch"][data-id="' + a.user.id + '"]').click();
  await until(() => state.session.user.id === a.user.id && document.querySelector('[data-action="profile-return"]') && document.querySelector(".metrics"), "advisor profile");
  assert.equal(state.session.actor.id, owner.user.id);
  document.querySelector('[data-action="profile-return"]').click();
  await until(() => state.session.user.id === owner.user.id && !document.querySelector('[data-action="profile-return"]') && document.querySelector(".metrics"), "return to admin");
  location.hash = "properties";
  await until(() => document.querySelector('[data-action="apply-record-filters"]'), "property filters");
  const locationSelect = key => document.querySelector('#advanced-filters [data-filter="' + key + '"]');
  assert.equal(locationSelect("city").options.length, 82);
  const selectLocation = (key, value) => {
    locationSelect(key).value = value;
    locationSelect(key).dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  };
  selectLocation("city", "Van");
  await until(() => !locationSelect("district").disabled && [...locationSelect("district").options].some(o => o.value === "İpekyolu"), "all Van districts without existing portfolios");
  selectLocation("district", "İpekyolu");
  await until(() => !locationSelect("neighborhood").disabled && locationSelect("neighborhood").options.length > 1, "district neighborhoods");
  selectLocation("city", "Ankara");
  await until(() => [...locationSelect("district").options].some(o => o.value === "Çankaya"), "Ankara districts");
  assert.equal(locationSelect("district").value, "");
  assert.equal(locationSelect("neighborhood").value, "");
  assert.ok(![...locationSelect("district").options].some(o => o.value === "İpekyolu"));
  assert.ok(!state.filters.city, "Locations remain a draft until Apply");
  selectLocation("city", "");
  await until(() => !document.querySelector('#advanced-filters').hasAttribute("aria-busy"), "clear location");
  assert.equal(locationSelect("district").disabled, true);
  assert.equal(locationSelect("neighborhood").disabled, true);
  document.querySelector('#advanced-filters').open = true;
  document.querySelector('[data-filter="min"]').value = "4.000.000";
  document.querySelector('[data-filter="max"]').value = "3.000.000";
  document.querySelector('[data-action="apply-record-filters"]').click();
  await until(() => document.querySelector('#toasts')?.textContent.includes("En az"), "invalid range feedback");
  assert.ok(document.querySelector('[data-filter="min"]'));
  document.querySelector('[data-filter="min"]').value = "3.000.000";
  document.querySelector('[data-action="apply-record-filters"]').click();
  await until(() => state.filters.min === 3000000 && document.querySelector('.table-footer')?.textContent.includes("1 kayıt"), "applied property filters");
  assert.ok(document.querySelector('[data-action="property-detail"][data-id="' + p.id + '"]'));
  location.hash = "customers";
  await until(() => document.querySelector('[data-filter="maxBudget"]'), "customer filters");
  assert.equal(locationSelect("city").options.length, 82);
  document.querySelector('[data-filter="minBudget"]').value = "9.000.000";
  document.querySelector('[data-action="apply-record-filters"]').click();
  await until(() => state.filters.minBudget === 9000000 && document.querySelector('.table-footer')?.textContent.includes("0 müşteri"), "applied customer filters");
  const member = (await request("/companies/members", owner.token)).data.find(m => m.userId === a.user.id);
  assert.equal((await request("/staff/" + member.id, owner.token, undefined, "DELETE")).status, 200);
  const retained = (await request("/customers/" + customerId, b.token)).data;
  assert.deepEqual(retained.assignedUserIds, [b.user.id]);
  assert.equal(retained.assignedToUserId, b.user.id);
  console.log("PASS: all-panel assignments, multi-advisor access, range filters, door number, realtor isolation, audited profile switching and Turkish numeric forms");
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  dom?.window.close();
  await new Promise(resolve => server.close(resolve));
  server.closeAllConnections();
});
