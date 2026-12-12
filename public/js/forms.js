import { advisorNames } from "./core.js";
import { prepareResponsiveTables, focusFormStart } from "./responsive.js";
import {
  state,
  esc,
  btn,
  iconBtn,
  badge,
  statusBadge,
  label,
  normalizeLeadSource,
  money,
  date,
  manager,
  canEdit,
  safeImage,
  options,
  api,
  field,
  toast,
} from "./core.js";
import { parseNumeric } from "./numbers.js";
let activeForm = null,
  returnFocus = null;
export function parseMoney(value) {
  const text = String(value ?? "").trim();
  if (!/^\d+(?:\.\d{3})*(?:,\d{1,2})?$/.test(text))
    throw new Error("Fiyatı 5.000.000 veya 5.000.000,50 biçiminde girin.");
  return Number(text.replaceAll(".", "").replace(",", "."));
}
const sourceName = (value) =>
  value === "emlak"
    ? "Ofis (Emlak)"
    : state.members.find((m) => m.userId === value || m.fullName === value)
        ?.fullName || "Hak sahibi seçilmedi";
const dialog = () => document.getElementById("dialog");
if (typeof document !== "undefined") document.addEventListener("invalid", event => {
  // Native validation can then focus a field even inside an optional section.
  if (!event.target.closest("#record-form")) return;
  for (let section = event.target.closest("details"); section; section = section.parentElement?.closest("details")) {
    section.open = true;
  }
}, true);
if (typeof document !== "undefined") document.addEventListener("input", event => {
  const id = event.target.dataset.choiceSearch;
  if (!id) return;
  const normalize = text => text.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
  const query = normalize(event.target.value.trim());
  const container = document.getElementById(id);
  if (!container) return;
  let visible = 0;
  for (const option of container.querySelectorAll(".check-label")) {
    option.hidden = !normalize(option.textContent).includes(query);
    if (!option.hidden) visible++;
  }
  const empty = container.parentElement.querySelector(".choice-search-empty");
  if (empty) empty.hidden = visible !== 0;
});
export function closeDialog() {
  dialog().close();
  activeForm = null;
  returnFocus?.focus();
}
export function showDialog(title, body, description = "", footer = "") {
  if (!dialog().open) returnFocus = document.activeElement;
  const d = dialog();
  delete d.dataset.gallery;
  activeForm = null;
  d.innerHTML =
    '<div class="dialog-head"><div><h2 id="dialog-title">' +
    esc(title) +
    "</h2>" +
    (description ? "<p>" + esc(description) + "</p>" : "") +
    "</div>" +
    iconBtn("close", "Pencereyi kapat", "close-dialog") +
    "</div>" +
    body +
    (footer ? '<div class="dialog-footer">' + footer + "</div>" : "");
  prepareResponsiveTables(d);
  if (!d.open) d.showModal();
  for (const select of d.querySelectorAll("select")) {
    const searchable = [
      "relatedPropertyId",
      "relatedCustomerId",
      "propertyId",
      "customerId",
      "advisorId",
      "assignedToUserId",
      "customerSourceId",
      "propertySourceId",
      "leaderUserId",
    ];
    if (!searchable.includes(select.name) || select.options.length < 9) continue;
    const search = document.createElement("input");
    search.type = "search";
    search.className = "control select-search";
    search.placeholder = "Listede ara…";
    search.setAttribute("aria-label", "Seçeneklerde ara");
    select.before(search);
    const original = [...select.options];
    const normalize = (value) =>
      value
        .toLocaleLowerCase("tr-TR")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/ı/g, "i");
    search.addEventListener("input", () => {
      const selected = select.value;
      const query = normalize(search.value);
      select.replaceChildren(
        ...original.filter(
          (option) =>
            option.value === "" ||
            option.value === selected ||
            normalize(option.textContent).includes(query),
        ),
      );
      select.value = selected;
    });
  }
}
const kinds = {
  property: ["Portföy", "/properties"],
  customer: ["Müşteri", "/customers"],
  task: ["Görev", "/followups"],
  department: ["Departman", "/departments"],
  company: ["Şirket", "/companies/current"],
};
const pBasic = [
  ["title", "Portföy başlığı", "text", true],
  ["portfolioSource", "Portföy sahibi / hak sahibi", [], true],
  ["portfolioCode", "Portföy kodu"],
  ["status", "İlan durumu", ["satilik", "kiralik", "satildi", "kiralandi"]],
  [
    "type",
    "Gayrimenkul türü",
    ["daire", "villa", "mustakil", "residans", "arsa", "isyeri", "dukkan"],
  ],
  ["price", "Fiyat", "money", true],
  ["currency", "Para birimi", ["TRY", "USD", "EUR", "GBP"]],
  ["city", "Şehir", [], true],
  ["district", "İlçe", [], true],
  ["neighborhood", "Mahalle", []],
  [
    "rooms",
    "Oda sayısı",
    ["1+0", "1+1", "2+1", "3+1", "4+1", "5+1", "6+1", "7+1"],
  ],
  ["netArea", "Net alan (m²)", "number"],
  ["grossArea", "Brüt alan (m²)", "number"],
  ["doorNumber", "Kapı / daire numarası", "text"],
];
const pBuilding = [
  [
    "buildingAge",
    "Bina yaşı",
    Array.from({ length: 101 }, (_, i) => [
      String(i),
      i === 0 ? "Yeni bina" : i + " yaş",
    ]),
  ],
  ["floor", "Bulunduğu kat", "number"],
  ["totalFloors", "Toplam kat", "number"],
  [
    "floorType",
    "Kat konumu",
    [
      ["ara_kat", "Ara kat"],
      ["zemin_kat", "Zemin kat"],
      ["ust_kat", "Üst kat"],
    ],
  ],
  ["bathrooms", "Banyo sayısı", "number"],
  [
    "heating",
    "Isıtma",
    [
      ["dogalgaz", "Doğalgaz"],
      ["merkezi", "Merkezi"],
      ["klima", "Klima"],
      ["soba", "Soba"],
      ["yok", "Yok"],
    ],
  ],
  [
    "furnishedStatus",
    "Eşya durumu",
    [
      ["esyasiz", "Eşyasız"],
      ["esyali", "Eşyalı"],
      ["kismi", "Kısmi eşyalı"],
    ],
  ],
  [
    "facade",
    "Cephe",
    ["kuzey", "guney", "dogu", "bati", "kuzey-dogu", "guney-bati"],
  ],
  ["siteName", "Site adı"],
  ["isSite", "Site içinde", "checkbox"],
  ["hasParking", "Otopark", "checkbox"],
  ["hasElevator", "Asansör", "checkbox"],
  ["hasBalcony", "Balkon", "checkbox"],
  [
    "features",
    "Diğer özellikler",
    "checks:ebeveyn-banyosu|giyinme-odasi|ankastre|teras|bahce|havuz|guvenlik|jenerator|isi-yalitimi|ses-yalitimi",
  ],
  ["address", "Açık adres", "textarea"],
  ["description", "Portföy açıklaması", "textarea"],
];
const pFinance = [
  ["estimatedRent", "Tahmini aylık kira", "number"],
  ["monthlyDues", "Aylık aidat", "number"],
  ["monthlyExpenses", "Aylık diğer giderler", "number"],
  [
    "tenantStatus",
    "Kullanım durumu",
    [
      ["bos", "Boş"],
      ["kiracili", "Kiracılı"],
      ["mal-sahibi", "Mal sahibi oturuyor"],
    ],
  ],
  [
    "deedStatus",
    "Tapu durumu",
    [
      ["kat-mulkiyeti", "Kat mülkiyeti"],
      ["kat-irtifaki", "Kat irtifakı"],
      ["arsa", "Arsa tapusu"],
      ["hisseli", "Hisseli"],
    ],
  ],
  [
    "authorizationStatus",
    "Yetki durumu",
    [
      ["yetkili", "Yetkili"],
      ["yetkisiz", "Yetkisiz"],
      ["bekliyor", "Bekleniyor"],
    ],
  ],
  ["legalEncumbrance", "Şerh / ipotek bilgisi"],
  ["saleReason", "Satış nedeni"],
  ["negotiationMargin", "Pazarlık payı (%)", "number"],
  [
    "urgencyLevel",
    "Aciliyet",
    [
      ["dusuk", "Düşük"],
      ["orta", "Orta"],
      ["yuksek", "Yüksek"],
    ],
  ],
  ["creditEligible", "Krediye uygun", "checkbox"],
  ["isSwap", "Takasa açık", "checkbox"],
];
const pPrivate = [
  ["contactName", "Mülk sahibi adı"],
  ["contactPhone", "Mülk sahibi telefonu", "tel"],
  ["notes", "Ofise özel notlar", "textarea"],
];
const cBasic = [
  ["name", "Ad soyad", "text", true],
  ["phone", "Telefon", "tel", true],
  ["minBudget", "En düşük bütçe (₺)", "number"],
  ["totalBudget", "En yüksek bütçe (₺)", "number", true],
  ["preferredCity", "Tercih edilen il", [], true],
  ["preferredDistricts", "Tercih edilen ilçeler", "list"],
  ["preferredNeighborhoods", "Tercih edilen mahalleler", "list"],
  [
    "pipelineStatus",
    "Görüşme aşaması",
    [
      "yeni",
      "aktif",
      "gosterim",
      "teklif",
      "kapandi_basarili",
      "kaybedildi",
      "pasif",
    ],
  ],
  [
    "preferredRooms",
    "Tercih edilen odalar",
    "checks:1+0|1+1|2+1|3+1|4+1|5+1|6+1|7+1",
  ],
  [
    "preferredTypes",
    "İlgilendiği ürünler",
    "checks:daire|villa|mustakil|residans|arsa|isyeri|dukkan",
  ],
  ["preferredStatuses", "İşlem türleri", "checks:satilik|kiralik"],
  [
    "preferredFloorTypes",
    "Tercih edilen kat konumu",
    "checks:zemin_kat|ara_kat|ust_kat",
  ],
  [
    "customerClass",
    "Öncelik",
    [
      ["A", "A · Öncelikli"],
      ["B", "B · Standart"],
      ["C", "C · Uzun vadeli"],
      ["D", "D · Düşük öncelik"],
    ],
  ],
  [
    "leadSource",
    "Müşteri sahibi / hak sahibi",
    [
      ["", "Hak sahibi seçin"],
      ["emlak", "Ofis (Emlak)"],
    ],
    true,
  ],
];
const cDetails = [
  [
    "purchaseTimeline",
    "Alım zamanı",
    [
      ["hemen", "Hemen"],
      ["1-3-ay", "1–3 ay"],
      ["3-6-ay", "3–6 ay"],
      ["6-ay-uzeri", "6 ay ve sonrası"],
    ],
  ],
  ["purpose", "Alım amacı", ["oturum", "yatirim"]],
  ["downPayment", "Peşinat (₺)", "number"],
  ["creditAmount", "Kredi miktarı (₺)", "number"],
  ["minNetArea", "En az net alan (m²)", "number"],
  ["maxNetArea", "En fazla net alan (m²)", "number"],
  ["maxBuildingAge", "En fazla bina yaşı", "number"],
  ["maxMonthlyDues", "En yüksek aidat (₺)", "number"],
  ["usesCredit", "Kredi kullanacak", "checkbox"],
  ["requiresSite", "Site içinde istiyor", "checkbox"],
  ["requiresParking", "Otopark istiyor", "checkbox"],
  ["notes", "Görüşme notları", "textarea"],
];
const cConsent = [
  ["kvkkConsent", "Kişisel veri işleme onayı kaydedildi", "checkbox"],
  ["contactPermission", "İletişim izni alındı", "checkbox"],
];
const compactChoiceKeys = new Set([
  "preferredDistricts",
  "preferredNeighborhoods",
]);
const floorChoiceLabel = (value) =>
  ({ zemin_kat: "Zemin kat", ara_kat: "Ara kat", ust_kat: "Üst kat" })[value] ||
  label(value);
