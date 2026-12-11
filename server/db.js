/**
 * ============================================================================
 * EMLAK TAKİP CRM - VERİTABANI ERİŞİM & İZOLASYON KATMANI (DB LAYER)
 * Versiyon: 2.0.0
 *
 * Özellikler:
 * - Atomik yazma ve fsync disk senkronizasyonu
 * - Eşzamanlı istekler için Memory Mutex (Race condition önleyici kuyruk)
 * - Çok şirketli (multi-tenant) veri erişim ve paylaşım denetçileri
 * - KVKK Veri Minimizasyonu: Ortak havuz müşteri maskeleme fonksiyonu
 * ============================================================================
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_FILE = process.env.CRM_DATA_FILE
  ? path.resolve(process.env.CRM_DATA_FILE)
  : path.join(__dirname, "..", "data", "database.json");

// Eşzamanlı yazma isteklerini sıraya dizen işlem kuyruğu (Mutex)
let dbLockQueue = Promise.resolve();
const postgres = process.env.DATABASE_URL
  ? require("./postgres").openPostgres(process.env.DATABASE_URL)
  : null;

const coordinationName = "Genel Koordinasyon";
function isCoordinationName(name) {
  return ["genel koordinasyon", "genel kordinasyon"].includes(
    name?.trim().toLocaleLowerCase("tr-TR"),
  );
}

function ensureCoordinationDepartments(data) {
  data.departments ||= [];
  for (const member of data.companyMemberships || []) {
    if (!["owner", "admin"].includes(member.role)) continue;
    member.departmentId = null;
    for (const department of data.departments) {
      if (department.companyId !== member.companyId) continue;
      department.assignedUserIds = (department.assignedUserIds || []).filter(id => id !== member.userId);
      if (department.leaderUserId === member.userId) department.leaderUserId = null;
    }
  }
  for (const company of data.companies || []) {
    if (company.coordinationDepartmentDeleted) continue;
    const id = "coordination-" + company.id;
    let department = data.departments.find(
      (d) =>
        d.companyId === company.id &&
        (d.id === id || isCoordinationName(d.name)),
    );
    if (!department) {
      department = {
        id,
        companyId: company.id,
        name: coordinationName,
        leaderUserId: null,
        assignedUserIds: [],
        customCriteria: {},
      };
      data.departments.push(department);
    }
    department.permanent = true;
    department.name = coordinationName;
  }
  return data;
}

function readDB() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      return {
        version: "2.0.0",
        companies: [],
        users: [],
        companyMemberships: [],
        invitations: [],
        properties: [],
        janitors: [],
        realtors: [],
        customers: [],
        followUps: [],
        auditLogs: [],
        subscriptions: [],
      };
    }
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    return ensureCoordinationDepartments(removeRetiredNetwork(JSON.parse(raw)));
  } catch (err) {
    console.error("Veritabanı okuma hatası:", err);
    throw err;
  }
}

function writeDB(data) {
  prepareWrite(data);
  const dir = path.dirname(DATA_FILE);
  fs.mkdirSync(dir, { recursive: true });

  const tempFilePath = `${DATA_FILE}.tmp.${Date.now()}.${crypto.randomBytes(4).toString("hex")}`;
  const serialized = JSON.stringify(data, null, 2);

  const fd = fs.openSync(tempFilePath, "w", 0o600);
  try {
    fs.writeSync(fd, serialized, 0, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  fs.renameSync(tempFilePath, DATA_FILE);
  return true;
}

function prepareWrite(data) {
  removeRetiredNetwork(data);
  ensureCoordinationDepartments(data);
  for (const member of data.companyMemberships || []) {
    if (
      !["agent", "secretary", "coordinator", "department_user"].includes(member.role) ||
      member.status !== "active"
    )
      continue;
    let department = data.departments.find(
      (d) => d.companyId === member.companyId && d.id === member.departmentId,
    );
    if (!department)
      department = data.departments.find(
        (d) =>
          d.companyId === member.companyId &&
          d.assignedUserIds?.includes(member.userId),
      );
    if (!department) {
      if (member.departmentId === null) continue;
      const id = "general-" + member.companyId;
      department = data.departments.find((d) => d.id === id);
      if (!department) {
        department = {
          id,
          companyId: member.companyId,
          name: "Genel danışmanlık",
          color: "#2864e8",
          customCriteria: {},
          assignedUserIds: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        data.departments.push(department);
      }
    }
    member.departmentId = department.id;
  }

  for (const department of data.departments || []) {
    department.assignedUserIds = (data.companyMemberships || [])
      .filter(
        (member) =>
          member.companyId === department.companyId &&
          member.departmentId === department.id &&
          member.status === "active",
      )
      .map((member) => member.userId);
  }
}

async function loadDB() {
  return postgres
    ? ensureCoordinationDepartments(removeRetiredNetwork(await postgres.read()))
    : readDB();
}

async function closeDB() {
  if (postgres) await postgres.close();
}

/**
 * Eşzamanlı yarış durumlarını (Race Condition) önlemek için veritabanı işlemlerini kilit kuyruğunda çalıştırır.
 */
