"""Minimal USDA Soil Data Access client with retries (SDA intermittently bounces requests)."""
import json, time, urllib.request, urllib.error
URL = "https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest"
def sda(sql, tries=8):
    body = json.dumps({"query": " ".join(sql.split()), "format": "JSON+COLUMNNAME"}).encode()
    for i in range(tries):
        req = urllib.request.Request(URL, data=body, headers={"Content-Type": "application/json"})
        try:
            raw = urllib.request.urlopen(req, timeout=300).read()
            if raw.strip().startswith(b"{"):
                rows = json.loads(raw).get("Table", [])
                return [dict(zip(rows[0], r)) for r in rows[1:]] if rows else []
        except urllib.error.HTTPError as e:
            if e.code == 400: raise RuntimeError(e.read().decode()[:600])
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(min(5 * (i + 1), 30))
    raise RuntimeError("Soil Data Access did not answer after several tries")
