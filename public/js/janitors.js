import {
  state,
  esc,
  btn,
  iconBtn,
  empty,
  manager,
  api,
  field,
} from "./core.js";
import { formDialog } from "./forms.js";

export const portfolioTabs = () =>
  '<div class="tabs" role="group" aria-label="Portföy bölümleri">' +
  [
    ["properties", "Portföyler"],
    ["janitors", "Kapıcılar"],
    ["realtors", "Emlakçılar"],
  ]
    .map(([key, title]) => {
      const selected = (state.filters.section || "properties") === key;
      return (
        '<button type="button" class="tab' +
        (selected ? " active" : "") +
        '" data-action="portfolio-section" data-id="' +
        key +
        '" aria-pressed="' +
        selected +
        '">' +
        title +
        "</button>"
      );
    })
    .join("") +
  "</div>";

export async function janitorsView() {
  const result = await api(
    "/janitors?" +
      new URLSearchParams({
        q: state.filters.q || "",
        page: state.filters.page || 1,
      }),
  );
  return (
    '<div class="page-heading"><div><h1>Kapıcılar</h1><p>' +
    (manager()
      ? "Tüm danışman ve departmanların eklediği kapıcı kayıtları."
      : "Kendi eklediğiniz kapıcı kayıtları.") +
    '</p></div><div class="actions">' +
    btn("Kapıcı ekle", "new-janitor", "", "primary", "plus") +
    "</div></div>" +
    portfolioTabs() +
    '<div class="toolbar"><div class="search-field"><input class="control" id="list-search" data-filter="q" type="search" aria-label="Kapıcılarda ara" placeholder="Ad, telefon, bölge veya ürün ara" value="' +
    esc(state.filters.q || "") +
    '"></div></div>' +
    (result.items.length
      ? '<div class="table-wrap"><table><thead><tr><th>Ad soyad</th><th>Telefon</th><th>Bölge</th><th>Elindeki ürünler hakkında bilgiler</th>' +
        (manager() ? "<th>Ekleyen</th><th>Departman</th>" : "") +
        "<th>İşlemler</th></tr></thead><tbody>" +
        result.items
          .map(
            (row) =>
              "<tr><td>" +
              esc(row.fullName) +
              '</td><td><a href="tel:' +
              esc(row.phone.replace(/[^+\d]/g, "")) +
              '">' +
              esc(row.phone) +
              '</a></td><td class="janitor-notes">' +
              esc(row.region) +
              '</td><td class="janitor-notes">' +
              esc(row.products || "—") +
              "</td>" +
              (manager()
                ? "<td>" +
                  esc(row.createdByName) +
                  "</td><td>" +
                  esc(row.departmentName || "—") +
                  "</td>"
                : "") +
              '<td><div class="actions">' +
              iconBtn("edit", "Kapıcıyı düzenle", "edit-janitor", row.id) +
              iconBtn("trash", "Kapıcıyı sil", "delete-janitor", row.id) +
              "</div></td></tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : empty(
          "Kapıcı kaydı bulunamadı",
          state.filters.q
            ? "Aramanızı değiştirin."
            : "Kapıcı ekle düğmesiyle ilk kaydınızı oluşturun.",
        )) +
    '<div class="pagination"><span>' +
    result.total +
    " kayıt</span>" +
    (result.page > 1 ? btn("Önceki", "list-page", result.page - 1) : "") +
    "<span>" +
    result.page +
    " / " +
    Math.max(1, Math.ceil(result.total / 30)) +
    "</span>" +
    (result.page * 30 < result.total
      ? btn("Sonraki", "list-page", result.page + 1)
      : "") +
    "</div>"
  );
}

export async function janitorForm(id = "") {
  const row = id ? await api("/janitors/" + encodeURIComponent(id)) : {};
  const specs = [
    ["fullName", "Ad soyad", "text"],
    ["phone", "Telefon numarası", "tel"],
    ["region", "Bulunduğu bölge", "text"],
    ["products", "Elindeki ürünler hakkında bilgiler", "textarea"],
  ];
  formDialog(
    id ? "Kapıcıyı düzenle" : "Kapıcı ekle",
    '<div class="form-grid">' +
      specs
        .slice(0, 3)
        .map(([key, title, type]) =>
          field(
            key,
            title,
            row[key] || "",
            type,
            true,
            'maxlength="' +
              { fullName: 150, phone: 30, region: 250 }[key] +
              '"',
          ),
        )
        .join("") +
      '<label class="form-field wide" for="field-products"><span>Elindeki ürünler hakkında bilgiler</span><textarea class="control" id="field-products" name="products" rows="5" maxlength="5000" placeholder="Satılık veya kiralık ürünler, özellikleri ve diğer notlar">' +
      esc(row.products || "") +
      "</textarea></label></div>",
    (data) =>
      api("/janitors" + (id ? "/" + encodeURIComponent(id) : ""), {
        method: id ? "PUT" : "POST",
        body: data,
      }),
    specs,
  );
}
