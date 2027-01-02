/* MAGSA Irrigation Checkbook soil map: the soils in each field and the water they hold in the crop's root zone.
 * Plain JavaScript, no build step. Field, soil and crop matching code comes from the McMullin Area GSA crop,
 * soil and ET map (shawnCIT/MAGSA-ET-Map); this page shows only crops and soils. */
"use strict";

const GROUP_COLORS = {
  "Tree and vine": "#2e8b57",
  "Annual crop": "#e0a526",
  "Alfalfa and pasture": "#7cc242",
  "Not in crop table": "#9aa0a6",
  "Idle or non-crop": "#c9b79c",
};
const S = { fields: null, soils: null, kc: null, textures: [], meta: {}, byId: new Map(), sel: null };

// ---------- small helpers ----------
const $ = (id) => document.getElementById(id);
// Video mode (#video, or #video&field=ID): for screen recordings. Hides the Field ID box and field numbers and keeps
// the field number out of the address. With a field given, the map opens on the whole GSA; press F to zoom slowly to
// the field, then click it.
const VIDEO = /(^|[#&])video(&|$)/.test(location.hash);
const VIDEO_FIELD = VIDEO ? (location.hash.match(/field=([^&]+)/) || [])[1] : null;
const fmt = (x, d = 2) => (x == null || isNaN(x) ? "–" : Number(x).toFixed(d));
const inch = (x, d = 2) => (x == null || isNaN(x) ? "–" : Number(x).toFixed(d) + " in");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
const niceDate = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } },
};
async function getJSON(url, optional) {
  try { const r = await fetch(url, { cache: "no-cache" }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  catch (e) { if (optional) return null; throw e; }
}


// ---------- data ----------
async function load() {
  const [fields, soils, kc, meta, tex, layers] = await Promise.all([
    getJSON("data/fields.geojson"), getJSON("data/soil_units.json"), getJSON("data/kc_table.json"),
    getJSON("data/meta.json", true), getJSON("data/soil_textures.json", true), getJSON("data/soil_layers.json", true)]);
  S.layers = new Map(Object.entries((layers && layers.units) || {}));
  Object.assign(S, { fields, kc, meta: meta || {}, textures: (tex && tex.textures) || [] });
  S.soils = { steps: soils.steps_in, units: new Map(soils.units.map((u) => [String(u.mukey), u])) };
  S.kcByName = new Map(kc.map((c) => [c.crop, c]));
  for (const f of fields.features) S.byId.set(String(f.properties.fid), f);
  assignCrops();
}

// Match each field's DWR crop code(s) to a crop row, using the "DWR codes" column of the crop table (shawnCIT/crop-data).
// "F16 after G" applies to F16 only when a G (grain) crop came earlier in the same water year.
function assignCrops() {
  const plain = new Map(), after = [];
  for (const c of S.kc) for (const k of c.codes || []) (k.after ? after.push({ ...k, crop: c }) : plain.set(k.code, c));
  const pick = (codes, i) => {
    const code = codes[i];
    const a = after.find((x) => x.code === code && codes.slice(0, i).some((e) => e.startsWith(x.after)));
    return a ? a.crop : plain.get(code) || null;
  };
  for (const f of S.fields.features) {
    const p = f.properties, codes = p.codes || (p.code ? [p.code] : []);
    const list = [];
    codes.forEach((_, i) => { const k = pick(codes, i); if (k && !list.includes(k)) list.push(k); });
    const mi = codes.lastIndexOf(p.code);
    const main = mi >= 0 ? pick(codes, mi) : plain.get(p.code) || null;
    p.kc_crop = main ? main.crop : null;
    p.kc_crops = list.length > 1 ? list.map((c) => c.crop) : null;
    p.note = main ? main.map_note : null;
    const code = p.code || "X";
    p.grp = "IXUSNEZ".includes(code[0]) ? "Idle or non-crop"
      : !main ? (code[0] === "P" ? "Alfalfa and pasture" : "Not in crop table")
      : main.group === "Tree and vine" ? "Tree and vine"
      : main.group === "Single-harvest annual" ? "Annual crop" : "Alfalfa and pasture";
  }
}

// Per-field settings the user changed, kept in this browser only.
function prefs(fid) { return store.get("field:" + fid) || {}; }
function setPref(fid, k, v) { const p = prefs(fid); if (v === "" || v == null) delete p[k]; else p[k] = v; store.set("field:" + fid, Object.keys(p).length ? p : null); }


// Restrictive layers (USDA NSSH 618.53 kinds): name farmers use, and whether roots stop there.
// rip = a ripper or slip plow can break it. Layers that mainly slow water (claypan, layered soil)
// or are chemical do not limit the root zone here.
const RESTRICT = {
  "Duripan": ["Hardpan", true, true], "Cemented horizon": ["Hardpan", true, true],
  "Petrocalcic": ["Hardpan (lime-cemented)", true, true], "Petrogypsic": ["Hardpan (gypsum-cemented)", true, true],
  "Ortstein": ["Hardpan", true, true], "Placic": ["Hardpan (thin iron pan)", true, true], "Petroferric": ["Hardpan (iron)", true, true],
  "Fragipan": ["Hardpan (fragipan)", true, true], "Densic material": ["Compacted layer", true, true],
  "Lithic bedrock": ["Bedrock", true, false], "Paralithic bedrock": ["Soft bedrock", true, false], "Densic bedrock": ["Bedrock", true, false],
  "Abrupt textural change": ["Claypan or layered soil", false, false], "Strongly contrasting textural stratification": ["Claypan or layered soil", false, false],
  "Natric": ["Sodic (alkali) layer", false, false], "Salic": ["Salty layer", false, false], "Sulfuric": ["Acid sulfate layer", false, false],
  "Permafrost": ["Frozen layer", true, false], "Manufactured layer": ["Man-made layer", true, false], "Plinthite": ["Plinthite", true, false],
};
function restrictInfo(r) {
  const [label, roots, rip] = RESTRICT[r.kind] || [r.kind || "Restrictive layer", true, false];
  return { ...r, label, roots, rip, usda: (r.kind || "").toLowerCase() + (r.hard && r.hard !== "noncoherent" ? `, ${r.hard.toLowerCase()}` : "") };
}
// Water intake rate classes (surface Ksat, in/hr) for the soil layer
const INTAKE = [[0.2, "Under 0.2 in/hr (slow)", "#8c4a2f"], [0.6, "0.2–0.6 in/hr", "#c97b45"], [2, "0.6–2 in/hr", "#e9b872"], [1e9, "Over 2 in/hr (fast)", "#f3e3a2"]];
const intakeClass = (v) => (v == null ? "" : String(INTAKE.findIndex(([hi]) => v < hi)));

// Soils of a field, one group per soil. Map units of the same soil series are combined when their
// root-limiting layers are within 12 in of each other (or neither has one). Groups are sorted by share;
// the first is the dominant soil if it covers >= 50 % of the field (rules S12-S13 in soil_textures.xlsx).
const COMBINE_IN = 12, DOMINANT_PCT = 50, ZONE_SHARE = 10, ZONE_TAW = 0.75;
function soilSummary(f) {
  const list = (f.properties.soils || []).map(([mk, pct]) => ({ u: S.soils.units.get(String(mk)), pct })).filter((s) => s.u);
  if (!list.length) return null;
  const tot = list.reduce((a, s) => a + s.pct, 0);
  const units = list.map((x) => {
    const restr = (x.u.restrictions || []).filter((r) => r.top_in != null).map(restrictInfo).sort((a, b) => a.top_in - b.top_in);
    return { u: x.u, pct: x.pct / tot * 100, restr, rootLim: restr.find((r) => r.roots) || null };
  }).sort((a, b) => b.pct - a.pct);
  const groups = [];
  for (const x of units) {
    const g = groups.find((g) => g.series === x.u.compname && ((!g.rootLim && !x.rootLim) ||
      (g.rootLim && x.rootLim && Math.abs(g.rootLim.top_in - x.rootLim.top_in) <= COMBINE_IN)));
    if (g) { g.units.push(x); g.pct += x.pct; } else groups.push({ series: x.u.compname, rootLim: x.rootLim, units: [x], pct: x.pct });
  }
  groups.sort((a, b) => b.pct - a.pct);
  for (const g of groups) {
    const wt = (fn) => { let s = 0, n = 0; for (const x of g.units) { const v = fn(x.u); if (v != null && !isNaN(v)) { s += v * x.pct; n += x.pct; } } return n ? s / n : null; };
    g.musyms = g.units.map((x) => x.u.musym);
    g.texture = g.units[0].u.texture;
    g.aws60 = wt((u) => u.aws_in && u.aws_in[4]);
    g.ksat = wt((u) => u.ksat_surf_inhr);
    g.restr = g.units[0].restr;
  }
  return { groups, dominant: groups[0].pct >= DOMINANT_PCT, nUnits: units.length };
}
// Root zone and TAW for one soil group: each map unit uses its own root-limiting layer (unless ripped).
function groupWater(g, cropRd, ripped) {
  let taw = 0, rz = 0;
  for (const x of g.units) {
    const lim = x.restr.find((r) => r.roots && !(ripped && r.rip));
    const d = lim ? Math.min(cropRd, lim.top_in) : cropRd;
    taw += waterTo(x.u, d) * x.pct; rz += d * x.pct;
  }
  return { rz: rz / g.pct, taw: taw / g.pct, stop: g.restr.find((r) => r.roots && !(ripped && r.rip)) || null };
}
// Available water (in) held from the surface down to `depth` inches: from the soil layers (exact, as shown under
// "Soil layers"), or from the 12-in steps if a map unit has no layer data.
function waterTo(u, depth) {
  const L = ((S.layers && S.layers.get(String(u.mukey))) || {}).layers;
  if (!L || !L.length) return awsTo(u.aws_in, depth);
  let w = 0;
  for (const l of L) if (l.top_in != null && l.bot_in != null && l.aw_in_ft != null)
    w += (l.aw_in_ft / 12) * Math.max(0, Math.min(l.bot_in, depth) - l.top_in);
  return w;
}
function awsTo(aws, depth) {
  const st = [0, ...S.soils.steps], v = [0, ...aws];
  if (depth >= st[st.length - 1]) return v[v.length - 1];
  for (let i = 1; i < st.length; i++) if (depth <= st[i]) return v[i - 1] + (v[i] - v[i - 1]) * (depth - st[i - 1]) / (st[i] - st[i - 1]);
}

// Daily ETo for the field's 2-km cell, and rain from the cell's CIMIS station

// ---------- map ----------
let map;
function initMap() {
  map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
      sources: {
        img: { type: "raster", tileSize: 256, maxzoom: 16,
          tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"],
          attribution: "Imagery: USGS The National Map" },
        imgTopo: { type: "raster", tileSize: 256, maxzoom: 16,
          tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryTopo/MapServer/tile/{z}/{y}/{x}"],
          attribution: "Imagery and labels: USGS The National Map" },
      },
      layers: [
        { id: "img", type: "raster", source: "img" },
        { id: "imgTopo", type: "raster", source: "imgTopo" },
      ],
    },
    bounds: S.meta.bounds || [-120.297, 36.518, -119.863, 36.804],
    fitBoundsOptions: { padding: 30 },
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
  map.addControl(new maplibregl.ScaleControl({ unit: "imperial" }), "bottom-left");

  // Add our layers as soon as the style is ready, without waiting for every imagery tile
  // (the "load" event waits for tiles, which can take a long time on a slow tile server).
  let ready = false;
  const onReady = async () => {
    if (ready) return; ready = true;
    const gsa = await getJSON("data/gsa.geojson", true);
    if (gsa) {
      map.addSource("gsa", { type: "geojson", data: gsa });
      map.addLayer({ id: "gsa", type: "line", source: "gsa", paint: { "line-color": "#ffffff", "line-width": 2.5, "line-dasharray": [3, 2] } });
    }
    const soilPolys = await getJSON("data/soil_polys.geojson", true);
    if (soilPolys) {
      for (const ft of soilPolys.features) { const u = S.soils.units.get(String(ft.properties.mukey)); ft.properties.intake = u ? intakeClass(u.ksat_surf_inhr) : ""; ft.properties.musym = u ? u.musym : ""; }
      map.addSource("soils", { type: "geojson", data: soilPolys });
      map.addLayer({ id: "soils-fill", type: "fill", source: "soils", layout: { visibility: "visible" },
        paint: { "fill-color": ["match", ["get", "intake"], ...INTAKE.flatMap((c, i) => [String(i), c[2]]), "#bbbbbb"], "fill-opacity": 0.45 } });
      map.addLayer({ id: "soils-line", type: "line", source: "soils", layout: { visibility: "visible" }, paint: { "line-color": "#5a3a1a", "line-width": 0.8 } });
      map.addLayer({ id: "soils-label", type: "symbol", source: "soils", minzoom: 13, layout: { visibility: "visible", "text-field": ["get", "musym"], "text-size": 11, "text-font": ["Open Sans Semibold"] },
        paint: { "text-color": "#fff", "text-halo-color": "#3b2412", "text-halo-width": 1.2 } });
    }
    map.addSource("fields", { type: "geojson", data: S.fields, promoteId: "fid" });
    const groupColor = ["match", ["get", "grp"], ...Object.entries(GROUP_COLORS).flat(), "#9aa0a6"];
    map.addLayer({ id: "fields-fill", type: "fill", source: "fields",
      paint: { "fill-color": groupColor, "fill-opacity": ["case", ["boolean", ["feature-state", "sel"], false], 0.65, 0.38] } });
    map.addLayer({ id: "fields-line", type: "line", source: "fields",
      paint: { "line-color": ["case", ["boolean", ["feature-state", "sel"], false], "#00e5ff", "#ffffff"],
        "line-width": ["case", ["boolean", ["feature-state", "sel"], false], 3, 0.7] } });

    if (map.getLayer("gsa")) map.moveLayer("gsa");
    fieldFill();
    map.on("click", "fields-fill", (e) => select(String(e.features[0].properties.fid)));
    map.on("click", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["fields-fill"] }).length) return;
      if (map.getLayoutProperty("soils-fill", "visibility") === "visible") {
        const s = map.queryRenderedFeatures(e.point, { layers: ["soils-fill"] })[0];
        if (s) soilPopup(e.lngLat, String(s.properties.mukey));
      }
    });
    for (const l of ["fields-fill", "soils-fill"]) {
      map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", l, () => (map.getCanvas().style.cursor = ""));
    }
    const hash = location.hash.match(/field=([^&]+)/);
    if (hash && !VIDEO) select(decodeURIComponent(hash[1]), true);
  };
  map.once("style.load", onReady);
  map.once("load", onReady);
  if (map.isStyleLoaded()) onReady();

  $("lyrFields").onchange = (e) => ["fields-fill", "fields-line"].forEach((l) => map.setLayoutProperty(l, "visibility", e.target.checked ? "visible" : "none"));
  $("lyrSoils").onchange = (e) => { ["soils-fill", "soils-line", "soils-label"].forEach((l) => map.getLayer(l) && map.setLayoutProperty(l, "visibility", e.target.checked ? "visible" : "none")); fieldFill(); legend(); };
  $("lyrLabels").onchange = (e) => map.setLayoutProperty("imgTopo", "visibility", e.target.checked ? "visible" : "none");
}


