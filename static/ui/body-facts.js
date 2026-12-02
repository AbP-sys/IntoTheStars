import { DESTINATION_FACTS } from "/data/planet-facts.js";

export function createBodyFactsPanel() {
  const panel = document.querySelector("#body-facts");
  const title = document.querySelector("#facts-title");
  const factsList = document.querySelector("#facts-list");
  const scienceClaim = document.querySelector("#science-claim");
  const historyClaim = document.querySelector("#history-claim");
  const universe = document.querySelector(".universe");
  let hideTimer = 0;
  let sequenceTimer = 0;
  let sequenceId = 0;
  let bodyId = null;

  function show(body) {
    window.clearTimeout(hideTimer);
    cancelSequence();
    bodyId = body.id;
    render(body);
    panel.hidden = false;
    panel.setAttribute("aria-hidden", "false");
    panel.classList.remove("is-visible");
    universe.classList.add("has-body-facts");
    const activeSequence = sequenceId;
    requestAnimationFrame(() => {
      if (sequenceId !== activeSequence || bodyId !== body.id) return;
      panel.classList.add("is-visible");
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        revealAll();
        return;
      }
      sequenceTimer = window.setTimeout(() => {
        if (sequenceId !== activeSequence) return;
        factsList.classList.add("is-revealed");
        typeClaim(renderedClaims[0], () => typeClaim(renderedClaims[1], null, activeSequence), activeSequence);
      }, 1200);
    });
  }

  function hide() {
    if (panel.hidden && !bodyId) return;
    window.clearTimeout(hideTimer);
    cancelSequence();
    panel.classList.remove("is-visible");
    panel.setAttribute("aria-hidden", "true");
    universe.classList.remove("has-body-facts");
    bodyId = null;
    hideTimer = window.setTimeout(() => {
      if (!bodyId) panel.hidden = true;
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 20 : 460);
  }

  let renderedClaims = [];

  function render(body) {
    title.textContent = body.name;
    factsList.classList.remove("is-revealed");
    factsList.replaceChildren();
    const rows = body.isRegion
      ? [
          ["Schematic radial extent", `${body.innerAU.toFixed(2)}–${body.outerAU.toFixed(2)} AU from Sun`],
          ["Schematic thickness", `±${(body.thicknessAU / 2).toFixed(2)} AU`],
          ["REPRESENTATION", "Illustrative particle distribution"]
        ]
      : body.catalogRecord
        ? renderCatalogRows(body)
      : [
          ["Classification", body.classification ?? body.kind],
          ["Mean radius", `${body.radiusKm.toLocaleString("en-US")} km`],
          [body.id === "sun" ? "System position" : body.parentId
            ? `Mean orbital distance from ${body.distanceReferenceName ?? "parent"}`
            : "Mean distance from Sun",
          body.id === "sun" ? "Center" : Number.isFinite(body.orbitKm)
            ? `${(body.orbitKm / 1000000).toLocaleString("en-US", { maximumFractionDigits: 1 })} million km`
            : "ORBITAL DISTANCE UNAVAILABLE"]
        ];
    for (const [label, value] of rows) {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const definition = document.createElement("dd");
      term.textContent = label;
      definition.textContent = value;
      row.append(term, definition);
      factsList.append(row);
    }

    const curatedFacts = DESTINATION_FACTS[body.id];
    if (!curatedFacts && body.catalogRecord) {
      const record = body.catalogRecord;
      const source = getValidSource(record.source);
      const metadata = record.classification ?? record.kind;
      renderedClaims = [
        renderClaim(
          scienceClaim,
          source ? { text: metadata ? `Catalog metadata: ${metadata}.` : "Catalog record for this object.", source } : null,
          "catalog metadata",
          body.name,
          "Catalog metadata unavailable."
        ),
        renderClaim(historyClaim, null, "history", body.name, "Curated history unavailable.")
      ];
    } else {
      renderedClaims = [
        renderClaim(scienceClaim, chooseClaim(curatedFacts?.science), "science", body.name),
        renderClaim(historyClaim, chooseClaim(curatedFacts?.history), "history", body.name)
      ];
    }
  }

  function renderCatalogRows(body) {
    const record = body.catalogRecord;
    const classification = body.classification ?? record.classification ?? body.kind ?? record.kind ?? "Unknown";
    const radius = body.radiusIsFallback
      ? "SIZE UNAVAILABLE · DISPLAY SCALE FALLBACK"
      : Number.isFinite(body.radiusKm)
        ? `${body.radiusKm.toLocaleString("en-US")} km`
        : "SIZE UNAVAILABLE";
    const parentId = body.parentId ?? record.parentId;
    const distanceReference = body.distanceReferenceName ?? parentId;
    const distanceLabel = distanceReference ? `Distance from ${distanceReference}` : "Distance from parent";
    return [
      ["Classification", classification],
      ["Mean radius", radius],
      [distanceLabel, formatDistanceKm(body.orbitKm)]
    ];
  }

  function renderClaim(container, claim, category, bodyName, unavailableText = "Curated claim unavailable.") {
    container.replaceChildren();
    container.hidden = true;
    if (!claim || typeof claim.text !== "string" || typeof claim.source !== "string") {
      const textNode = document.createTextNode(unavailableText);
      container.append(textNode);
      return { container, textNode, text: unavailableText };
    }

    const textNode = document.createTextNode("");
    const sourceLink = document.createElement("a");
    sourceLink.href = claim.source;
    sourceLink.target = "_blank";
    sourceLink.rel = "noopener noreferrer";
    sourceLink.className = "claim-source";
    sourceLink.textContent = "SOURCE ↗";
    sourceLink.setAttribute("aria-label", `Source for ${category} claim about ${bodyName}`);
    container.append(textNode, document.createTextNode(" "), sourceLink);
    return { container, textNode, text: claim.text };
  }

  function getValidSource(source) {
    if (typeof source !== "string") return null;
    try {
      const url = new URL(source);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  function typeClaim(claim, next, activeSequence) {
    if (!claim || sequenceId !== activeSequence) return;
    claim.container.hidden = false;
    const characters = Array.from(claim.text);
    let index = 0;
    const typeNext = () => {
      if (sequenceId !== activeSequence) return;
      if (index >= characters.length) {
        sequenceTimer = next ? window.setTimeout(next, 180) : 0;
        return;
      }
      claim.textNode.textContent += characters[index];
      index += 1;
      sequenceTimer = window.setTimeout(typeNext, 18);
    };
    typeNext();
  }

  function revealAll() {
    factsList.classList.add("is-revealed");
    for (const claim of renderedClaims) {
      claim.container.hidden = false;
      claim.textNode.textContent = claim.text;
    }
  }

  function cancelSequence() {
    window.clearTimeout(sequenceTimer);
    sequenceTimer = 0;
    sequenceId += 1;
  }

  return {
    show,
    hide,
    get currentBodyId() {
      return bodyId;
    }
  };
}

function formatDistanceKm(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return "Distance unavailable";
  if (distanceKm >= 1_000_000_000) {
    return `${(distanceKm / 1_000_000_000).toLocaleString("en-US", { maximumFractionDigits: 1 })} billion km`;
  }
  if (distanceKm >= 1_000_000) {
    return `${(distanceKm / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 1 })} million km`;
  }
  return `${Math.round(distanceKm).toLocaleString("en-US")} km`;
}

function chooseClaim(claims) {
  return Array.isArray(claims) && claims.length > 0
    ? claims[Math.floor(Math.random() * claims.length)]
    : null;
}