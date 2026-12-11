"use strict";
const byId = (id) => document.getElementById(id);
function element(tag, text) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  return result;
}
function field(title, tag, limit) {
  const label = element("label", title);
  const input = element(tag);
  input.required = true;
  input.maxLength = limit;
  label.append(input);
  return [label, input];
}
let tickets = [];
function card(ticket) {
  const article = element("article");
  article.className = "queue-card";
  const title = element("h2", ticket.customer);
  article.append(element("small", ticket.id + " · " + ticket.state.toUpperCase()), title,
    element("p", "Effective " + (ticket.effective_date || "date to verify") + " · " + ticket.dataset),
    element("p", ticket.reason));
  const evidence = element("details");
  evidence.append(element("summary", "Source clauses and next step"));
  for (const [label, doc] of [["Previous permission", ticket.previous_terms], ["New restriction", ticket.amendment], ["Customer promise", ticket.clause]]) {
    evidence.append(element("strong", label + " · " + doc.id), element("blockquote", doc.text));
  }
  for (const grant of ticket.consent_checks) {
    evidence.append(element("strong", grant.id), element("blockquote", grant.text), element("p", grant.finding));
  }
  evidence.append(element("p", ticket.next_step));
  const history = element("details");
  history.append(element("summary", "Decision history"));
  const list = element("ul");
  for (const entry of ticket.history) list.append(element("li", entry.at + " · " + entry.state + " · " + entry.reviewer + " — " + entry.note));
  history.append(list);
  const form = element("form");
  const [nameLabel, name] = field("Reviewer name", "input", 100);
  const [noteLabel, note] = field("Decision note and supporting source", "textarea", 4000);
  const button = element("button", ticket.state === "open" ? "Resolve ticket" : "Reopen ticket");
  button.className = "primary";
  const error = element("p");
  error.setAttribute("role", "status");
  form.append(nameLabel, noteLabel, button, error);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      const response = await fetch("/api/queue/" + encodeURIComponent(ticket.id), {method:"POST",
        headers:{"Content-Type":"application/json"}, body:JSON.stringify({state:ticket.state === "open" ? "resolved" : "open",
          version:ticket.version, reviewer:name.value, note:note.value})});
      const reply = await response.json();
      if (!response.ok) throw new Error(reply.error || "The change could not be saved.");
      await refresh();
      byId("status").textContent = ticket.customer + " · " + reply.state + ".";
    } catch (e) { error.textContent = e.message; }
    finally { button.disabled = false; }
  });
  article.append(evidence, history, form);
  return article;
}
function render() {
  const state = byId("filter").value;
  const visible = tickets.filter((ticket) => state === "all" || ticket.state === state);
  byId("entries").replaceChildren(...visible.map(card));
  byId("status").textContent = visible.length ? visible.length + (visible.length === 1 ? " ticket" : " tickets") : "No tickets in this view.";
}
async function refresh() {
  const response = await fetch("/api/queue");
  if (!response.ok) throw new Error("Unable to load the queue. Reload to retry.");
  tickets = (await response.json()).tickets;
  render();
}
byId("filter").addEventListener("change", render);
refresh().catch((err) => {byId("status").textContent = err.message;});