function soilPopup(lngLat, mukey) {
  const u = S.soils.units.get(mukey); if (!u) return;
  new maplibregl.Popup({ maxWidth: "300px" }).setLngLat(lngLat).setHTML(
    `<strong>${esc(u.musym)} – ${esc(u.muname)}</strong><br>Dominant soil: ${esc(u.compname)} (${u.comppct}%)<br>
     Surface texture: ${esc(u.texture || "–")}<br>Available water to 5 ft: ${inch(u.aws_in && u.aws_in[4])}<br>
     Ksat, surface: ${fmt(u.ksat_surf_inhr)} in/hr · ${esc(u.drclassdcd || "")}
     ${(u.restrictions || []).map((r) => { const i = restrictInfo(r); return `<br>${esc(i.label)} at ${r.top_in} in <span class="muted">(USDA: ${esc(i.usda)})</span>`; }).join("")}`).addTo(map);
}

// ---------- selection and panel ----------
function select(fid, fly) {
  const f = S.byId.get(fid);
  if (!f) { alertMissing(fid); return; }
  if (S.sel) map.setFeatureState({ source: "fields", id: S.sel }, { sel: false });
  S.sel = fid;
  map.setFeatureState({ source: "fields", id: fid }, { sel: true });
  history.replaceState(null, "", VIDEO ? "#video" : "#field=" + encodeURIComponent(fid));
  if (fly) { const b = bbox(f.geometry); map.fitBounds(b, { padding: 120, maxZoom: 16 }); }
  render();
}
function alertMissing(fid) { $("panelEmpty").hidden = false; $("panelBody").hidden = true; $("panelEmpty").innerHTML = `<h2>No field “${esc(fid)}”</h2><p>Check the ID, or click a field on the map.</p>`; }
function bbox(g) {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  const walk = (a) => typeof a[0] === "number" ? (x0 = Math.min(x0, a[0]), y0 = Math.min(y0, a[1]), x1 = Math.max(x1, a[0]), y1 = Math.max(y1, a[1])) : a.forEach(walk);
  walk(g.coordinates); return [[x0, y0], [x1, y1]];
}


