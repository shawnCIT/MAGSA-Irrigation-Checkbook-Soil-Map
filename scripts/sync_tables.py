"""Copy the published crop table and soil texture table (shawnCIT/crop-data) into data/.

Run by the weekly job (.github/workflows/update-tables.yml) or by hand:
    python scripts/sync_tables.py data
If a table cannot be fetched or looks wrong, the map keeps its current copy.
"""
import json, os, sys, urllib.request

BASE = "https://raw.githubusercontent.com/shawnCIT/crop-data/main/dist/"
TABLES = [  # file in crop-data, file here, list key, fields every row must have
    ("crops_california.json", "kc_table.json", "crops", {"crop", "group", "codes", "root_max_in", "p"}),
    ("soil_textures.json", "soil_textures.json", None, {"texture", "aw_in_ft"}),
]

def fetch(name):
    with urllib.request.urlopen(BASE + name, timeout=60) as r:
        return json.load(r)

def main(out="data"):
    meta_path = os.path.join(out, "meta.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    for src, dst, key, need in TABLES:
        try:
            doc = fetch(src)
            rows = doc[key] if key else doc["textures"]
            bad = [r.get("crop", r.get("texture", "?")) for r in rows if not need <= set(r)]
            if not rows or bad: raise ValueError(f"rows missing fields: {bad[:5]}")
        except Exception as e:
            print(f"{src}: not updated (keeping the current copy): {e}"); continue
        path = os.path.join(out, dst)
        new = rows if key else doc
        old = json.load(open(path)) if os.path.exists(path) else None
        if old == new: print(f"{src}: unchanged (version {doc.get('version')})"); continue
        json.dump(new, open(path, "w"), indent=1, ensure_ascii=False)
        meta["crop_table" if key else "soil_table"] = {"version": doc.get("version"), "date": doc.get("date"), "source": doc.get("source")}
        print(f"{src}: updated to version {doc.get('version')}")
    json.dump(meta, open(meta_path, "w"), indent=1)

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data")
