"""Build the web map's field layer from the DWR crop map, the GSA boundary and SSURGO soils.

Inputs : crops_raw.geojson (fetch_crops.py), gsa.geojson, soil_polys.geojson (fetch_soils.py),
         the crop-code domain list (layer.json from the crop service) and data/kc_table.json
Outputs: data/fields.geojson, data/eto_cells.json, data/soil_polys.geojson (simplified),
         data/meta.json

Usage: python scripts/prep_fields.py crops_raw.geojson gsa.geojson soil_polys.geojson layer.json data
"""
import datetime as dt, json, os, sys
import geopandas as gpd, numpy as np, pandas as pd
from pyproj import Transformer

CROP_YEAR = "2024 (provisional)"
SEASON_YEAR = dt.date.today().year

# NOTE: the DWR code -> crop matching now lives in crops.xlsx ("DWR codes" column) and is applied by the map.
# The table below is no longer used for the field layer; it is kept only as a record of the first version.
KC_MAP = {
    "D12": "Almond", "D13": "Walnut", "D14": "Pistachio", "D5": "Peach", "D3": "Cherry",
    "D2": "Apricot", "D7": "Plum", "D8": "Prune", "D16": "Plum", "D15": "Pomegranate",
    "C": "Citrus (oranges)", "C1": "Citrus (oranges)", "C2": "Citrus (oranges)", "C3": "Citrus (oranges)",
    "C6": "Olive",
    "V1": "Grape, table", "V2": "Grape, wine", "V3": "Grape, raisin",
    "V": "Grape, raisin",            # grape type not given by DWR; raisin is the local default – user can change
    "P1": "Alfalfa, season-average Kc (UC)",
    "F1": "Cotton", "F6": "Corn (grain)", "F7": "Sorghum for silage", "F10": "Bean (dry, blackeye)",
    "F16": "Corn silage, single crop (spring planted)",
    "G1": "Winter small-grain forage (soft dough)", "G3": "Winter small-grain forage (soft dough)",
    "G6": "Winter small-grain forage (soft dough)", "G7": "Winter small-grain forage (soft dough)",
    "G2": "Wheat (winter, grain)",
    "T15": "Processing tomato", "T10": "Onion (dry)", "T6": "Carrots", "T8": "Lettuce (head)",
    "T30": "Lettuce (head)", "T21": "Pepper (bell)", "T9": "Cantaloupe", "T22": "Broccoli",
}
NOTES = {"V": "Grape type not given in the DWR map; raisin grape assumed.",
         "F16": "DWR groups corn, sorghum and sudan; corn silage assumed."}
IDLE = ("I", "X", "U", "S", "N", "E", "Z")