// Soil survey texture -> the texture to pick in the Irrigation Checkbook (Questions tab, "What is your soil like?").
// Modifiers (fine, coarse, gravelly ...) are dropped: "Fine sandy loam" -> "Sandy loam", "Loamy coarse sand" -> "Loamy sand".
const MODIFIERS = /\b(very|extremely|fine|coarse|gravelly|cobbly|stony|channery|ashy|mucky|bouldery|paragravelly)\b/g;
function checkbookTexture(tex) {
  if (!tex) return null;
  const t = tex.toLowerCase().replace(MODIFIERS, " ").replace(/\s+/g, " ").trim();
  const list = [...S.textures].sort((a, b) => b.texture.length - a.texture.length);
  return list.find((x) => t === x.texture.toLowerCase()) || list.find((x) => t.endsWith(x.texture.toLowerCase())) || null;
}

// ---------- map legend ----------
// With the soil layer on, fields are drawn almost as outlines so the soils show through.
function fieldFill() {
  if (!map || !map.getLayer("fields-fill")) return;
  const soilsOn = $("lyrSoils").checked;
  map.setPaintProperty("fields-fill", "fill-opacity", ["case", ["boolean", ["feature-state", "sel"], false], soilsOn ? 0.12 : 0.65, soilsOn ? 0.05 : 0.38]);
}

