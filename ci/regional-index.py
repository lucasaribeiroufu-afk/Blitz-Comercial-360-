"""One-shot public Overture Places snapshot for an urban test area.
No account, contacts, social handles, person searches, full partition scan or persistent DB.
Only the projected fields required for business-site discovery are read from Parquet.
"""
import io, json, os, re, sys, time
from collections import Counter
from datetime import datetime, timezone
from urllib.request import Request, build_opener, HTTPRedirectHandler
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

RELEASE = "2026-12-16.0"
REGION = "Uberlândia - MG"
# Urban sample, not the municipal boundary or a user's private location.
BBOX = (-48.32, -18.98, -48.22, -18.85)
CATEGORIES = ("medical_supply", "beauty_product_supplier", "cosmetic_and_beauty_supplies", "pharmaceutical_products_wholesaler", "physical_therapy", "massage_therapy")
PREFIX = f"overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/"
STAC = f"https://stac.overturemaps.org/{RELEASE}/collections.parquet"
MAX_INDEX_BYTES = 64 * 1024 * 1024
MAX_FILES = 12
MAX_ROWS = 250
MAX_DIAGNOSTIC_ROWS = 20000

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def intersects_bbox():
    w,s,e,n=BBOX
    return ((pc.field("bbox","xmin") < e) & (pc.field("bbox","xmax") > w) &
            (pc.field("bbox","ymin") < n) & (pc.field("bbox","ymax") > s))

def selected_paths(table):
    hits=table.filter((pc.field("collection")=="place") & (pc.field("type")=="Feature") & intersects_bbox())
    found=set()
    for assets in hits.column("assets").to_pylist():
        href=assets["aws"]["alternate"]["s3"]["href"]
        if not isinstance(href,str) or not href.startswith("s3://"+PREFIX):
            raise ValueError("Unexpected catalog path")
        p=href[5:]
        if not re.fullmatch(re.escape(PREFIX)+r"[A-Za-z0-9._=-]+\.parquet",p):
            raise ValueError("Unexpected file path")
        found.add(p)
    if len(found)>MAX_FILES: raise ValueError("Regional file cap exceeded; no full scan")
    return sorted(found)

def category_diagnostics(dataset):
    # No entity name or contact is read for the diagnostic; only counts.
    categories, statuses, selected_statuses = Counter(), Counter(), Counter()
    total=0
    scanner=dataset.scanner(columns=["taxonomy","operating_status"],filter=intersects_bbox(),
        batch_size=512,batch_readahead=1,fragment_readahead=1,use_threads=False)
    for batch in scanner.to_batches():
        for row in batch.to_pylist():
            tax=(row.get("taxonomy") or {}).get("primary") or "missing"
            status=row.get("operating_status") or "missing"
            if not isinstance(tax,str) or not re.fullmatch(r"[a-z_]{1,100}",tax): tax="other"
            if status not in ("open","temporarily_closed","permanently_closed","missing"): status="other"
            categories[tax]+=1;statuses[status]+=1
            if tax in CATEGORIES: selected_statuses[status]+=1
            total+=1
            if total>=MAX_DIAGNOSTIC_ROWS:
                return {"rows":total,"truncated":True,"topCategories":categories.most_common(20),"selectedCategories":{c:categories[c] for c in CATEGORIES},"statuses":dict(statuses),"selectedStatuses":dict(selected_statuses)}
    return {"rows":total,"truncated":False,"topCategories":categories.most_common(20),"selectedCategories":{c:categories[c] for c in CATEGORIES},"statuses":dict(statuses),"selectedStatuses":dict(selected_statuses)}

def project_places(dataset):
    # No addresses, phone, email, social or geometry columns are materialized.
    status=pc.field("operating_status")
    filt=intersects_bbox() & pc.field("taxonomy","primary").isin(CATEGORIES) & ((status=="open") | status.is_null())
    scanner=dataset.scanner(columns=["id","names","taxonomy","confidence","operating_status","websites"],
        filter=filt,batch_size=256,batch_readahead=1,fragment_readahead=1,use_threads=False)
    rows=[]
    for batch in scanner.to_batches():
        for item in batch.to_pylist():
            name=(item.get("names") or {}).get("primary")
            websites=item.get("websites") or []
            if not isinstance(name,str) or not name.strip() or not isinstance(websites,list): continue
            rows.append({"id":item["id"],"name":name.strip()[:160],"category":item["taxonomy"]["primary"],
                         "confidence":item.get("confidence"),"operatingStatus":item["operating_status"],
                         "websites":[x[:500] for x in websites[:3] if isinstance(x,str)]})
            if len(rows)>=MAX_ROWS: return rows,True
    return rows,False

def main():
    if os.environ.get("D101_REGIONAL_PROBE")!="ONE_SHOT_PUBLIC" or os.environ.get("GITHUB_REF")!="refs/heads/d101-product-radar-staging":
        raise SystemExit("Isolated CI only")
    start=time.monotonic()
    with build_opener(NoRedirect()).open(Request(STAC,headers={"User-Agent":"Blitz360-regional-index-test/1","Accept":"application/octet-stream"}),timeout=20) as r:
        data=r.read(MAX_INDEX_BYTES+1)
    if len(data)>MAX_INDEX_BYTES: raise ValueError("Catalog exceeds byte cap")
    table=pq.read_table(io.BytesIO(data),columns=["collection","type","bbox","assets"])
    paths=selected_paths(table)
    print(json.dumps({"phase":"catalog","release":RELEASE,"indexBytes":len(data),"intersectingFiles":len(paths)}),flush=True)
    if paths:
        s3=fs.S3FileSystem(anonymous=True,region="us-west-2",connect_timeout=5,request_timeout=15,retry_strategy=fs.AwsStandardS3RetryStrategy(max_attempts=1))
        dataset=ds.dataset(paths,filesystem=s3,format="parquet")
        diagnostics=category_diagnostics(dataset)
        print(json.dumps({"phase":"category_diagnostics",**diagnostics}),flush=True)
        rows,truncated=project_places(dataset)
    else:
        rows,truncated=[],False
    snapshot={"release":RELEASE,"region":REGION,"bbox":BBOX,"observedAt":datetime.now(timezone.utc).isoformat(),
              "elapsedMs":round((time.monotonic()-start)*1000),"files":len(paths),"truncated":truncated,"rows":rows}
    with open(sys.argv[1],"x",encoding="utf-8") as f: json.dump(snapshot,f,ensure_ascii=False,allow_nan=False)
    print(json.dumps({"phase":"regional_snapshot","owner":"Overture Maps Foundation and contributors","release":RELEASE,"categoryRows":len(rows),"truncated":truncated,"elapsedMs":snapshot["elapsedMs"]}),flush=True)

if __name__=="__main__": main()