function updateChoiceCount(fieldset) {
  const summary = fieldset
    ?.closest("details.choice-picker")
    ?.querySelector(".choice-count");
  if (summary) {
    const count = fieldset.querySelectorAll(
      'input[type="checkbox"]:checked',
    ).length;
    summary.textContent = count ? count + " seçildi" : "Seçilmedi";
  }
}
function control(spec, data) {
  const [key, title, type = "text", required = false] = spec;
  let value = data[key] ?? "";
  let html = "";
  const id = "field-" + key;
  const attr =
    ' id="' + id + '" name="' + key + '"' + (required ? " required" : "");
  const caption =
    esc(title) + (required ? ' <span class="required">*</span>' : "");
  if (typeof type === "string" && type.startsWith("checks:")) {
    const choices = type.slice(7).split("|").filter(Boolean);
    const choiceHtml = choices.length
      ? choices
          .map(
            (v) =>
              '<label class="check-label"><input type="checkbox" name="' +
              key +
              '" value="' +
              esc(v) +
              '"' +
              ((data[key] || []).includes(v) ? " checked" : "") +
              ">" +
              esc(
                key === "preferredFloorTypes" ? floorChoiceLabel(v) : label(v),
              ) +
              "</label>",
          )
          .join("")
      : key === "preferredDistricts" || key === "preferredNeighborhoods"
        ? '<p class="muted small">' +
          (key === "preferredDistricts"
            ? "Önce bir il seçin."
            : "Önce ilçe seçin.") +
          "</p>"
        : "";
    const fieldset =
      '<fieldset class="choice-options" id="' +
      id +
      '" aria-label="' +
      esc(title) +
      '">' +
      choiceHtml +
      "</fieldset>";
    if (compactChoiceKeys.has(key))
      return (
        '<details class="form-field choice-picker"><summary><span>' +
        esc(title) +
        '</span><span class="choice-count">' +
        ((data[key] || []).length
          ? (data[key] || []).length + " seçildi"
          : "Seçilmedi") +
        "</span></summary>" +
        fieldset +
        "</details>"
      );
    return (
      '<fieldset class="form-field choice-chips wide" id="' +
      id +
      '"><legend>' +
      esc(title) +
      "</legend>" +
      choiceHtml +
      "</fieldset>"
    );
  }
  if (type === "checkbox")
    return (
      '<label class="check-label"><input type="checkbox" name="' +
      key +
      '"' +
      (value ? " checked" : "") +
      ">" +
      esc(title) +
      "</label>"
    );
  if (type === "money" || type === "number") {
    html =
      '<input class="control"' +
      attr +
      ' type="text" inputmode="decimal" data-money value="' +
      esc(
        value === ""
          ? ""
          : Number(value).toLocaleString("tr-TR", { maximumFractionDigits: 2 }),
      ) +
      '" placeholder="' + (type === "money" ? "5.000.000" : "") + '">';
  } else if (Array.isArray(type)) {
    let list = [...type];
    if (
      value &&
      key !== "assignedToUserId" &&
      !list.some((x) => String(Array.isArray(x) ? x[0] : x) === String(value))
    )
      list.push([value, label(value)]);
    html =
      '<select class="control"' +
      attr +
      ">" +
      options(list, value) +
      "</select>";
  } else if (["textarea", "list", "lines"].includes(type)) {
    if (Array.isArray(value))
      value = value.join(type === "lines" ? "\n" : ", ");
    html =
      (type === "list"
        ? '<input type="text" class="control"' +
          attr +
          ' value="' +
          esc(value) +
          '" placeholder="Virgülle ayırın">'
        : '<textarea class="control"' +
          attr +
          ' rows="3"' +
          (type === "lines"
            ? ' placeholder="Her satıra bir HTTPS fotoğraf adresi"'
            : "") +
          ">" +
          esc(value) +
          "</textarea>") +
      (type === "lines"
        ? "<small>Fotoğrafları HTTPS adresiyle ekleyin. Her satırda bir adres.</small>"
        : type === "list"
          ? "<small>Birden fazla değeri virgülle ayırın.</small>"
          : "");
  } else
    html =
      '<input class="control"' +
      attr +
      ' type="' +
      type +
      '" value="' +
      esc(value) +
      '"' +
      (type === "number"
        ? ' min="' + (key === "floor" ? "-10" : "0") + '" step="any"'
        : type === "password"
          ? ""
          : ' maxlength="500"') +
      ">";
  return (
    '<label class="form-field ' +
    (["textarea", "lines"].includes(type) ? "wide" : "") +
    '" for="' +
    id +
    '"><span>' +
    caption +
    "</span>" +
    html +
    "</label>"
  );
}
const group = (specs, data) =>
  '<div class="form-grid">' +
  specs.map((f) => control(f, data)).join("") +
  "</div>";
