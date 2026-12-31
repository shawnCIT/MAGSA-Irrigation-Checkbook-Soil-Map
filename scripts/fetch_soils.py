"""Download SSURGO map-unit polygons + attributes for the GSA from Soil Data Access.

Per map unit (dominant component): name, texture, Ksat, hydrologic group, drainage,
restrictive layers (kind, hardness, depth to the top), and cumulative available water
(inches) at 12-in steps to 72 in for the whole profile. The app decides how deep roots
reach (it stops roots only at layers that restrict roots, unless the field was ripped).
"""
import sys, json, geopandas as gpd, pandas as pd, numpy as np
from shapely import wkt as W
from sda import sda
gsa = gpd.read_file(sys.argv[1])
area = gsa.geometry.iloc[0].buffer(0.002)
q = f"""SELECT mukey, mupolygongeo.STAsText() AS wkt FROM mupolygon
WHERE mupolygongeo.STIntersects(geometry::STGeomFromText('{area.envelope.wkt}',4326))=1"""
rows = sda(q)
soil = gpd.GeoDataFrame({"mukey": [r["mukey"] for r in rows]},
                        geometry=[W.loads(r["wkt"]) for r in rows], crs=4326)
soil = soil[soil.intersects(area)].copy()
print(len(soil), "soil polygons in the GSA")
keys = ",".join(sorted(set(soil.mukey)))
mu = pd.DataFrame(sda(f"""SELECT mu.mukey, mu.musym, mu.muname, ma.aws0150wta, ma.hydgrpdcd, ma.drclassdcd
FROM mapunit mu JOIN muaggatt ma ON ma.mukey=mu.mukey WHERE mu.mukey IN ({keys})""")).set_index("mukey")
co = pd.DataFrame(sda(f"""SELECT c.mukey, c.cokey, c.compname, c.comppct_r
FROM component c WHERE c.mukey IN ({keys})"""))
co["comppct_r"] = pd.to_numeric(co.comppct_r)
dom = co.sort_values(["mukey", "comppct_r", "cokey"], ascending=[True, False, True]).groupby("mukey").first()
ck = ",".join(dom.cokey)
rs = pd.DataFrame(sda(f"""SELECT r.cokey, r.reskind, r.reshard, r.resdept_r, r.resdepb_r
FROM corestrictions r WHERE r.cokey IN ({ck})"""))
for c in ["resdept_r", "resdepb_r"]:
    if c in rs: rs[c] = pd.to_numeric(rs[c])
hz = pd.DataFrame(sda(f"""SELECT h.cokey, h.hzdept_r, h.hzdepb_r, h.ksat_r, h.awc_r,
  (SELECT TOP 1 tg.texdesc FROM chtexturegrp tg WHERE tg.chkey=h.chkey AND tg.rvindicator='Yes') AS texdesc
FROM chorizon h WHERE h.cokey IN ({ck})"""))
for c in ["hzdept_r", "hzdepb_r", "ksat_r", "awc_r"]: hz[c] = pd.to_numeric(hz[c])
STEPS_IN = [12, 24, 36, 48, 60, 72]
out = []
for mk, d in dom.iterrows():
    h = hz[hz.cokey == d.cokey].sort_values("hzdept_r")
    rr = rs[rs.cokey == d.cokey].sort_values("resdept_r") if len(rs) else rs
    restrictions = [dict(kind=r.reskind, hard=r.reshard, top_in=None if pd.isna(r.resdept_r) else round(r.resdept_r / 2.54))
                    for _, r in rr.iterrows()] if len(rr) else []
    res = rr.resdept_r.min() if len(rr) else np.nan
    lim = 999                                     # whole profile; the app applies root limits
    aws = []
    for s in STEPS_IN:
        z = min(s * 2.54, lim); tot = 0.0
        for _, r in h.iterrows():
            top, bot = r.hzdept_r, min(r.hzdepb_r, z)
            if bot > top and pd.notna(r.awc_r): tot += r.awc_r * (bot - top)
        aws.append(round(tot / 2.54, 2))          # cm water -> inches
    surf = h.iloc[0] if len(h) else None
    top150 = h[h.hzdept_r < 150]
    out.append(dict(mukey=mk, compname=d.compname, comppct=d.comppct_r,
        texture=None if surf is None else surf.texdesc,
        ksat_surf_inhr=None if surf is None or pd.isna(surf.ksat_r) else round(surf.ksat_r * 0.1417, 2),
        ksat_min_inhr=None if top150.ksat_r.dropna().empty else round(top150.ksat_r.min() * 0.1417, 3),
        restrict_in=None if pd.isna(res) else round(res / 2.54),
        restrictions=restrictions,
        aws_in=aws))
D = pd.DataFrame(out).set_index("mukey")
A = mu.join(D)
A["aws0150_in"] = (pd.to_numeric(A.aws0150wta) / 2.54).round(2)   # map-unit weighted, 0-150 cm
A = A.drop(columns="aws0150wta")
json.dump({"steps_in": STEPS_IN, "units": A.reset_index().replace({np.nan: None}).to_dict("records")},
          open(sys.argv[3], "w"), indent=0, default=str)
soil[["mukey", "geometry"]].to_file(sys.argv[2], driver="GeoJSON")
print(len(A), "map units"); print(A.head(8).to_string())
