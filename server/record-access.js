"use strict";

const { responsibleIds } = require("./assignments");
const responsibleUserId = (record) =>
  record.assignedToUserId || record.createdById;
const isResponsible = (record, auth) =>
  responsibleIds(record).includes(auth.user.id);
const isManager = (auth) => ["owner", "admin"].includes(auth.membership.role);

// Office visibility is independent of responsibility. This does not grant
// access to another company's records.
function canViewOfficeRecord(kind, record, auth, db) {
  if (record.companyId !== auth.companyId) return false;
  const role = auth.membership.role;
  if (
    role === "department_user" &&
    kind === "customers" &&
    (db?.departments || []).some(
      (d) =>
        d.id === auth.membership.departmentId &&
        d.companyId === auth.companyId &&
        require("./db").isCoordinationName(d.name),
    )
  )
    return true;
  if (role === "department_user") return record.createdById === auth.user.id;
  if (isManager(auth) || ["secretary", "coordinator"].includes(role))
    return true;
  if (role !== "agent") return false;
  return kind === "properties" || isResponsible(record, auth);
}

function canEditRecord(record, auth) {
  return (
    record.companyId === auth.companyId &&
    !["coordinator", "department_user"].includes(auth.membership.role) &&
    (isManager(auth) || isResponsible(record, auth))
  );
}

module.exports = {
  responsibleUserId,
  isResponsible,
  canViewOfficeRecord,
  canEditRecord,
};