function withDBLock(operationFn) {
  const run = (db, persist) => {
    const auth = require("./request-context").getStore()?.auth;
    const tracked = ["properties", "customers", "followUps", "sales", "janitors", "realtors"];
    const before = auth
      ? Object.fromEntries(
          tracked.map((key) => [
            key,
            new Map(
              (db[key] || [])
                .filter((row) => row.companyId === auth.companyId)
                .map((row) => [row.id, JSON.stringify(row)]),
            ),
          ]),
        )
      : null;
    const save = (newDb) => {
      if (before) {
        newDb.auditLogs ||= [];
        for (const key of tracked) {
          const current = new Map(
            (newDb[key] || [])
              .filter((row) => row.companyId === auth.companyId)
              .map((row) => [row.id, JSON.stringify(row)]),
          );
          for (const id of new Set([
            ...before[key].keys(),
            ...current.keys(),
          ])) {
            if (before[key].get(id) === current.get(id)) continue;
            const old = before[key].get(id);
            const next = current.get(id);
            const record = JSON.parse(next || old);
            newDb.auditLogs.push({
              id: crypto.randomUUID(),
              companyId: auth.companyId,
              userId: auth.user.id,
              ...(auth.actor ? { actorUserId: auth.actor.id } : {}),
              action:
                key + (old ? (next ? "_updated" : "_deleted") : "_created"),
              recordId: id,
              details:
                record.title || record.name || record.propertyTitle || id,
              createdAt: new Date().toISOString(),
            });
          }
          before[key] = current;
        }
      }
      return persist(newDb);
    };
    return operationFn(db, save);
  };
  if (postgres) {
    return postgres.update((db, persist) => {
      ensureCoordinationDepartments(removeRetiredNetwork(db));
      return run(db, (data) => {
        prepareWrite(data);
        return persist(data);
      });
    });
  }
  const nextLock = dbLockQueue.then(() => run(readDB(), writeDB));
  dbLockQueue = nextLock.catch(() => {});
  return nextLock;
}

// ─── Çok Şirketli Paylaşım ve Erişim Kontrolcüleri ───────────

/**
 * Bir ilanın verilen şirkete ait olup olmadığını veya havuza paylaşılıp paylaşılmadığını doğrular.
 */
function canAccessProperty(record, companyId) {
  return Boolean(record && companyId && record.companyId === companyId);
}
const canAccessCustomer = canAccessProperty;

function removeRetiredNetwork(data) {
  for (const key of ["networkKeys", "networkConnections", "networkPeers", "propertyShares", "customerShares"])
    delete data[key];
  for (const key of ["properties", "customers"])
    for (const record of data[key] || []) {
      delete record.shareStatus;
      delete record.sharedAt;
    }
  return data;
}

module.exports = {
  isCoordinationName,
  DATA_FILE,
  readDB,
  loadDB,
  closeDB,
  writeDB,
  withDBLock,
  canAccessProperty,
  canAccessCustomer,
  removeRetiredNetwork,
};