const formBlock = (title, body, hint = "") =>
  '<section class="form-block"><div class="form-block-heading"><h3>' + esc(title) +
  '</h3>' + (hint ? '<p>' + esc(hint) + '</p>' : '') + '</div>' + body + '</section>';
const section = (title, specs, data, note = "") =>
  '<details class="form-section"><summary>' +
  title +
  "</summary>" +
  (note ? '<div class="panel-body muted small">' + note + "</div>" : "") +
  group(specs, data) +
  "</details>";
export function formDialog(
  title,
  html,
  save,
  specs = [],
  description = "Yıldızlı alanlar zorunludur. Diğer bilgileri daha sonra tamamlayabilirsiniz.",
  button = "Kaydet",
) {
  showDialog(
    title,
    '<form id="record-form"><div class="dialog-body"><div class="form-error" role="alert"></div>' +
      html +
      '</div><div class="dialog-footer">' +
      btn("Vazgeç", "close-dialog") +
      '<button class="btn primary" type="submit">' +
      button +
      "</button></div></form>",
    description,
  );
  activeForm = { save, specs };
  focusFormStart(dialog());
}
export async function openForm(kind, id = "", seed = {}) {
  showDialog("Form yükleniyor", "<p>Seçenekler hazırlanıyor.</p>");
  let data = {};
  let specs = [],
    html = "";
  if (id && kind !== "company")
    data =
      kind === "department"
        ? state.departments.find((d) => d.id === id)
        : await api(kinds[kind][1] + "/" + encodeURIComponent(id));
  if (kind === "property") {
    data = {
      type: "daire",
      status: "satilik",
      currency: "TRY",
      city: state.session.company.city || "",
      rooms: "3+1",
      heating: "dogalgaz",
      furnishedStatus: "esyasiz",
      tenantStatus: "bos",
      authorizationStatus: "bekliyor",
      urgencyLevel: "orta",
      portfolioSource: "",
      ...data,
    };
    const [locations, members] = await Promise.all([
      api(
        "/locations?city=" +
          encodeURIComponent(data.city) +
          "&district=" +
          encodeURIComponent(data.district || ""),
      ),
      api("/companies/members"),
    ]);
    state.members = members;
    pBasic.find((spec) => spec[0] === "portfolioSource")[2] = [
      ["", "Hak sahibi seçin"],
      ["emlak", "Ofis (Emlak)"],
      ...members
        .filter((m) => m.role === "agent")
        .sort((a, b) => a.fullName.localeCompare(b.fullName, "tr"))
        .map((m) => [m.userId, m.fullName]),
    ];
    for (const [key, values] of [
      ["city", locations.cities],
      ["district", locations.districts],
      ["neighborhood", locations.neighborhoods],
    ])
      pBasic.find((spec) => spec[0] === key)[2] = [["", "Seçin"], ...values];
    specs = [...pBasic, ...pBuilding, ...pFinance, ...pPrivate];
    html =
      formBlock("İlan bilgileri", group(pBasic.filter(spec => !["city", "district", "neighborhood", "rooms", "netArea", "grossArea", "doorNumber"].includes(spec[0])), data)) +
      formBlock("Konum ve alan", group(pBasic.filter(spec => ["city", "district", "neighborhood", "rooms", "netArea", "grossArea", "doorNumber"].includes(spec[0])), data)) +
      '<!--property-assignment-->' +
      section("Yapı özellikleri ve fotoğraflar", pBuilding, data) +
      section("Finansal ve hukuki bilgiler", pFinance, data) +
      section(
        "Mülk sahibi ve özel notlar",
        pPrivate,
        data,
        "Bu bilgiler yalnızca ofis içinde görüntülenir.",
      );
  }
  if (kind === "property")
    html +=
      '<details class="form-section" open><summary>Fotoğraf, video ve dosyalar</summary><p>Fotoğraf sayısı sınırsız. Her dosya en fazla 50 MB.</p>' +
      [
        ["images", "Fotoğraflar", "image/jpeg,image/png,image/webp"],
        ["videos", "Videolar", "video/mp4"],
        ["documents", "Dosyalar", "application/pdf"],
      ]
        .map(
          ([key, title, accept]) =>
            '<label class="form-field">' +
            title +
            '<input type="file" name="upload-' +
            key +
            '" accept="' +
            accept +
            '" multiple></label>' +
            (data[key] || [])
              .map(
                (url) =>
                  '<label class="check-label"><input type="checkbox" name="keep-' +
                  key +
                  '" value="' +
                  esc(url) +
                  '" checked>Mevcut dosyayı koru · ' +
                  esc(url.split("/").pop()) +
                  "</label>",
              )
              .join(""),
        )
        .join("") +
      "</details>";
  if (kind === "customer") {
    data = {
      pipelineStatus: "yeni",
      customerClass: "B",
      leadSource: "",
      purchaseTimeline: "1-3-ay",
      purpose: "oturum",
      ...data,
    };
    data.pipelineStatus = data.pipelineStatus || data.status;
    data.leadSource = id ? normalizeLeadSource(data.leadSource) : "";
    data.preferredCity = data.preferredCity || "";
    const [locations, members] = await Promise.all([
      api("/locations?city=" + encodeURIComponent(data.preferredCity)),
      api("/companies/members"),
    ]);
    state.members = members;
    cBasic.find((spec) => spec[0] === "preferredCity")[2] = [
      ["", "İl seçin"],
      ...locations.cities,
    ];
    cBasic.find((spec) => spec[0] === "preferredDistricts")[2] =
      "checks:" + locations.districts.join("|");
    const selectedDistricts = (data.preferredDistricts || []).filter(
      (district) => locations.districts.includes(district),
    );
    const neighborhoodLists = await Promise.all(
      selectedDistricts.map((district) =>
        api(
          "/locations?city=" +
            encodeURIComponent(data.preferredCity) +
            "&district=" +
            encodeURIComponent(district),
        ),
      ),
    );
    cBasic.find((spec) => spec[0] === "preferredNeighborhoods")[2] =
      "checks:" +
      [
        ...new Set(neighborhoodLists.flatMap((item) => item.neighborhoods)),
      ].join("|");
    const customerBasic = cBasic.map((spec) =>
      spec[0] === "leadSource"
        ? [
            ...spec.slice(0, 2),
            [
              ...spec[2],
              ...members
                .filter((m) => m.role === "agent")
                .map((m) => [m.userId, m.fullName]),
            ],
            true,
          ]
        : spec,
    );
    specs = [...customerBasic, ...cDetails, ...cConsent];
    html =
      formBlock("Müşteri bilgileri", group(customerBasic.filter(spec => ["name", "phone", "pipelineStatus", "customerClass", "leadSource"].includes(spec[0])), data)) +
      formBlock("Bütçe ve konum", group(customerBasic.filter(spec => ["minBudget", "totalBudget", "preferredCity", "preferredDistricts", "preferredNeighborhoods"].includes(spec[0])), data)) +
      formBlock("Aranan özellikler", group([
        ...customerBasic.filter(spec => ["preferredRooms", "preferredTypes", "preferredStatuses", "preferredFloorTypes"].includes(spec[0])),
        ...cDetails.filter(spec => ["minNetArea", "maxNetArea"].includes(spec[0])),
      ], data), "Birden fazla seçenek işaretleyebilirsiniz.") +
      '<!--customer-assignment-->' +
      section("Diğer bilgiler ve notlar", cDetails.filter(spec => !["minNetArea", "maxNetArea"].includes(spec[0])), data) +
      section(
        "İzin kayıtları",
        cConsent,
        data,
        "Yalnızca gerçekten alınmış izinleri işaretleyin. Varsayılan olarak işaretlenmez.",
      );
  }
  if (kind === "task") {
    data = {
      type: "arama",
      assignedToUserId: state.session.user.id,
      ...seed,
      ...data,
    };
    specs = [
      [
        "assignedToUserId",
        "İlgili danışman",
        state.members
          .filter((m) => manager() || m.userId === state.session.user.id)
          .map((m) => [m.userId, m.fullName]),
        true,
      ],
      ["notes", "Görev notu", "textarea", true],
    ];
    html = group(specs, data);
    if (!id && kind === "task") {
      specs = [["notes", "Görev notu", "textarea", true]];
      html =
        '<details class="form-field choice-picker"><summary><span>İlgili danışmanlar</span><span class="choice-count">' +
        (state.members.some((m) => m.userId === data.assignedToUserId)
          ? "1 seçildi"
          : "Seçilmedi") +
        '</span></summary><fieldset class="choice-options" aria-label="İlgili danışmanlar">' +
        state.members
          .filter((m) => manager() || m.userId === state.session.user.id)
          .map(
            (m) =>
              '<label class="check-label"><input type="checkbox" name="assignedUserIds" value="' +
              esc(m.userId) +
              '"' +
              (m.userId === data.assignedToUserId ? " checked" : "") +
              ">" +
              esc(m.fullName) +
              "</label>",
          )
          .join("") +
        "</fieldset></details>" +
        group(specs, data);
    }
  }
  if (kind === "task" && !manager()) {
    specs = [["notes", "Yapılacak iş / kişisel not", "textarea", true]];
    html = group(specs, data);
  }
  if (kind === "company") {
    data = state.session.company;
    specs = [
      ["name", "Şirket adı", "text", true],
      ["city", "Şehir"],
      ["phone", "Telefon", "tel"],
      ["taxNumber", "Vergi numarası"],
      ["address", "Adres", "textarea"],
    ];
    html = group(specs, data);
  }
  if (kind === "department") {
    data = { color: "#2864e8", ...data };
    specs = [
      ...(data.permanent ? [] : [["name", "Departman adı", "text", true]]),
      [
        "leaderUserId",
        "Departman sorumlusu",
        [
          ["", "Sorumlu seçin"],
          ...state.members.map((m) => [m.userId, m.fullName]),
        ],
      ],
      ["description", "Açıklama", "textarea"],
    ];
    html =
      group(specs, data) +
      '<details class="form-section" open><summary>Ekip üyeleri</summary><div class="panel-body">' +
      state.members
        .map(
          (m) =>
            '<label class="check-label"><input type="checkbox" name="assignedUserIds" value="' +
            esc(m.userId) +
            '"' +
            (data.assignedUserIds?.includes(m.userId) ? " checked" : "") +
            ">" +
            esc(m.fullName) +
            "</label>",
        )
        .join("") +
      "</div></details>";
  }
  if (["property", "customer"].includes(kind)) {
    const advisors = state.members.filter(m => m.role === "agent" || m.userId === state.session.user.id);
    const choices = advisors.map(m => [m.userId, m.fullName + " · " + (m.departmentName || label(m.role))]);
    if (kind === "customer") {
      data.assignedUserIds = data.assignedUserIds?.length ? data.assignedUserIds :
        [data.assignedToUserId].filter(Boolean);
      specs.push(["assignedUserIds", "Danışmanlara ata", "checks:" + choices.map(([id]) => id).join("|")]);
      const assignment = formBlock("Sorumlu danışmanlar",
        '<fieldset class="advisor-picker"><legend class="sr-only">Danışmanlara ata (birden fazla seçilebilir)</legend>' +
        '<input class="control" type="search" data-choice-search="customer-advisor-options" aria-controls="customer-advisor-options" aria-label="Danışmanlarda ara" placeholder="Danışman adı veya departman ara">' +
        '<div class="choice-options advisor-options" id="customer-advisor-options">' +
        advisors.map(member => '<label class="check-label"><input type="checkbox" name="assignedUserIds" value="' + esc(member.userId) + '"' +
          (data.assignedUserIds.includes(member.userId) ? ' checked' : '') + '><span><strong>' + esc(member.fullName) + '</strong><small>' + esc(member.departmentName || label(member.role)) + '</small></span></label>').join('') +
        '</div><p class="choice-search-empty" hidden>Aramanıza uygun danışman bulunamadı.</p></fieldset>',
        "Müşteriyi birlikte takip edecek danışmanları seçin.");
      html = html.replace('<!--customer-assignment-->', assignment);
    } else {
      const assignment = [["assignedToUserId", "Portföyü danışmana ata", [["", "Danışman seçin"], ...choices]]];
      specs.push(...assignment);
      html = html.replace('<!--property-assignment-->', formBlock("Sorumlu danışman", group(assignment, data)));
    }
  }
  if (kind === "department") {
    const criteria = [
      [
        "types",
        "Ürünler",
        "checks:daire|villa|mustakil|residans|arsa|isyeri|dukkan",
      ],
      ["statuses", "İşlem türleri", "checks:satilik|kiralik"],
      ["rooms", "Oda seçenekleri", "checks:1+0|1+1|2+1|3+1|4+1|5+1|6+1|7+1"],
    ];
    html += section(
      "Departmanın çalışma kriterleri",
      criteria,
      data.customCriteria || {},
    );
    specs.push(...criteria);
  }
  formDialog(
    (id || kind === "company" ? "" : "Yeni ") +
      (kind === "task" && !manager()
        ? "Yapılacak iş"
        : kinds[kind][0]
      ).toLocaleLowerCase("tr-TR") +
      (id || kind === "company" ? " düzenle" : ""),
    html,
    async (formData, values) => {
      if (kind === "property") {
        for (const [key, mediaKind] of [
          ["images", "image"],
          ["videos", "video"],
          ["documents", "document"],
        ]) {
          formData[key] = values.getAll("keep-" + key);
          for (const file of values
            .getAll("upload-" + key)
            .filter((f) => f.size)) {
            if (file.size > 50 * 1024 * 1024)
              throw new Error("Dosya en fazla 50 MB olabilir.");
            const response = await fetch("/api/media?kind=" + mediaKind, {
              method: "POST",
              headers: {
                "Content-Type": "application/octet-stream",
                "X-CRM-Request": "1",
              },
              body: file,
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error);
            formData[key].push(result.url);
          }
        }
      }
      if (kind === "property")
        formData.buildingAge =
          formData.buildingAge === "" ? null : Number(formData.buildingAge);
      if (
        ["property", "customer"].includes(kind) &&
        formData.assignedToUserId === ""
      )
        formData.assignedToUserId = null;
      if (kind === "department") {
        formData.customCriteria = {
          ...(data.customCriteria || {}),
          types: formData.types,
          statuses: formData.statuses,
          rooms: formData.rooms,
        };
        delete formData.types;
        delete formData.statuses;
        delete formData.rooms;
      }
      if (kind === "customer") formData.maxBudget = formData.totalBudget;
      if (kind === "task") {
        if (!manager()) {
          formData.assignedToUserId = state.session.user.id;
          formData.isPersonal = true;
        } else if (!id) {
          formData.assignedUserIds = [
            ...document.querySelectorAll(
              '#record-form [name="assignedUserIds"]:checked',
            ),
          ].map((input) => input.value);
          if (!formData.assignedUserIds.length)
            throw new Error("En az bir danışman seçin.");
        }
        formData.title = formData.notes.trim().slice(0, 120);
        formData.type = data.type || "yapilacak";
      }
      if (kind === "department")
        formData.assignedUserIds = [
          ...document.querySelectorAll(
            '#record-form [name="assignedUserIds"]:checked',
          ),
        ].map((el) => el.value);
      await api(kinds[kind][1] + (id ? "/" + encodeURIComponent(id) : ""), {
        method: id || kind === "company" ? "PUT" : "POST",
        body: formData,
      });
      if (kind === "company") state.session = await api("/auth/me");
    },
    specs,
  );
}
export async function submitRecord(form) {
  if (!activeForm) return false;
  const { save, specs } = activeForm;
  const values = new FormData(form);
  const data = {};
  for (const [name, , type = "text"] of specs) {
    const raw = values.get(name);
    data[name] =
      typeof type === "string" && type.startsWith("checks:")
        ? values.getAll(name)
        : type === "checkbox"
          ? values.has(name)
          : type === "money"
            ? parseMoney(raw)
            : type === "number"
              ? raw === ""
                ? null
                : parseNumeric(raw)
              : type === "list"
                ? String(raw || "")
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean)
                : type === "lines"
                  ? String(raw || "")
                      .split("\n")
                      .map((x) => x.trim())
                      .filter(Boolean)
                  : (raw ?? "");
  }
  await save(data, values);
  return true;
}
let photoProperty = null;
let selectedPhoto = 0;
const photoZipLink = (property) =>
  '<a class="btn" href="/api/media/photos.zip?propertyId=' +
  encodeURIComponent(property.id) +
  '" download="portfoy-fotograflari.zip">' +
  esc("Tüm fotoğrafları indir") +
  "</a>";
