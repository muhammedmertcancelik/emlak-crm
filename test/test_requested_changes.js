"use strict";
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { withDBLock, readDB } = require("../server/db");
process.env.PORT = "0";
const server = require("../server/index");
(async () => {
  if (!server.listening) await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const request = async (
    route,
    token,
    body,
    method = body ? "POST" : "GET",
  ) => {
    const response = await fetch(base + "/api" + route, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  };
  const owner = (
    await request("/auth/register", null, {
      email: "changes@test.example",
      password: "Changes-test-2026!",
      fullName: "Owner",
      companyName: "Changes",
    })
  ).data;
  const team = [];
  for (const role of ["agent", "secretary", "coordinator", "department_user"]) {
    const username = "changes-" + role;
    assert.equal(
      (
        await request("/staff", owner.token, {
          username,
          password: "Changes-test-2026!",
          fullName: username,
          role,
        })
      ).status,
      201,
    );
    team.push(
      (
        await request("/auth/login", null, {
          email: username,
          password: "Changes-test-2026!",
        })
      ).data,
    );
  }
  const advisor = team[0];
  const property = (
    await request("/properties", owner.token, {
      title: "Hak sahibi testi",
      price: 5000000.5,
      portfolioSource: advisor.user.id,
      rooms: "3+1",
      netArea: 120,
      buildingAge: 1,
      status: "satilik",
    })
  ).data;
  const customer = (
    await request("/customers", owner.token, {
      name: "Hak sahibi müşterisi",
      leadSource: advisor.user.id,
      maxBudget: 1,
      preferredRooms: ["3+1"],
      minNetArea: 100,
      maxBuildingAge: 5,
    })
  ).data;
  assert.equal(property.price, 5000000.5);
  assert.equal(property.assignedToUserId, null);
  assert.equal(customer.assignedToUserId, null);
  assert.equal(property.portfolioSource, advisor.user.id);
  assert.equal(customer.leadSource, advisor.user.id);
  // Both coordination panel variants see customers created by other people.
  for (const member of team.slice(2)) {
    assert.ok(
      (await request("/customers", member.token)).data.some(
        (c) => c.id === customer.id,
      ),
    );
    assert.ok(
      (await request("/records/customers", member.token)).data.items.some(
        (c) => c.id === customer.id,
      ),
    );
    assert.equal(
      (await request("/customers/" + customer.id, member.token)).status,
      200,
    );
  }
  // A failing budget criterion must not reset the points earned elsewhere.
  const match = (
    await request("/matching?customerId=" + customer.id, owner.token)
  ).data.matches.find((m) => m.property.id === property.id);
  assert.equal(match.verdict, "eliminated");
  assert.ok(match.score > 0);
  // Assignment and accounting ownership are independent; client overrides are ignored.
  await request(
    "/properties/" + property.id,
    owner.token,
    { assignedToUserId: advisor.user.id },
    "PUT",
  );
  const assigned = (
    await request("/records/properties", owner.token)
  ).data.items.find((p) => p.id === property.id);
  assert.equal(assigned.assignedToUserName, advisor.user.fullName);
  const sale = await request("/sales", owner.token, {
    requestId: "owners-sale",
    propertyId: property.id,
    customerId: customer.id,
    advisorId: advisor.user.id,
    receivedAmount: 10000,
    receivableAmount: 0,
    isCredit: false,
    customerSourceId: "emlak",
    propertySourceId: "emlak",
  });
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  assert.equal(sale.data.customerSourceId, advisor.user.id);
  assert.equal(sale.data.propertySourceId, advisor.user.id);
  for (const member of team) {
    assert.equal(
      (await request("/followups", member.token, { title: "Yetkisiz görev" }))
        .status,
      403,
    );
    const note = await request("/followups", member.token, {
      title: "Cuma notu",
      notes: "Cumartesi de saklanır",
      isPersonal: true,
      dueDate: "2026-12-04",
    });
    assert.equal(note.status, 201, JSON.stringify(note.data));
    assert.equal(note.data.assignedToUserId, member.user.id);
    assert.equal(
      (
        await request(
          "/followups/" + note.data.id + "/complete",
          member.token,
          {},
        )
      ).status,
      200,
    );
    const saved = (await request("/followups", member.token)).data.find(
      (t) => t.id === note.data.id,
    );
    assert.ok(saved.isCompleted);
    assert.equal(saved.notes, "Cumartesi de saklanır");
    assert.equal(
      (
        await request(
          "/followups/" + note.data.id,
          member.token,
          { notes: "Not güncellendi", title: "Cuma notu", isPersonal: true },
          "PUT",
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await request(
          "/followups/" + note.data.id + "/complete",
          member.token,
          {},
        )
      ).data.isCompleted,
      false,
    );
    const other = team.find((t) => t.user.id !== member.user.id);
    assert.equal(
      (
        await request(
          "/followups/" + note.data.id + "/complete",
          other.token,
          {},
        )
      ).status,
      403,
    );
  }
  await withDBLock((db, save) => {
    db.networkKeys = [{ key: "old" }];
    db.propertyShares = [{ id: "old" }];
    db.properties.find((p) => p.id === property.id).shareStatus = "shared_pool";
    save(db);
  });
  assert.equal(readDB().networkKeys, undefined);
  assert.equal(readDB().propertyShares, undefined);
  assert.equal(
    readDB().properties.find((p) => p.id === property.id).shareStatus,
    undefined,
  );
  const fs = require("node:fs");
  const { DATA_FILE } = require("../server/db");
  const { migrate } = require("../server/migrations/retire_network");
  const original = readDB();
  original.networkKeys = [{ old: "retired" }];
  original.customers.find((c) => c.id === customer.id).assignedToUserId =
    owner.user.id;
  const raw = JSON.stringify(original);
  fs.writeFileSync(DATA_FILE, raw);
  const migration = migrate();
  assert.equal(fs.readFileSync(migration.backup, "utf8"), raw);
  assert.equal(migration.clearedAssignments, 1);
  const migrated = readDB();
  assert.equal(
    migrated.customers.find((c) => c.id === customer.id).assignedToUserId,
    null,
  );
  assert.equal(
    migrated.properties.find((p) => p.id === property.id).price,
    5000000.5,
  );
  assert.deepEqual(migrated.users, original.users);
  assert.deepEqual(migrated.sales, original.sales);
  assert.equal(migrate().changed, false);
  console.log(
    "PASS REQUESTED CHANGES: ownership, assignment, coordination, score, persistent personal notes, permissions and retired network data.",
  );
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => server.close());
