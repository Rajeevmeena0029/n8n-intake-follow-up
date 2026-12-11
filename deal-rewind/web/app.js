"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const embedded = $("review-snapshot");
  const snapshot = embedded ? JSON.parse(embedded.textContent) : null;
  let sample;
  let current;
  let result;
  let busy = false;
  let isSample = true;
  let noConsent = false;
  let aiAvailable = false;
  let readVersion = 0;
  const clone = (value) => JSON.parse(JSON.stringify(value));

  const el = (tag, className, content) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (content !== undefined) item.textContent = content;
    return item;
  };

  function feedback(id, message, level = "info") {
    $(id).textContent = message;
    $(id).dataset.level = level;
  }

  function action(caption, callback) {
    const button = el("button", "subtle", caption);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
  }

  function download(filename, data) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function documentEvidence(title, doc, quote) {
    const block = el("div", "evidence");
    block.append(
      el("h4", "", title),
      el("blockquote", "", quote || doc.text),
      el("p", "source", doc.id),
    );
    return block;
  }

  function nextStep(text) {
    const line = el("p", "next");
    line.append(el("strong", "", "Next step · "), document.createTextNode(text));
    return line;
  }

  function sourceTerms(prefix, doc) {
    $(prefix + "-text").textContent = doc.text;
    $(prefix + "-id").textContent = doc.id;
  }

  function readableDate(value) {
    if (!value) return "Date needs review";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    return new Date(value + "T00:00:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function displayDecision(row) {
    const detail = el("details", "decision");
    detail.open = row.status === "review";
    const summary = el("summary");
    const marker = el(
      "span",
      "customer-tag",
      row.deal_id.length <= 2 ? row.deal_id : row.customer.slice(0, 1),
    );
    marker.setAttribute("aria-hidden", "true");
    const state = { clear: "Clear", review: "Review", pending: "Pending" }[row.status] || "Needs review";
    const opener = el("span", "opener");
    opener.setAttribute("aria-hidden", "true");
    summary.append(
      marker,
      el("span", "customer-name", row.customer),
      el("span", "badge " + row.status, state),
      opener,
    );
    const body = el("div", "details-body");
    if (row.reason) body.append(el("p", "reason", row.reason));
    body.append(documentEvidence("Customer promise", row.clause));
    if (row.consent) body.append(documentEvidence("Consent on file", row.consent));
    for (const source of row.consent_checks || []) {
      if (source.id === row.consent?.id) continue;
      body.append(documentEvidence("Consent checked", source), el("p", "next", source.finding));
    }
    if (row.next_step) body.append(nextStep(row.next_step));
    detail.append(summary, body);
    return detail;
  }

  function plainTicket(ticket) {
    const date = readableDate(ticket.effective_date);
    return [
      ticket.id + " · " + ticket.customer,
      "Customer promise (" + ticket.clause.id + ")",
      ticket.clause.text,
      "Provider restriction (" + ticket.amendment.id + ")",
      ticket.amendment.text,
      "Effective " + date,
      "Next step: " + ticket.next_step,
    ].join("\n\n");
  }

  async function copyTicket(ticket) {
    const value = plainTicket(ticket);
    try {
      await navigator.clipboard.writeText(value);
      feedback("feedback", "Copied ticket for " + ticket.customer + ".");
      const button = document.activeElement;
      if (button instanceof HTMLButtonElement) {
        const old = button.textContent;
        button.textContent = "Copied";
        window.setTimeout(() => {
          button.textContent = old;
        }, 1600);
      }
    } catch {
      $("copy-value").value = value;
      $("copy-dialog").showModal();
      $("copy-value").focus();
      $("copy-value").select();
    }
  }

  function displayTicket(ticket, open) {
    const detail = el("details", "ticket");
    detail.open = open;
    const summary = el("summary");
    const label = el("div", "ticket-summary-label");
    label.append(el("span", "customer-name", ticket.customer), el("span", "id", ticket.id));
    const opener = el("span", "opener");
    opener.setAttribute("aria-hidden", "true");
    summary.append(label);
    if (ticket.state)
      summary.append(el("span", "badge", ticket.state === "resolved" ? "Resolved" : "Open"));
    summary.append(opener);
    const body = el("div", "details-body");
    body.append(
      documentEvidence("Customer promise", ticket.clause),
      documentEvidence("Provider restriction", ticket.amendment),
    );
    body.append(
      el("p", "date ticket-owner", "Effective date · " + readableDate(ticket.effective_date)),
      nextStep(ticket.next_step),
    );
    if (ticket.owner) body.append(el("p", "ticket-owner", "Owner · " + ticket.owner));
    const controls = el("div", "ticket-actions");
    controls.append(
      action("Copy ticket", () => copyTicket(ticket)),
      action("Download ticket ↓", () =>
        download(
          "deal-rewind-ticket-" + String(ticket.deal_id).replace(/[^a-zA-Z0-9_-]/g, "-") + ".json",
          ticket,
        ),
      ),
    );
    body.append(controls);
    detail.append(summary, body);
    return detail;
  }

  function render() {
    $("provider").textContent = current.provider_id;
    $("dataset").textContent = current.dataset;
    $("deal-count").textContent = String(current.deals.length);
    $("case-kind").textContent = snapshot
      ? "Saved review · fictional case"
      : isSample
        ? "Fictional sample case"
        : "Custom case";
    sourceTerms("old", current.previous_terms);
    sourceTerms("new", current.amendment);
    $("effective").textContent = result ? "Effective · " + readableDate(result.effective_date) : "";
    $("change-summary").textContent = result?.change_summary || "";
    $("change-summary").hidden = !$("change-summary").textContent;
    const rows = result
      ? result.decisions
      : current.deals.map((d) => ({
          deal_id: d.id,
          customer: d.customer,
          clause: d.clause,
          status: "pending",
        }));
    const review = rows.filter((row) => row.status === "review").length;
    const clear = rows.filter((row) => row.status === "clear").length;
    $("decision-counts").textContent = result
      ? review + " review · " + clear + " clear"
      : rows.length + " pending";
    $("decision-list").replaceChildren(...rows.map(displayDecision));
    const tickets = result?.tickets || [];
    $("ticket-list").replaceChildren(
      ...(tickets.length
        ? tickets.map((t, i) => displayTicket(t, i === 0))
        : [
            el(
              "p",
              "empty",
              result
                ? "No customer promises require a ticket in this review."
                : "Run the review to create tickets for affected customer promises.",
            ),
          ]),
    );
    $("report-download").hidden = !result;
    $("case-inventory").replaceChildren(
      el(
        "p",
        "",
        current.deals.length + " customer deals · " + current.consents.length + " consent records",
      ),
    );
    const docs = [
      current.previous_terms,
      current.amendment,
      ...current.deals.map((d) => d.clause),
      ...current.consents,
    ];
    const list = el("ul");
    list.append(...docs.map((doc) => el("li", "", doc.id)));
    $("case-inventory").append(list);
    syncControls();
  }

  function syncControls() {
    $("run").disabled = !current || busy;
    $("mode").disabled = !current || busy;
    $("mode").querySelector('[value="ai"]').disabled = !aiAvailable;
    $("files-open").disabled = !current || busy;
  }

  function validShape(v) {
    const str = (s) => typeof s === "string" && s.trim().length > 0;
    const doc = (d) => d && str(d.id) && str(d.text);
    return (
      v &&
      str(v.provider_id) &&
      str(v.dataset) &&
      doc(v.previous_terms) &&
      doc(v.amendment) &&
      Array.isArray(v.deals) &&
      v.deals.length &&
      v.deals.every((d) => d && str(d.id) && str(d.customer) && doc(d.clause)) &&
      Array.isArray(v.consents) &&
      v.consents.every(doc)
    );
  }

  async function request(path, options) {
    const response = await fetch(path, options);
    const data = await response.json();
    if (!response.ok)
      throw new Error(
        data.error?.message || data.error || data.message || "Request failed (" + response.status + ").",
      );
    return data;
  }

  function setPending(v, original, feedbackText) {
    current = v;
    result = undefined;
    isSample = original;
    feedback("feedback", feedbackText);
    render();
  }
  function showSnapshot() {
    current = clone(sample);
    if (noConsent) current.consents = [];
    result = noConsent ? snapshot.withoutConsent : snapshot.result;
    $("scenario-toggle").textContent = noConsent ? "Restore consent" : "Remove C’s consent";
    const scenario = noConsent ? "Cedar Labs’ consent removed." : "Cedar Labs’ consent on file.";
    feedback(
      "feedback",
      "Recorded offline run · " + scenario + " Open a customer to inspect the evidence.",
    );
    render();
  }

  async function runReview() {
    if (snapshot) {
      $("decisions").scrollIntoView();
      $("decisions-heading").setAttribute("tabindex", "-1");
      $("decisions-heading").focus({ preventScroll: true });
      return;
    }
    if (busy) return;
    busy = true;
    result = undefined;
    render();
    $("run").textContent = "Reviewing…";
    feedback(
      "feedback",
      $("mode").value === "ai"
        ? "Extracting source-backed terms and checking consent…"
        : "Comparing the provider terms and checking customer evidence…",
    );
    try {
      result = await request("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ case: current, mode: $("mode").value }),
      });
      feedback(
        "feedback",
        "Review complete · " +
          (result.mode === "ai" ? "AI extraction" : "Offline replay") +
          " · " +
          result.tickets.length +
          (result.tickets.length === 1 ? " ticket" : " tickets") +
          ".",
      );
    } catch (err) {
      result = undefined;
      feedback("feedback", "Review could not finish. " + err.message, "error");
    } finally {
      busy = false;
      $("run").textContent = "Run impact review →";
      render();
    }
  }

  async function readFile(input, apply) {
    const version = ++readVersion;
    const f = input.files[0];
    if (!f) return;
    try {
      if (f.size > 1_048_576) throw new Error("Choose a file of up to 1 MiB.");
      const text = await f.text();
      if (version !== readVersion) return;
      apply(text, f.name);
    } catch (err) {
      feedback("files-status", err.message, "error");
    } finally {
      input.value = "";
    }
  }

  function closeFiles() {
    readVersion++;
    $("files-dialog").close();
  }
  $("files-dialog").addEventListener("close", () => {
    readVersion++;
  });
  $("files-open").addEventListener("click", () => {
    $("amendment-editor").value = current.amendment.text;
    $("amendment-ref").value = current.amendment.id;
    feedback("files-status", "");
    $("files-dialog").showModal();
    $("files-close").focus();
  });
  $("files-close").addEventListener("click", closeFiles);
  $("copy-close").addEventListener("click", () => $("copy-dialog").close());
  $("amendment-file").addEventListener("change", (event) =>
    readFile(event.target, (text, file) => {
      if (!text.trim() || text.length > 24000)
        throw new Error("Supply a text excerpt of up to 24,000 characters.");
      $("amendment-editor").value = text;
      $("amendment-ref").value = file;
      feedback("files-status", "Loaded " + file + ". Select Apply amendment to use it.");
    }),
  );
  $("apply-amendment").addEventListener("click", () => {
    const id = $("amendment-ref").value.trim();
    const text = $("amendment-editor").value.trim();
    if (!id || !text) {
      feedback("files-status", "Enter the source reference and amendment text.", "error");
      return;
    }
    const next = clone(current);
    next.amendment = { id, text };
    setPending(next, false, "Amendment changed. Run the review to update the decisions and tickets.");
    closeFiles();
  });
  $("case-file").addEventListener("change", (event) =>
    readFile(event.target, (text, name) => {
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error("The file must contain valid JSON.");
      }
      if (!validShape(data))
        throw new Error(
          "Check the case against the downloadable sample. Each source needs an ID and text.",
        );
      setPending(data, false, "Imported " + name + ". Run the review to evaluate this case.");
      closeFiles();
    }),
  );
  $("load-sample").addEventListener("click", () => {
    setPending(clone(sample), true, "Sample restored. Run the review to evaluate the original case.");
    closeFiles();
  });
  $("mode").addEventListener("change", () => {
    result = undefined;
    const ai = $("mode").value === "ai";
    feedback(
      "feedback",
      ai
        ? "AI mode sends this case’s excerpts to the configured OpenAI API when you run the review."
        : "Offline replay selected. Run the review to update results.",
    );
    render();
  });
  $("scenario-toggle").addEventListener("click", () => {
    noConsent = !noConsent;
    showSnapshot();
  });
  $("case-download").addEventListener("click", () => download("deal-rewind-case.json", current));
  $("report-download").addEventListener("click", () => {
    if (result) download("deal-rewind-report.json", result);
  });
  $("run").addEventListener("click", runReview);

  async function initialize() {
    if (snapshot) {
      sample = snapshot.case;
      $("mode-label").hidden = true;
      $("case-editor").hidden = true;
      $("queue-link").hidden = true;
      $("run").textContent = "Explore decisions ↓";
      $("scenario-toggle").hidden = !snapshot.withoutConsent;
      $("footer-context").textContent = "Interactive snapshot · fictional contracts";
      showSnapshot();
      return;
    }
    try {
      const [data, config] = await Promise.all([request("/api/sample"), request("/api/config")]);
      sample = data;
      aiAvailable = !!config.ai_available;
      $("mode-label").title = aiAvailable
        ? "Select the analysis method"
        : "AI extraction becomes available when the server has an OpenAI API key.";
      setPending(clone(sample), true, "");
    } catch (err) {
      feedback(
        "feedback",
        "Could not load the workspace. Open the local server URL and refresh. " + err.message,
        "error",
      );
    }
  }
  initialize();
})();
