"use strict";
const assert = require("node:assert/strict");
const { once } = require("node:events");
process.env.PORT = "0";
const server = require("../server/index");
(async () => {
  if (!server.listening) await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  async function request(path, session, body, method = body ? "POST" : "GET") {
    const response = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(session ? { Authorization: "Bearer " + session.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  const owner = (await request("/auth/register", null, { email: "product@one.test", password: "product-pass", fullName: "Product Owner", companyName: "Product Office" })).data;
  const outsider = (await request("/auth/register", null, { email: "product@two.test", password: "product-pass", fullName: "Other Owner", companyName: "Other Office" })).data;
  const sessions = { owner };
  for (const role of ["agent", "secretary", "coordinator", "department_user"]) {
    assert.equal((await request("/staff", owner, { username: role, password: "pass", role, fullName: role })).status, 201);
    const login = await request("/auth/login", null, { email: role, password: "pass" });
    assert.equal(login.status, 200);
    sessions[role] = login.data;
  }
  // Actual HTTP CRUD across writable and restricted panels, including deletion persistence.
  for (const role of ["owner", "agent", "secretary", "department_user"]) {
    const session = sessions[role];
    for (const kind of ["properties", "customers"]) {
      const payload = kind === "properties" ? { title: role + " property", price: 123000 } : { name: role + " customer", phone: "05320000000" };
      const created = await request("/" + kind, session, payload);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const path = "/" + kind + "/" + created.data.id;
      assert.equal((await request(path, session)).status, 200);
      assert.equal((await request(path, outsider)).status, 404);
      assert.equal((await request(path, sessions.coordinator)).status, 200);
      assert.equal((await request(path, sessions.coordinator, payload, "PUT")).status, 403);
      if (role === "department_user") {
        assert.equal((await request(path, session, payload, "PUT")).status, 403);
        assert.equal((await request(path, session, undefined, "DELETE")).status, 403);
      } else {
        const updated = await request(path, session, kind === "properties" ? { price: 456000 } : { name: "Updated" }, "PUT");
        assert.equal(updated.status, 200);
        const record = (await request(path, session)).data;
        assert.equal(kind === "properties" ? record.price : record.name, kind === "properties" ? 456000 : "Updated");
      }
      assert.equal((await request(path, role === "department_user" ? owner : session, undefined, "DELETE")).status, 200);
      assert.equal((await request(path, owner)).status, 404);
      assert.ok(!(await request("/" + kind, owner)).data.some(row => row.id === created.data.id));
    }
  }
  console.log("PASS PRODUCT: portföy ve müşteri ekle/gör/düzenle/sil; dört panel ve ofis izolasyonu.");
  const recipientIds = Object.values(sessions).filter(s => s !== owner).map(s => s.user.id);
  const message = { recipientIds: [...recipientIds, recipientIds[0]], text: "Tüm ekibe test mesajı", requestId: "team-message" };
  // Concurrent retry must create exactly one delivery per recipient.
  const sent = await Promise.all([request("/messages", owner, message), request("/messages", owner, message)]);
  assert.ok(sent.every(result => result.status === 201));
  assert.equal((await request("/messages?sent=true", owner)).data.length, recipientIds.length);
  for (const role of ["agent", "secretary", "coordinator", "department_user"]) {
    const session = sessions[role];
    const inbox = (await request("/messages", session)).data;
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].text, message.text);
    assert.equal(inbox[0].senderId, owner.user.id);
    const path = "/messages/" + inbox[0].id;
    assert.equal((await request(path, outsider, undefined, "DELETE")).status, 404);
    assert.equal((await request(path, owner, undefined, "DELETE")).status, 404);
    assert.equal((await request(path + "/read", session, {})).status, 200);
    assert.ok((await request("/messages?sent=true", owner)).data.find(m => m.id === inbox[0].id).readAt);
    assert.equal((await request("/messages", session, { recipientIds: [owner.user.id], text: role + " yanıt", requestId: "reply-" + role })).status, 201);
    assert.ok((await request("/messages", owner)).data.some(m => m.text === role + " yanıt"));
    assert.equal((await request(path + "?sent=true", owner, undefined, "DELETE")).status, 200);
    assert.equal((await request("/messages", session)).data.length, 1, "Sender deletion must preserve delivery");
    assert.equal((await request(path, session, undefined, "DELETE")).status, 200);
    assert.equal((await request(path, session, undefined, "DELETE")).status, 200);
    assert.equal((await request("/messages", session)).data.length, 0);
    assert.equal((await request(path + "/read", session, {})).status, 404);
  }
  assert.equal((await request("/messages?sent=true", owner)).data.length, 0);
  assert.equal((await request("/messages", owner, message)).status, 201);
  assert.equal((await request("/messages", sessions.agent)).data.length, 0, "Retry must not resurrect deleted messages");
  assert.equal((await request("/messages", owner, { ...message, requestId: "invalid", recipientIds: [sessions.agent.user.id, outsider.user.id] })).status, 400);
  assert.equal((await request("/messages", sessions.agent)).data.length, 0, "Invalid recipients must reject the whole send");
  assert.equal((await request("/messages", outsider)).data.length, 0);
  console.log("PASS PRODUCT: dört alıcıya teslim, yanıt, okunma, iki kutudan bağımsız silme, tekrar deneme ve yetkisiz erişim.");
  // Coordinator can view uploaded photos, but cannot upload or alter them.
  const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==", "base64");
  const upload = await fetch(base + "/media?kind=image", { method: "POST", headers: { Authorization: "Bearer " + owner.token, "Content-Type": "application/octet-stream" }, body: photo });
  assert.equal(upload.status, 201);
  const media = await upload.json();
  for (const [session, status] of [[owner, 200], [sessions.coordinator, 200], [sessions.department_user, 403], [outsider, 404]]) {
    const response = await fetch(base.replace(/\/api$/, "") + media.url, { headers: { Authorization: "Bearer " + session.token } });
    assert.equal(response.status, status);
    if (status === 200) assert.deepEqual(Buffer.from(await response.arrayBuffer()), photo);
  }
  console.log("PASS PRODUCT: fotoğraf yükleme, birebir indirme ve panel erişimleri.");
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  server.closeAllConnections();
  server.close();
});
