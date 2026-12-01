const DEFAULT_DATA_URL = new URL("./explorable-bodies.json", import.meta.url);
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

export function createCatalog({ dataUrl = DEFAULT_DATA_URL, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("A fetch implementation is required");
  }

  let recordsPromise;
  let indexPromise;

  async function loadRecords() {
    if (!recordsPromise) {
      let promise;
      promise = (async () => {
        const response = await fetchImpl(dataUrl);
        if (!response.ok) {
          throw new Error(`Catalog request failed (${response.status}): ${dataUrl}`);
        }
        const dataset = await response.json();
        if (dataset?.schemaVersion !== 1 || !Array.isArray(dataset.bodies)) {
          throw new Error("The curated body catalog has an unsupported schema");
        }
        if (dataset.bodies.length > MAX_LIMIT) {
          throw new Error(`The curated body catalog exceeds the ${MAX_LIMIT}-record limit`);
        }
        return dataset;
      })().catch((error) => {
        if (recordsPromise === promise) recordsPromise = undefined;
        throw error;
      });
      recordsPromise = promise;
    }
    return recordsPromise;
  }

  async function loadIndex() {
    if (!indexPromise) {
      indexPromise = loadRecords().then((dataset) => {
        const byId = new Map();
        for (const record of dataset.bodies) {
          if (!record || typeof record.id !== "string" || typeof record.name !== "string") {
            throw new Error("Every curated body must have a stable ID and name");
          }
          if (byId.has(record.id)) throw new Error(`Duplicate curated body ID: ${record.id}`);
          byId.set(record.id, record);
        }
        return { dataset, records: [...byId.values()], byId };
      }).catch((error) => {
        indexPromise = undefined;
        throw error;
      });
    }
    return indexPromise;
  }

  async function get(id) {
    if (typeof id !== "string" || id.length === 0) return null;
    const { byId } = await loadIndex();
    return byId.get(id) ?? null;
  }

  async function getChildren(parentId, options = {}) {
    const { limit, offset } = normalizePageOptions(options);
    if (typeof parentId !== "string" || parentId.length === 0 || limit === 0) return [];
    const { records } = await loadIndex();
    return records
      .filter((record) => record.parentId === parentId)
      .sort(compareNames)
      .slice(offset, offset + limit);
  }

  async function search(query, options = {}) {
    const { limit, offset } = normalizePageOptions(options);
    const normalizedQuery = typeof query === "string" ? query.trim().toLowerCase() : "";
    if (!normalizedQuery || limit === 0) return [];
    const { records } = await loadIndex();
    return records
      .filter((record) => {
        if (options.parentId && record.parentId !== options.parentId) return false;
        const searchableText = `${record.id} ${record.name} ${record.kind ?? ""} ${record.classification ?? ""}`
          .toLowerCase();
        return searchableText.includes(normalizedQuery);
      })
      .sort((left, right) => compareSearchMatches(left, right, normalizedQuery))
      .slice(offset, offset + limit);
  }

  async function getMajorBodies() {
    const { dataset, byId } = await loadIndex();
    return (dataset.majorBodyIds ?? []).map((id) => byId.get(id)).filter(Boolean);
  }

  return { get, getChildren, search, getMajorBodies };
}

function normalizePageOptions({ limit = DEFAULT_LIMIT, offset = 0 } = {}) {
  if (!Number.isInteger(limit) || limit < 0 || limit > MAX_LIMIT) {
    throw new RangeError(`limit must be an integer from 0 to ${MAX_LIMIT}`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError("offset must be a non-negative integer");
  }
  return { limit, offset };
}

function compareNames(left, right) {
  return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
}

function compareSearchMatches(left, right, normalizedQuery) {
  const leftName = left.name.toLowerCase();
  const rightName = right.name.toLowerCase();
  const leftRank = leftName.startsWith(normalizedQuery) ? 0 : 1;
  const rightRank = rightName.startsWith(normalizedQuery) ? 0 : 1;
  return leftRank - rightRank || compareNames(left, right);
}

const defaultCatalog = createCatalog();

export const get = (...args) => defaultCatalog.get(...args);
export const getChildren = (...args) => defaultCatalog.getChildren(...args);
export const search = (...args) => defaultCatalog.search(...args);
export const getMajorBodies = (...args) => defaultCatalog.getMajorBodies(...args);
