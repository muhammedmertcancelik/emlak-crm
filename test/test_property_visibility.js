"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { pathToFileURL } = require("node:url");
const { JSDOM } = require("jsdom");
// Direct runs must also be isolated from the real office database.
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "payidar-visibility-"));
process.env.CRM_DATA_FILE = path.join(sandbox, "database.json");
process.env.CRM_UPLOAD_DIR = path.join(sandbox, "uploads");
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
  async function register(email) {
    const result = await request("/auth/register", null, {
      email,
      password: "Visibility-test-2026!",
      fullName: "Office owner",
      companyName: email,
      city: "İstanbul",
    });
    assert.equal(result.status, 201);
    return result.data;
  }
  const owner = await register("visibility@office.test");
  const outsider = await register("visibility@other.test");
  async function staff(username, role = "agent") {
    const result = await request("/staff", owner.token, {
      username,
      fullName: username,
      password: "Visibility-test-2026!",
      role,
    });
    assert.equal(result.status, 201);
    const login = await request("/auth/login", null, {
      email: username,
      password: "Visibility-test-2026!",
    });
    assert.equal(login.status, 200);
    return login.data;
  }
  const agent = await staff("visible-advisor");
  const colleague = await staff("other-advisor");
  const department = await staff("department-view", "department_user");
  const coordinator = await staff("coordination-view", "coordinator");
  async function property(token, title, extra = {}) {
    const result = await request("/properties", token, {
      title,
      price: 1000000,
      type: "daire",
      rooms: "3+1",
      status: "satilik",
      ...extra,
    });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return result.data;
  }
  const assigned = await property(owner.token, "Assigned by owner", {
    assignedToUserId: agent.user.id,
  });
  const shared = await property(colleague.token, "Colleague portfolio");
  const managerProperty = await property(owner.token, "Owner portfolio");
  const transferred = await property(agent.token, "Transferred portfolio");
  assert.equal(
    (
      await request(
        "/properties/" + transferred.id,
        owner.token,
        { assignedToUserId: colleague.user.id },
        "PUT",
      )
    ).status,
    200,
  );
  const foreign = await property(outsider.token, "Foreign office portfolio");
  const legacy = await property(agent.token, "Legacy portfolio");
  await withDBLock((db, save) => {
    delete db.properties.find((row) => row.id === legacy.id).assignedToUserId;
    // Sharing permission must never allow changing a colleague's portfolio.
    const membership = db.companyMemberships.find(
      (m) => m.userId === agent.user.id,
    );
    membership.permissions = {
      ...membership.permissions,
      canShareToPool: true,
    };
    save(db);
  });
  const expectedOffice = [
    assigned,
    shared,
    managerProperty,
    transferred,
    legacy,
  ]
    .map((p) => p.id)
    .sort();
  const expectedMine = [assigned.id, legacy.id].sort();
  for (const endpoint of ["/properties", "/records/properties"]) {
    const all = (await request(endpoint, agent.token)).data;
    const rows = all.items || all;
    assert.deepEqual(rows.map((row) => row.id).sort(), expectedOffice);
    const mine = (
      await request(
        endpoint +
          (endpoint.startsWith("/records") ? "?mine=true" : "?onlyMine=true"),
        agent.token,
      )
    ).data;
    assert.deepEqual(
      (mine.items || mine).map((row) => row.id).sort(),
      expectedMine,
    );
    assert.equal(
      rows.find((row) => row.id === shared.id)[
        all.items ? "canEdit" : "canEditOrDelete"
      ],
      false,
    );
    assert.equal(
      rows.find((row) => row.id === assigned.id)[
        all.items ? "canEdit" : "canEditOrDelete"
      ],
      true,
    );
    assert.equal(
      rows.find((row) => row.id === assigned.id).assignedToUserName,
      "visible-advisor",
    );
  }
  const detail = await request("/properties/" + shared.id, agent.token);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.canEditOrDelete, false);
  assert.equal(
    (await request("/properties/" + foreign.id, agent.token)).status,
    404,
  );
  for (const method of ["PUT", "DELETE"]) {
    assert.equal(
      (
        await request(
          "/properties/" + foreign.id,
          agent.token,
          method === "PUT" ? { title: "Forbidden foreign edit" } : undefined,
          method,
        )
      ).status,
      404,
    );
  }
  assert.equal(
    (await request("/records/properties?mine=true", owner.token)).data.total,
    1,
  );
  const page = (
    await request("/records/properties?limit=2&page=2", agent.token)
  ).data;
  assert.equal(page.total, 5);
  assert.equal(page.items.length, 2);
  const search = (await request("/records/properties?q=Colleague", agent.token))
    .data;
  assert.deepEqual(
    search.items.map((row) => row.id),
    [shared.id],
  );
  assert.equal(
    (await request("/records/properties?q=Colleague&mine=true", agent.token))
      .data.total,
    0,
  );
  assert.equal(
    (
      await request(
        "/properties/" + assigned.id,
        agent.token,
        { notes: "Allowed owner update" },
        "PUT",
      )
    ).status,
    200,
  );
  for (const [suffix, method, body] of [
    ["", "PUT", { title: "Forbidden" }],
    ["", "DELETE"],
    ["/toggle-favorite", "POST", {}],
    ["/toggle-archive", "POST", {}],
    ["/share", "POST", { action: "share" }],
  ]) {
    assert.equal(
      (
        await request(
          "/properties/" + shared.id + suffix,
          agent.token,
          body,
          method,
        )
      ).status,
      403,
    );
  }
  assert.equal(
    (
      await request(
        "/properties/" + transferred.id,
        agent.token,
        { title: "Forbidden creator edit" },
        "PUT",
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/properties/" + shared.id,
        owner.token,
        { notes: "Manager update" },
        "PUT",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await request(
        "/properties/" + assigned.id + "/toggle-archive",
        agent.token,
        {},
      )
    ).status,
    200,
  );
  assert.equal(
    (await request("/records/properties", colleague.token)).data.total,
    4,
  );
  assert.deepEqual(
    (
      await request("/records/properties?archived=true", colleague.token)
    ).data.items.map((p) => p.id),
    [assigned.id],
  );
  assert.equal(
    (
      await request(
        "/properties/" + assigned.id + "/toggle-archive",
        agent.token,
        {},
      )
    ).status,
    200,
  );
  const customer = await request("/customers", colleague.token, {
    name: "Private customer",
    phone: "555",
  });
  assert.equal(customer.status, 201);
  assert.equal((await request("/customers", agent.token)).data.length, 0);
  assert.equal(
    (await request("/records/customers", agent.token)).data.total,
    0,
  );
  assert.equal(
    (await request("/customers/" + customer.data.id, agent.token)).status,
    404,
  );
  assert.equal(
    (await request("/records/properties", department.token)).data.total,
    0,
  );
  assert.equal(
    (await request("/properties/" + shared.id, department.token)).status,
    404,
  );
  assert.equal(
    (await request("/properties/" + shared.id, coordinator.token)).data
      .canEditOrDelete,
    false,
  );

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1cAAAAASUVORK5CYII=",
    "base64",
  );
  const uploadResponse = await nativeFetch(base + "/api/media?kind=image", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + colleague.token,
      "Content-Type": "application/octet-stream",
    },
    body: png,
  });
  assert.equal(uploadResponse.status, 201);
  const upload = await uploadResponse.json();
  const media = (token) =>
    nativeFetch(base + upload.url, {
      headers: { Authorization: "Bearer " + token },
    });
  assert.equal(
    (await media(agent.token)).status,
    403,
    "Unattached files stay private",
  );
  assert.equal(
    (
      await request(
        "/properties/" + shared.id,
        colleague.token,
        { images: [upload.url, upload.url] },
        "PUT",
      )
    ).status,
    200,
  );
  const accessibleMedia = await media(agent.token);
  assert.equal(accessibleMedia.status, 200);
  assert.deepEqual(Buffer.from(await accessibleMedia.arrayBuffer()), png);
  assert.equal((await media(outsider.token)).status, 404);
  assert.equal((await media(department.token)).status, 403);
  const archiveUrl = base + "/api/media/photos.zip?propertyId=" + encodeURIComponent(shared.id);
  const archiveResponse = await nativeFetch(archiveUrl, { headers: { Authorization: "Bearer " + agent.token } });
  assert.equal(archiveResponse.status, 200);
  assert.equal(archiveResponse.headers.get("content-type"), "application/zip");
  assert.match(archiveResponse.headers.get("content-disposition"), /attachment/);
  const archive = Buffer.from(await archiveResponse.arrayBuffer());
  assert.equal(archive.length, Number(archiveResponse.headers.get("content-length")));
  const endOffset = archive.length - 22;
  assert.equal(archive.readUInt32LE(endOffset), 0x06054b50);
  assert.equal(archive.readUInt16LE(endOffset + 10), 2);
  let centralOffset = archive.readUInt32LE(endOffset + 16);
  for (const name of ["fotograf-001.png", "fotograf-002.png"]) {
    assert.equal(archive.readUInt32LE(centralOffset), 0x02014b50);
    assert.equal(archive.readUInt32LE(centralOffset + 16), 3091516271); // Independently verified CRC32 of the PNG fixture.
    assert.equal(archive.readUInt32LE(centralOffset + 24), png.length);
    const nameLength = archive.readUInt16LE(centralOffset + 28);
    assert.equal(archive.toString("utf8", centralOffset + 46, centralOffset + 46 + nameLength), name);
    const localOffset = archive.readUInt32LE(centralOffset + 42);
    assert.equal(archive.readUInt32LE(localOffset), 0x04034b50);
    const contentOffset = localOffset + 30 + archive.readUInt16LE(localOffset + 26) + archive.readUInt16LE(localOffset + 28);
    assert.deepEqual(archive.subarray(contentOffset, contentOffset + png.length), png);
    assert.equal(archive.readUInt32LE(contentOffset + png.length), 0x08074b50);
    centralOffset += 46 + nameLength;
  }
  assert.equal(centralOffset, endOffset);
  for (const token of [outsider.token, department.token]) {
    assert.equal((await nativeFetch(archiveUrl, { headers: { Authorization: "Bearer " + token } })).status, 404);
  }
  assert.equal((await nativeFetch(archiveUrl)).status, 401);
  assert.equal((await nativeFetch(base + "/api/media/photos.zip?propertyId=" + assigned.id, { headers: { Authorization: "Bearer " + agent.token } })).status, 404);
  console.log(
    "PASS: Office visibility, responsibility filters, reassignment, pagination, media and tenant/mutation restrictions.",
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
  global.fetch = (url, init = {}) =>
    nativeFetch(new URL(url, base), {
      ...init,
      headers: { ...init.headers, Authorization: "Bearer " + agent.token },
    });
  await import(pathToFileURL(path.join(__dirname, "../public/js/app.js")));
  const { state } = await import(
    pathToFileURL(path.join(__dirname, "../public/js/core.js"))
  );
  const button = (action, id) =>
    document.querySelector(
      '[data-action="' + action + '"][data-id="' + id + '"]',
    );
  const displayedIds = () =>
    [
      ...document.querySelectorAll(
        'main .record-link[data-action="property-detail"]',
      ),
    ]
      .map((el) => el.dataset.id)
      .sort();
  await until(() => displayedIds().length === 5, "office list");
  assert.equal(
    button("property-scope", "office").getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(button("edit-property", shared.id), null);
  assert.equal(button("delete-property", shared.id), null);
  assert.ok(button("edit-property", assigned.id));
  assert.match(
    button("property-detail", assigned.id).closest("tr").textContent,
    /visible-advisor/,
  );
  button("property-scope", "mine").click();
  await until(() => displayedIds().length === 2, "my portfolios");
  assert.deepEqual(displayedIds(), expectedMine);
  assert.equal(
    button("property-scope", "mine").getAttribute("aria-pressed"),
    "true",
  );
  state.filters.page = 3;
  state.filters.q = "Colleague";
  button("property-scope", "office").click();
  await until(() => displayedIds().length === 1, "scope retains search");
  assert.equal(state.filters.page, 1);
  assert.equal(state.filters.q, "Colleague");
  assert.deepEqual(displayedIds(), [shared.id]);
  button("property-detail", shared.id).click();
  await until(() => document.getElementById("dialog").open, "colleague detail");
  assert.equal(
    document.querySelector('#dialog [data-action="edit-property"]'),
    null,
  );
  assert.equal(
    document.querySelector('#dialog [data-action="delete-property"]'),
    null,
  );
  assert.match(document.getElementById("dialog").textContent, /other-advisor/);
  button("property-gallery", shared.id).click();
  await until(() => document.querySelectorAll('.photo-tile').length === 2, "colleague photo collage");
  assert.equal(document.querySelector('#dialog [target="_blank"]'), null);
  button("view-photo", "0").click();
  await until(() => document.querySelector('.photo-viewer img'), "same-tab colleague photo");
  assert.equal(document.querySelector('.photo-viewer img').getAttribute('src'), upload.url);
  const { downloadPropertyPhoto } = await import(pathToFileURL(path.join(__dirname, "../public/js/forms.js")));
  const originalCreate = URL.createObjectURL, originalClick = dom.window.HTMLAnchorElement.prototype.click;
  let downloadedBlob, downloadedName;
  URL.createObjectURL = blob => { downloadedBlob = blob; return "blob:photo-test"; };
  dom.window.HTMLAnchorElement.prototype.click = function () { downloadedName = this.download; };
  try { await downloadPropertyPhoto(0); }
  finally { URL.createObjectURL = originalCreate; dom.window.HTMLAnchorElement.prototype.click = originalClick; }
  assert.equal(downloadedName, "fotograf-1.png");
  assert.deepEqual(Buffer.from(await downloadedBlob.arrayBuffer()), png);
  console.log(
    "PASS UI: Office/my tabs, assigned advisor name, search/page behavior and read-only colleague detail.",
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
