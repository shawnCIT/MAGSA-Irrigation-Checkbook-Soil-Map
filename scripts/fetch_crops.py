"""Download DWR Statewide Crop Mapping fields that touch the GSA (GeoJSON, paged)."""
import json, sys, time, urllib.parse, urllib.request
import geopandas as gpd
SERVICE = ("https://utility.arcgis.com/usrsvcs/servers/39b63601dfb34274899d15a13465644e/rest/services/"
           "Planning/i15_Crop_Mapping_2024_Provisional/MapServer/0")
gsa = gpd.read_file(sys.argv[1]); x0, y0, x1, y1 = gsa.total_bounds
def q(**p):
    url = SERVICE + "/query?" + urllib.parse.urlencode(p)
    for i in range(6):
        try:
            return json.load(urllib.request.urlopen(url, timeout=300))
        except Exception as e:
            err = e; time.sleep(10 * (i + 1))
    raise RuntimeError(f"crop service did not answer: {err}")
base = dict(geometry=f"{x0},{y0},{x1},{y1}", geometryType="esriGeometryEnvelope", inSR=4326,
            spatialRel="esriSpatialRelIntersects", where="1=1")
ids = sorted(q(**base, returnIdsOnly="true", f="json")["objectIds"])
print(len(ids), "crop polygons in the GSA box")
feats = []
for i in range(0, len(ids), 500):
    d = q(objectIds=",".join(map(str, ids[i:i + 500])), outFields="*", outSR=4326, f="geojson")
    feats += d["features"]
json.dump({"type": "FeatureCollection", "features": feats}, open(sys.argv[2], "w"))
print(len(feats), "features saved")