function legend() {
  const soilsOn = $("lyrSoils").checked;
  let h = Object.entries(GROUP_COLORS).map(([k, c]) => `<div><i style="background:${c}"></i>${k}</div>`).join("");
  if (soilsOn) h += `<div class="sub">Soil map units: surface Ksat (soil survey)</div>` + INTAKE.map(([, k, c]) => `<div><i style="background:${c}"></i>${k}</div>`).join("");
  $("legend").innerHTML = h;
}

// ---------- panel ----------
// ---------- soil layers (USDA soil survey horizons, data/soil_layers.json) ----------
S.openLayers = new Set();
const hasLayers = (g) => g.units.some((x) => (S.layers.get(String(x.u.mukey)) || {}).layers?.length);
const v = (x, nd) => (x == null ? "–" : nd == null ? String(x) : Number(x).toFixed(nd));
function layersHtml(g) {
  const parts = g.units.map((x) => {
    const L = (S.layers.get(String(x.u.mukey)) || {}).layers || [];
    if (!L.length) return "";
    const depth = (l) => `${v(l.top_in, 0)}–${v(l.bot_in, 0)}`;
    const water = L.map((l) => `<tr><td>${depth(l)}</td><td class="tx">${esc((l.texture || "").toLowerCase())}</td><td>${v(l.aw_in_ft, 2)}</td><td>${v(l.sand, 0)}/${v(l.silt, 0)}/${v(l.clay, 0)}</td><td>${v(l.om, 2)}</td><td>${v(l.bd, 2)}</td><td>${v(l.ksat_in_hr, 2)}</td></tr>`).join("");
    const chem = L.map((l) => {
      return `<tr><td>${depth(l)}</td><td>${v(l.ec, 1)}</td><td>${v(l.sar, 0)}</td><td>${v(l.ph, 1)}</td><td>${v(l.caco3, 0)}</td><td>${v(l.gypsum, 0)}</td><td>${v(l.cec, 1)}</td></tr>`;
    }).join("");
    return `<div class="lyrunit"><b>${esc(x.u.musym)}</b> ${esc(x.u.muname || "")} <span class="muted">(${Math.round(x.pct)}% of the field)</span>
      <table class="lyr"><tr><th>Depth (in)</th><th class="tx">Texture</th><th>Avail. water (in/ft)</th><th>Sand/silt/clay (%)</th><th>Organic matter (%)</th><th>Bulk density (g/cm³)</th><th>Ksat (in/hr)</th></tr>${water}</table>
      <table class="lyr"><tr><th>Depth (in)</th><th>EC (dS/m)</th><th>SAR</th><th>pH</th><th>CaCO₃ (%)</th><th>Gypsum (%)</th><th>CEC (meq/100 g)</th></tr>${chem}</table></div>`;
  }).join("");
  return parts + `<p class="lyrnote"><b>These are typical values from the USDA soil survey, not a test of your field. Soil could change over time. To know your own field, take soil samples and have them tested.</b></p>
    <p class="muted small">Values for the main soil of each map unit. Water contents at 1/10, 1/3 and 15 bar and at saturation, and rock fragments, are in the CSV download.</p>`;
}
function downloadCsv(f) {
  const s = soilSummary(f); if (!s) return;
  const cols = [["series", "Soil series"], ["musym", "Map unit symbol"], ["muname", "Map unit name"], ["pct", "Share of field (%)"],
    ["name", "Layer"], ["top_in", "Top (in)"], ["bot_in", "Bottom (in)"], ["texture", "Texture"], ["aw_in_ft", "Available water (in/ft)"],
    ["sand", "Sand (%)"], ["silt", "Silt (%)"], ["clay", "Clay (%)"], ["om", "Organic matter (%)"], ["bd", "Bulk density (g/cm3)"],
    ["w10", "Water at 1/10 bar (% vol)"], ["w33", "Water at 1/3 bar (% vol)"], ["w1500", "Water at 15 bar (% vol)"], ["wsat", "Water at saturation (% vol)"],
    ["ksat_in_hr", "Ksat (in/hr)"], ["caco3", "CaCO3 (%)"], ["gypsum", "Gypsum (%)"], ["sar", "SAR"], ["cec", "CEC-7 (meq/100 g)"],
    ["ec", "EC (dS/m)"], ["ph", "pH (1:1 water)"], ["frag", "Rock fragments (% vol)"]];
  const q = (x) => (x == null ? "" : /[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x));
  const lines = [cols.map((c) => q(c[1])).join(",")];
  for (const g of s.groups) for (const x of g.units) for (const l of (S.layers.get(String(x.u.mukey)) || {}).layers || [])
    lines.push(cols.map(([k]) => q(k === "series" ? g.series : k === "musym" ? x.u.musym : k === "muname" ? x.u.muname : k === "pct" ? Math.round(x.pct) : l[k])).join(","));
  lines.push("", q("These are typical values from the USDA soil survey (SSURGO, Soil Data Access) for the main soil of each map unit, not a test of your field. Soil could change over time. To know your own field, take soil samples and have them tested."));
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = VIDEO ? "soil_data_field.csv" : `soil_data_field_${f.properties.fid}.csv`; a.click(); URL.revokeObjectURL(a.href);
}

