const BACKEND = (typeof CONFIG !== "undefined" && CONFIG.BACKEND_URL ? CONFIG.BACKEND_URL : "").replace(/\/$/, "");

const statusEl = document.getElementById("backend-status");
const backendUrlEl = document.getElementById("backend-url");
const pulseEl = document.getElementById("pulse-cards");
const trendsEl = document.getElementById("trend-cards");
const resultsEl = document.getElementById("search-results");
const searchMetaEl = document.getElementById("search-meta");
const notesEl = document.getElementById("notes-list");
const noteForm = document.getElementById("note-form");
const mailtoLink = document.getElementById("mailto-link");

backendUrlEl.textContent = BACKEND || "Backend not configured";

function formatUSDC(raw) {
  return Number(raw || 0) / 1_000_000;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6500) {
  const signal = AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, { ...options, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function setStatus(ok, text) {
  statusEl.className = `status ${ok ? "status-ok" : "status-warn"}`;
  statusEl.textContent = text;
}

function renderFallback() {
  pulseEl.innerHTML = [
    '<div class="card"><h3>Discovery Listings</h3><p>Connect backend to view live listing counts and price bands.</p></div>',
    '<div class="card"><h3>Observed Flow</h3><p>Top origin and facilitator stats appear here when API is reachable.</p></div>',
  ].join("");

  trendsEl.innerHTML = '<div class="card"><h3>Waiting for backend</h3><p>Run the FastAPI service and set <code>CONFIG.BACKEND_URL</code>.</p></div>';
  notesEl.innerHTML = '<div class="card"><p>No notes yet.</p></div>';
}

function renderPulse(data) {
  pulseEl.innerHTML = "";
  const cards = [
    {
      title: "Discovery Supply",
      text: `${data.discovery_total_resources} resources, p50 price ${data.price_p50_raw} raw (${formatUSDC(data.price_p50_raw).toFixed(4)} USDC)`,
    },
    {
      title: "Observed Activity",
      text: `${data.activity_total_tx} tx, ${Number(data.activity_total_amount_usdc).toFixed(2)} USDC total`,
    },
    {
      title: "Mapping Coverage",
      text: `${Number(data.mapping_tx_match_pct).toFixed(2)}% tx mapped from discovery payTo`,
    },
  ];

  for (const c of cards) {
    const div = document.createElement("div");
    div.className = "card";
    div.innerHTML = `<h3>${c.title}</h3><p>${c.text}</p>`;
    pulseEl.appendChild(div);
  }
}

function renderTrends(data) {
  trendsEl.innerHTML = "";
  const all = [];
  for (const o of (data.top_origins || []).slice(0, 3)) {
    all.push({
      title: `Origin: ${o.origin || "unknown"}`,
      text: `${o.tx_count} tx, ${o.unique_buyers} buyers, avg ${Number(o.avg_amount_usdc || 0).toFixed(4)} USDC`,
    });
  }
  for (const f of (data.top_facilitators || []).slice(0, 2)) {
    all.push({
      title: `Facilitator: ${f.facilitator_id}`,
      text: `${Number(f.tx_share_pct).toFixed(1)}% tx share (${f.tx_count} tx)`,
    });
  }

  for (const item of all) {
    const div = document.createElement("div");
    div.className = "card";
    div.innerHTML = `<h3>${item.title}</h3><p>${item.text}</p>`;
    trendsEl.appendChild(div);
  }
}

function renderSearchResults(items) {
  resultsEl.innerHTML = "";
  if (!items.length) {
    resultsEl.innerHTML = '<div class="card"><p>No services found.</p></div>';
    return;
  }

  for (const svc of items) {
    const accept = (svc.accepts && svc.accepts[0]) || {};
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <h3>${svc.resource || "unknown resource"}</h3>
      <p>${accept.description || "No description"}</p>
      <p><strong>Price:</strong> ${accept.maxAmountRequired || "?"} raw (${formatUSDC(accept.maxAmountRequired).toFixed(4)} USDC)</p>
      <p><strong>Network:</strong> ${accept.network || "unknown"}</p>
      <p class="mono">payTo: ${accept.payTo || "n/a"}</p>
    `;
    resultsEl.appendChild(card);
  }
}

function renderNotes(items) {
  notesEl.innerHTML = "";
  if (!items.length) {
    notesEl.innerHTML = '<div class="card"><p>No notes saved yet.</p></div>';
    return;
  }

  for (const n of items) {
    const card = document.createElement("div");
    card.className = "card";
    const service = n.service_url ? `<p class="mono">${n.service_url}</p>` : "";
    card.innerHTML = `<h3>${n.title}</h3><p>${n.content}</p>${service}<p class="muted">${n.created_at}</p>`;
    notesEl.appendChild(card);
  }
}

async function loadHealthAndData() {
  renderFallback();
  if (!BACKEND) {
    setStatus(false, "Backend URL missing");
    return;
  }

  try {
    const [health, pulse, trends, notes] = await Promise.all([
      fetchWithTimeout(`${BACKEND}/api/health`),
      fetchWithTimeout(`${BACKEND}/api/pulse`),
      fetchWithTimeout(`${BACKEND}/api/trends`),
      fetchWithTimeout(`${BACKEND}/api/notes`),
    ]);

    setStatus(health.status === "ok", `Backend ${health.status}`);
    renderPulse(pulse);
    renderTrends(trends);
    renderNotes(notes.items || []);
  } catch (err) {
    setStatus(false, `API unavailable (${err.message})`);
  }
}

document.getElementById("search-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const q = document.getElementById("search-input").value.trim();
  if (!q) return;

  if (!BACKEND) {
    searchMetaEl.textContent = "Backend URL not configured.";
    return;
  }

  searchMetaEl.textContent = "Searching...";
  resultsEl.innerHTML = "";
  try {
    const data = await fetchWithTimeout(`${BACKEND}/api/services/search?q=${encodeURIComponent(q)}&k=8`);
    searchMetaEl.textContent = `Found ${data.count} services (source: ${data.source}).`;
    renderSearchResults(data.items || []);
  } catch (err) {
    searchMetaEl.textContent = `Search failed: ${err.message}`;
  }
});

noteForm.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const title = document.getElementById("note-title").value.trim();
  const service_url = document.getElementById("note-service").value.trim();
  const content = document.getElementById("note-content").value.trim();

  const subject = encodeURIComponent(`[x402 Signal] ${title || "New Note"}`);
  const body = encodeURIComponent(`${content}\n\nService: ${service_url || "n/a"}`);
  mailtoLink.href = `mailto:?subject=${subject}&body=${body}`;

  if (!BACKEND) {
    return;
  }

  try {
    await fetchWithTimeout(`${BACKEND}/api/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, service_url, content }),
    });
    document.getElementById("note-content").value = "";
    await loadHealthAndData();
  } catch (err) {
    setStatus(false, `Note save failed (${err.message})`);
  }
});

loadHealthAndData();
