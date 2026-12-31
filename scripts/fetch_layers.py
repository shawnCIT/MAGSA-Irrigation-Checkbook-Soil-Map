"""Soil layers (horizons) for every soil map unit in data/soil_units.json, from USDA-NRCS SSURGO (Soil Data Access).

For the main (dominant) component of each map unit, one row per layer with representative values, in the units
farmers use: depth (in), texture, available water (in/ft), sand/silt/clay/organic matter (%), bulk density (g/cm3),
water content at 1/10, 1/3 and 15 bar and at saturation (% by volume), Ksat (in/hr), CaCO3 (%), gypsum (%),
SAR, CEC-7 (meq/100 g), EC (dS/m), pH (1:1 water), rock fragments (% by volume).

Usage: python scripts/fetch_layers.py data/soil_units.json data/soil_layers.json
"""
import sys, json
from sda import sda

units = json.load(open(sys.argv[1]))["units"]
keys = ",".join(sorted({str(u["mukey"]) for u in units}))
co = sda(f"""SELECT c.mukey, c.cokey, c.compname, c.comppct_r FROM component c WHERE c.mukey IN ({keys})""")
dom = {}
for c in sorted(co, key=lambda c: (c["mukey"], -float(c["comppct_r"] or 0), c["cokey"])):
    dom.setdefault(c["mukey"], c)
ck = ",".join(c["cokey"] for c in dom.values())
hz = sda(f"""SELECT h.cokey, h.chkey, h.hzname, h.hzdept_r, h.hzdepb_r, h.awc_r, h.sandtotal_r, h.silttotal_r, h.claytotal_r,
  h.om_r, h.dbthirdbar_r, h.wtenthbar_r, h.wthirdbar_r, h.wfifteenbar_r, h.wsatiated_r, h.ksat_r, h.caco3_r, h.gypsum_r,
  h.sar_r, h.cec7_r, h.ec_r, h.ph1to1h2o_r,
  (SELECT TOP 1 tg.texdesc FROM chtexturegrp tg WHERE tg.chkey=h.chkey AND tg.rvindicator='Yes') AS texdesc,
  (SELECT SUM(f.fragvol_r) FROM chfrags f WHERE f.chkey=h.chkey) AS frag
FROM chorizon h WHERE h.cokey IN ({ck})""")

def num(v, f=1.0, nd=1):
    try: return round(float(v) * f, nd)
    except (TypeError, ValueError): return None

by_co = {}
for h in hz: by_co.setdefault(h["cokey"], []).append(h)
out = {}
for mk, c in dom.items():
    rows = []
    for h in sorted(by_co.get(c["cokey"], []), key=lambda h: float(h["hzdept_r"] or 0)):
        rows.append(dict(
            name=h["hzname"], top_in=num(h["hzdept_r"], 1 / 2.54, 0), bot_in=num(h["hzdepb_r"], 1 / 2.54, 0),
            texture=h["texdesc"],
            aw_in_ft=num(h["awc_r"], 12, 2),                       # in/in -> in/ft
            sand=num(h["sandtotal_r"]), silt=num(h["silttotal_r"]), clay=num(h["claytotal_r"]),
            om=num(h["om_r"], 1, 2), bd=num(h["dbthirdbar_r"], 1, 2),
            w10=num(h["wtenthbar_r"]), w33=num(h["wthirdbar_r"]), w1500=num(h["wfifteenbar_r"]), wsat=num(h["wsatiated_r"]),
            ksat_in_hr=num(h["ksat_r"], 0.1417, 2),                # micrometers per second -> in/hr
            caco3=num(h["caco3_r"]), gypsum=num(h["gypsum_r"]), sar=num(h["sar_r"]), cec=num(h["cec7_r"]),
            ec=num(h["ec_r"]), ph=num(h["ph1to1h2o_r"]), frag=num(h["frag"], 1, 0)))
    out[mk] = dict(compname=c["compname"], comppct=num(c["comppct_r"], 1, 0), layers=rows)
json.dump({"source": "USDA-NRCS SSURGO via Soil Data Access; representative values (_r) of the main component",
           "units": out}, open(sys.argv[2], "w"), separators=(",", ":"))
print(len(out), "map units,", sum(len(u["layers"]) for u in out.values()), "layers")