function render() {
  const f = S.byId.get(S.sel), p = f.properties, pr = prefs(S.sel);
  if (pr.crop && !S.kcByName.has(pr.crop)) delete pr.crop;            // crop removed from the crop table
  const cropName = pr.crop || p.kc_crop || "";
  const crop = S.kcByName.get(cropName) || null;
  const soil = soilSummary(f);
  const rdCrop = crop ? Number(crop.root_max_in) : null;             // crop table managed root depth for irrigation (in), as in the checkbook
  const rdMine = crop && pr.rd != null ? Number(pr.rd) : null;        // the farmer's own root depth (in), typed on the map
  const cropRd = crop ? (rdMine ?? rdCrop) : null;
  const madCrop = crop ? (crop.mad ?? crop.p) : null;                 // crop table MAD (fraction)
  const madMine = pr.mad != null ? pr.mad / 100 : null;               // the farmer's own MAD, typed on the map
  const mad = crop ? (madMine ?? madCrop) : null;
  let soilRows = [];
  if (soil && crop) soilRows = soil.groups.map((g) => ({ g, ...groupWater(g, cropRd, !!pr.ripped) }));

  let soilHtml = `<p class="muted">No soil survey data for this field.</p>`;
  if (soil) {
    const dom = soil.groups[0];
    const layerText = (g) => g.restr.length ? g.restr.map((r) => `${esc(r.label)} at ${r.top_in} in (USDA: ${esc(r.usda)})${r.roots ? (pr.ripped && r.rip ? ", ignored: ripped" : "") : ", slows water, does not limit roots"}`).join("; ") : "no restrictive layer";
    const shown = soil.groups.slice(0, 6);
    const head = crop
      ? `<tr><th>Soil</th><th>Field</th><th>Root zone</th><th>Water held</th><th>MAD (in)</th></tr>`
      : `<tr><th>Soil</th><th>Field</th><th>Available water to 5 ft</th></tr>`;
    const ncol = crop ? 5 : 3;
    const body = shown.map((g, i) => {
      const r = soilRows[i];
      const cells = crop ? `<td>${fmt(r.rz / 12, 1)} ft</td><td>${inch(r.taw, 1)}</td><td>${inch(r.taw * mad, 1)}</td>` : `<td>${inch(g.aws60, 1)}</td>`;
      const cb = checkbookTexture(g.texture);
      return `<tr class="${i === 0 ? "dom" : ""}"><td>${esc(g.series)} <span class="muted">(${g.musyms.map(esc).join(", ")})</span></td><td>${Math.round(g.pct)}%</td>${cells}</tr>
        <tr class="note"><td colspan="${ncol}">${i === 0 && soil.dominant ? `<b class="mainsoil">Main soil:</b> ` : ""}${esc((g.texture || "").toLowerCase())}${cb ? ` (checkbook: ${esc(cb.texture.toLowerCase())})` : ""} · ${layerText(g)} · available water to 5 ft ${inch(g.aws60, 1)} · Ksat ${fmt(g.ksat)} in/hr${hasLayers(g) ? ` · <a href="#" class="lyr" data-s="${esc(g.series)}">Soil layers ${S.openLayers.has(g.series) ? "▾" : "▸"}</a>` : ""}</td></tr>
        ${hasLayers(g) && S.openLayers.has(g.series) ? `<tr class="layers"><td colspan="${ncol}">${layersHtml(g)}</td></tr>` : ""}`;
    }).join("");
    const domNote = soil.dominant
      ? ""
      : `<p class="warn">Mixed soils: no soil covers half of the field. The largest soil is ${esc(dom.series)} (${Math.round(dom.pct)}%).</p>`;
    let zoneNote = "";
    if (crop && soilRows.length > 1 && soilRows[0].taw > 0) {
      const drier = soilRows.slice(1).filter((r) => r.g.pct >= ZONE_SHARE && r.taw < ZONE_TAW * soilRows[0].taw);
      if (drier.length) zoneNote = `<p class="warn">Soils in this field hold different amounts of water: ${drier.map((r) => `${esc(r.g.series)} (${Math.round(r.g.pct)}% of the field) holds about ${Math.round((1 - r.taw / soilRows[0].taw) * 100)}% less`).join("; ")} than ${esc(dom.series)}, so it dries out sooner on the same schedule. <b>Choices for one schedule:</b> schedule for the main soil (the drier soil gets stressed between irrigations, and part of each irrigation drains below its roots, wasting water); schedule for the drier soil, with more frequent, smaller irrigations if your system can apply them; or something in between, checked with a soil moisture sensor in the drier soil. Separate irrigation zones by soil are the long-term fix.</p>`;
    }
    const ripHtml = soil.groups.some((g) => g.units.some((x) => x.restr.some((r) => r.roots && r.rip)))
      ? `<label class="check"><input type="checkbox" id="ripped" ${pr.ripped ? "checked" : ""}> Hardpan or compacted layer was ripped or deep-tilled (roots not limited by it)</label>` : "";
    let cbHtml = "";
    const cb = checkbookTexture(dom.texture);
    if (cb) {
      const r0 = soilRows[0];
      cbHtml = `<div class="em-box"><b>In your Irrigation Checkbook</b><br>
        Questions tab, “What is your soil like?”: <b>${esc(cb.texture)}</b> (texture of ${soil.dominant ? "the main soil" : "the largest soil"}).
        ${crop && r0 ? `<br><span class="small">The checkbook's soil table gives ${fmt(cb.aw_in_ft)} in/ft, about ${inch(cb.aw_in_ft * r0.rz / 12, 1)} in this root zone; the soil survey gives ${inch(r0.taw, 1)}. Values differ a little between sources; you can type your own value in the checkbook's Lookups tab (blue cells).</span>` : ""}</div>`;
    }
    soilHtml = `
      <table class="soils">${head}${body}</table>
      ${soil.groups.length > 6 ? `<p class="muted">+ ${soil.groups.length - 6} more soils</p>` : ""}
      ${domNote}${shown.some((g) => g.restr && g.restr.length) ? `<p class="muted small"><b>Restrictive layers</b> come from the soil survey. They are a planning clue, not proof that every part of the mapped area has that layer at that depth. Check in the field to confirm the actual depth the roots can reach.</p>` : ""}${zoneNote}${ripHtml}${cbHtml}
      ${crop ? `<p class="muted small">Root zone: ${rdMine != null ? `your managed root depth for irrigation (${fmt(cropRd / 12, 1)} ft)` : `the crop's managed root depth for irrigation from the crop table (${fmt(cropRd / 12, 1)} ft for ${esc(crop.crop)})`}, stopped by a hardpan or compacted layer unless the field was ripped. MAD (in): the water the crop can use before you irrigate, in inches (${Math.round(mad * 100)}% of the water held).</p>` : ""}
      ${S.layers.size ? `<p><button class="ghost dl" id="dlBtn">Download soil data for this field (CSV)</button></p>` : ""}
      <p class="muted small">Ksat is the soil survey’s estimate for the surface layer: a rough guide to how fast water enters. Actual intake on your farm can be quite different (tillage, compaction, crusting, water quality).</p>`;
  }

  const selName = pr.crop || p.kc_crop || "";
  const opts = S.kc.filter((c) => c.show !== false).map((c) => `<option ${c.crop === selName ? "selected" : ""}>${esc(c.crop)}</option>`).join("");
  $("panelEmpty").hidden = true;
  const body = $("panelBody"); body.hidden = false;
  body.innerHTML = `
    <div class="ph"><h2>${VIDEO ? "Field" : "Field " + esc(p.fid)}</h2><button class="ghost close" id="closeBtn" aria-label="Close">×</button></div>
    <p class="crop">${esc(p.crop || "Unknown crop")}<span class="muted"> · ${fmt(p.acres, 1)} acres</span></p>
    <p class="muted small">DWR/Land IQ ${esc(S.meta.crop_year || "")} crop map${p.multi && p.multi !== "S" ? ` · ${esc(p.multi_text || "multiple crops")}` : ""}${p.young ? " · young orchard or vineyard (roots may not reach full depth yet)" : ""}</p>
    ${p.seq ? `<p class="muted small">Crops this water year: ${esc(p.seq)}</p>` : ""}

    <section>
      <label class="row">Crop (sets the root depth)
        <select id="cropSel"><option value="" ${!crop ? "selected" : ""}>— choose a crop —</option>${opts}</select></label>
      ${!p.kc_crop && !pr.crop ? `<p class="warn">This DWR crop has no row in the crop table. Choose the closest crop to see the water held in its root zone.</p>` : ""}
      ${crop ? `<p class="muted small"><label class="madbox">${rdMine != null ? "<b>Your managed root depth for irrigation</b>" : "Managed root depth for irrigation"} <input id="rdIn" type="number" inputmode="decimal" min="0.5" max="10" step="0.5" value="${fmt(cropRd / 12, 1)}"> ft</label>${rdMine != null ? ` <span class="nowrap">(crop table ${fmt(rdCrop / 12, 1)} ft · <a href="#" id="rdReset">Reset</a>)</span>` : ""}<br><label class="madbox">${madMine != null ? "<b>your MAD</b>" : "MAD"} <input id="madIn" type="number" inputmode="numeric" min="10" max="90" step="5" value="${Math.round(mad * 100)}">%</label>${madMine != null ? ` <span class="nowrap">(crop table ${Math.round(madCrop * 100)}% · <a href="#" id="madReset">Reset</a>)</span>` : ""}${p.kc_crops ? ` · double-cropped: ${esc(p.kc_crops.join(", then "))}` : ""}</p>` : ""}
    </section>
    <section><h3>Soils in this field</h3>${soilHtml}</section>`;

  $("closeBtn").onclick = () => { map.setFeatureState({ source: "fields", id: S.sel }, { sel: false }); S.sel = null; body.hidden = true; $("panelEmpty").hidden = false; history.replaceState(null, "", VIDEO ? "#video" : location.pathname); };
  body.querySelectorAll("a.lyr").forEach((a) => a.onclick = (e) => {
    e.preventDefault(); const k = a.dataset.s; S.openLayers.has(k) ? S.openLayers.delete(k) : S.openLayers.add(k); render(); });
  if ($("dlBtn")) $("dlBtn").onclick = () => downloadCsv(f);
  $("cropSel").onchange = (e) => { const v = e.target.value; setPref(S.sel, "crop", v === p.kc_crop ? "" : v); render(); };
  if ($("madIn")) $("madIn").onchange = (e) => {
    let v = Math.round(Number(e.target.value));
    if (!isFinite(v) || !e.target.value) { render(); return; }
    v = Math.max(10, Math.min(90, v));
    setPref(S.sel, "mad", v === Math.round(madCrop * 100) ? "" : v); render(); };
  if ($("rdIn")) $("rdIn").onchange = (e) => {
    let v = Number(e.target.value);
    if (!isFinite(v) || !e.target.value) { render(); return; }
    v = Math.round(Math.max(0.5, Math.min(10, v)) * 12);             // stored in inches
    setPref(S.sel, "rd", Math.abs(v - rdCrop) < 0.6 ? "" : v); render(); };
  if ($("rdReset")) $("rdReset").onclick = (e) => { e.preventDefault(); setPref(S.sel, "rd", ""); render(); };
  if ($("madReset")) $("madReset").onclick = (e) => { e.preventDefault(); setPref(S.sel, "mad", ""); render(); };
  if ($("ripped")) $("ripped").onchange = (e) => { setPref(S.sel, "ripped", e.target.checked ? 1 : ""); render(); };
}