const photoToolbar = () =>
  '<div class="photo-toolbar">' +
  btn("Portföye dön", "property-detail", photoProperty.id) +
  photoZipLink(photoProperty) +
  "</div>";

export async function propertyGallery(id) {
  if (photoProperty?.id !== id)
    photoProperty = await api("/properties/" + encodeURIComponent(id));
  const photos = (photoProperty.images || []).filter(safeImage);
  showDialog(
    photoProperty.title + " · Fotoğraflar",
    '<div class="dialog-body">' +
      photoToolbar() +
      (photos.length
        ? '<div class="photo-collage">' +
          photos
            .map(
              (url, index) =>
                '<figure class="photo-tile"><button type="button" class="photo-preview" data-action="view-photo" data-id="' +
                index +
                '" aria-label="Fotoğraf ' +
                (index + 1) +
                ' büyüt"><img src="' +
                esc(url) +
                '" alt="Fotoğraf ' +
                (index + 1) +
                '" loading="lazy" referrerpolicy="no-referrer"></button><figcaption><span>Fotoğraf ' +
                (index + 1) +
                "</span>" +
                btn(
                  "İndir",
                  "download-photo",
                  String(index),
                  "small",
                  "download",
                ) +
                "</figcaption></figure>",
            )
            .join("") +
          "</div>"
        : "<p>Bu portföyde fotoğraf bulunmuyor.</p>") +
      "</div>",
    photos.length + " fotoğraf · Büyütmek için bir fotoğrafa tıklayın.",
  );
  dialog().dataset.gallery = "collage";
}

