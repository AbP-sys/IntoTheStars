# Solar System Scope Texture Attribution

The following bundled assets are from the Solar System Scope Solar Textures pack:

- `2k_sun.jpg`
- `2k_mercury.jpg`
- `2k_venus_atmosphere.jpg`
- `2k_mars.jpg`
- `2k_jupiter.jpg`
- `2k_saturn.jpg`
- `2k_saturn_ring_alpha.png`
- `2k_uranus.jpg`
- `2k_neptune.jpg`
- `2k_stars_milky_way.jpg`

Source: [Solar System Scope Solar Textures](https://www.solarsystemscope.com/textures/)

License: [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)

Credit: Solar System Scope. The listed files are bundled without modification. The publisher notes that some planetary areas are filled where source mapping is unavailable and that texture colors may be more saturated than photographs. The Milky Way image is an illustrative panorama, not a star catalog.

## ESO Milky Way Panorama

- `milky-way-panorama.jpg`
- `milky-way-panorama-1.jpg` (preferred scene filename)
- Source image: [ESO image eso0932a](https://www.eso.org/public/images/eso0932a/)
- Download: [Large JPEG](https://cdn.eso.org/images/large/eso0932a.jpg), listed by ESO as 7.8 MB. The bundled JPEG decodes at 6000 x 3000 pixels.
- Credit: ESO/S. Brunier
- License: [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/), under [ESO's image usage terms](https://www.eso.org/public/copyright/). ESO's general terms apply unless an item is specifically noted otherwise; the image page lists no exception. The complete credit must be clear and visible to users.
- Both bundled JPEGs are 6000 x 3000 all-sky photographic panoramas sourced from this ESO image and are unmodified. They are illustrative sky scenery, not a star catalog or precision astrometric map.

## USGS Moon Mosaics

- `io-usgs-galileo-voyager.jpg`: [Io Galileo SSI / Voyager Color Merged Global Mosaic 1km](https://astrogeology.usgs.gov/search/map/io_galileo_ssi_voyager_color_merged_global_mosaic_1km), credit USGS Astrogeology Science Center, Galileo and Voyager. The USGS item identifies the product as public domain with no use constraints. The bundled file is its [1024-pixel JPEG sample](https://astrogeology.usgs.gov/ckan/dataset/f6924861-ce9c-490d-8a4b-7812a20f2de5/resource/a9fab679-8081-4144-9f58-45848836c8f5/download/full.jpg), copied without modification; USGS does not specify the sample's processing on the item page. It is a lossy 1024 x 512 rendering, not the full-resolution 1 km/pixel scientific TIFF. The color is derived from Galileo color ratios applied to higher-resolution monochrome imagery from different eras, and the poles are interpolated. The source is simple cylindrical, planetocentric, positive-west longitude, -180 to 180 degrees. Coverage and resolution vary; this is not a current or precision surface map.
- `phobos-usgs-viking.jpg`: [Phobos Viking Global Mosaic 5m](https://astrogeology.usgs.gov/search/map/phobos_viking_global_mosaic_5m), credit Phil Stooke/USGS. The USGS item identifies the product as public domain and requests citation of the author. The bundled file is its [1024-pixel JPEG sample](https://astrogeology.usgs.gov/ckan/dataset/85290c2c-7524-44ba-9251-61ea69fcd9dd/resource/876ae3aa-ac7b-434c-86f4-a2e50cc9826d/download/phobos_viking_mosaic_dlrcontrol_1024.jpg), copied without modification; USGS does not specify the sample's processing on the item page. It is a lossy 1024 x 512 rendering, not the full-resolution 5 m/pixel scientific TIFF. The preliminary mosaic incorporates images from multiple spacecraft and artistic treatment where opposing illumination meets. The source is simple cylindrical, planetocentric, positive-east longitude, -180 to 180 degrees; a spherical texture does not reproduce Phobos's irregular shape.

Titan has no bundled map: rights for the proposed Cassini ISS item have not been independently verified. Rendering should use the existing fallback.

## Saturnian Moon Map Derivatives

These four derivatives were created from the full-size USGS Astrogeology source TIFFs with ImageMagick. The TIFFs are not bundled. Derivatives preserve the source's grayscale, equirectangular image data and global coverage; they were resized to no more than 4,096 pixels on the long edge and encoded as JPEG (quality 88). They are single-band image mosaics, not topographic models or elevation maps. USGS source product pages identify the products as public domain and request citation of the authors; source-specific citations and technical context are given below.

- `rhea-usgs-cassini-voyager.jpg` — 4,096 × 2,048 JPEG (1,615,826 bytes; approximately 1.54 MiB), from [Rhea Cassini–Voyager Global Mosaic 417 m](https://astrogeology.usgs.gov/search/map/rhea_cassini_voyager_global_mosaic_417m). Source TIFF: 11,520 × 5,760; 417 m/pixel; equidistant projection. Credit: T. Roatsch, E. Kersten, A. Hoffmeister, M. Wahlisch; USGS Astrogeology Science Center; Cassini/Voyager. Mostly Cassini imagery; six Voyager images fill north-pole gaps. Source documents image blur and mismatches from differing resolutions.
- `iapetus-usgs-cassini-voyager.jpg` — 4,096 × 2,048 JPEG (1,715,098 bytes; approximately 1.64 MiB), from [Iapetus Cassini–Voyager Global Mosaic](https://astrogeology.usgs.gov/search/map/iapetus_cassini_voyager_global_mosaic_803m). Source TIFF: 5,760 × 2,880; product page specifies 803 m/pixel and 16 pixels per degree; simple cylindrical projection. Credit: T. Roatsch et al. (2016), USGS Astrogeology Science Center; Cassini/Voyager. Voyager images fill the poles; some Cassini coverage uses Saturn-reflected light. The source TIFF filename says `783m`, while the product page says 803 m/pixel; the derivative metadata follows the product page, preserving this source-file discrepancy.
- `dione-usgs-cassini-voyager.jpg` — 4,096 × 2,048 JPEG (2,514,999 bytes; approximately 2.40 MiB), from [Dione Cassini–Voyager Global Mosaic 154 m](https://astrogeology.usgs.gov/search/map/dione_cassini_voyager_global_mosaic_154m). Source TIFF: 23,040 × 11,520; 154 m/pixel at the equator and 64 pixels per degree; simple cylindrical/equidistant projection. Credit: T. Roatsch, E. Kersten, K.-D. Matz, F. Scholten, C. C. Porco; USGS Astrogeology Science Center; Cassini/Voyager. Voyager images fill gaps in Cassini coverage.
- `tethys-usgs-cassini.jpg` — 4,096 × 2,048 JPEG (2,095,808 bytes; approximately 2.00 MiB), from [Tethys Cassini Global Mosaic 293 m](https://astrogeology.usgs.gov/search/map/tethys_cassini_global_mosaic_293m). Source TIFF: 11,520 × 5,760; 293 m/pixel at the equator and 32 pixels per degree; equidistant/simple cylindrical projection. Credit: T. Roatsch, E. Kersten, A. Hoffmeister, M. Wahlisch; USGS Astrogeology Science Center; Cassini.

The displayed images are derivatives, not unmodified source files; JPEG encoding is lossy. Resolution above describes the source mosaic, not the reduced runtime image's physical sampling. These maps visualize spacecraft image coverage and illumination, and should not be interpreted as measured topography.

The other newly listed bodies without a rights-verified global map are explicitly marked `illustrative` in `static/data/moon-textures.js`. Their fallback is a smooth neutral sphere, not an invented surface map. Triton's mosaic and the proposed Mimas airbrush-relief asset remain unbundled pending asset-specific file and rights confirmation.
