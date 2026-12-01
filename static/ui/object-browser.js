const PAGE_SIZE = 30;

export function createObjectBrowser({ root = document.querySelector("#object-browser"), catalog, onSelect }) {
  if (!root || !catalog || typeof onSelect !== "function") {
    throw new TypeError("Destination search requires a root element, catalog, and onSelect callback");
  }

  const elements = {
    form: root.querySelector("#object-browser-search"),
    query: root.querySelector("#object-browser-query"),
    status: root.querySelector("#object-browser-status"),
    results: root.querySelector("#object-browser-results"),
    more: root.querySelector("#object-browser-more")
  };
  if (Object.values(elements).some((element) => !element)) {
    throw new Error("Destination search markup is incomplete");
  }

  const events = new AbortController();
  let contextId = null;
  let offset = 0;
  let requestId = 0;
  let searchTimer = 0;
  let renderedRecords = new Map();

  root.hidden = false;
  elements.form.addEventListener("submit", (event) => {
    event.preventDefault();
    window.clearTimeout(searchTimer);
    void loadPage(false);
  }, { signal: events.signal });
  elements.query.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => void loadPage(false), 180);
  }, { signal: events.signal });
  elements.more.addEventListener("click", () => void loadPage(true), { signal: events.signal });
  elements.results.addEventListener("click", (event) => {
    const selectButton = event.target.closest("button[data-select-id]");
    const record = selectButton ? renderedRecords.get(selectButton.dataset.selectId) : null;
    if (!record) return;
    onSelect(record);
    elements.query.value = "";
    void loadPage(false);
  }, { signal: events.signal });
  root.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && event.target === elements.query) {
      const firstResult = elements.results.querySelector("[data-select-id]");
      if (firstResult) {
        event.preventDefault();
        firstResult.focus();
      }
    } else if (event.key === "ArrowUp" && event.target.matches("[data-select-id]")) {
      const firstResult = elements.results.querySelector("[data-select-id]");
      if (event.target === firstResult) {
        event.preventDefault();
        elements.query.focus();
      }
    } else if (event.key === "Escape" && elements.query.value) {
      event.preventDefault();
      elements.query.value = "";
      void loadPage(false);
    }
  }, { signal: events.signal });

  void loadPage(false);

  function setContext(parentId) {
    contextId = parentId ?? null;
    elements.query.value = "";
    return loadPage(false);
  }

  async function loadPage(append) {
    const query = elements.query.value.trim();
    const activeRequest = ++requestId;
    if (!append) {
      offset = 0;
      renderedRecords = new Map();
      elements.results.replaceChildren();
    }
    if (!query) {
      elements.more.hidden = true;
      elements.more.disabled = false;
      elements.results.hidden = true;
      setStatus(contextId
        ? "Nearby destinations are listed in the selector. Search within this group."
        : "Choose a destination above or search all objects.");
      return;
    }

    elements.results.hidden = false;
    elements.more.hidden = true;
    elements.more.disabled = true;
    setStatus("Searching destinations…");
    try {
      const options = { limit: PAGE_SIZE, offset };
      if (contextId != null) options.parentId = contextId;
      const page = await catalog.search(query, options);
      if (activeRequest !== requestId) return;
      for (const record of page) {
        if (!record || record.id == null || typeof record.name !== "string") continue;
        renderedRecords.set(String(record.id), record);
        elements.results.append(createResult(record));
      }
      offset += page.length;
      elements.more.hidden = page.length < PAGE_SIZE;
      elements.more.disabled = false;
      setStatus(elements.results.children.length ? "" : "No matching destinations.");
    } catch (error) {
      if (activeRequest === requestId) showError(error);
    }
  }

  function createResult(record) {
    const item = document.createElement("li");
    item.className = "object-browser-entry";
    const select = document.createElement("button");
    select.type = "button";
    select.className = "object-browser-select";
    select.dataset.selectId = String(record.id);
    select.textContent = record.name;
    const kind = document.createElement("span");
    kind.className = "object-browser-kind";
    kind.textContent = typeof record.kind === "string" ? record.kind : "Catalog object";
    item.append(select, kind);
    return item;
  }

  function setStatus(message, isError = false) {
    elements.status.hidden = !message;
    elements.status.textContent = message;
    elements.status.classList.toggle("is-error", isError);
  }

  function showError(error) {
    console.error("Unable to search destinations", error);
    elements.more.disabled = false;
    elements.more.hidden = true;
    setStatus("Destinations could not be loaded. Submit the search to retry.", true);
  }

  return {
    setContext,
    destroy() {
      window.clearTimeout(searchTimer);
      requestId += 1;
      events.abort();
    }
  };
}