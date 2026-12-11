import { responsibleIds } from "./core.js";
import { state, api, esc, btn, options, date, label } from "./core.js";
import { formDialog } from "./forms.js";
export function messageForm(recipientId = "") {
  const requestId = crypto.randomUUID();
  formDialog("Mesaj gönder",
    '<details class="form-field choice-picker"><summary>Alıcılar: <span id="selected-recipients"></span></summary><fieldset class="choice-options" aria-label="Mesaj alıcıları">' +
    state.members.filter(m => m.userId !== state.session.user.id).map(m =>
      '<label class="check-label"><input type="checkbox" name="recipientIds" value="' + esc(m.userId) + '"' +
      (m.userId === recipientId ? " checked" : "") + '>' + esc(m.fullName) + '</label>').join("") +
    '</fieldset></details><label class="form-field">Mesaj<textarea class="control" name="text" rows="5" required></textarea></label>',
    async (_, values) => api("/messages", { method: "POST", body: { requestId, recipientIds: values.getAll("recipientIds"), text: values.get("text") } }),
    [], "", "Gönder");
  const form = document.getElementById("record-form");
  const update = () => {
    const ids = [...form.querySelectorAll('[name="recipientIds"]:checked')].map(input => input.value);
    document.getElementById("selected-recipients").textContent = state.members.filter(m => ids.includes(m.userId)).map(m => m.fullName).join(", ") || "Alıcı seçin";
  };
  form.addEventListener("change", update);
  update();
}
export async function messagesPanel() {
  const sent = state.filters.messageFolder === "sent";
  const messages = sent ? await api("/messages?sent=true") : state.messages;
  const query = (state.filters.messageSearch || "").toLocaleLowerCase("tr-TR");
  const filtered = messages.filter(m => (m.text + " " + m.senderName + " " + m.recipientName).toLocaleLowerCase("tr-TR").includes(query));
  return '<section class="panel"><div class="panel-head"><h2>Mesajlar</h2>' +
    btn("Mesaj gönder", "send-message", "", "primary") +
    '</div><div class="panel-body form-grid"><label class="form-field">Kutu<select class="control" data-filter="messageFolder">' +
    options([["received", "Gelen mesajlar"], ["sent", "Gönderilen mesajlar"]], sent ? "sent" : "received") +
    '</select></label><label class="form-field">Mesaj ara<input class="control" type="search" data-filter="messageSearch" value="' +
    esc(state.filters.messageSearch || "") + '"></label></div>' +
    (filtered.length ? filtered.map(m => '<div class="panel-body"><strong>' + esc(sent ? m.recipientName : m.senderName) +
      '</strong><p class="muted small">' + esc(date(m.createdAt)) + ' · ' + (m.readAt ? "Okundu" : "Okunmadı") +
      '</p><p style="white-space:pre-wrap">' + esc(m.text) + '</p>' +
      '<div class="actions">' + (!sent && !m.readAt ? btn("Okundu işaretle", "read-message", m.id, "small") : "") +
      (!sent ? btn("Yanıtla", "send-message", m.senderId, "small") : "") +
      btn("Kutumdan sil", "remove-message", m.id, "small danger", "trash") + '</div></div>').join("") :
      '<p class="panel-body">Bu görünümde mesaj yok.</p>') + '</section>';
}
export function coordinationTeam() {
  const query = (state.filters.q || "").toLocaleLowerCase("tr-TR");
  const people = state.members.filter(m => [m.fullName, m.departmentName, m.phone].join(" ").toLocaleLowerCase("tr-TR").includes(query));
  return '<div class="page-heading"><div><h1>Danışman takibi</h1><p>Ofis ekibi ve kayıt sorumlulukları</p></div>' +
    btn("Mesaj gönder", "send-message", "", "primary") + '</div>' +
    '<input id="list-search" class="control" data-filter="q" placeholder="Ad, departman veya telefon ara" value="' + esc(state.filters.q || "") + '">' +
    '<div class="settings-grid">' + people.map(m => {
      const properties = state.properties.filter(p => (p.assignedToUserId || p.createdById) === m.userId);
      const customers = state.customers.filter(c => responsibleIds(c).includes(m.userId));
      const tasks = state.tasks.filter(t => t.assignedToUserId === m.userId && !t.isCompleted);
      return '<section class="panel"><div class="panel-head"><div><h2>' + esc(m.fullName) + '</h2><p>' +
        esc(label(m.role) + " · " + (m.departmentName || "")) + '</p></div></div><div class="panel-body"><p>' +
        esc(m.phone || m.contactEmail || "İletişim bilgisi kayıtlı değil") + '</p><p>' + properties.length + ' portföy · ' +
        customers.length + ' müşteri · ' + tasks.length + ' açık görev</p>' + btn("Mesaj gönder", "send-message", m.userId, "small") +
        '<details><summary>Sorumlu olduğu kayıtlar</summary>' +
        properties.map(p => '<p>' + btn(p.title, "property-detail", p.id, "subtle small") + '</p>').join("") +
        customers.map(c => '<p>' + btn(c.name, "customer-detail", c.id, "subtle small") + '</p>').join("") + '</details></div></section>';
    }).join("") + '</div>';
}