export function viewPropertyPhoto(index) {
  const photos = (photoProperty?.images || []).filter(safeImage);
  if (!photos.length) return;
  selectedPhoto = ((Number(index) || 0) + photos.length) % photos.length;
  showDialog(
    photoProperty.title + " · Fotoğraf " + (selectedPhoto + 1),
    '<div class="dialog-body">' +
      photoToolbar() +
      '<div class="photo-viewer"><img src="' +
      esc(photos[selectedPhoto]) +
      '" alt="Fotoğraf ' +
      (selectedPhoto + 1) +
      '" referrerpolicy="no-referrer"></div><div class="photo-toolbar">' +
      btn(
        "Önceki",
        "view-photo",
        String((selectedPhoto + photos.length - 1) % photos.length),
      ) +
      '<span aria-live="polite">' +
      (selectedPhoto + 1) +
      " / " +
      photos.length +
      "</span>" +
      btn(
        "Sonraki",
        "view-photo",
        String((selectedPhoto + 1) % photos.length),
      ) +
      btn("Kolaja dön", "property-gallery", photoProperty.id) +
      btn(
        "Fotoğrafı indir",
        "download-photo",
        String(selectedPhoto),
        "primary",
        "download",
      ) +
      "</div></div>",
  );
  dialog().dataset.gallery = "photo";
}

