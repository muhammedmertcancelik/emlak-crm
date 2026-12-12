const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const catalog = require("../data/locations.json");
(async () => {
  const mod = name => import(pathToFileURL(path.join(__dirname, "../public/js/" + name + ".js")));
  const { state } = await mod("core");
  const { recordFilters, updateFilterLocations } = await mod("record-filters");
  const pending = new Map();
  let delayed = false;
  const dataFor = url => {
    const query = new URL(url, "http://localhost").searchParams;
    const city = catalog.provinces.find(c => c.name === query.get("city"));
    const district = catalog.districts.find(d => d.provinceId === city?.id && d.name === query.get("district"));
    return { cities: catalog.provinces.map(c => c.name), districts: catalog.districts.filter(d => d.provinceId === city?.id).map(d => d.name), neighborhoods: catalog.neighborhoods.filter(n => n.districtId === district?.id).map(n => n.name) };
  };
  global.fetch = async url => {
    if (delayed) await new Promise((resolve, reject) => pending.set(new URL(url, "http://localhost").searchParams.get("city"), { resolve, reject }));
    return { ok: true, json: async () => dataFor(url) };
  };
  state.properties = [];
  state.customers = [];
  state.filters = {};
  const dom = new JSDOM('<main></main>');
  const main = dom.window.document.querySelector("main");
  for (const kind of ["properties", "customers"]) {
    main.innerHTML = await recordFilters(kind);
    assert.equal(main.querySelector('[data-filter="city"]').options.length, 82);
  }
  const panel = main.querySelector("details");
  const city = panel.querySelector('[data-filter="city"]');
  const district = panel.querySelector('[data-filter="district"]');
  const apply = panel.querySelector('[data-action="apply-record-filters"]');
  const budget = panel.querySelector('[data-filter="minBudget"]');
  budget.value = "2.000.000";
  delayed = true;
  city.value = "Van";
  const oldRequest = updateFilterLocations(panel, "city");
  assert.equal(apply.disabled, true);
  city.value = "Ankara";
  const latestRequest = updateFilterLocations(panel, "city");
  pending.get("Ankara").resolve();
  await latestRequest;
  assert.ok([...district.options].some(o => o.value === "Çankaya"));
  pending.get("Van").resolve();
  await oldRequest;
  assert.ok(![...district.options].some(o => o.value === "İpekyolu"));
  assert.equal(budget.value, "2.000.000");
  assert.deepEqual(state.filters, {});
  city.value = "İzmir";
  const failed = updateFilterLocations(panel, "city");
  pending.get("İzmir").reject(new Error("offline"));
  await assert.rejects(failed, /offline/);
  assert.equal(apply.disabled, false);
  delayed = false;
  await updateFilterLocations(panel, "city");
  assert.ok([...district.options].some(o => o.value === "Konak"));
  // Every province has its complete district list, even with no CRM records.
  let totalDistricts = 0;
  for (const province of catalog.provinces) {
    city.value = province.name;
    await updateFilterLocations(panel, "city");
    const actual = [...district.options].map(o => o.value).filter(Boolean).sort();
    const expected = catalog.districts.filter(d => d.provinceId === province.id).map(d => d.name).sort();
    assert.deepEqual(actual, expected, province.name);
    totalDistricts += actual.length;
  }
  assert.equal(totalDistricts, catalog.districts.length);
  dom.window.close();
  console.log("PASS: all 81 provinces and 973 districts with empty records, stale-response protection, retry and draft preservation");
})().catch(error => { console.error(error); process.exitCode = 1; });
