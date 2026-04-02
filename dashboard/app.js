// Product & Market Intelligence Newsroom dashboard runtime.
// Data is fetched directly from the Google Apps Script JSON endpoint,
// then rendered into the existing single-page layout.
(function () {
  const DATA_ENDPOINT =
    "https://script.google.com/macros/s/AKfycbx9sxLdTODx8t6gydyEzCYDXegCxd9YuT1NaddnqoKO06zym3G17aonhnKQlxp6vwTE/exec";
  const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;
  const MARKETS = ["All", "US", "Europe", "Middle East"];
  const TIME_WINDOWS = [
    { id: "30D", label: "30D", key: "recent_30d" },
    { id: "60D", label: "60D", key: "recent_60d" },
  ];

  const state = {
    datasets: {
      recent_30d: [],
      recent_60d: [],
    },
    timeWindow: "30D",
    market: "All",
    selectedEventId: null,
    lastUpdated: "",
    isLoading: true,
  };

  const elements = {
    title: document.querySelector("#dashboard-title"),
    lastUpdated: document.querySelector("#last-updated"),
    activeWindow: document.querySelector("#active-window"),
    activeMarket: document.querySelector("#active-market"),
    visibleEventCount: document.querySelector("#visible-event-count"),
    feedUpdated: document.querySelector("#feed-updated"),
    timeControls: document.querySelector("#time-window-controls"),
    marketControls: document.querySelector("#market-controls"),
    feedList: document.querySelector("#feed-list"),
    emptyState: document.querySelector("#empty-state"),
    detailTitle: document.querySelector("#detail-title"),
    detailContent: document.querySelector("#detail-content"),
  };

  // Initial load plus scheduled client-side refresh every 12 hours.
  initialize();
  window.setInterval(() => {
    fetchDashboardData({ preserveSelection: true });
  }, REFRESH_INTERVAL_MS);

  async function initialize() {
    renderLoadingState();
    await fetchDashboardData({ preserveSelection: false });
  }

  // Fetch the Google Sheet JSON payload and normalize it into 30D / 60D datasets.
  async function fetchDashboardData({ preserveSelection }) {
    try {
      const response = await fetch(DATA_ENDPOINT, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Dashboard request failed with status ${response.status}.`);
      }

      const payload = await response.json();
      state.datasets.recent_30d = sortEvents(payload.recent_30d || []);
      state.datasets.recent_60d = sortEvents(payload.recent_60d || []);
      state.lastUpdated = deriveLastUpdated(state.datasets) || new Date().toISOString();
      state.isLoading = false;

      if (!preserveSelection) {
        state.selectedEventId = null;
      }

      render();
    } catch (error) {
      state.isLoading = false;
      renderLoadError(error);
    }
  }

  function sortEvents(events) {
    return [...events].sort((left, right) => {
      const publishDelta = toTimestamp(right.source_publish_date) - toTimestamp(left.source_publish_date);
      if (publishDelta !== 0) {
        return publishDelta;
      }

      return toTimestamp(right.last_update_date) - toTimestamp(left.last_update_date);
    });
  }

  // CHANGE: support Excel serial dates from Google Sheet exports in addition to normal date strings.
  function parseDateValue(value) {
    if (value === null || value === undefined || value === "") {
      return null;
    }

    if (typeof value === "number" && Number.isFinite(value)) {
      const excelEpoch = new Date(Date.UTC(1899, 11, 30));
      return new Date(excelEpoch.getTime() + value * 24 * 60 * 60 * 1000);
    }

    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) {
        return null;
      }

      const numericValue = Number(trimmed);
      if (!Number.isNaN(numericValue) && Number.isFinite(numericValue)) {
        const excelEpoch = new Date(Date.UTC(1899, 11, 30));
        return new Date(excelEpoch.getTime() + numericValue * 24 * 60 * 60 * 1000);
      }

      const parsed = Date.parse(trimmed);
      if (!Number.isNaN(parsed)) {
        return new Date(parsed);
      }
    }

    return null;
  }

  function toTimestamp(value) {
    const date = parseDateValue(value);
    return date ? date.getTime() : 0;
  }

  function deriveLastUpdated(datasets) {
    const candidates = [
      ...datasets.recent_30d.map((row) => row.last_update_date || ""),
      ...datasets.recent_60d.map((row) => row.last_update_date || ""),
    ].filter(Boolean);

    if (!candidates.length) {
      return "";
    }

    return candidates.sort((left, right) => toTimestamp(right) - toTimestamp(left))[0];
  }

  function formatDate(value) {
    const parsed = parseDateValue(value);
    if (!parsed) {
      return value ? String(value) : "Unknown";
    }

    return new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(parsed);
  }

  function formatDateTime(value) {
    const parsed = parseDateValue(value);
    if (!parsed) {
      return value ? String(value) : "Unknown";
    }

    return new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(parsed);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildControls(container, options, activeValue, onSelect) {
    container.innerHTML = "";

    options.forEach((option) => {
      const value = option.id || option;
      const button = document.createElement("button");
      button.type = "button";
      button.className = `control-button${value === activeValue ? " is-active" : ""}`;
      button.textContent = option.label || option;
      button.addEventListener("click", () => onSelect(value));
      container.appendChild(button);
    });
  }

  function getActiveRows() {
    const datasetKey = TIME_WINDOWS.find((item) => item.id === state.timeWindow)?.key || "recent_30d";
    const rows = Array.isArray(state.datasets[datasetKey]) ? state.datasets[datasetKey] : [];

    return rows.filter((row) => {
      if (state.market === "All") {
        return true;
      }

      return String(row.market || "")
        .split(";")
        .map((part) => part.trim())
        .includes(state.market);
    });
  }

  function syncSelection(rows) {
    if (!rows.length) {
      state.selectedEventId = null;
      return null;
    }

    const selected = rows.find((row) => row.event_id === state.selectedEventId);
    if (selected) {
      return selected;
    }

    state.selectedEventId = rows[0].event_id;
    return rows[0];
  }

  function buildFeedItem(row, isActive) {
    const article = document.createElement("article");
    article.className = `feed-item${isActive ? " is-active" : ""}`;
    article.tabIndex = 0;
    article.setAttribute("role", "button");
    article.setAttribute("aria-pressed", isActive ? "true" : "false");
    article.addEventListener("click", () => {
      state.selectedEventId = row.event_id;
      render();
    });
    article.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        state.selectedEventId = row.event_id;
        render();
      }
    });

    article.innerHTML = `
      <p class="feed-date">${escapeHtml(formatDate(row.source_publish_date))}</p>
      <p class="feed-card-topline">${escapeHtml(row.brand || "Unknown brand")} | ${escapeHtml(row.model || "Unknown model")}</p>
      <h3 class="feed-card-title">${escapeHtml(row.headline || "Untitled event")}</h3>
      <p class="feed-card-meta">${escapeHtml(row.event_type || "Unknown event type")} | ${escapeHtml(row.market || "Unknown market")}</p>
    `;

    return article;
  }

  function renderLoadingState() {
    elements.title.textContent = "Product & Market Intelligence Newsroom";
    elements.lastUpdated.textContent = "Updated -";
    elements.feedUpdated.textContent = "Loading data...";
    elements.feedList.innerHTML = "";
    elements.emptyState.classList.remove("hidden");
    elements.emptyState.textContent = "Loading dashboard data...";
    elements.detailTitle.textContent = "Loading";
    elements.detailContent.innerHTML = `
      <p class="detail-placeholder">
        Fetching the latest newsroom events from Google Sheets.
      </p>
    `;
  }

  function renderLoadError(error) {
    elements.feedList.innerHTML = "";
    elements.emptyState.classList.remove("hidden");
    elements.emptyState.textContent = "Unable to load dashboard data.";
    elements.detailTitle.textContent = "Data unavailable";
    elements.detailContent.innerHTML = `
      <p class="detail-placeholder">${escapeHtml(error.message || "Unknown error")}</p>
    `;
  }

  // CHANGE: allow Source rows to opt into normal weight and source-specific styling without affecting other detail rows.
  function buildDetailRow(label, value, options = {}) {
    const classNames = ["detail-row"];
    if (options.plain) {
      classNames.push("is-plain");
    }
    if (options.source) {
      classNames.push("is-source");
    }
    return `
      <div class="${classNames.join(" ")}">
        <span>${escapeHtml(label)}</span>
        <strong>${escapeHtml(value || "Unknown")}</strong>
      </div>
    `;
  }

  function renderDetail(row) {
    if (!row) {
      elements.detailTitle.textContent = "Select an event";
      elements.detailContent.innerHTML = `
        <p class="detail-placeholder">
          Choose an event from the feed to inspect the validated record.
        </p>
      `;
      return;
    }

    elements.detailTitle.textContent = "Event Detail";
    elements.detailContent.innerHTML = `
      <div class="detail-stack">
        <section class="detail-group">
          <h3>Summary</h3>
          <p class="detail-body">${escapeHtml(row.summary || "No summary available.")}</p>
        </section>

        <section class="detail-group">
          <h3>Key Change</h3>
          <p class="detail-body">${escapeHtml(row.key_change || "Unknown")}</p>
        </section>

        <section class="detail-group">
          <h3>Analyst Note</h3>
          <p class="detail-body">${escapeHtml(row.analyst_note || "No analyst note available.")}</p>
        </section>

        <section class="detail-group">
          <h3>Source</h3>
          <div class="detail-kv">
            ${buildDetailRow("Source Name", row.source_name, { plain: true, source: true })}
            ${buildDetailRow("Source Publish Date", formatDate(row.source_publish_date), { plain: true, source: true })}
            <div class="detail-row is-source">
              <span>Source URL</span>
              ${row.source_url ? `<a class="detail-link" href="${escapeHtml(row.source_url)}" target="_blank" rel="noreferrer">${escapeHtml(row.source_url)}</a>` : '<p class="detail-body">Source URL unavailable.</p>'}
            </div>
          </div>
        </section>

        <div class="detail-filler" aria-hidden="true"></div>
      </div>
    `;
  }

  // Main render pass: apply filters, sync selection, and paint the UI.
  function render() {
    if (state.isLoading) {
      renderLoadingState();
      return;
    }

    const rows = getActiveRows();
    const selectedRow = syncSelection(rows);

    elements.title.textContent = "Product & Market Intelligence Newsroom";
    elements.lastUpdated.textContent = `Updated ${formatDateTime(state.lastUpdated)}`;
    elements.feedUpdated.textContent = `Updated ${formatDateTime(state.lastUpdated)}`;
    elements.activeWindow.textContent = state.timeWindow;
    elements.activeMarket.textContent = state.market;
    elements.visibleEventCount.textContent = rows.length;

    buildControls(elements.timeControls, TIME_WINDOWS, state.timeWindow, (value) => {
      state.timeWindow = value;
      state.selectedEventId = null;
      render();
    });

    buildControls(elements.marketControls, MARKETS, state.market, (value) => {
      state.market = value;
      state.selectedEventId = null;
      render();
    });

    elements.feedList.innerHTML = "";
    rows.forEach((row) => {
      elements.feedList.appendChild(buildFeedItem(row, row.event_id === state.selectedEventId));
    });
    elements.emptyState.classList.toggle("hidden", rows.length > 0);

    renderDetail(selectedRow);
  }
})();
