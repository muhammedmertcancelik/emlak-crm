import { state, esc, options, btn, api } from "./core.js";
import { formatNumeric } from "./numbers.js";
const locationCache = new Map();
const locationRequests = new WeakMap();
const sorted = list => [...list].sort((a, b) => a.localeCompare(b, "tr"));
function filterLocations(city = "", district = "") {
  const query = new URLSearchParams({ city, district }).toString();
  if (!locationCache.has(query)) {
    const pending = api("/locations?" + query).catch(error => {
      locationCache.delete(query);
      throw error;
    });
    locationCache.set(query, pending);
  }
  return locationCache.get(query);
}

export async function updateFilterLocations(panel, changed) {
  if (!["city", "district"].includes(changed)) return;
  const city = panel.querySelector('[data-filter="city"]');
  const district = panel.querySelector('[data-filter="district"]');
  const neighborhood = panel.querySelector('[data-filter="neighborhood"]');
  const apply = panel.querySelector('[data-action="apply-record-filters"]');
  const request = {};
  locationRequests.set(panel, request);
  if (changed === "city") {
    district.innerHTML = options([], "", city.value ? "Yükleniyor…" : "Önce il seçin");
    district.disabled = true;
  }
  neighborhood.innerHTML = options([], "", "Önce ilçe seçin");
  neighborhood.disabled = true;
  apply.disabled = true;
  panel.setAttribute("aria-busy", "true");
  try {
    const data = await filterLocations(city.value, district.value);
    if (!panel.isConnected || locationRequests.get(panel) !== request) return;
    if (changed === "city") {
      district.innerHTML = options(sorted(data.districts), "", city.value ? "Tümü" : "Önce il seçin");
      district.disabled = !city.value;
    }
    neighborhood.innerHTML = options(sorted(data.neighborhoods), "", district.value ? "Tümü" : "Önce ilçe seçin");
    neighborhood.disabled = !district.value;
  } catch (error) {
    if (!panel.isConnected || locationRequests.get(panel) !== request) return;
    if (changed === "city") district.innerHTML = options([], "", "İlçeler yüklenemedi; ili tekrar seçin");
    else neighborhood.innerHTML = options([], "", "Mahalleler yüklenemedi; ilçeyi tekrar seçin");
    throw error;
  } finally {
    if (locationRequests.get(panel) === request) {
      apply.disabled = false;
      panel.removeAttribute("aria-busy");
    }
  }
}

export async function recordFilters(kind) {
  const f = state.filters, property = kind === "properties";
  const locations = await filterLocations(f.city || "", f.city ? f.district || "" : "");
  const select = (key, title, list, disabled = false, placeholder = "Tümü") => '<label>' + title + '<select class="control" data-filter="' + key + '" aria-label="' + title + '"' + (disabled ? ' disabled' : '') + '>' + options(list, f[key] || "", placeholder) + '</select></label>';
  const number = (key, title) => '<label>' + title + '<input class="control" type="text" inputmode="decimal" data-number data-filter="' + key + '" value="' + esc(formatNumeric(f[key])) + '"></label>';
  const bounds = property ? [
    ["min", "En az fiyat"], ["max", "En fazla fiyat"],
    ["minArea", "En az net m²"], ["maxArea", "En fazla net m²"],
    ["minGrossArea", "En az brüt m²"], ["maxGrossArea", "En fazla brüt m²"],
    ["minAge", "En az bina yaşı"], ["maxAge", "En fazla bina yaşı"],
    ["minFloor", "En az kat"], ["maxFloor", "En fazla kat"],
  ] : [["minBudget", "En az bütçe (₺)"], ["maxBudget", "En fazla bütçe (₺)"], ["minArea", "En az net m²"], ["maxArea", "En fazla net m²"]];
  let html = bounds.map(([key,title]) => number(key,title)).join("");
  html += select("city", property ? "İl" : "Aranan il", sorted(locations.cities));
  html += select("district", property ? "İlçe" : "Aranan ilçe", sorted(locations.districts), !f.city, f.city ? "Tümü" : "Önce il seçin");
  html += select("neighborhood", property ? "Mahalle" : "Aranan mahalle", sorted(locations.neighborhoods), !f.city || !f.district, f.city && f.district ? "Tümü" : "Önce ilçe seçin");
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
