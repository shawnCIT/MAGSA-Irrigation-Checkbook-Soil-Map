# MAGSA Irrigation Checkbook – Soil Map

A static web map for the **MAGSA Irrigation Checkbook** project (McMullin Area GSA). Click a field to see:

- **Crop** from DWR Statewide Crop Mapping 2024 (provisional, Land IQ), with a dropdown to change it. The crop sets the
  root depth (crop table from [shawnCIT/crop-data](https://github.com/shawnCIT/crop-data), the same values as the
  Checkbook workbooks).
- **Soils in the field** from USDA-NRCS SSURGO: each soil's share of the field, the root zone (the crop's full root
  depth, stopped by a hardpan or compacted layer unless the field was ripped), the **water held** in that root zone,
  and the amount the crop can use before irrigating (MAD). The main soil (50% or more of the field) is marked ★.
- **Soil layers** (link under each soil): layer-by-layer table from the soil survey (depth, texture, available water
  in/ft, sand/silt/clay, organic matter, bulk density, Ksat, EC, SAR, pH, CaCO3, gypsum, CEC), with layers marked
  saline (EC 4 dS/m or more) or sodic (SAR 13 or more), and a CSV download of every layer of every soil in the field
  (also water content at 1/10, 1/3 and 15 bar and at saturation, and rock fragments).
- **Restrictive layers**: hardpan, compacted layer, claypan or layered soil, with the USDA kind.
- **Fields with different soils**: a note when a soil holds much less water than the main soil, with the choices for
  one irrigation schedule.
- **In your Irrigation Checkbook**: the soil texture to choose on the Questions tab, and the checkbook's value next to
  the soil survey's.

There is no server: the page reads the files in `data/`. Changes a visitor makes (crop, ripped) are kept only in their
browser. Used in the related video "How much water your soil holds" (Checkbook-Videos, `x5_soil`).

## Files

| Path | What it is |
|---|---|
| `index.html`, `app.js`, `style.css` | The map page |
| `lib/` | MapLibre GL JS 4.7.1 (BSD-3 license), bundled so the page does not depend on a CDN |
| `data/fields.geojson` | 2,227 fields with the DWR crop, planting year and soil map units (% of field) |
| `data/soil_units.json`, `data/soil_polys.geojson` | SSURGO map-unit properties and polygons |
| `data/soil_layers.json` | SSURGO soil layers (horizons) of the main soil of each map unit (`scripts/fetch_layers.py`) |
| `data/gsa.geojson` | McMullin Area GSA boundary (DWR) |
| `data/kc_table.json`, `data/soil_textures.json` | Copies of the crop table and soil texture table from shawnCIT/crop-data (weekly job) |
| `scripts/` | `sync_tables.py` (weekly job); `fetch_crops.py`, `fetch_soils.py`, `fetch_layers.py`, `sda.py`, `prep_fields.py` rebuild the fields and soils when a new DWR crop map comes out |
| `.github/workflows/update-tables.yml` | Weekly copy of the two tables (Mondays), or run by hand from the Actions tab |

## Deploy on Vercel (one time)

1. On vercel.com: **Add New → Project → Import** this GitHub repository.
2. Framework preset: **Other**. No build command, no output directory (the repository root is the site).
3. Deploy. Every push (including the weekly table update) redeploys the site.

## When a new DWR crop map comes out

The field and soil builders come from the McMullin Area GSA crop, soil and ET map (shawnCIT/MAGSA-ET-Map) and need
Python with `scripts/requirements.txt`. Rebuild `data/fields.geojson` with `fetch_crops.py` and `prep_fields.py`,
and the soils with `fetch_soils.py` (then `python scripts/fetch_layers.py data/soil_units.json data/soil_layers.json`) if the field boundaries change; then commit the new files in `data/`.

## Sources

Fields and crops: DWR Statewide Crop Mapping (Land IQ). Soils: USDA-NRCS SSURGO via Soil Data Access. Crop root depths,
MAD and soil textures: shawnCIT/crop-data (FAO-56, 2025 revision, and UC sources). Values are estimates for planning;
verify with field measurements and UC Cooperative Extension.
