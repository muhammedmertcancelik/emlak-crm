// Keep one set of records and actions for both desktop tables and mobile cards.
export function prepareResponsiveTables(root) {
  for (const table of root.querySelectorAll(".table-wrap > table:not(.responsive-table)")) {
    const headers = [...(table.tHead?.rows[0]?.cells || [])];
    const rows = [...table.tBodies].flatMap(body => [...body.rows]);
    // Complex tables keep their original horizontal scrolling layout.
    if (!headers.length || table.tHead.rows.length !== 1 || table.tFoot ||
        [...headers, ...rows.flatMap(row => [...row.cells])].some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1) ||
        rows.some(row => row.cells.length !== headers.length)) continue;
    const doc = table.ownerDocument;
    table.classList.add("responsive-table");
    table.setAttribute("role", "table");
    table.tHead.setAttribute("role", "rowgroup");
    table.tHead.rows[0].setAttribute("role", "row");
    headers.forEach(header => {
      header.scope = "col";
      header.setAttribute("role", "columnheader");
    });
    for (const body of table.tBodies) body.setAttribute("role", "rowgroup");
    for (const row of rows) {
      row.setAttribute("role", "row");
      [...row.cells].forEach((cell, index) => {
        cell.setAttribute("role", "cell");
        const label = doc.createElement("span");
        label.className = "mobile-cell-label";
        label.setAttribute("aria-hidden", "true");
        label.textContent = headers[index].textContent.trim();
        const value = doc.createElement("div");
        value.className = "mobile-cell-value";
        // Move existing nodes: retain input state, links and event handlers.
        value.append(...cell.childNodes);
        cell.append(label, value);
      });
    }
  }
}

export function focusFormStart(dialog) {
  const win = dialog.ownerDocument.defaultView;
  if (win.matchMedia?.("(max-width: 640px)").matches) {
    // Opening a form must not immediately cover half the phone with a keyboard.
    const title = dialog.querySelector("#dialog-title");
    if (title) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  } else {
    dialog.querySelector(
      '#record-form input:not([type="hidden"]):not([disabled]):not([readonly]), ' +
      '#record-form textarea:not([disabled]):not([readonly]), #record-form select:not([disabled])'
    )?.focus();
  }
}

export function trackVisibleViewport(win = window) {
  const viewport = win.visualViewport;
  if (!viewport) return () => {};
  const update = () => {
    const style = win.document.documentElement.style;
    style.setProperty("--visible-height", viewport.height + "px");
    style.setProperty("--visible-top", viewport.offsetTop + "px");
  };
  update();
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  return () => {
    viewport.removeEventListener("resize", update);
    viewport.removeEventListener("scroll", update);
    win.document.documentElement.style.removeProperty("--visible-height");
    win.document.documentElement.style.removeProperty("--visible-top");
  };
}
