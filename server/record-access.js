"use strict";

const responsibleUserId = (record) =>
  record.assignedToUserId || record.createdById;
const isResponsible = (record, auth) =>
  responsibleUserId(record) === auth.user.id;
const isManager = (auth) => ["owner", "admin"].includes(auth.membership.role);

// Office visibility is independent of responsibility. This does not grant
// access to another company's records or change shared-pool permissions.
function canViewOfficeRecord(kind, record, auth) {
  if (record.companyId !== auth.companyId) return false;
  const role = auth.membership.role;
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
