"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { pathToFileURL } = require("node:url");
const { JSDOM } = require("jsdom");
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "payidar-janitors-"));
process.env.CRM_DATA_FILE = path.join(sandbox, "database.json");
process.env.CRM_UPLOAD_DIR = path.join(sandbox, "uploads");
process.env.DATABASE_URL = "";
process.env.NODE_ENV = "test";
process.env.PORT = "0";
const server = require("../server/index");
const { withDBLock } = require("../server/db");
const nativeFetch = global.fetch;
let dom;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, message) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await pause(10);
  }
  throw new Error("UI timeout: " + message);
}

(async () => {
  if (!server.listening) await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  async function request(route, token, body, method = body ? "POST" : "GET") {
    const response = await nativeFetch(base + "/api" + route, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  const password = "Janitor-test-2026!";
  async function register(email) {
    const result = await request("/auth/register", null, {
      email,
      password,
      fullName: "Ofis yöneticisi",
      companyName: email,
      city: "İstanbul",
    });
    assert.equal(result.status, 201);
    return result.data;
  }
  const owner = await register("janitors@office.test");
  const outsider = await register("janitors@foreign.test");
  async function staff(username, role) {
    assert.equal(
      (
        await request("/staff", owner.token, {
          username,
          fullName: username,
          password,
          role,
        })
      ).status,
      201,
    );
    const result = await request("/auth/login", null, {
      email: username,
      password,
    });
    assert.equal(result.status, 200);
    return result.data;
  }
  const agent = await staff("janitor-advisor", "agent");
  const colleague = await staff("janitor-colleague", "agent");
  const department = await staff("janitor-department", "department_user");
  const secondDepartment = await staff(
    "janitor-department-two",
    "department_user",
  );
  const coordinator = await staff("janitor-coordinator", "coordinator");
  const secretary = await staff("janitor-secretary", "secretary");
  const admin = await staff("janitor-admin", "agent");
  await withDBLock((db, save) => {
    db.companyMemberships.find((m) => m.userId === admin.user.id).role =
      "admin";
    return save(db);
  });
  const fields = {
    fullName: "Ahmet Yılmaz",
    phone: "+90 (532) 123 45 67",
    region: "İstanbul / Kadıköy",
    products: "Satılık 2+1 daire\nKiralık dükkân",
  };
  const records = new Map();
  for (const user of [
    owner,
    agent,
    colleague,
    department,
    secondDepartment,
    coordinator,
    secretary,
    outsider,
  ]) {
    const result = await request("/janitors", user.token, fields);
    assert.equal(result.status, 201, JSON.stringify(result));
    assert.equal(result.data.createdById, user.user.id);
    records.set(user.user.id, result.data);
  }
  assert.equal((await request("/janitors")).status, 401);
  for (const user of [
    agent,
    colleague,
    department,
    secondDepartment,
    coordinator,
    secretary,
    outsider,
  ]) {
    const list = await request("/janitors", user.token);
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.data.items.map((row) => row.createdById),
      [user.user.id],
    );
    const forbidden = records.get(
      user === outsider ? agent.user.id : outsider.user.id,
    );
    const peer = records.get(
      user === agent ? colleague.user.id : agent.user.id,
    );
    for (const record of [forbidden, peer]) {
      if (record.createdById === user.user.id) continue;
      for (const method of ["GET", "PUT", "DELETE"])
        assert.equal(
          (
            await request(
              "/janitors/" + record.id,
              user.token,
              method === "PUT" ? fields : undefined,
              method,
            )
          ).status,
          404,
        );
    }
    const own = records.get(user.user.id);
    assert.equal(
      (
        await request(
          "/janitors/" + own.id,
          user.token,
          { ...fields, products: "Güncellendi" },
          "PUT",
        )
      ).status,
      200,
    );
  }
  for (const manager of [owner, admin]) {
    const list = await request("/janitors", manager.token);
    assert.equal(list.data.total, 7);
    assert.ok(
      list.data.items.every(
        (row) => row.createdByName && row.companyId !== outsider.company?.id,
      ),
    );
    assert.ok(
      list.data.items.find((row) => row.createdById === department.user.id)
        .departmentName,
    );
    assert.equal(
      (
        await request(
          "/janitors/" + records.get(agent.user.id).id,
          manager.token,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await request(
          "/janitors/" + records.get(outsider.user.id).id,
          manager.token,
        )
      ).status,
      404,
    );
  }
  for (const invalid of [
    { fullName: " " },
    { phone: "123" },
    { phone: "abcdefghij" },
    { region: "" },
    { products: [] },
    { products: "x".repeat(5001) },
    { createdById: colleague.user.id },
    { companyId: outsider.company?.id || "foreign" },
  ])
    assert.equal(
      (await request("/janitors", agent.token, { ...fields, ...invalid }))
        .status,
      400,
    );
  assert.equal(
    (await request("/janitors?q=bulunamayan", owner.token)).data.total,
    0,
  );
  assert.equal(
    (await request("/janitors?q=" + encodeURIComponent("KADIKÖY"), owner.token))
      .data.total,
    7,
  );
  const ownId = records.get(agent.user.id).id;
  assert.equal(
    (
      await request(
        "/janitors/" + ownId,
        owner.token,
        { ...fields, fullName: "Yönetici güncelledi" },
        "PUT",
      )
    ).status,
    200,
  );
  assert.equal(
    (await request("/janitors/" + ownId, agent.token)).data.createdById,
    agent.user.id,
  );
  await withDBLock((db, save) => {
    for (let i = 0; i < 31; i++)
      db.janitors.push({ ...records.get(agent.user.id), id: "page-" + i });
    return save(db);
  });
  const second = await request("/janitors?page=2", agent.token);
  assert.equal(second.data.total, 32);
  assert.equal(second.data.items.length, 2);
  assert.equal(
    (await request("/janitors?page=99999", agent.token)).data.page,
    2,
  );
  assert.equal(
    JSON.parse(fs.readFileSync(process.env.CRM_DATA_FILE)).janitors.length,
    39,
  );
  console.log(
    "PASS API: role/company isolation, CRUD ownership, validation, search, pagination and persistence.",
  );

  dom = new JSDOM(
    fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8"),
    { url: base + "/#properties", pretendToBeVisual: true },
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
  global.fetch = (url, init = {}) =>
    nativeFetch(new URL(url, base), {
      ...init,
      headers: { ...init.headers, Authorization: "Bearer " + department.token },
    });
  await import(pathToFileURL(path.join(__dirname, "../public/js/app.js")));
  const button = (action, id) =>
    document.querySelector(
      '[data-action="' + action + '"]' + (id ? '[data-id="' + id + '"]' : ""),
    );
  await until(
    () => button("portfolio-section", "janitors"),
    "portfolio section",
  );
  button("portfolio-section", "janitors").click();
  await until(() => button("new-janitor"), "department janitors");
  assert.equal(document.querySelectorAll("#main tbody tr").length, 1);
  button("new-janitor").click();
  await until(() => document.getElementById("record-form"), "create form");
  const unsafe = '<img src=x onerror="alert(1)">';
  for (const [name, value] of Object.entries({
    ...fields,
    fullName: "Mehmet Test",
    products: unsafe,
  }))
    document.querySelector('[name="' + name + '"]').value = value;
  document
    .getElementById("record-form")
    .dispatchEvent(
      new dom.window.Event("submit", { bubbles: true, cancelable: true }),
    );
  await until(
    () => document.querySelectorAll("#main tbody tr").length === 2,
    "create saved",
  );
  assert.equal(document.querySelector("#main tbody img"), null);
  assert.ok(document.querySelector("#main").textContent.includes(unsafe));
  const created = (
    await request("/janitors", department.token)
  ).data.items.find((row) => row.fullName === "Mehmet Test");
  button("edit-janitor", created.id).click();
  await until(
    () =>
      document.getElementById("dialog").open &&
      document.querySelector('[name="fullName"]')?.value === "Mehmet Test",
    "edit form",
  );
  document.querySelector('[name="region"]').value = "Üsküdar";
  document
    .getElementById("record-form")
    .dispatchEvent(
      new dom.window.Event("submit", { bubbles: true, cancelable: true }),
    );
  await until(
    () =>
      document.querySelector("#main tbody")?.textContent.includes("Üsküdar"),
    "edit saved",
  );
  button("delete-janitor", created.id).click();
  await until(
    () => document.querySelectorAll("#main tbody tr").length === 1,
    "delete saved",
  );
  assert.equal(
    (await request("/janitors/" + created.id, department.token)).status,
    404,
  );
  const { state } = await import(
    pathToFileURL(path.join(__dirname, "../public/js/core.js"))
  );
  const { janitorsView } = await import(
    pathToFileURL(path.join(__dirname, "../public/js/janitors.js"))
  );
  for (const user of [owner, admin, coordinator, secretary]) {
    state.session = (await request("/auth/me", user.token)).data;
    global.fetch = (url, init = {}) =>
      nativeFetch(new URL(url, base), {
        ...init,
        headers: { ...init.headers, Authorization: "Bearer " + user.token },
      });
    const markup = await janitorsView();
    assert.ok(markup.includes('data-action="new-janitor"'));
    assert.ok(markup.includes('data-action="edit-janitor"'));
    assert.equal(
      markup.includes("<th>Departman</th>"),
      [owner, admin].includes(user),
    );
  }
  console.log(
    "PASS UI: portfolio tab, department create/edit/delete, role controls and escaped notes.",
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
    fs.rmSync(sandbox, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode || 0), 50);
  });
