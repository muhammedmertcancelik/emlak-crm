export function parseNumeric(value) {
  const text = String(value ?? "").trim();
  if (!/^-?\d+(?:\.\d{3})*(?:,\d{1,2})?$/.test(text))
    throw new Error("Sayıyı 1.000 veya 1.000,50 biçiminde girin.");
  const number = Number(text.replaceAll(".", "").replace(",", "."));
  if (!Number.isFinite(number)) throw new Error("Geçerli bir sayı girin.");
  return number;
}
export const formatNumeric = value => value === "" || value == null ? "" :
  Number(value).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

if (typeof document !== "undefined") document.addEventListener("input", event => {
  const input = event.target;
  if (!input.matches("[data-money], [data-number]")) return;
  const before = input.value.slice(0, input.selectionStart).replaceAll(".", "").length;
  const raw = input.value.replaceAll(".", "");
  if (!/^-?\d*(,\d{0,2})?$/.test(raw)) return;
  const [whole, decimal] = raw.split(",");
  input.value = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    (decimal === undefined ? "" : "," + decimal);
  let count = 0, position = 0;
  while (position < input.value.length && count < before) {
    if (input.value[position] !== ".") count++;
    position++;
  }
  input.setSelectionRange(position, position);
});