def main(crops_p, gsa_p, soils_p, layer_p, out):
    import re
    clean = lambda n: re.sub(r"\s*\((grouped|mixture)[^)]*\)", "", n).replace(" - No Subclass", "").replace(" - No subclass", "")
    names = {c["code"]: clean(c["name"]) for f in json.load(open(layer_p))["fields"]
             if f["name"] == "CROPTYP2" for c in f["domain"]["codedValues"]}
    names["T32"] = "Truck crop (DWR code T32)"
    kc = {c["crop"]: c for c in json.load(open(os.path.join(out, "kc_table.json")))}
    gsa = gpd.read_file(gsa_p).to_crs(3310)
    crops = gpd.read_file(crops_p).to_crs(3310)
    crops = crops[crops.representative_point().within(gsa.geometry.iloc[0])].copy()

    def crop_list(r):
        seq = [(r[f"CROPTYP{i}"], r[f"ADOY{i}"]) for i in (1, 2, 3, 4)
               if r.get(f"CROPTYP{i}") and r[f"CROPTYP{i}"] not in ("****", None)]
        if len(seq) > 1:      # drop a crop that ended early in the water year (e.g. orchard pulled)
            seq = [s for s in seq if not (pd.notna(s[1]) and s[1] < 0)] or seq[-1:]
        return [s[0] for s in seq]

    rows = []
    for _, r in crops.iterrows():
        codes = crop_list(r)
        main = r.MAIN_CROP if r.MAIN_CROP not in (None, "****") else (codes[-1] if codes else "X")
        double = len(codes) > 1
        kcs = []
        for c in codes:
            k = KC_MAP.get(c)
            if c == "F16" and double and any(x.startswith("G") for x in codes):
                k = "Corn silage, double crop (after winter forage)"
            if k and k not in kcs: kcs.append(k)
        mk = KC_MAP.get(main)
        if main == "F16" and double and any(x.startswith("G") for x in codes):
            mk = "Corn silage, double crop (after winter forage)"
        young = r.SPECOND2 == "Y" or main == "YP"
        age = None
        if pd.notna(r.YR_PLANTED) and r.YR_PLANTED > 1900:
            age = int(min(4, max(1, SEASON_YEAR - int(r.YR_PLANTED) + 1)))
        if main[:1] in IDLE:
            grp = "Idle or non-crop"
        elif not mk: grp = "Not in Kc table"
        elif mk.startswith("Alfalfa"): grp = "Alfalfa and pasture"
        elif "Tree" in kc[mk]["group"]: grp = "Tree and vine"
        else: grp = "Annual crop"
        if main.startswith("P") and not mk: grp = "Alfalfa and pasture"
        seq_txt = " → ".join(names.get(c, c) for c in codes) if double else ""
        rows.append(dict(
            fid=str(r.UniqueID), crop=names.get(main, f"DWR code {main}"), code=main,
            seq=seq_txt, codes=codes, young=bool(young), age=age, planted=None if age is None else int(r.YR_PLANTED),
            multi=r.MULTIUSE, county=r.COUNTY, geometry=r.geometry))
    f = gpd.GeoDataFrame(rows, geometry="geometry", crs=3310)
    f["acres"] = (f.area / 4046.856).round(1)

    # Soil map units under each field (area %)
    soils = gpd.read_file(soils_p).to_crs(3310)
    soils["geometry"] = soils.buffer(0)
    inter = gpd.overlay(f[["fid", "geometry"]], soils[["mukey", "geometry"]], how="intersection", keep_geom_type=True)
    inter["a"] = inter.area
    inter = inter.groupby(["fid", "mukey"]).a.sum().reset_index()
    inter["pct"] = 100 * inter.a / inter.fid.map(f.set_index("fid").area)
    soil_map = {k: [[m, round(p, 1)] for m, p in zip(g.mukey, g.pct) if p >= 0.5]
                for k, g in inter.sort_values("pct", ascending=False).groupby("fid")}
    f["soils"] = f.fid.map(lambda x: soil_map.get(x, []))

    # 2-km cells for Spatial CIMIS (California Albers grid); query point = cell centre
    pt = f.representative_point()
    f["eto_cell"] = [f"{int(x // 2000)}_{int(y // 2000)}" for x, y in zip(pt.x, pt.y)]
    tr = Transformer.from_crs(3310, 4326, always_xy=True)
    cells = {}
    for c in sorted(set(f.eto_cell)):
        i, j = map(int, c.split("_"))
        lo, la = tr.transform(i * 2000 + 1000, j * 2000 + 1000)
        cells[c] = [round(la, 4), round(lo, 4)]
    json.dump(cells, open(os.path.join(out, "eto_cells.json"), "w"), indent=0)

    # Web-friendly geometry: simplify ~2 m, 6 decimals
    f["geometry"] = f.simplify(2)
    f = f.to_crs(4326)
    fj = json.loads(f.to_json(drop_id=True, na="drop"))
    def rnd(a, d=6): return [rnd(x, d) for x in a] if isinstance(a[0], list) else [round(a[0], d), round(a[1], d)]
    for ft in fj["features"]:
        ft["geometry"]["coordinates"] = rnd(ft["geometry"]["coordinates"])
        ft["properties"] = {k: v for k, v in ft["properties"].items() if v not in (None, [], "")}
    json.dump(fj, open(os.path.join(out, "fields.geojson"), "w"), separators=(",", ":"))

    s = gpd.clip(soils[["mukey", "geometry"]], gsa.buffer(300)); s = s[s.area > 50].copy()
    s["geometry"] = s.simplify(5); s = s.to_crs(4326)
    sj = json.loads(s[["mukey", "geometry"]].to_json(drop_id=True))
    for ft in sj["features"]: ft["geometry"]["coordinates"] = rnd(ft["geometry"]["coordinates"], 5)
    json.dump(sj, open(os.path.join(out, "soil_polys.geojson"), "w"), separators=(",", ":"))

    gb = gsa.to_crs(4326).total_bounds
    json.dump({"crop_year": CROP_YEAR, "built": dt.date.today().isoformat(),
               "bounds": [[round(gb[0], 4), round(gb[1], 4)], [round(gb[2], 4), round(gb[3], 4)]],
               "fields": len(f), "eto_cells": len(cells)}, open(os.path.join(out, "meta.json"), "w"), indent=1)
    print(f"{len(f)} fields, {f.acres.sum():,.0f} acres, {len(cells)} ETo cells")
    print("crop and Kc matching now comes from crops.xlsx (scripts/build_crops.py); the map applies it")

if __name__ == "__main__":
    main(*sys.argv[1:])