export async function downloadPropertyPhoto(index) {
  const url = (photoProperty?.images || []).filter(safeImage)[Number(index)];
  if (!url) return;
  const response = await fetch(url);
  if (!response.ok)
    throw new Error("Fotoğraf indirilemedi. Lütfen tekrar deneyin.");
  const blob = await response.blob();
  const extension =
    { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[
      blob.type
    ] || "jpg";
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "fotograf-" + (Number(index) + 1) + "." + extension;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

if (typeof document !== "undefined")
  document.addEventListener("keydown", (event) => {
    if (
      !dialog()?.open ||
      dialog().dataset.gallery !== "photo" ||
      !["ArrowLeft", "ArrowRight"].includes(event.key)
    )
      return;
    event.preventDefault();
    viewPropertyPhoto(selectedPhoto + (event.key === "ArrowLeft" ? -1 : 1));
  });

export async function propertyDetail(id) {
  const p = await api("/properties/" + encodeURIComponent(id));
  photoProperty = p;
  const own = p.companyId === state.session.company.id;
  const editable = canEdit(p);
  const rent = Number(p.estimatedRent || 0),
    price = Number(p.price || 0);
  const attachments =
    (p.videos || [])
      .map(
        (url) =>
          '<video controls preload="metadata" class="detail-video" src="' +
          esc(url) +
          '"></video>',
      )
      .join("") +
    (p.documents || [])
      .map(
        (url) =>
          '<p><a href="' +
          esc(url) +
          '" target="_blank" rel="noopener">Portföy dosyasını indir</a></p>',
      )
      .join("");
  showDialog(
    p.title,
    '<div class="dialog-body">' +
      ((p.images || []).some(safeImage)
        ? '<div class="photo-toolbar">' +
          btn("Fotoğrafları görüntüle", "property-gallery", p.id, "primary") +
          photoZipLink(p) +
          "</div>"
        : '<p class="muted">Bu portföyde fotoğraf bulunmuyor.</p>') +
      '<div class="task-meta">' +
      statusBadge(p.status) +
      badge(p.portfolioCode || "Portföy") +
      '</div><div class="detail-price">' +
      money(p.price, p.currency) +
      '</div><dl class="info-grid">' +
      [
        [
          "Konum",
          [p.neighborhood, p.district, p.city].filter(Boolean).join(", "),
        ],
        ["Tür / Oda", label(p.type) + " · " + (p.rooms || "—")],
        [
          "Net / Brüt alan",
          (p.netArea || "—") + " / " + (p.grossArea || "—") + " m²",
        ],
        ["Kapı / daire numarası", p.doorNumber || "—"],
        ["Bina yaşı / Kat", (p.buildingAge ?? "—") + " / " + (p.floor ?? "—")],
        ["Ekleyen danışman", p.createdByName || p.ownerCompanyName],
        ["Portföy sahibi / hak sahibi", sourceName(p.portfolioSource)],
        [
          "Sorumlu danışman",
          p.assignedToUserName ||
            state.members.find((m) => m.userId === p.assignedToUserId)
              ?.fullName,
        ],
        ["Eklenme tarihi", date(p.createdAt)],
        ["Düzenlenme tarihi", date(p.updatedAt)],
        [
          "Özellikler",
          [
            p.hasParking ? "Otopark" : "",
            p.hasElevator ? "Asansör" : "",
            p.hasBalcony ? "Balkon" : "",
            p.isSite ? "Site içinde" : "",
            ...(p.features || []),
          ]
            .filter(Boolean)
            .join(", "),
        ],
        ["Tahmini kira", money(p.estimatedRent, p.currency)],
        ["Aidat", money(p.monthlyDues, p.currency)],
        ["Toplam kat", p.totalFloors],
        ["Kat konumu", label(p.floorType)],
        ["Banyo sayısı", p.bathrooms],
        ["Isıtma", label(p.heating)],
        ["Eşya durumu", label(p.furnishedStatus)],
        ["Cephe", label(p.facade)],
        ["Site adı", p.siteName],
        ["Kullanım durumu", label(p.tenantStatus)],
        ["Tapu durumu", label(p.deedStatus)],
        ["Yetki durumu", label(p.authorizationStatus)],
        ["Şerh / ipotek", p.legalEncumbrance],
        ["Satış nedeni", p.saleReason],
        ["Diğer aylık giderler", money(p.monthlyExpenses, p.currency)],
        [
          "Pazarlık payı",
          p.negotiationMargin == null ? "—" : "%" + p.negotiationMargin,
        ],
        ["Aciliyet", label(p.urgencyLevel)],
        ["Krediye uygun", p.creditEligible ? "Evet" : "Hayır"],
        ["Takasa açık", p.isSwap ? "Evet" : "Hayır"],
      ]
        .map(
          ([k, v]) =>
            '<div class="info-row"><dt>' +
            k +
            "</dt><dd>" +
            esc(v ?? "Belirtilmedi") +
            "</dd></div>",
        )
        .join("") +
      "</dl>" +
      (p.description
        ? '<p class="detail-copy">' + esc(p.description) + "</p>"
        : "") +
      (rent > 0 && price > 0
        ? '<div class="notice">Tahmini yıllık brüt kira getirisi: %' +
          (((rent * 12) / price) * 100).toFixed(1) +
          " · Basit amortisman: " +
          (price / rent / 12).toFixed(1) +
          " yıl. Masraf ve vergiler dahil değildir.</div>"
        : "") +
      (own
        ? '<details class="form-section"><summary>Mülk sahibi ve özel notlar</summary><div class="panel-body"><p>' +
          esc(p.contactName || "İsim eklenmemiş") +
          " · " +
          esc(p.contactPhone || "Telefon eklenmemiş") +
          '</p><p class="detail-copy">' +
          esc(p.address || "") +
          "\n" +
          esc(p.notes || "Not eklenmemiş") +
          "</p></div></details>"
        : '<div class="notice">İlanı paylaşan ofis: ' +
          esc(p.ownerCompanyName || "—") +
          " · " +
          esc(p.ownerCompanyPhone || "Telefon eklenmemiş") +
          "</div>") +
      attachments +
      '<div class="detail-actions">' +
      btn("Müşteri eşleştir", "match-property", p.id, "", "match") +
      (own
        ? btn("Görüşme planla", "task-property", p.id, "", "calendar")
        : "") +
      (editable
        ? btn("Düzenle", "edit-property", p.id, "primary", "edit") +
          iconBtn(
            "star",
            p.isFavorite ? "Favoriden çıkar" : "Favoriye ekle",
            "favorite-property",
            p.id,
            p.isFavorite,
          ) +
          btn(
            p.isArchived ? "Arşivden çıkar" : "Arşivle",
            "archive-property",
            p.id,
            "",
            "archive",
          ) +
          btn("Sil", "delete-property", p.id, "danger", "trash")
        : "") +
      "</div></div>",
  );
}
export async function customerDetail(id) {
  const c = await api("/customers/" + encodeURIComponent(id));
  const own = c.companyId === state.session.company.id;
  showDialog(
    c.name,
    '<div class="dialog-body"><div class="task-meta">' +
      statusBadge(c.pipelineStatus || c.status) +
      badge("Öncelik " + (c.customerClass || "B")) +
      '</div><div class="detail-price">' +
      money(c.totalBudget) +
      ' <span class="small muted">üst bütçe</span></div><dl class="info-grid">' +
      [
        ["Telefon", c.phone],
        ["Müşteri sahibi / hak sahibi", sourceName(c.leadSource)],
        [
          "Takipten sorumlu danışman",
          advisorNames(c) || "Atanmamış",
        ],
        [
          "Bölgeler",
          [
            c.preferredCity,
            ...(c.preferredDistricts || []),
            ...(c.preferredNeighborhoods || []),
          ]
            .filter(Boolean)
            .join(", "),
        ],
        ["Oda tercihleri", (c.preferredRooms || []).join(", ")],
        [
          "Kat tercihi",
          (c.preferredFloorTypes || []).map(floorChoiceLabel).join(", "),
        ],
        ["Alım amacı", label(c.purpose)],
        ["Alım zamanı", c.purchaseTimeline],
        ["En az alan", (c.minNetArea || "—") + " m²"],
        ["En fazla alan", (c.maxNetArea || "—") + " m²"],
        ["Peşinat", money(c.downPayment)],
      ]
        .map(
          ([k, v]) =>
            '<div class="info-row"><dt>' +
            k +
            "</dt><dd>" +
            esc(v || "Belirtilmedi / gizli") +
            "</dd></div>",
        )
        .join("") +
      '</dl><p class="detail-copy">' +
      esc(c.notes || "") +
      "</p>" +
      (!own
        ? '<div class="notice">Talebi paylaşan ofis: ' +
          esc(c.ownerCompany?.name || "—") +
          " · " +
          esc(c.ownerCompany?.phone || "") +
          "</div>"
        : '<div class="notice">Veri işleme onayı: ' +
          (c.kvkkConsent ? "Kayıtlı" : "Kayıtlı değil") +
          " · İletişim izni: " +
          (c.contactPermission ? "Kayıtlı" : "Kayıtlı değil") +
          "</div>") +
      '<div class="detail-actions">' +
      btn("Portföy eşleştir", "match-customer", c.id, "", "match") +
      (own
        ? btn("Görüşme planla", "task-customer", c.id, "", "calendar")
        : "") +
      (canEdit(c)
        ? btn("Düzenle", "edit-customer", c.id, "primary", "edit") +
          btn("Sil", "delete-customer", c.id, "danger", "trash")
        : "") +
      "</div></div>",
  );
}
export function quickAdd() {
  showDialog(
    "Yeni kayıt",
    '<div class="dialog-body"><div class="stack">' +
      [
        ["home", "Portföy ekle", "new-property"],
        ["users", "Müşteri ekle", "new-customer"],
        [
          "calendar",
          manager() ? "Görev ekle" : "Yapılacak iş ekle",
          "new-task",
        ],
      ]
        .map(([i, t, a]) => btn(t, a, "", "", i))
        .join("") +
      "</div></div>",
    "Ne üzerinde çalışmak istersiniz?",
  );
}
export function passwordForm() {
  const specs = [
    ["currentPassword", "Mevcut parola", "password", true],
    ["newPassword", "Yeni parola", "password", true],
    ["confirmPassword", "Yeni parola tekrar", "password", true],
  ];
  formDialog(
    "Parolanızı değiştirin",
    '<div class="notice">Parola değişince mevcut oturumlar kapanır.</div>' +
      group(specs, {}),
    async (data) => {
      if (data.newPassword !== data.confirmPassword)
        throw new Error("Yeni parolalar eşleşmiyor.");
      await api("/auth/change-password", {
        method: "POST",
        body: {
          currentPassword: data.currentPassword,
          newPassword: data.newPassword,
        },
      });
      state.session = await api("/auth/me");
    },
    specs,
  );
}
export function inviteForm() {
  const specs = [
    ["email", "Davet edilecek e-posta", "email", true],
    [
      "role",
      "Ekip rolü",
      [
        ["agent", "Danışman · Kendi kayıtlarını düzenler"],
        ["admin", "Yönetici · Tüm şirket kayıtlarını yönetir"],
      ],
    ],
  ];
  formDialog(
    "Ekip üyesi davet et",
    group(specs, { role: "agent" }),
    async (data) => {
      const result = await api("/companies/invitations", {
        method: "POST",
        body: data,
      });
      const inviteUrl = location.origin + result.inviteLink;
      showDialog(
        "Davet bağlantısı hazır",
        '<div class="dialog-body"><div class="notice">Bağlantıyı yalnızca ' +
          esc(data.email) +
          ' ile paylaşın. 7 gün boyunca geçerlidir ve bir kez kullanılabilir.</div><label class="form-field">Davet bağlantısı<input class="control" id="invite-link" readonly value="' +
          esc(inviteUrl) +
          '"></label><div class="detail-actions">' +
          btn("Bağlantıyı kopyala", "copy-invite", "", "primary", "copy") +
          "</div></div>",
        "Bağlantı e-posta ile otomatik gönderilmez.",
      );
      return "keep";
    },
    specs,
    "Davet bağlantısını oluşturduktan sonra ekip üyenizle paylaşın.",
    "Bağlantıyı oluştur",
  );
}
export function restoreForm() {
  formDialog(
    "Şirket yedeğini geri yükle",
    '<div class="notice warning">Seçilen yedek bu ofisin portföy, müşteri ve ajanda kayıtlarının yerini alır. İşlemden önce mevcut verilerin otomatik kopyası sunucuda saklanır.</div><label class="form-field">Yedek dosyası<input type="file" class="control" name="backupFile" accept=".json,application/json" required></label><div class="detail-actions"><label class="check-label"><input type="checkbox" name="confirmed" required>Mevcut kayıtların değişeceğini anlıyorum.</label></div>',
    async (_, values) => {
      const file = values.get("backupFile");
      if (!file?.size) throw new Error("Bir yedek dosyası seçin.");
      if (file.size > 1.8 * 1024 * 1024)
        throw new Error("Yedek dosyası en fazla 1,8 MB olabilir.");
      let backup;
      try {
        backup = JSON.parse(await file.text());
      } catch {
        throw new Error("Dosya geçerli bir JSON yedeği değil.");
      }
      const source = backup.data || backup;
      for (const key of ["properties", "customers", "followUps"])
        if (!Array.isArray(source[key]))
          throw new Error(
            "Yedekte portföy, müşteri ve ajanda listeleri bulunmalı.",
          );
      if (backup.companyId && backup.companyId !== state.session.company.id)
        throw new Error("Bu yedek başka bir şirkete ait.");
      await api("/restore", { method: "POST", body: { data: source } });
    },
    [],
    "Bu işlem yalnızca şirket sahibi tarafından yapılabilir.",
    "Yedeği geri yükle",
  );
}
export function isActiveForm() {
  return activeForm !== null;
}

if (typeof document !== "undefined")
  document.addEventListener("change", async (event) => {
    const key = event.target.id;
    if (event.target.type === "checkbox") {
      const choiceFieldset = event.target.closest("fieldset.choice-options");
      updateChoiceCount(choiceFieldset);
    }
    if (event.target.name === "preferredDistricts") {
      const form = document.getElementById("record-form");
      const fieldset = document.getElementById("field-preferredNeighborhoods");
      if (!form?.elements.preferredCity || !fieldset) return;
      const city = form.elements.preferredCity.value;
      const districts = [
        ...form.querySelectorAll('[name="preferredDistricts"]:checked'),
      ].map((element) => element.value);
      const previous = new Set(
        [
          ...fieldset.querySelectorAll(
            '[name="preferredNeighborhoods"]:checked',
          ),
        ].map((element) => element.value),
      );
      fieldset.disabled = true;
      try {
        const lists = await Promise.all(
          districts.map((district) =>
            api(
              "/locations?city=" +
                encodeURIComponent(city) +
                "&district=" +
                encodeURIComponent(district),
            ),
          ),
        );
        if (
          !form.isConnected ||
          form.elements.preferredCity.value !== city ||
          districts.join("|") !==
            [...form.querySelectorAll('[name="preferredDistricts"]:checked')]
              .map((element) => element.value)
              .join("|")
        )
          return;
        const neighborhoods = [
          ...new Set(lists.flatMap((item) => item.neighborhoods)),
        ];
        fieldset.innerHTML = neighborhoods.length
          ? neighborhoods
              .map(
                (neighborhood) =>
                  '<label class="check-label"><input type="checkbox" name="preferredNeighborhoods" value="' +
                  esc(neighborhood) +
                  '"' +
                  (previous.has(neighborhood) ? " checked" : "") +
                  ">" +
                  esc(neighborhood) +
                  "</label>",
              )
              .join("")
          : '<p class="muted small">Önce ilçe seçin.</p>';
        updateChoiceCount(fieldset);
      } catch (error) {
        toast(error.message, true);
      } finally {
        if (fieldset.isConnected) fieldset.disabled = false;
      }
      return;
    }
    if (key === "field-preferredCity") {
      const form = document.getElementById("record-form");
      const fieldset = document.getElementById("field-preferredDistricts");
      if (!form?.elements.preferredCity || !fieldset) return;
      const city = form.elements.preferredCity.value;
      const neighborhoods = document.getElementById(
        "field-preferredNeighborhoods",
      );
      if (neighborhoods)
        neighborhoods.innerHTML = '<p class="muted small">Önce ilçe seçin.</p>';
      updateChoiceCount(neighborhoods);
      fieldset.disabled = true;
      try {
        const data = await api("/locations?city=" + encodeURIComponent(city));
        if (!form.isConnected || form.elements.preferredCity.value !== city)
          return;
        fieldset.innerHTML = data.districts.length
          ? data.districts
              .map(
                (district) =>
                  '<label class="check-label"><input type="checkbox" name="preferredDistricts" value="' +
                  esc(district) +
                  '">' +
                  esc(district) +
                  "</label>",
              )
              .join("")
          : '<p class="muted small">Önce bir il seçin.</p>';
        updateChoiceCount(fieldset);
      } catch (error) {
        toast(error.message, true);
      } finally {
        if (fieldset.isConnected) fieldset.disabled = false;
      }
      return;
    }
    if (!["field-city", "field-district"].includes(key)) return;
    const form = document.getElementById("record-form");
    if (
      !form?.elements.city ||
      !form.elements.district ||
      !form.elements.neighborhood
    )
      return;
    const city = form.elements.city.value;
    const district = key === "field-city" ? "" : form.elements.district.value;
    try {
      const data = await api(
        "/locations?city=" +
          encodeURIComponent(city) +
          "&district=" +
          encodeURIComponent(district),
      );
      if (
        !form.isConnected ||
        form.elements.city.value !== city ||
        (key === "field-district" && form.elements.district.value !== district)
      )
        return;
      if (key === "field-city")
        form.elements.district.innerHTML = options(
          data.districts,
          "",
          "İlçe seçin",
        );
      form.elements.neighborhood.innerHTML = options(
        data.neighborhoods,
        "",
        "Mahalle seçin",
      );
    } catch (error) {
      toast(error.message, true);
    }
  });
