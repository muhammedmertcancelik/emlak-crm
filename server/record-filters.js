"use strict";
const { fail } = require("./security");
function createRecordFilter(kind, params) {
  const ranges = kind === "properties" ? [
    ["min", "max", "price"], ["minArea", "maxArea", "netArea"],
    ["minGrossArea", "maxGrossArea", "grossArea"], ["minAge", "maxAge", "buildingAge"],
    ["minFloor", "maxFloor", "floor"],
  ] : [["minBudget", "maxBudget", "budget"], ["minArea", "maxArea", "area"]];
  const parsed = ranges.map(([low, high, field]) => {
    const value = key => {
      if (!params.has(key) || params.get(key) === "") return null;
      const n = Number(params.get(key));
      if (!Number.isFinite(n) || Math.abs(n) > 1e12 || (field !== "floor" && n < 0)) fail("Geçerli bir filtre değeri girin.");
      return n;
    };
    const min = value(low), max = value(high);
    if (min != null && max != null && min > max) fail("Filtrede en az değeri en fazla değerinden büyük olamaz.");
    return { min, max, field };
  });
  const between = (value, min, max) => value != null && Number.isFinite(Number(value)) &&
    (min == null || value >= min) && (max == null || value <= max);
  return row => {
    for (const { min, max, field } of parsed) {
      if (min == null && max == null) continue;
      if (kind === "customers") {
        const low = field === "budget" ? row.minBudget : row.minNetArea;
        const high = field === "budget" ? (row.maxBudget ?? row.totalBudget) : row.maxNetArea;
        if (low == null && high == null) return false;
        if ((max != null && low != null && low > max) || (min != null && high != null && high < min)) return false;
      } else if (!between(row[field], min, max)) return false;
    }
    if (kind === "properties") {
      for (const field of ["city", "district", "neighborhood", "rooms", "type", "floorType", "heating", "currency"])
        if (params.get(field) && (row[field] || (field === "currency" ? "TRY" : "")) !== params.get(field)) return false;
      for (const field of ["hasElevator", "hasParking", "isSite"])
        if (params.get(field) === "true" && !row[field]) return false;
    } else {
      if (params.get("city") && row.preferredCity !== params.get("city")) return false;
      for (const [filter, field] of [["district", "preferredDistricts"], ["neighborhood", "preferredNeighborhoods"], ["rooms", "preferredRooms"], ["type", "preferredTypes"], ["transaction", "preferredStatuses"]])
        if (params.get(filter) && !(row[field] || []).includes(params.get(filter))) return false;
    }
    return true;
  };
}
module.exports = { createRecordFilter };
