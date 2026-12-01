const ILLUSTRATIVE_CAVEAT =
  "No verified global surface map is bundled; render only an explicitly illustrative, smooth neutral surface.";

function illustrative() {
  return Object.freeze({
    status: "illustrative",
    path: null,
    source: null,
    license: null,
    credit: null,
    resolution: null,
    sourceDimensions: null,
    assetDimensions: null,
    projection: null,
    coverage: "No verified global surface map bundled.",
    caveat: ILLUSTRATIVE_CAVEAT
  });
}

function mapped(details) {
  return Object.freeze({
    status: "mapped",
    sourceDimensions: null,
    assetDimensions: null,
    projection: null,
    coverage: "Global texture.",
    ...details
  });
}

const MOON_TEXTURES = new Map([
  ["naif:10", mapped({
    path: "/assets/2k_sun.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture; not a calibrated measurement",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced-color appearance texture; not a measurement of photospheric intensity."
  })],
  ["naif:199", mapped({
    path: "/assets/2k_mercury.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced color and filled areas may be present; not a precision analysis map."
  })],
  ["naif:299", mapped({
    path: "/assets/2k_venus_atmosphere.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced cloud-top appearance texture with filled areas; not a surface map."
  })],
  ["naif:399", mapped({
    path: "/assets/earth-blue-marble.jpg",
    source: "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/",
    license: "See source-specific NASA Earth Observatory terms; no blanket NASA license is implied.",
    credit: "NASA Earth Observatory",
    resolution: "5,400 × 2,700 image; imagery resolution varies by source",
    sourceDimensions: "5,400 × 2,700",
    assetDimensions: "5,400 × 2,700",
    projection: "Equirectangular",
    caveat: "Blue Marble visualization; not a precision or real-time Earth observation."
  })],
  ["naif:499", mapped({
    path: "/assets/2k_mars.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced color and filled areas may be present; not a precision analysis map."
  })],
  ["naif:599", mapped({
    path: "/assets/2k_jupiter.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced-color cloud-top appearance texture; not a map of a solid surface."
  })],
  ["naif:699", mapped({
    path: "/assets/2k_saturn.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced-color cloud-top appearance texture; not a map of a solid surface."
  })],
  ["naif:799", mapped({
    path: "/assets/2k_uranus.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced-color atmospheric appearance texture; not a map of a solid surface."
  })],
  ["naif:899", mapped({
    path: "/assets/2k_neptune.jpg",
    source: "https://www.solarsystemscope.com/textures/",
    license: "CC BY 4.0",
    credit: "Solar System Scope",
    resolution: "2K texture",
    sourceDimensions: "2048 × 1024",
    assetDimensions: "2048 × 1024",
    projection: "Equirectangular",
    caveat: "Enhanced-color atmospheric appearance texture; not a map of a solid surface."
  })],
  ["jpl-sat:301", mapped({
    path: "/assets/moon-lroc-color.jpg",
    source: "https://svs.gsfc.nasa.gov/4720/",
    license: "See NASA SVS source-specific media terms; no blanket NASA license is implied.",
    credit: "NASA Scientific Visualization Studio; visualization by Ernie Wright (USRA)",
    resolution: "2,048 × 1,024 aesthetic mosaic; source resolution varies",
    sourceDimensions: "2,048 × 1,024",
    assetDimensions: "2,048 × 1,024",
    projection: "Equirectangular",
    coverage: "Global LROC mosaic with lower-resolution high-latitude fills.",
    caveat: "Aesthetic global mosaic, not a scientific-analysis map; high-latitude areas use lower-resolution fills."
  })],
  ["jpl-sat:501", mapped({
    path: "/assets/io-usgs-galileo-voyager.jpg",
    source: "https://astrogeology.usgs.gov/search/map/io_galileo_ssi_voyager_color_merged_global_mosaic_1km",
    license: "Public domain; USGS product page identifies no use constraints.",
    credit: "USGS Astrogeology Science Center; Galileo and Voyager",
    resolution: "1 km/pixel source mosaic; bundled JPEG sample is 1,024 × 512",
    sourceDimensions: "Global source dimensions vary; bundled USGS JPEG sample 1,024 × 512",
    assetDimensions: "1,024 × 512",
    projection: "Simple cylindrical; planetocentric, positive-west longitude",
    coverage: "Global sample; coverage and source resolution vary.",
    caveat: "Reduced lossy JPEG sample, not the full-resolution TIFF; color ratios are applied to higher-resolution monochrome imagery from different eras, and poles are interpolated."
  })],
  ["jpl-sat:401", mapped({
    path: "/assets/phobos-usgs-viking.jpg",
    source: "https://astrogeology.usgs.gov/search/map/phobos_viking_global_mosaic_5m",
    license: "Public domain; USGS product page requests author citation.",
    credit: "Phil Stooke/USGS",
    resolution: "5 m/pixel source mosaic; bundled JPEG sample is 1,024 × 512",
    sourceDimensions: "Global source dimensions vary; bundled USGS JPEG sample 1,024 × 512",
    assetDimensions: "1,024 × 512",
    projection: "Simple cylindrical; planetocentric, positive-east longitude",
    coverage: "Global sample; mosaic blends images from multiple spacecraft.",
    caveat: "Reduced lossy JPEG sample, not the full-resolution TIFF; preliminary mosaic uses artistic treatment at opposing-illumination boundaries, and a sphere does not represent Phobos's irregular shape."
  })],
  ["jpl-sat:502", illustrative()],
  ["jpl-sat:503", illustrative()],
  ["jpl-sat:504", illustrative()],
  ["jpl-sat:601", illustrative()],
  ["jpl-sat:602", illustrative()],
  ["jpl-sat:603", mapped({
    path: "/assets/tethys-usgs-cassini.jpg",
    source: "https://astrogeology.usgs.gov/search/map/tethys_cassini_global_mosaic_293m",
    license: "Public domain; USGS product page requests author citation.",
    credit: "T. Roatsch, E. Kersten, A. Hoffmeister, M. Wahlisch; USGS Astrogeology Science Center",
    resolution: "293 m/pixel at the equator (source); 32 pixels per degree",
    sourceDimensions: "11,520 × 5,760",
    assetDimensions: "4,096 × 2,048 JPEG",
    projection: "Equidistant / simple cylindrical",
    coverage: "Global Cassini image mosaic.",
    caveat: "Single-band image mosaic, not topography; source observations have varying coverage and resolution. Derivative downsampled from the source TIFF."
  })],
  ["jpl-sat:604", mapped({
    path: "/assets/dione-usgs-cassini-voyager.jpg",
    source: "https://astrogeology.usgs.gov/search/map/dione_cassini_voyager_global_mosaic_154m",
    license: "Public domain; USGS product page requests author citation.",
    credit: "T. Roatsch, E. Kersten, K.-D. Matz, F. Scholten, C. C. Porco; USGS Astrogeology Science Center; Cassini/Voyager",
    resolution: "154 m/pixel at the equator (source); 64 pixels per degree",
    sourceDimensions: "23,040 × 11,520",
    assetDimensions: "4,096 × 2,048 JPEG",
    projection: "Simple cylindrical / equidistant",
    coverage: "Global Cassini mosaic; Voyager images fill Cassini coverage gaps.",
    caveat: "Single-band image mosaic, not topography; source observations have varying coverage and resolution. Derivative downsampled from the source TIFF."
  })],
  ["jpl-sat:605", mapped({
    path: "/assets/rhea-usgs-cassini-voyager.jpg",
    source: "https://astrogeology.usgs.gov/search/map/rhea_cassini_voyager_global_mosaic_417m",
    license: "Public domain; USGS product page requests author citation.",
    credit: "T. Roatsch, E. Kersten, A. Hoffmeister, M. Wahlisch; USGS Astrogeology Science Center; Cassini/Voyager",
    resolution: "417 m/pixel at the equator (source)",
    sourceDimensions: "11,520 × 5,760",
    assetDimensions: "4,096 × 2,048 JPEG",
    projection: "Equidistant",
    coverage: "Global mosaic, mostly Cassini images; six Voyager images fill north-pole gaps.",
    caveat: "Single-band image mosaic, not topography; variable source resolution and image blur/mismatches are documented. Derivative downsampled from the source TIFF."
  })],
  ["jpl-sat:606", illustrative()],
  ["jpl-sat:608", mapped({
    path: "/assets/iapetus-usgs-cassini-voyager.jpg",
    source: "https://astrogeology.usgs.gov/search/map/iapetus_cassini_voyager_global_mosaic_803m",
    license: "Public domain; USGS product page requests author citation.",
    credit: "T. Roatsch, E. Kersten, K.-D. Matz, F. Scholten, C. C. Porco; USGS Astrogeology Science Center; Cassini/Voyager",
    resolution: "803 m/pixel; 16 pixels per degree (source)",
    sourceDimensions: "5,760 × 2,880",
    assetDimensions: "4,096 × 2,048 JPEG",
    projection: "Simple cylindrical",
    coverage: "Global Cassini mosaic; Voyager images fill the poles.",
    caveat: "Single-band image mosaic, not topography; some territory was imaged using Saturn-reflected light. Derivative downsampled from the source TIFF."
  })],
  ["jpl-sat:701", illustrative()],
  ["jpl-sat:702", illustrative()],
  ["jpl-sat:703", illustrative()],
  ["jpl-sat:704", illustrative()],
  ["jpl-sat:705", illustrative()],
  ["jpl-sat:801", illustrative()],
  ["jpl-sat:402", illustrative()],
  ["jpl-sat:901", illustrative()],
  ["sbdb:20134340", illustrative()],
  ["sbdb:20000001", illustrative()],
  ["sbdb:20000004", illustrative()],
  ["sbdb:1000012", illustrative()]
]);

export function getMoonTexture(id) {
  return MOON_TEXTURES.get(id) ?? null;
}