// ---------- about ----------
function about() {
  const m = S.meta;
  $("aboutText").innerHTML = `
    <p>This map is part of the <b>MAGSA Irrigation Checkbook</b> project. It shows how much water the soils in each field can hold for the crop, to help you set up your checkbook.</p>
    <p><b>Fields and crops:</b> DWR Statewide Crop Mapping ${esc(m.crop_year || "")} (Land IQ), clipped to the McMullin Area GSA boundary (DWR). Crops can change from year to year, so check the crop and change it if needed.</p>
    <p><b>Soils:</b> USDA-NRCS SSURGO via Soil Data Access. Each field lists the map units it overlaps. Available water, texture, surface Ksat and restrictive layers come from each map unit's main soil. Water below the deepest surveyed horizon (usually 5 ft) is not counted.</p>
    <p><b>Water held in the root zone</b> = the soil survey's available water from the surface down to the root zone depth. The root zone is the crop's managed root depth for irrigation from the crop table (the same values as the Checkbook workbooks), stopped by a hardpan, compacted layer or bedrock unless you mark the field as ripped. Young orchards and annual crops early in the season have shallower roots.</p>
    <p><b>Managed root depth for irrigation:</b> starts at the crop table's value, the same as the checkbook. If you use a different root depth in your checkbook, or found a different depth in the field, type it in the box (0.5 to 10 ft); hardpans and compacted layers still stop the roots unless the field was ripped. The map keeps it for that field in this browser only; Reset goes back to the crop table.</p>
    <p><b>MAD:</b> starts at the crop table's value, the same as the checkbook. If you changed MAD in your checkbook, type the same number in the MAD box; the map keeps it for that field in this browser only. Reset goes back to the crop table.</p>
    <p><b>Restrictive layers</b> (USDA: a nearly continuous layer that impedes water and air or restricts roots) are shown with the name farmers use and the USDA kind: hardpan (duripan and other cemented pans), compacted layer (densic material), claypan or layered soil (abrupt textural change, strongly contrasting stratification). Roots stop at hardpan, compacted layer or bedrock unless you mark the field as ripped; claypan and layered soil slow water but do not limit roots here.</p>
    <p><b>Several soils in a field:</b> each soil is listed with its own root zone, water held and MAD amount. Map units of the same soil series are combined when their root-limiting layers are within 12 in. The soil covering 50% or more of the field is the main soil, labeled "Main soil" in its detail line. A note appears when a soil covering 10% or more of the field holds less than 75% of the main soil's water.</p>
    <p><b>Checkbook texture:</b> the soil survey texture without modifiers (fine, coarse, gravelly …), from the checkbook's soil table. Inches of water per foot differ a little between sources: they depend on sand, silt, clay, organic matter and soil structure.</p>
    <p><b>Ksat</b> is the soil survey’s saturated hydraulic conductivity of the surface layer, a rough guide to how fast water enters; tillage, compaction, crusting and water quality change the real rate. It is shown for information only.</p>
    <p>Crop table and soil table: github.com/shawnCIT/crop-data. Rules: soil_textures.xlsx, sheet “Rules and assumptions”, in the same repository.</p>
    <p class="muted">Values are estimates for planning. Verify with field measurements and UC Cooperative Extension before use.</p>
    <p class="muted">Data built ${esc(m.built || "")}.${m.crop_table ? ` Crop table ${esc(m.crop_table.version)} (${esc(m.crop_table.date)}).` : ""}</p>`;
  $("about").showModal();
}

