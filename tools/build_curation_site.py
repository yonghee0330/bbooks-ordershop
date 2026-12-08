#!/usr/bin/env python3
"""큐레이션 사이트용 데이터 만들기 → site/data/curation.json, site/data/naver.json

  python3 tools/build_curation_site.py [큐레이션 파일]
    기본 큐레이션 파일: ../reader-order/data/curation_sets.json (써든리 이달 큐레이션 + 0.1평 문학상 점주 작가 코너)

- curation.json: 세트마다 책 목록. 책은 시트 재고 항목(서가|시트 제목 = key)과 ISBN/제목으로 맞춤.
  재고에 없는 책은 key 가 빈 값 → 사이트에서 '매장 문의'로만 보임.
- naver.json: 시트 항목(서가|시트 제목) → 네이버 스마트스토어 채널상품번호 (data/naver/registered.json + catalog.json 에서).
  네이버 등록(naver_products.py register) 뒤에도 다시 돌린다.
"""
import json, os, re, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "reader-order", "data", "curation_sets.json")


def norm(s):
    return re.sub(r"[^\w]+|_", "", str(s or "").lower())


def inventory():
    cfg = open(os.path.join(SITE, "config.js"), encoding="utf-8").read()
    m = re.search(r"https://script\.google\.com/macros/s/[^\"']+", cfg)
    if m:
        try:
            with urllib.request.urlopen(m.group(0) + "?action=inventory", timeout=90) as r:
                js = json.loads(r.read().decode("utf-8"))
                if js.get("items"):
                    return js["items"]
        except Exception as e:  # noqa: BLE001
            print("실시간 재고를 못 읽어 로컬 파일 사용:", e)
    return json.load(open(os.path.join(SITE, "data", "inventory.json"), encoding="utf-8"))["items"]


def main():
    sets = json.load(open(SRC, encoding="utf-8"))
    items = inventory()
    books = json.load(open(os.path.join(SITE, "data", "books.json"), encoding="utf-8"))
    isbn_of = lambda i: str((books.get(norm(i["title"])) or {}).get("isbn") or "")
    out, missing = [], []
    for s in sets:
        kind = "prize" if s["id"] == "prize" else "month"
        bs = []
        for b in s["books"]:
            label = b.get("shelfLabel") or ""
            shelf = b.get("shelf") or label.split(" ")[0]
            shelf = {"BB": "B", "용서점": "B"}.get(shelf, shelf)
            c = [i for i in items if b.get("isbn") and isbn_of(i).endswith(b["isbn"])] \
                or [i for i in items if norm(b["title"]) and norm(b["title"]) in norm(i["title"])]
            same = [i for i in c if i["shelf"] == shelf] or c
            same.sort(key=lambda i: (i["stock"] <= 0, i["shelf"] != shelf))
            key = (same[0]["shelf"] + "|" + same[0]["title"].strip()) if same else ""
            if not key:
                missing.append(f'{s["name"]} — {b["title"]}')
            bs.append({
                "id": b["id"], "key": key, "title": b["title"], "author": b.get("author", ""),
                "publisher": b.get("publisher", ""), "isbn": b.get("isbn", ""), "price": b.get("price", 0),
                "cover": b.get("cover", ""), "desc": b.get("desc", ""), "tags": b.get("tags", []),
                "shelf": shelf, "shelfLabel": label, "pubdate": b.get("pubdate", ""),
            })
        out.append({"id": s["id"], "kind": kind, "name": s["name"], "desc": s.get("desc", ""), "books": bs})
    json.dump({"source": "써든리 큐레이션", "sets": out}, open(os.path.join(SITE, "data", "curation.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)

    nav = {}
    D = os.path.join(ROOT, "data", "naver")
    if os.path.exists(os.path.join(D, "registered.json")):
        reg = json.load(open(os.path.join(D, "registered.json"), encoding="utf-8"))
        cat = json.load(open(os.path.join(D, "catalog.json"), encoding="utf-8"))["items"]
        for p in cat:
            r = reg.get(p["key"])
            if r and r.get("channelProductNo"):
                for m in p["members"]:
                    nav[m["key"]] = r["channelProductNo"]
    shown = {b["key"] for s in out for b in s["books"] if b["key"]}
    nav = {k: v for k, v in nav.items() if k.startswith("B|") or k in shown}   # 사이트에 보이는 책만(직영 + 큐레이션)
    json.dump(nav, open(os.path.join(SITE, "data", "naver.json"), "w", encoding="utf-8"), ensure_ascii=False)
    n = sum(len(s["books"]) for s in out)
    print(f"큐레이션 {len(out)}세트 {n}권 (재고 연결 {n - len(missing)}) / 네이버 연결 {len(nav)}건")
    for m in missing:
        print("  재고 없음:", m)


if __name__ == "__main__":
    main()
