const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");
const { pathToFileURL } = require("node:url");
const { JSDOM } = require("jsdom");
process.env.PORT = "0";
const server = require("../server/index");
const nativeFetch = global.fetch;
let dom,
  cookie = "",
  passed = 0;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, message) {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await pause(20);
  }
  throw Error("UI timeout: " + message);
}
function input(name, value) {
  const el = dom.window.document.querySelector('[name="' + name + '"]');
  assert.ok(el, "Missing field " + name);
  el.value = value;
  return el;
}
function click(action, id) {
  const selector =
    '[data-action="' + action + '"]' + (id ? '[data-id="' + id + '"]' : "");
  const el = dom.window.document.querySelector(selector);
  assert.ok(el, "Missing action " + action);
  el.click();
}
function submit(id) {
  dom.window.document
    .getElementById(id)
    .dispatchEvent(
      new dom.window.Event("submit", { bubbles: true, cancelable: true }),
    );
}
function pass(name) {
  passed++;
  console.log("PASS UI: " + name);
}
(async () => {
  if (!server.listening) await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const reg = await nativeFetch(base + "/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "ui@example.test",
      password: "UI-test-parola-2026!",
      fullName: "Deniz Yılmaz",
      companyName: "UI Test Ofisi",
      city: "İstanbul",
    }),
  });
  assert.equal(reg.status, 201);
  dom = new JSDOM(
    fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8"),
    { url: base, pretendToBeVisual: true },
  );
  for (const key of [
    "window",
    "document",
    "location",
    "history",
    "localStorage",
    "FormData",
  ])
    global[key] = dom.window[key];
  Object.defineProperty(global, "navigator", {
    value: dom.window.navigator,
    configurable: true,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = function () {};
  dom.window.scrollTo = () => {};
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  global.confirm = () => true;
  global.fetch = async (url, init = {}) => {
    const response = await nativeFetch(new URL(url, base), {
      ...init,
      headers: { ...init.headers, ...(cookie ? { Cookie: cookie } : {}) },
    });
    if (response.headers.get("set-cookie"))
      cookie = response.headers.get("set-cookie").split(";")[0];
    return response;
  };
  await import(pathToFileURL(path.join(__dirname, "../public/js/app.js")));
  const { api } = await import(
    pathToFileURL(path.join(__dirname, "../public/js/core.js"))
  );
  await until(() => document.getElementById("auth-form"), "login screen");
  input("email", "ui@example.test");
  input("password", "UI-test-parola-2026!");
  submit("auth-form");
  await until(
    () => document.querySelector(".metrics"),
    "dashboard after login",
  );
  assert.equal(localStorage.getItem("emlak_crm_token"), null);
  pass("Giriş ve HttpOnly oturum ile genel bakış");
  for (const [action, fieldName] of [
    ["new-property", "title"],
    ["new-customer", "name"],
    ["new-task", "notes"],
  ]) {
    click("quick-add");
    await until(() => document.querySelector('#dialog [data-action="' + action + '"]'), "quick action");
    click(action);
    await until(() => document.querySelector('#record-form [name="' + fieldName + '"]'), "quick form");
    click("close-dialog");
  }
  pass("Yeni kayıt menüsünden portföy, müşteri ve görev formları");
  location.hash = "customers";
  await until(
    () => document.querySelector('[data-action="new-customer"]'),
    "customers route",
  );
  click("new-customer");
  await until(() => document.getElementById("field-name"), "customer form");
  assert.deepEqual(
    [...document.querySelector('[name="leadSource"]').options].map(
      (o) => o.textContent,
    ),
    ["Hak sahibi seçin", "Ofis (Emlak)"],
  );
  assert.equal(input("preferredCity", "").value, "");
  assert.equal(
    document.querySelectorAll('[name="preferredDistricts"]').length,
    0,
  );
  assert.match(
    document.getElementById("field-preferredDistricts").textContent,
    /Önce bir il seçin/,
  );
  assert.equal(
    document.getElementById("field-preferredDistricts").closest("details").open,
    false,
  );
  input("leadSource", "emlak");
  input("name", "Selin Test");
  input("phone", "05320000000");
  input("totalBudget", "8000000");
  input("preferredCity", "Van").dispatchEvent(
    new dom.window.Event("change", { bubbles: true }),
  );
  await until(
    () =>
      [...document.querySelectorAll('[name="preferredDistricts"]')].some(
        (el) => el.value === "İpekyolu",
      ),
    "Van districts",
  );
  const districtPicker = document
    .getElementById("field-preferredDistricts")
    .closest("details");
  districtPicker.open = true;
  document
    .querySelector('[name="preferredDistricts"][value="İpekyolu"]')
    .click();
  assert.equal(districtPicker.open, true);
  districtPicker.open = true;
  document
    .querySelector('[name="preferredDistricts"][value="Edremit"]')
    .click();
  assert.equal(districtPicker.open, true);
  assert.match(
    districtPicker.querySelector("summary").textContent,
    /2 seçildi/,
  );
  await until(
    () =>
      document.querySelector(
        '[name="preferredNeighborhoods"][value="Bahçıvan"]',
      ),
    "Van neighborhoods",
  );
  const neighborhoods = document.getElementById("field-preferredNeighborhoods");
  neighborhoods.closest("details").open = true;
  const choices = [...neighborhoods.querySelectorAll('input')].slice(0, 4);
  assert.equal(choices.length, 4);
  for (const choice of choices) { choice.click(); assert.ok(neighborhoods.closest("details").open); }
  assert.equal(neighborhoods.querySelectorAll(':checked').length, 4);
  for (const choice of choices) choice.click();
  document.querySelector(
    '[name="preferredNeighborhoods"][value="Bahçıvan"]',
  ).checked = true;
  document
    .querySelector('[name="preferredFloorTypes"][value="ara_kat"]')
    .click();
  assert.equal(document.getElementById("field-preferredFloorTypes").closest("details"), null);
  assert.equal(document.querySelector('[name="preferredFloorTypes"][value="ara_kat"]').checked, true);
  submit("record-form");
  const { state } = await import(
    pathToFileURL(path.join(__dirname, "../public/js/core.js"))
  );
  await until(
    () =>
      state.customers.length === 1 && !document.getElementById("dialog").open,
    "customer saved",
  );
  assert.deepEqual(state.customers[0].preferredDistricts, [
    "Edremit",
    "İpekyolu",
  ]);
  assert.equal(state.customers[0].preferredCity, "Van");
  assert.deepEqual(state.customers[0].preferredNeighborhoods, ["Bahçıvan"]);
  assert.deepEqual(state.customers[0].preferredFloorTypes, ["ara_kat"]);
  assert.equal(state.customers[0].kvkkConsent, false);
  pass("Müşteri formu, liste alanları ve varsayılan izinler");
  location.hash = "customers";
  await until(
    () => document.querySelector('[data-action="edit-customer"]'),
    "customer list",
  );
  click("edit-customer", state.customers[0].id);
  await until(
    () => document.getElementById("field-preferredCity"),
    "customer edit form",
  );
  assert.equal(input("preferredCity", "Van").value, "Van");
  assert.deepEqual(
    [...document.querySelectorAll('[name="preferredDistricts"]:checked')]
      .map((el) => el.value)
      .sort(),
    ["Edremit", "İpekyolu"],
  );
  assert.equal(
    document.querySelector('[name="preferredNeighborhoods"][value="Bahçıvan"]')
      ?.checked,
    true,
  );
  assert.equal(
    document.querySelector('[name="preferredFloorTypes"][value="ara_kat"]')
      ?.checked,
    true,
  );
  click("close-dialog");
  pass("Müşteri düzenlemede il ve ilçe seçimleri korunuyor");
  location.hash = "properties";
  await until(
    () => document.querySelector('[data-action="new-property"]'),
    "property list",
  );
  click("new-property");
  await until(() => document.getElementById("field-title"), "property form");
  input("title", '<img src=x onerror="alert(1)"> Test portföy');
  input("portfolioSource", "emlak");
  const priceInput = input("price", "7500000");
  priceInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.equal(priceInput.value, "7.500.000");
  assert.equal(document.querySelector('[name="assignedToUserId"]').value, "");
  input("city", "İstanbul");
  input("district", "Kadıköy");
  input("netArea", "120");
  const nativeFormData = global.FormData;
  const photoBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1cAAAAASUVORK5CYII=", "base64");
  // JSDOM has no file picker: supply selected files at the FormData boundary.
  function selectPhotos(count) {
    const files = Array.from({ length: count }, (_, i) => new File([photoBytes], "photo-" + i + ".png", { type: "image/png" }));
    global.FormData = class extends nativeFormData {
      getAll(name) { return name === "upload-images" ? files : super.getAll(name); }
    };
  }
  selectPhotos(16);
  submit("record-form");
  await until(
    () =>
      state.properties.length === 1 && !document.getElementById("dialog").open,
    "property saved",
  );
  global.FormData = nativeFormData;
  assert.equal(state.properties[0].price, 7500000);
  assert.equal(state.properties[0].assignedToUserId, null);
  const createdPhotos = (await api("/properties/" + state.properties[0].id)).images;
  assert.equal(createdPhotos.length, 16);
  assert.equal(new Set(createdPhotos).size, 16);
  assert.equal(document.querySelector('img[src="x"]'), null);
  pass("Portföy formu ve zararlı metnin güvenli gösterimi");
  await until(
    () => document.querySelector('[data-action="property-detail"]'),
    "property list rendered",
  );
  click("property-detail", state.properties[0].id);
  await until(() => document.querySelector(".detail-price"), "property detail");
  click("property-gallery", state.properties[0].id);
  await until(() => document.querySelectorAll('.photo-tile').length === 16, "photo collage");
  assert.equal(document.querySelectorAll('#dialog [data-action="download-photo"]').length, 16);
  assert.equal(document.querySelector('#dialog a[download]').textContent, "Tüm fotoğrafları indir");
  assert.equal(document.querySelector('#dialog [target="_blank"]'), null);
  click("view-photo", "0");
  await until(() => document.querySelector('.photo-viewer img'), "photo viewer");
  assert.equal(document.querySelector('.photo-viewer img').getAttribute('src'), createdPhotos[0]);
  click("view-photo", "1");
  await until(() => document.querySelector('.photo-viewer img')?.getAttribute('src') === createdPhotos[1], "next photo");
  document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  assert.equal(document.querySelector('.photo-viewer img').getAttribute('src'), createdPhotos[0]);
  click("property-gallery", state.properties[0].id);
  await until(() => document.querySelectorAll('.photo-tile').length === 16, "return to collage");
  click("property-detail", state.properties[0].id);
  await until(() => document.querySelector('.detail-price'), "return to portfolio");
  click("edit-property", state.properties[0].id);
  await until(() => document.getElementById("field-price"), "edit property");
  assert.equal(document.getElementById("field-price").value, "7.500.000");
  input("portfolioSource", "emlak");
  input("price", "7600000");
  assert.equal(document.querySelectorAll('[name="keep-images"]:checked').length, 16);
  document.querySelector('[name="keep-images"]').checked = false;
  selectPhotos(2);
  submit("record-form");
  await until(
    () =>
      state.properties[0].price === 7600000 &&
      !document.getElementById("dialog").open,
    "property edit",
  );
  global.FormData = nativeFormData;
  const editedPhotos = (await api("/properties/" + state.properties[0].id)).images;
  assert.equal(editedPhotos.length, 17);
  assert.ok(!editedPhotos.includes(createdPhotos[0]));
  assert.ok(createdPhotos.slice(1).every(url => editedPhotos.includes(url)));
  pass("15'ten fazla fotoğraf yükleme; düzenlemede fotoğraf ekleme, çıkarma ve koruma");
  pass("Portföy detayı, düzenleme ve fiyat geçmişi");
  location.hash = "tasks";
  await until(
    () => document.querySelector('[data-action="new-task"]'),
    "task list",
  );
  click("new-task");
  await until(() => document.querySelector('[name="notes"]'), "task form");
  input("notes", "Customer follow-up");
  submit("record-form");
  await until(
    () => state.tasks.length === 1 && !document.getElementById("dialog").open,
    "task saved",
  );
  assert.equal(state.tasks[0].dueDate, null);
  click("edit-task", state.tasks[0].id);
  await until(
    () =>
      document.getElementById("dialog").open &&
      document.querySelector('[name="notes"]'),
    "task edit",
  );
  input("notes", "Updated follow-up");
  submit("record-form");
  await until(
    () =>
      state.tasks[0].notes === "Updated follow-up" &&
      !document.getElementById("dialog").open,
    "task edited",
  );
  click("complete-task", state.tasks[0].id);
  await until(() => state.tasks[0].isCompleted, "completed");
  pass("Ajanda gezinmesi ve görev tamamlama");
  location.hash = "matching";
  await until(() => document.querySelector(".selector-list"), "matching route");
  click("match-select", state.customers[0].id);
  await until(
    () =>
      document
        .querySelector(".split-layout > .panel:nth-child(2) .panel-head h2")
        ?.textContent.includes(state.customers[0].name),
    "matching result loaded",
  );
  const allMatches = document.querySelector('[data-filter="allMatches"]');
  allMatches.checked = true;
  allMatches.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await until(() => document.querySelector(".match-card"), "matching results");
  assert.match(
    document.querySelector(".match-card").textContent,
    /İl uyuşmuyor/,
  );
  pass("Gerçek API ile eşleştirme ve nedenler");
  const customersBeforeReset = state.customers;
  state.customers = [];
  state.matchId = "silinmis-musteri";
  const currentMatchesControl = document.querySelector(
    '[data-filter="allMatches"]',
  );
  currentMatchesControl.checked = false;
  currentMatchesControl.dispatchEvent(
    new dom.window.Event("change", { bubbles: true }),
  );
  await until(
    () =>
      state.matchId === null &&
      document.querySelector('.selector-list [data-action="new-customer"]'),
    "matching empty state after stale selection",
  );
  state.customers = customersBeforeReset;
  location.hash = "company";
  await until(
    () => document.querySelector('[data-action="company-tab"]'),
    "company route",
  );
  click("company-tab", "departments");
  await until(
    () => document.querySelector('[data-action="new-department"]'),
    "dept tab",
  );
  click("new-department");
  await until(() => document.getElementById("field-leaderUserId"), "dept form");
  assert.equal(document.querySelector('#record-form [name="districts"]'), null);
  input("name", "Konut Ekibi");
  submit("record-form");
  await until(
    () =>
      state.departments.length === 2 && !document.getElementById("dialog").open,
    "dept saved",
  );
  await until(
    () => document.querySelector('[data-action="edit-department"]'),
    "department actions ready",
  );
  click("edit-department", state.departments[0].id);
  await until(() => document.getElementById("field-name"), "edit dept form");
  input("name", "Konut ve Yatırım");
  submit("record-form");
  await until(
    () =>
      state.departments[0].name === "Konut ve Yatırım" &&
      !document.getElementById("dialog").open,
    "dept edited",
  );
  await until(
    () => document.querySelector('[data-action="company-tab"]'),
    "department page rendered",
  );
  pass("Departman oluşturma ve düzenleme");
  click("company-tab", "members");
  await until(
    () => document.querySelector('[data-action="invite"]'),
    "member tab",
  );
  click("invite");
  await until(() => document.getElementById("field-email"), "invite form");
  input("email", "invite@example.test");
  submit("record-form");
  await until(() => document.getElementById("invite-link"), "invite link");
  assert.ok(document.getElementById("dialog").open);
  assert.ok(
    document.getElementById("invite-link").value.includes("inviteToken="),
  );
  pass("Davet bağlantısı oluşturma ve sonuç penceresi");
  click("close-dialog");
  input("q", "Selin");
  submit("global-search-form");
  await until(
    () =>
      state.page === "search" &&
      document.querySelector(".page-heading h1")?.textContent ===
        "Arama sonuçları",
    "search",
  );
  assert.ok(document.querySelector("main").textContent.includes("Selin Test"));
  pass("Genel arama ve sayfalar arası gezinme");
  location.hash = "properties";
  await until(
    () => document.querySelector('[data-action="new-property"]'),
    "properties",
  );
  click("new-property");
  await until(() => document.getElementById("field-price"), "invalid form");
  input("title", "");
  input("portfolioSource", "emlak");
  input("price", "-1");
  submit("record-form");
  await until(
    () => document.querySelector("#record-form .form-error")?.textContent,
    "error state",
  );
  assert.ok(document.getElementById("dialog").open);
  assert.equal(
    document.querySelector('#record-form [type="submit"]').disabled,
    false,
  );
  pass("Başarısız kayıtta formun korunması ve hata mesajı");
  click("close-dialog");

  location.hash = "company";
  await until(
    () => document.querySelector('[data-action="new-staff"]'),
    "staff action",
  );
  click("new-staff");
  await until(() => document.querySelector('[name="username"]'), "staff form");
  assert.equal(document.activeElement?.name, "fullName",
    "Danışman formu açılınca klavye odağı ad soyad alanında olmalı");
  for (const character of "Kadir ") {
    const focused = document.activeElement;
    focused.dispatchEvent(new dom.window.KeyboardEvent("keydown", {
      key: character, bubbles: true, cancelable: true,
    }));
    focused.value += character;
    focused.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    focused.dispatchEvent(new dom.window.KeyboardEvent("keyup", {
      key: character, bubbles: true,
    }));
    assert.ok(document.getElementById("dialog").open,
      "Ad yazarken danışman formu açık kalmalı");
  }
  assert.equal(document.querySelector('[name="fullName"]').value, "Kadir ");
  input("fullName", "Test Danışman");
  input("username", "ui_danisman");
  input("password", "UI-danisman-2026!");
  input("role", "agent");
  input("departmentId", state.departments[0].id);
  submit("record-form");
  await until(
    () =>
      state.members.some((m) => m.fullName === "Test Danışman") &&
      !document.getElementById("dialog").open,
    "staff saved",
  );
  pass("Broker panelinden kullanıcı adı ve parola ile danışman oluşturma");
  const advisor = state.members.find((m) => m.fullName === "Test Danışman");
  const { openForm } = await import(
    pathToFileURL(path.join(__dirname, "../public/js/forms.js"))
  );
  // Form must fetch the latest staff even if this tab's member cache is stale.
  state.members = [];
  await openForm("customer");
  assert.deepEqual(
    [...document.querySelector('[name="leadSource"]').options].map(
      (o) => o.textContent,
    ),
    ["Hak sahibi seçin", "Ofis (Emlak)", "Test Danışman"],
  );
  click("close-dialog");
  location.hash = "team";
  await until(
    () => document.querySelector('[data-action="team-select"]'),
    "team page",
  );
  click("team-select", advisor.userId);
  await until(
    () => document.querySelector('[data-member-dept="' + advisor.id + '"]'),
    "advisor detail",
  );
  assert.equal(
    document.querySelector('[data-member-dept="' + advisor.id + '"]').value,
    state.departments[0].id,
  );
  assert.ok(document.querySelector(`[data-action="delete-advisor"][data-id="${advisor.id}"]`));
  click("team-records", "all");
  await until(
    () => document.querySelector('[data-record-assign="property"]'),
    "team assignments",
  );
  const propertyAssignment = document.querySelector(
    '[data-record-assign="property"][data-id="' + state.properties[0].id + '"]',
  );
  propertyAssignment.value = advisor.userId;
  propertyAssignment.dispatchEvent(
    new dom.window.Event("change", { bubbles: true }),
  );
  await until(
    () => state.properties[0].assignedToUserId === advisor.userId,
    "property assigned",
  );
  click("edit-customer", state.customers[0].id);
  await until(() => document.querySelector('[name="assignedUserIds"]'), "customer advisor picker");
  for (const input of document.querySelectorAll('[name="assignedUserIds"]'))
    input.checked = input.value === advisor.userId;
  submit("record-form");
  await until(
    () => state.customers[0].assignedToUserId === advisor.userId && !document.getElementById("dialog").open,
    "customer assigned",
  );
  click("team-records", "selected");
  await until(
    () => document.querySelectorAll("[data-record-assign]").length === 1 && document.querySelector('[data-action="edit-customer"]'),
    "advisor records",
  );
  for (const action of ["delete-department", "delete-property", "delete-customer"])
    assert.ok(document.querySelector(`[data-action="${action}"]`));
  pass("Departmanlar ve ekip ekranında portföy ve müşteri ataması");
  for (const [role, fullName] of [
    ["agent", "Diğer Danışman"],
    ["secretary", "Test Sekreter"],
  ]) {
    await api("/staff", {
      method: "POST",
      body: {
        role,
        fullName,
        username: "ui_" + role,
        password: "UI-danisman-2026!",
        departmentId: state.departments[0].id,
      },
    });
  }
  location.hash = "sales";
  await until(
    () => document.querySelector('[data-action="new-sale"]'),
    "sales route",
  );
  click("new-sale");
  await until(
    () => document.querySelector('[name="receivedAmount"]'),
    "sale form",
  );
  input("propertyId", state.properties[0].id);
  input("customerId", state.customers[0].id).dispatchEvent(
    new dom.window.Event("change", { bubbles: true }),
  );
  input("advisorId", advisor.userId);
  input("receivedAmount", "70000").dispatchEvent(
    new dom.window.Event("input", { bubbles: true }),
  );
  input("receivableAmount", "30000").dispatchEvent(
    new dom.window.Event("input", { bubbles: true }),
  );
  assert.equal(
    document.querySelector('[name="totalAmount"]').value,
    "100.000",
  );
  assert.equal(document.querySelector('[name="totalAmount"]').readOnly, true);
  assert.equal(document.querySelectorAll('[name="isCredit"]').length, 1);
  document.querySelector('[name="isCredit"]').click();
  assert.equal(
    document.querySelector('[name="gross"], [name^="share-"]'),
    null,
  );
  submit("record-form");
  await until(
    () =>
      !document.getElementById("dialog").open &&
      state.properties[0].status === "satildi",
    "sale saved",
  );
  await until(
    () =>
      document.querySelector("main h1")?.textContent === "Satış bitirme" &&
      document.querySelector("main")?.textContent.includes("100.000"),
    "finance result",
  );
  pass("Tek satış formunda tahsilat, otomatik toplam ve kredili işlem");
  assert.ok(document.querySelector('main [data-action="new-sale"]'));
  click(
    "commission-detail",
    document.querySelector('[data-action="commission-detail"]').dataset.id,
  );
  await until(
    () =>
      document
        .getElementById("distribution-preview")
        ?.textContent.includes("Dağılım toplamı: %100"),
    "company source distribution",
  );
  assert.match(
    document.getElementById("distribution-preview").textContent,
    /%35/,
  );
  assert.equal(
    document.querySelector('#record-form [type="submit"]').textContent,
    "Dağıtımı kesinleştir",
  );
  submit("record-form");
  await until(
    () =>
      !document.getElementById("dialog").open &&
      document.querySelector("main")?.textContent.includes("35.000,00"),
    "beneficiary total",
  );
  pass(
    "Satış bitirmede iki Emlak kaynağıyla toplam komisyon üzerinden %35 hak ediş",
  );
  location.hash = "finance";
  await until(
    () => document.querySelector('[data-action="receipt"]'),
    "receivable action",
  );
  click(
    "receipt",
    document.querySelector('[data-action="receipt"]').dataset.id,
  );
  await until(() => document.querySelector('[name="amount"]'), "receipt form");
  input("amount", "10000");
  submit("record-form");
  await until(
    () =>
      !document.getElementById("dialog").open &&
      document.querySelector("main")?.textContent.includes("20.000"),
    "partial receipt saved",
  );
  click("new-expense");
  await until(
    () => document.querySelector('[name="category"]'),
    "expense form",
  );
  input("category", "Kira");
  input("amount", "1500");
  submit("record-form");
  await until(
    () =>
      !document.getElementById("dialog").open &&
      document.querySelector('[data-action="void-expense"]'),
    "expense saved",
  );
  click(
    "void-expense",
    document.querySelector('[data-action="void-expense"]').dataset.id,
  );
  await until(
    () => document.querySelector('#record-form [type="submit"]'),
    "void expense form",
  );
  submit("record-form");
  await until(
    () =>
      !document.getElementById("dialog").open &&
      !document.querySelector('[data-action="void-expense"]'),
    "expense voided",
  );
  location.hash = "audit";
  await until(
    () =>
      document.querySelector("main")?.textContent.includes("Tahsilat eklendi"),
    "audit records",
  );
  pass("Tahsilat, gider, gider iptali ve işlem geçmişi");
  location.hash = "reports";
  await until(
    () => document.querySelector("main")?.textContent.includes("Test Danışman"),
    "reports",
  );
  pass("Dönemsel özet ve danışman faaliyet raporu");
  if (process.env.CRM_VISUAL_DIR) {
    document.getElementById("toasts").replaceChildren();
    const views = await import(pathToFileURL(path.join(__dirname, "../public/js/views.js")));
    fs.mkdirSync(process.env.CRM_VISUAL_DIR, { recursive: true });
    for (const page of ["dashboard", "properties", "customers", "tasks", "inbox", "sales", "finance", "reports", "audit"]) {
      state.page = page;
      state.filters = {};
      document.getElementById("root").innerHTML = views.shell();
      document.getElementById("main").innerHTML = await views.renderers[page]();
      const html = '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="' +
        pathToFileURL(path.join(__dirname, "../public/css/style.css")).href +
        '"></head><body>' + document.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, "") + '</body></html>';
      fs.writeFileSync(path.join(process.env.CRM_VISUAL_DIR, page + ".html"), html);
    }
  }
  const brokerUserId = state.session.user.id;
  await api("/staff", { method: "POST", body: { username: "ui_department", password: "1", fullName: "Departman Kullanıcısı", role: "department_user" } });
  await api("/staff", { method: "POST", body: { username: "ui_coordinator", password: "1", fullName: "Test Koordinasyon", role: "coordinator" } });
  click("logout");
  await until(() => document.getElementById("auth-form"), "logout");
  assert.equal(state.session, null);
  pass("Güvenli çıkış ve oturum temizliği");
  location.hash = "dashboard";
  input("email", "ui_coordinator");
  input("password", "1");
  submit("auth-form");
  await until(() => document.querySelector("main h1")?.textContent === "Genel Koordinasyon", "coordination dashboard");
  assert.ok(document.querySelector('[data-action="quick-add"]'));
  assert.equal(document.querySelector('a[href="#finance"]'), null);
  location.hash = "properties";
  await until(() => document.querySelector('[data-action="new-property"]'), "coordination properties");
  assert.ok(document.querySelector('[data-action="new-property"]'));
  assert.equal(document.querySelector('[data-action="edit-property"]'), null);
  location.hash = "team";
  await until(() => document.querySelector("main h1")?.textContent === "Danışman takibi", "coordination team");
  click("send-message", brokerUserId);
  await until(() => document.querySelector('#record-form [name="text"]'), "message form");
  assert.equal(document.getElementById("selected-recipients").textContent, "Deniz Yılmaz");
  input("text", "Müşteri görüşmesi takip edildi.");
  submit("record-form");
  await until(() => !document.getElementById("dialog").open, "message sent");
  location.hash = "inbox";
  await until(() => document.querySelector('[data-filter="messageFolder"]'), "coordination inbox");
  const folder = document.querySelector('[data-filter="messageFolder"]');
  folder.value = "sent";
  folder.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await until(() => document.querySelector("main")?.textContent.includes("Müşteri görüşmesi takip edildi."), "sent message");
  pass("Genel Koordinasyon salt okunur panel ve mesaj gönderme");
  location.hash = "tasks";
  await until(() => document.querySelector('[data-action="new-task"]'), "personal notes page");
  assert.match(document.querySelector('[data-action="new-task"]').textContent, /Yapılacak iş/);
  click("new-task");
  await until(() => document.querySelector('[name="notes"]'), "personal note form");
  assert.equal(document.querySelector('[name="assignedUserIds"]'), null);
  input("notes", "Cuma gününden kalan kişisel iş");
  submit("record-form");
  await until(() => !document.getElementById("dialog").open && state.tasks.some(t => t.notes === "Cuma gününden kalan kişisel iş"), "personal note saved");
  const personal = state.tasks.find(t => t.notes === "Cuma gününden kalan kişisel iş");
  await until(() => document.querySelector('[data-action="complete-task"][data-id="' + personal.id + '"]'), "personal note visible");
  click("complete-task", personal.id);
  await until(() => state.tasks.find(t => t.id === personal.id)?.isCompleted && document.querySelector('[data-action="complete-task"][data-id="' + personal.id + '"].done'), "completed note stays visible");

  click("logout");
  await until(() => document.getElementById("auth-form"), "coordinator logout");
  location.hash = "dashboard";
  input("email", "ui_department");
  input("password", "1");
  submit("auth-form");
  await until(() => document.querySelector("main h1")?.textContent === "Departman paneli", "department dashboard");
  assert.equal(state.properties.length, 0);
  assert.equal(state.customers.length, 0);
  assert.equal(document.querySelector('a[href="#pool"]'), null);
  assert.ok(document.querySelector('a[href="#department"]'));
  assert.ok(document.querySelector('[data-action="quick-add"]'));
  location.hash = "properties";
  await until(() => document.querySelector('[data-action="new-property"]'), "department create property");
  assert.equal(document.querySelector('[data-action="edit-property"]'), null);
  location.hash = "reports";
  await until(() => document.querySelector("main")?.textContent.includes("Kendi eklediğiniz müşteriler"), "department summaries");
  location.hash = "department";
  await until(() => document.querySelector("main h1")?.textContent === "Departmanım", "department information");
  pass("Departman paneli kişisel kayıtlar ve ekleme yetkisi");
  click("logout");
  await until(() => document.getElementById("auth-form"), "department logout");
  location.hash = "inbox";
  input("email", "ui@example.test");
  input("password", "UI-test-parola-2026!");
  submit("auth-form");
  await until(() => document.querySelector('[data-action="read-message"]'), "broker received coordinator message");
  const receivedMessage = state.messages.find(m => m.text === "Müşteri görüşmesi takip edildi.");
  assert.ok(receivedMessage);
  click("read-message", receivedMessage.id);
  await until(() => state.messages.find(m => m.id === receivedMessage.id)?.readAt, "message marked read");
  await until(() => document.querySelector('[data-action="send-message"][data-id="' + receivedMessage.senderId + '"]'), "reply action");
  click("send-message", receivedMessage.senderId);
  await until(() => document.querySelector('#record-form [name="text"]'), "reply form");
  assert.equal(document.querySelector('[name="recipientIds"]:checked').value, receivedMessage.senderId);
  input("text", "Takip bilgisi alındı, teşekkürler.");
  submit("record-form");
  await until(() => !document.getElementById("dialog").open, "reply saved");
  const removeReceivedMessage = () => document.querySelector('[data-action="remove-message"][data-id="' + receivedMessage.id + '"]');
  await until(() => removeReceivedMessage(), "inbox refreshed after reply");
  global.confirm = () => false;
  click("remove-message", receivedMessage.id);
  await until(() => removeReceivedMessage() && !removeReceivedMessage().disabled, "cancelled delete action finished");
  assert.ok(state.messages.some(m => m.id === receivedMessage.id));
  global.confirm = () => true;
  click("remove-message", receivedMessage.id);
  await until(() => !state.messages.some(m => m.id === receivedMessage.id), "incoming message removed");
  await until(() => document.querySelector('[data-filter="messageFolder"]'), "message folder ready");
  const sentFolder = document.querySelector('[data-filter="messageFolder"]');
  sentFolder.value = "sent";
  sentFolder.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await until(() => document.querySelector("main")?.textContent.includes("Takip bilgisi alındı"), "sent reply displayed");
  click("remove-message");
  await until(() => !document.querySelector("main")?.textContent.includes("Takip bilgisi alındı"), "sent reply removed");
  pass("Mesaj teslimi, okunma, yanıt, silme iptali ve gelen/giden kutusundan silme");
  for (const kind of ["property", "customer"]) {
    const list = kind === "property" ? "properties" : "customers";
    location.hash = list;
    await until(() => document.querySelector('[data-action="new-' + kind + '"]'), "create temporary " + kind);
    click("new-" + kind);
    const name = kind === "property" ? "title" : "name";
    await until(() => document.querySelector('#record-form [name="' + name + '"]'), "temporary form " + kind);
    input(name, "Silinecek test kaydı");
    input(kind === "property" ? "price" : "phone", kind === "property" ? "100000" : "05320000001");
    submit("record-form");
    await until(() => state[list].some(row => row[name] === "Silinecek test kaydı") && !document.getElementById("dialog").open, "temporary record saved");
    const row = state[list].find(row => row[name] === "Silinecek test kaydı");
    await until(() => document.querySelector('[data-action="delete-' + kind + '"][data-id="' + row.id + '"]'), "delete temporary button");
    click("delete-" + kind, row.id);
    await until(() => !state[list].some(item => item.id === row.id), "temporary record deleted");
    await assert.rejects(api("/" + list + "/" + row.id), error => error.status === 404);
  }
  pass("Portföy ve müşteri arayüzden ekleme, kalıcı silme ve API doğrulaması");
  click("logout");
  await until(() => document.getElementById("auth-form"), "broker logout after message tests");
  location.hash = "inbox";
  input("email", "ui_coordinator");
  input("password", "1");
  submit("auth-form");
  await until(() => document.querySelector("main")?.textContent.includes("Takip bilgisi alındı"), "recipient retained deleted sent reply");
  if (process.env.CRM_VISUAL_DIR) {
    fs.writeFileSync(path.join(process.env.CRM_VISUAL_DIR, "coordination-inbox.html"), '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="' + pathToFileURL(path.join(__dirname, "../public/css/style.css")).href + '"></head><body>' + document.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, "") + '</body></html>');
  }
  click("remove-message");
  await until(() => state.messages.length === 0, "coordinator message deleted");
  pass("Gönderici silse de alıcıda mesaj korunur; koordinasyon kendi mesajını silebilir");
  click("logout");
  await until(() => document.getElementById("auth-form"), "final logout");
  console.log(
    passed +
      " UI akışı geçti. DOM testleri görsel yerleşim doğrulaması içermez.",
  );
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    dom?.window.close();
    server.closeAllConnections();
    server.close();
    setTimeout(() => process.exit(process.exitCode || 0), 50);
  });