// ---------- start ----------
(async function start() {
  try { await load(); }
  catch (e) { $("panelEmpty").innerHTML = `<h2>Could not load the map data</h2><p>${esc(e.message)}</p>`; return; }
  initMap(); legend();
  $("aboutBtn").onclick = about;
  // Phones: Layers box starts closed (tap "Layers" to open), and the map credits start folded
  const PHONE = window.matchMedia("(max-width: 760px)").matches;
  if (PHONE) $("layers").open = false;
  // Open and close the Layers box ourselves (Safari on iPhone does not always toggle <details> on a tap)
  const lyrBox = $("layers");
  lyrBox.querySelector("summary").addEventListener("click", (e) => { e.preventDefault(); lyrBox.open = !lyrBox.open; });
  $("layersClose").onclick = () => { lyrBox.open = false; };
  if (PHONE) map.on("click", () => { lyrBox.open = false; });
  const foldCredits = () => document.querySelectorAll(".maplibregl-ctrl-attrib.maplibregl-compact-show").forEach((el) => { el.classList.remove("maplibregl-compact-show"); el.removeAttribute("open"); });
  if (PHONE) { foldCredits(); map.once("load", foldCredits); setTimeout(foldCredits, 1500); }
  if (VIDEO) {
    document.body.classList.add("video");
    const f = VIDEO_FIELD && S.byId.get(decodeURIComponent(VIDEO_FIELD));
    if (f) document.addEventListener("keydown", (e) => {
      if ((e.key === "f" || e.key === "F") && e.target.tagName !== "SELECT") map.fitBounds(bbox(f.geometry), { padding: 160, maxZoom: 16, duration: 6000 });
    });
  }
  $("search").onkeydown = (e) => { if (e.key === "Enter" && e.target.value.trim()) select(e.target.value.trim(), true); };
})();
