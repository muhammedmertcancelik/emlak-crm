const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { JSDOM } = require("jsdom");

(async () => {
  const { prepareResponsiveTables, focusFormStart, trackVisibleViewport } = await import(
    pathToFileURL(path.join(__dirname, "../public/js/responsive.js"))
  );
  const dom = new JSDOM(`<!doctype html><main><form><div class="table-wrap"><table>
    <thead><tr><th>Portföy</th><th>Fiyat</th><th>Danışman</th><th>İşlem</th></tr></thead>
    <tbody><tr><td><button data-action="property-detail">Uzun portföy başlığı</button></td>
    <td>5.000.000 ₺</td><td><select name="advisor"><option value="a">Ece</option><option value="b" selected>Can</option></select></td>
    <td><button type="button" data-action="edit-property">Düzenle</button></td></tr></tbody>
    </table></div></form></main>
    <dialog open><h2 id="dialog-title">Yeni müşteri</h2><form id="record-form"><input name="name"><input name="phone" type="tel"></form></dialog>`,
    { pretendToBeVisual: true });
  const { document } = dom.window;
  const table = document.querySelector("table");
  const originals = [...table.tBodies[0].rows[0].cells].map(cell => cell.textContent);
  const action = table.querySelector('[data-action="edit-property"]');
  let clicks = 0;
  action.addEventListener("click", () => clicks++);
  const before = [...new dom.window.FormData(document.querySelector("main form"))];
  prepareResponsiveTables(document);
  assert.deepEqual([...table.querySelectorAll(".mobile-cell-label")].map(el => el.textContent), ["Portföy", "Fiyat", "Danışman", "İşlem"]);
  assert.deepEqual([...table.querySelectorAll(".mobile-cell-value")].map(el => el.textContent), originals);
  assert.deepEqual([...new dom.window.FormData(document.querySelector("main form"))], before);
  action.click();
  assert.equal(clicks, 1);
  assert.equal(table.querySelector('[data-action="edit-property"]'), action);
  assert.equal(table.getAttribute("role"), "table");
  assert.ok([...table.querySelectorAll(".mobile-cell-label")].every(el => el.getAttribute("aria-hidden") === "true"));
  prepareResponsiveTables(document);
  assert.equal(table.querySelectorAll(".mobile-cell-value").length, 4);
  // Spanned report tables must retain the original structure.
  const complex = document.createElement("div");
  complex.className = "table-wrap";
  complex.innerHTML = '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td colspan="2">Toplam</td></tr></tbody></table>';
  document.body.append(complex);
  prepareResponsiveTables(document);
  assert.equal(complex.querySelector(".responsive-table"), null);

  const dialog = document.querySelector("dialog");
  dom.window.matchMedia = () => ({ matches: true });
  focusFormStart(dialog);
  assert.equal(document.activeElement.id, "dialog-title");
  dom.window.matchMedia = () => ({ matches: false });
  focusFormStart(dialog);
  assert.equal(document.activeElement.name, "name");

  const viewport = new dom.window.EventTarget();
  Object.assign(viewport, { height: 780, offsetTop: 0 });
  dom.window.visualViewport = viewport;
  const stop = trackVisibleViewport(dom.window);
  assert.equal(document.documentElement.style.getPropertyValue("--visible-height"), "780px");
  viewport.height = 350;
  viewport.offsetTop = 120;
  viewport.dispatchEvent(new dom.window.Event("resize"));
  assert.equal(document.documentElement.style.getPropertyValue("--visible-height"), "350px");
  assert.equal(document.documentElement.style.getPropertyValue("--visible-top"), "120px");
  stop();
  viewport.dispatchEvent(new dom.window.Event("scroll"));
  assert.equal(document.documentElement.style.getPropertyValue("--visible-height"), "");
  dom.window.close();
  console.log("PASS: mobile table labels, complete data/actions, input state, accessible roles, repeat rendering, form focus and keyboard viewport updates");
})().catch(error => { console.error(error); process.exitCode = 1; });
