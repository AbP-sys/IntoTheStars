import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("close-approach facts omit technical position and surface metadata and format distances", async () => {
  const saved = new Map();
  const replaceGlobal = (name, value) => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  class Element {
    constructor() {
      this.children = [];
      this.hidden = false;
      this.textContent = "";
      this.attributes = new Map();
      this.classList = { add() {}, remove() {} };
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes.set(name, value); }
  }
  const elements = new Map();
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
    createElement() { return new Element(); },
    createTextNode(text) { return { textContent: text }; }
  };
  replaceGlobal("document", document);
  replaceGlobal("window", {
    clearTimeout() {},
    setTimeout() { return 1; },
    matchMedia() { return { matches: true }; }
  });
  replaceGlobal("requestAnimationFrame", (callback) => callback());
  try {
    const source = (await readFile(new URL("../../static/ui/body-facts.js", import.meta.url), "utf8"))
      .replace(/^import .*;\n/gm, "");
    const prefix = "const DESTINATION_FACTS = {};\n";
    const { createBodyFactsPanel } = await import(`data:text/javascript;base64,${Buffer.from(prefix + source).toString("base64")}`);
    const facts = createBodyFactsPanel();
    const record = (id, name, orbitKm = 384400, classification) => {
      const catalogRecord = {
        id,
        name,
        kind: "natural satellite",
        classification,
        parentId: "naif:699",
        radiusKm: 1000,
        source: "https://ssd.jpl.nasa.gov",
        positionSnapshot: {
          epochTdbJD: 2461354.5,
          timeScale: "TDB",
          referenceFrame: "ICRF",
          originId: "naif:10",
          sourceUrl: "https://ssd.jpl.nasa.gov/api/horizons.api"
        }
      };
      return {
        ...catalogRecord,
        catalogRecord,
        radiusKm: 1000,
        distanceReferenceName: "Saturn",
        orbitKm,
        positionQuality: "jpl-horizons-snapshot"
      };
    };
    const textOfFacts = () => elements.get("#facts-list").children
      .map((row) => row.children.map((child) => child.textContent).join(" "))
      .join("\n");

    facts.show(record("jpl-sat:606", "Titan"));
    let rows = textOfFacts();
    assert.match(rows, /Classification natural satellite/i);
    assert.match(rows, /Mean radius 1,000 km/);
    assert.match(rows, /Distance from Saturn 384,400 km/);
    assert.doesNotMatch(rows, /Position quality|Position snapshot|Rendered surface|JPL Horizons|Illustrative smooth surface/);

    facts.show(record("jpl-sat:604", "Dione", 1_234_567));
    rows = textOfFacts();
    assert.match(rows, /Distance from Saturn 1\.2 million km/);
    assert.doesNotMatch(rows, /Position quality|Position snapshot|Rendered surface/);

    facts.show(record("naif:199", "Mercury", 57_900_000, "Terrestrial planet"));
    assert.match(textOfFacts(), /Classification Terrestrial planet/);
    facts.show(record("naif:599", "Jupiter", 778_500_000, "Gas giant"));
    assert.match(textOfFacts(), /Classification Gas giant/);
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
