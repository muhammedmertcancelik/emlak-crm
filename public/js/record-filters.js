import { state, esc, options, btn } from "./core.js";
import { formatNumeric } from "./numbers.js";
export function recordFilters(kind) {
  const f = state.filters, property = kind === "properties";
  const rows = property ? state.properties : state.customers;
  const values = key => [...new Set(rows.flatMap(row => row[key] || []).filter(value => value !== "" && value != null))].sort((a,b) => String(a).localeCompare(String(b), "tr"));
  const select = (key, title, list) => '<label>' + title + '<select class="control" data-filter="' + key + '" aria-label="' + title + '">' + options(list, f[key] || "", "Tümü") + '</select></label>';
  const number = (key, title) => '<label>' + title + '<input class="control" type="text" inputmode="decimal" data-number data-filter="' + key + '" value="' + esc(formatNumeric(f[key])) + '"></label>';
  const bounds = property ? [
    ["min", "En az fiyat"], ["max", "En fazla fiyat"],
    ["minArea", "En az net m²"], ["maxArea", "En fazla net m²"],
    ["minGrossArea", "En az brüt m²"], ["maxGrossArea", "En fazla brüt m²"],
    ["minAge", "En az bina yaşı"], ["maxAge", "En fazla bina yaşı"],
    ["minFloor", "En az kat"], ["maxFloor", "En fazla kat"],
  ] : [["minBudget", "En az bütçe (₺)"], ["maxBudget", "En fazla bütçe (₺)"], ["minArea", "En az net m²"], ["maxArea", "En fazla net m²"]];
  let html = bounds.map(([key,title]) => number(key,title)).join("");
  html += select("city", property ? "İl" : "Aranan il", values(property ? "city" : "preferredCity"));
  html += select("district", property ? "İlçe" : "Aranan ilçe", values(property ? "district" : "preferredDistricts"));
  html += select("neighborhood", property ? "Mahalle" : "Aranan mahalle", values(property ? "neighborhood" : "preferredNeighborhoods"));
  html += select("rooms", "Oda sayısı", ["1+0", "1+1", "2+1", "3+1", "4+1", "5+1", "6+1", "7+1"]);
  if (property) {
    html += select("currency", "Para birimi", ["TRY", "USD", "EUR", "GBP"]);
    html += select("floorType", "Kat konumu", [["zemin_kat", "Zemin kat"], ["ara_kat", "Ara kat"], ["ust_kat", "Üst kat"]]);
    html += select("heating", "Isıtma", [["dogalgaz", "Doğalgaz"], ["merkezi", "Merkezi"], ["klima", "Klima"], ["soba", "Soba"], ["yok", "Yok"]]);
    for (const [key,title] of [["hasElevator", "Asansör"], ["hasParking", "Otopark"], ["isSite", "Site içinde"], ["favorite", "Favoriler"], ["archived", "Arşiv kayıtları"]])
      html += '<label class="check-label"><input type="checkbox" data-filter="' + key + '"' + (f[key] ? ' checked' : '') + '>' + title + '</label>';
  } else {
    html += select("type", "Aranan tür", ["daire", "villa", "mustakil", "residans", "arsa", "isyeri", "dukkan"]);
    html += select("transaction", "İşlem türü", ["satilik", "kiralik"]);
  }
  const active = Object.entries(f).filter(([key,value]) => !["section", "page", "advanced", "mine", "q", "status"].includes(key) && value !== "" && value !== false && value != null).length;
  return '<details class="panel filter-panel" id="advanced-filters"' + (f.advanced ? ' open' : '') + '><summary>Detaylı filtreler' + (active ? ' · ' + active + ' etkin' : '') + '</summary>' +
    (!property ? '<p class="muted">Bütçe ve m² aralığı seçtiğiniz aralıkla kesişen müşteri talepleri gösterilir.</p>' : '') + '<div class="filter-grid">' + html + '</div><div class="panel-body actions">' + btn("Filtreleri uygula", "apply-record-filters", "", "primary") + btn("Temizle", "clear-filters") + '</div></details>';
}
