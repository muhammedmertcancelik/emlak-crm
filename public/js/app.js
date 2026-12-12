import { parseNumeric } from "./numbers.js";
import { updateFilterLocations } from "./record-filters.js";
import { prepareResponsiveTables, trackVisibleViewport } from "./responsive.js";
import { realtorForm } from "./realtors.js";
import {
  staffForm,
  saleForm,
} from "./office.js";
import { distributionForm, rulesForm, paymentForm } from "./accounting.js";
import { state, esc, btn, api, loadData, toast, empty } from "./core.js";
import { pages, shell, renderers, authView } from "./views.js";
import { messageForm } from "./coordination.js";
import { janitorForm } from "./janitors.js";
import {
  receiptForm,
  expenseForm,
  voidExpense,
  correctSale,
  staffPasswordForm,
  staffEditForm,
} from "./broker.js";
import {
  closeDialog,
  showDialog,
  openForm,
  submitRecord,
  propertyDetail,
  propertyGallery,
  viewPropertyPhoto,
  downloadPropertyPhoto,
  customerDetail,
  quickAdd,
  passwordForm,
  inviteForm,
  restoreForm,
  isActiveForm,
} from "./forms.js";
const root = document.getElementById("root");
let renderVersion = 0,
  authMode = "login",
  inviteInfo = null,
  inviteToken =
    new URLSearchParams(location.search).get("inviteToken") ||
    new URLSearchParams(location.search).get("invite"),
  searchTimer;
function auth(mode = "login") {
  authMode = mode;
  root.innerHTML = authView(mode, inviteInfo);
  document.title = "Payidar CRM · Giriş";
}
async function render() {
  if (!state.session) return;
  if (state.session.role === "department_user" && !["dashboard", "properties", "customers", "tasks", "inbox", "reports", "department", "settings", "search"].includes(state.page)) {
    state.page = "dashboard";
    location.hash = "dashboard";
  }
  const version = ++renderVersion;
  const main = document.getElementById("main");
  if (!main) return;
  const focus = document.activeElement?.id;
  const position = document.activeElement?.selectionStart;
  main.setAttribute("aria-busy", "true");
  try {
    const markup = await (renderers[state.page] || renderers.dashboard)();
    if (version !== renderVersion || !state.session) return;
    main.innerHTML = markup;
    prepareResponsiveTables(main);
    document.title = pages[state.page][0] + " · Payidar CRM";
    document.querySelectorAll(".nav-link").forEach((a) => {
      const active = a.hash === "#" + state.page;
      a.classList.toggle("active", active);
      if (active) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    if (focus === "list-search") {
      const input = document.getElementById(focus);
      input?.focus();
      if (input?.setSelectionRange) input.setSelectionRange(position, position);
    }
  } catch (error) {
    if (version !== renderVersion || !state.session) return;
    main.innerHTML = empty(
      "Ekran yüklenemedi",
      error.message,
      btn("Tekrar dene", "retry", "", "primary", "refresh"),
    );
  } finally {
    main.removeAttribute("aria-busy");
  }
}
async function refresh() {
  await loadData();
  if (!state.session) return;
  root.innerHTML = shell();
  await render();
}
function navigate(page) {
  document.getElementById("dialog").close();
  document.querySelector(".shell")?.classList.remove("nav-open");
  if (state.page === page) {
    render();
    return;
  }
  location.hash = page;
}
async function switchProfile(userId) {
  await api("/auth/profile", { method: "POST", body: { userId } });
  closeDialog();
  state.filters = {};
  state.matchId = null;
  state.teamMemberId = null;
  state.teamRecords = "selected";
  location.hash = "dashboard";
  await enter();
  toast(userId ? "Profil değiştirildi." : "Yönetici profiline dönüldü.");
}
async function enter() {
  state.session = await api("/auth/me");
  state.page = pages[location.hash.slice(1)]
    ? location.hash.slice(1)
    : "dashboard";
  if (state.session.user.mustChangePassword && !state.session.actor) {
    state.page = "settings";
    root.innerHTML = shell();
    await render();
    passwordForm();
    return;
  }
  await refresh();
}
async function downloadBackup() {
  const result = await api("/backup");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download =
    "payidar-yedek-" + new Date().toISOString().slice(0, 10) + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Şirket yedeği indirildi.");
}
async function mutate(
  path,
  method = "POST",
  body = {},
  message = "İşlem tamamlandı.",
) {
  await api(path, { method, body });
  closeDialog();
  await refresh();
  toast(message);
}
const actions = {
  "portfolio-section": (section) => {
    state.filters = { section };
    return render();
  },
  "profile-menu": async () => {
    const profiles = await api("/auth/profile");
    showDialog("Profil geçişi", '<div class="dialog-body"><p>Geçtiğiniz kullanıcının yetkileriyle çalışırsınız. İşlemler yönetici geçişi olarak kaydedilir.</p><div class="profile-list">' +
      profiles.map(p => '<div class="profile-row"><span>' + esc(p.fullName) + '</span>' +
        '<button class="btn" data-action="profile-switch" data-id="' + esc(p.userId) + '">Geçiş yap</button></div>').join('') + '</div></div>');
  },
  "profile-switch": async id => switchProfile(id),
  "profile-return": async () => switchProfile(""),
  "new-realtor": () => realtorForm(),
  "edit-realtor": id => realtorForm(id),
  "delete-realtor": id => {
    if (confirm("Bu emlakçı kaydını silmek istiyor musunuz?"))
      return mutate("/realtors/" + encodeURIComponent(id), "DELETE", {}, "Emlakçı kaydı silindi.");
  },
  "new-janitor": () => janitorForm(),
  "edit-janitor": (id) => janitorForm(id),
  "delete-janitor": (id) => {
    if (confirm("Bu kapıcı kaydını kalıcı olarak silmek istiyor musunuz?"))
      return mutate("/janitors/" + encodeURIComponent(id), "DELETE", {}, "Kapıcı kaydı silindi.");
  },
  "send-message": messageForm,
  "read-message": id => mutate("/messages/" + encodeURIComponent(id) + "/read", "POST", {}, "Mesaj okundu."),
  "remove-message": id => {
    if (!confirm("Mesaj kendi kutunuzdan silinsin mi? Karşı tarafın kopyası korunur.")) return;
    return mutate("/messages/" + encodeURIComponent(id) + (state.filters.messageFolder === "sent" ? "?sent=true" : ""), "DELETE", {}, "Mesaj kutunuzdan silindi.");
  },
  receipt: receiptForm,
  "staff-password": staffPasswordForm,
  "edit-staff": staffEditForm,
  "new-expense": expenseForm,
  "void-expense": voidExpense,
  "correct-sale": correctSale,
  "cancel-sale": (id) => correctSale(id, true),
  "audit-page": (page) => {
    state.filters.auditPage = Number(page);
    return render();
  },
  "list-page": (page) => {
    state.filters.page = Number(page);
    return render();
  },
  "property-scope": (scope) => {
    state.filters.mine = scope === "mine";
    state.filters.page = 1;
    return render();
  },
  "read-task": (id) =>
    mutate(
      "/followups/" + encodeURIComponent(id) + "/read",
      "POST",
      {},
      "Okundu olarak işaretlendi.",
    ),
  "new-staff": staffForm,
  "new-sale": saleForm,
  "commission-detail": distributionForm,
  "distribution-rules": rulesForm,
  "distribution-paid": (id) => paymentForm(id),
  "distribution-undo": (id) => paymentForm(id, true),
  "close-dialog": () => closeDialog(),
  menu: () => document.querySelector(".shell")?.classList.toggle("nav-open"),
  navigate: (id) => {
    closeDialog();
    navigate(id);
  },
  "toggle-password": (id, button) => {
    const el = document.getElementById(id || "auth-password");
    if (!el) return;
    el.type = el.type === "password" ? "text" : "password";
    button?.setAttribute("aria-pressed", String(el.type === "text"));
    button?.setAttribute("aria-label", el.type === "text" ? "Parolayı gizle" : "Parolayı göster");
  },
  logout: async () => {
    await api("/auth/logout", { method: "POST", body: {} });
    state.session = null;
    state.dataLoaded = false;
    state.properties = [];
    state.customers = [];
    state.tasks = [];
    state.messages = [];
    state.members = [];
    state.departments = [];
    state.filters = {};
    closeDialog();
    auth();
  },
  "quick-add": () => quickAdd(),
  "new-property": () => openForm("property"),
  "new-customer": () => openForm("customer"),
  "new-task": () => openForm("task"),
  "edit-property": (id) => openForm("property", id),
  "edit-customer": (id) => openForm("customer", id),
  "new-department": () => openForm("department"),
  "edit-department": (id) => openForm("department", id),
  "edit-company": () => openForm("company"),
  "property-detail": (id) => propertyDetail(id),
  "property-gallery": (id) => propertyGallery(id),
  "view-photo": (id) => viewPropertyPhoto(id),
  "download-photo": (id) => downloadPropertyPhoto(id),
  "customer-detail": (id) => customerDetail(id),
  "task-property": (id) => openForm("task", "", { relatedPropertyId: id }),
  "edit-task": (id) => openForm("task", id),
  "task-customer": (id) => openForm("task", "", { relatedCustomerId: id }),
  "match-customer": (id) => {
    state.matchMode = "customer";
    state.matchId = id;
    navigate("matching");
  },
  "match-property": (id) => {
    state.matchMode = "property";
    state.matchId = id;
    navigate("matching");
  },
  "match-mode": (id) => {
    state.matchMode = id;
    state.matchId = null;
    return render();
  },
  "match-select": (id) => {
    state.matchId = id;
    return render();
  },
  "filter-status": (id) => {
    state.filters.status = id;
    return render();
  },
  "filter-day": (id) => {
    state.filters.day = state.filters.day === id ? "" : id;
    return render();
  },
  "clear-filters": () => {
    const { section, mine } = state.filters;
    state.filters = { section, mine };
    return render();
  },
  "apply-record-filters": () => {
    const filters = { ...state.filters, page: 1, advanced: true };
    for (const el of document.querySelectorAll('#advanced-filters [data-filter]')) {
      filters[el.dataset.filter] = el.type === "checkbox" ? el.checked :
        el.hasAttribute("data-number") && el.value.trim() ? parseNumeric(el.value) : el.value;
    }
    for (const [low, high] of [["min", "max"], ["minBudget", "maxBudget"], ["minArea", "maxArea"], ["minGrossArea", "maxGrossArea"], ["minAge", "maxAge"], ["minFloor", "maxFloor"]]) {
      const present = key => filters[key] !== "" && filters[key] != null;
      if (present(low) && present(high) && filters[low] > filters[high])
        throw new Error("En az değeri en fazla değerinden büyük olamaz.");
      if (low !== "minFloor" && [low, high].some(key => present(key) && filters[key] < 0))
        throw new Error("Filtre değerleri sıfırdan küçük olamaz.");
    }
    state.filters = filters;
    return render();
  },
  "company-tab": (id) => {
    state.companyTab = id;
    return render();
  },
  "team-select": (id) => {
    state.teamMemberId = id;
    state.teamRecords = "selected";
    return render();
  },
  "team-records": (id) => {
    state.teamRecords = id === "all" ? "all" : "selected";
    return render();
  },
  "complete-task": (id) =>
    mutate(
      "/followups/" + encodeURIComponent(id) + "/complete",
      "POST",
      {},
      "Görev güncellendi.",
    ),
  "delete-task": (id) => {
    if (confirm("Bu görevi kalıcı olarak silmek istiyor musunuz?"))
      return mutate(
        "/followups/" + encodeURIComponent(id),
        "DELETE",
        {},
        "Görev silindi.",
      );
  },
  "delete-property": (id) => {
    if (
      confirm(
        "Bu portföyü kalıcı olarak silmek istiyor musunuz? Arşivlemek isterseniz iptal edip Arşivle işlemini kullanın.",
      )
    )
      return mutate(
        "/properties/" + encodeURIComponent(id),
        "DELETE",
        {},
        "Portföy silindi.",
      );
  },
  "delete-customer": (id) => {
    if (
      confirm(
        "Bu müşteriyi ve kayıtlı talep bilgilerini kalıcı olarak silmek istiyor musunuz?",
      )
    )
      return mutate(
        "/customers/" + encodeURIComponent(id),
        "DELETE",
        {},
        "Müşteri silindi.",
      );
  },
  "delete-advisor": (id) => {
    if (
      confirm(
        "Danışmanı ekipten silmek istiyor musunuz? Danışmanın bu şirkete erişimi kapanır. Portföyleri, müşterileri ve görevleri size devredilir.",
      )
    )
      return mutate(
        "/staff/" + encodeURIComponent(id),
        "DELETE",
        undefined,
        "Danışman silindi.",
      );
  },
  "delete-department": (id) => {
    if (confirm("Departmanı silmek istiyor musunuz? Ekip üyeleri silinmez."))
      return mutate(
        "/departments/" + encodeURIComponent(id),
        "DELETE",
        {},
        "Departman silindi.",
      );
  },
  "favorite-property": (id) =>
    mutate("/properties/" + encodeURIComponent(id) + "/toggle-favorite"),
  "archive-property": (id) =>
    mutate(
      "/properties/" + encodeURIComponent(id) + "/toggle-archive",
      "POST",
      {},
      "Portföyün arşiv durumu güncellendi.",
    ),
  invite: () => inviteForm(),
  "revoke-invite": (id) => {
    if (confirm("Bu davet bağlantısını iptal etmek istiyor musunuz?"))
      return mutate(
        "/companies/invitations/" + encodeURIComponent(id),
        "DELETE",
        {},
        "Davet iptal edildi.",
      );
  },
  "copy-invite": async () => {
    const input = document.getElementById("invite-link");
    try {
      await navigator.clipboard.writeText(input.value);
      toast("Davet bağlantısı kopyalandı.");
    } catch {
      input.select();
      toast("Bağlantıyı kopyalamak için Ctrl+C tuşlarına basın.");
    }
  },
  password: () => passwordForm(),
  backup: () => downloadBackup(),
  restore: () => restoreForm(),
  retry: () => refresh(),
};
document.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target || target.disabled) return;
  const action = actions[target.dataset.action];
  if (!action) return;
  event.preventDefault();
  target.disabled = true;
  try {
    await action(target.dataset.id, target);
  } catch (error) {
    toast(error.message, true);
  } finally {
    if (target.isConnected) target.disabled = false;
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  event.preventDefault();
  if (form.id === "global-search-form") {
    state.filters = { q: form.elements.q.value.trim() };
    navigate("search");
    return;
  }
  const submit = form.querySelector('[type="submit"]');
  if (!submit || submit.disabled) return;
  const errorNode = form.querySelector(".form-error");
  submit.disabled = true;
  if (errorNode) errorNode.textContent = "";
  try {
    if (form.id === "auth-form") {
      const data = Object.fromEntries(new FormData(form));
      if (authMode === "invite") {
        await api("/auth/accept-invitation", {
          method: "POST",
          body: { ...data, token: inviteToken },
        });
        inviteToken = null;
        history.replaceState(null, "", location.pathname);
      } else await api("/auth/login", { method: "POST", body: data });
      await enter();
    }
    if (form.id === "record-form") {
      await submitRecord(form);
      if (isActiveForm()) closeDialog();
      await refresh();
      toast("Kayıt başarıyla kaydedildi.");
      if (state.createdStaffCredentials) {
        const credentials = state.createdStaffCredentials;
        delete state.createdStaffCredentials;
        showDialog("Oluşturulan giriş bilgileri",
          '<div class="dialog-body"><p>Kullanıcı adı: <strong>' + esc(credentials.username) +
          '</strong></p><p>İlk parola: <strong>' + esc(credentials.initialPassword) +
          '</strong></p></div>');
      }
    }
  } catch (error) {
    if (errorNode?.isConnected) {
      errorNode.textContent = error.message;
      errorNode.scrollIntoView({ block: "nearest" });
    } else toast(error.message, true);
  } finally {
    if (submit.isConnected) submit.disabled = false;
  }
});
document.addEventListener("change", async (event) => {
  const el = event.target;
  try {
    if (el.id === "company-switch") {
      el.disabled = true;
      await api("/auth/switch-company", {
        method: "POST",
        body: { targetCompanyId: el.value },
      });
      state.filters = {};
      state.matchId = null;
      await enter();
      toast("Çalışma alanı değiştirildi.");
    } else if (el.dataset.memberDept) {
      await api(
        "/companies/members/" +
          encodeURIComponent(el.dataset.memberDept) +
          "/department",
        { method: "PUT", body: { departmentId: el.value || null } },
      );
      await refresh();
      toast("Departman güncellendi.");
    } else if (el.dataset.recordAssign) {
      el.disabled = true;
      const path =
        el.dataset.recordAssign === "property" ? "properties" : "customers";
      await api("/" + path + "/" + encodeURIComponent(el.dataset.id), {
        method: "PUT",
        body: { assignedToUserId: el.value },
      });
      await refresh();
      toast("Kayıt sorumlusu güncellendi.");
    } else if (el.dataset.filter && el.id !== "list-search") {
      const advanced = el.closest("#advanced-filters");
      if (advanced) {
        await updateFilterLocations(advanced, el.dataset.filter);
        return;
      }
      state.filters.page = 1;
      state.filters.auditPage = 1;
      state.filters[el.dataset.filter] =
        el.type === "checkbox" ? el.checked : el.hasAttribute("data-number") && el.value.trim() ? parseNumeric(el.value) : el.value;
      state.filters.advanced =
        document.getElementById("advanced-filters")?.open;
      await render();
    }
  } catch (error) {
    toast(error.message, true);
    if (el.dataset.recordAssign) await render();
  } finally {
    if (!el.closest("#advanced-filters")) el.disabled = false;
  }
});
document.addEventListener("input", (event) => {
  if (event.target.id !== "list-search") return;
  state.filters.q = event.target.value;
  state.filters.page = 1;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(render, 250);
});
window.addEventListener("hashchange", () => {
  if (!state.session) return;
  const page = location.hash.slice(1);
  if (!pages[page]) return;
  if (page !== state.page && page !== "search") state.filters = {};
  state.page = page;
  document.querySelector(".shell")?.classList.remove("nav-open");
  render();
  window.scrollTo(0, 0);
});
window.addEventListener("session-expired", () => {
  renderVersion++;
  document.getElementById("dialog").close();
  auth();
  toast("Oturumunuz sona erdi. Lütfen tekrar giriş yapın.", true);
});
setInterval(async () => {
  if (!state.session || document.hidden) return;
  const session = state.session;
  try {
    const [tasks, messages] = await Promise.all([api("/followups?onlyMine=true"), api("/messages")]);
    if (state.session !== session) return;
    const known = new Set(state.tasks.map((task) => task.id));
    const fresh = tasks.filter((task) => !known.has(task.id) && !task.readAt);
    const knownMessages = new Set((state.messages || []).map(m => m.id));
    const freshMessages = messages.filter(m => !knownMessages.has(m.id) && !m.readAt);
    state.messages = messages;
    const ownIds = new Set(tasks.map((task) => task.id));
    state.tasks = [
      ...state.tasks.filter(
        (task) =>
          task.assignedToUserId !== session.user.id && !ownIds.has(task.id),
      ),
      ...tasks,
    ];
    if (fresh.length) toast(fresh.length + " yeni görev atandı.");
    if (freshMessages.length) toast(freshMessages.length + " yeni mesajınız var.");
    const link = document.querySelector('a[href="#inbox"]');
    if (link) {
      const unread = tasks.filter((task) => !task.readAt).length + messages.filter(m => !m.readAt).length;
      link.setAttribute("title", unread + " okunmamış görev");
      const badge = link.querySelector(".nav-count");
      if (badge) badge.textContent = unread;
    }
    if (state.page === "inbox" && !document.getElementById("dialog").open)
      await render();
  } catch {}
}, 30000);
document.addEventListener("keydown", (event) => {
  if (
    event.key === "/" &&
    !["INPUT", "TEXTAREA", "SELECT"].includes(
      document.activeElement?.tagName,
    ) &&
    !document.getElementById("dialog").open
  ) {
    event.preventDefault();
    document.getElementById("global-search")?.focus();
  }
  if (event.key === "Escape")
    document.querySelector(".shell")?.classList.remove("nav-open");
});
window.addEventListener("offline", () =>
  toast(
    "İnternet bağlantısı kesildi. Kaydetmeden önce bağlantınızı kontrol edin.",
    true,
  ),
);
window.addEventListener("online", () => toast("Bağlantı yeniden kuruldu."));
let checkingAppVersion = false;
async function refreshIfUpdated() {
  if (
    checkingAppVersion ||
    isActiveForm() ||
    document.getElementById("dialog")?.open
  )
    return;
  checkingAppVersion = true;
  try {
    const currentScript = document.querySelector(
      'script[type="module"][src^="/js/app.js"]',
    );
    const currentVersion = new URL(
      currentScript?.src || "",
      location.href,
    ).searchParams.get("v");
    if (!currentVersion) return;
    const response = await fetch("/?check=" + Date.now(), {
      cache: "no-store",
    });
    if (!response.ok) return;
    const latestVersion = (await response.text()).match(
      /\/js\/app\.js\?v=([^"&]+)/,
    )?.[1];
    if (
      latestVersion &&
      latestVersion !== currentVersion &&
      !isActiveForm() &&
      !document.getElementById("dialog")?.open
    )
      location.reload();
  } catch {
    // An offline or interrupted check should not affect the current page.
  } finally {
    checkingAppVersion = false;
  }
}
window.addEventListener("focus", refreshIfUpdated);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshIfUpdated();
});
async function boot() {
  trackVisibleViewport();
  try {
    localStorage.removeItem("emlak_crm_token");
    localStorage.removeItem("emlak_crm_active_comp_id");
  } catch {}
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (inviteToken) {
    try {
      inviteInfo = await api(
        "/auth/invitation-info?token=" + encodeURIComponent(inviteToken),
      );
      auth("invite");
    } catch (error) {
      auth();
      toast(error.message, true);
    }
    return;
  }
  try {
    state.session = await api("/auth/me");
    await enter();
  } catch (error) {
    if (error.status === 401) auth();
    else
      root.innerHTML =
        '<div class="boot">' +
        empty(
          "Sunucuya ulaşılamadı",
          error.message,
          btn("Tekrar dene", "reload", "", "primary"),
        ) +
        "</div>";
  }
}
actions.reload = () => location.reload();
boot();
