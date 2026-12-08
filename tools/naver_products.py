#!/usr/bin/env python3
"""비북스 숍 책 → 네이버 스마트스토어 상품 등록.

  .venv/bin/python tools/naver_products.py build            # 사이트와 같은 기준으로 등록 대상 만들기 → data/naver/catalog.json
  .venv/bin/python tools/naver_products.py register --limit 3 [--keys "B|제목" ...]   # 실제 등록(공개됨)
  .venv/bin/python tools/naver_products.py report           # 못 넣은 책 목록 → data/naver/failed.csv

상태 파일 (data/naver/):
  catalog.json        등록 대상(사이트 표시 기준, 재고·표지·소개·ISBN)
  categories.json     key → 네이버 리프 카테고리 ID (분류 결과)
  registered.json     key → {originProductNo, smartstoreChannelProductNo, ...}  (다시 실행해도 중복 등록 안 함)
  failed.json         key → 마지막 실패 이유
키는 .env, 연결은 naver_api.py. 주소록·묶음배송 그룹·반품 택배사는 스토어 설정에서 그때그때 읽는다.
"""
import argparse, csv, json, mimetypes, os, re, sys, time, urllib.parse, urllib.request, uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import naver_api as api  # noqa: E402

ROOT = api.ROOT
D = os.path.join(ROOT, "data", "naver")
SITE = os.path.join(ROOT, "site")
LIVE_URL_RE = re.compile(r"https://script\.google\.com/macros/s/[^\"']+")

USED_BOOK, USED_COMIC = "50011060", "50011080"   # 도서>중고도서>도서 / 만화
BASE_FEE, FREE_OVER = 3000, 30000                  # 사이트와 같은 배송비
RETURN_FEE, EXCHANGE_FEE = 3000, 6000
DELIVERY_COMPANY = "CJGLS"   # CJ대한통운 (2026-12-08 사용자 결정, 이전 HANJIN)
FOREIGN = {c["id"] for c in (json.load(open(os.path.join(D, "book_categories.json"), encoding="utf-8"))
                             if os.path.exists(os.path.join(D, "book_categories.json")) else []) if c["name"].startswith("도서>외국도서")}                        # 스토어 기본 반품 택배사(한진)와 맞춤


def norm(s):
    return re.sub(r"[^\w]+|_", "", str(s or "").lower())


def split(t):
    t = str(t).strip()
    m = re.match(r"^(.*?)\s*[\(（]([^()（）]*)[\)）]\s*$", t)
    return (m.group(1), m.group(2)) if m else (t, "")


def jload(name, default):
    p = os.path.join(D, name)
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else default


def jsave(name, obj):
    os.makedirs(D, exist_ok=True)
    p = os.path.join(D, name)
    tmp = p + ".tmp"
    json.dump(obj, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    os.replace(tmp, p)


def site_config():
    t = open(os.path.join(SITE, "config.js"), encoding="utf-8").read()
    def arr(name):
        m = re.search(name + r"\s*:\s*\[(.*?)\]", t, re.S)
        if not m:
            return []
        body = re.sub(r"//[^\n]*", "", m.group(1))
        return re.findall(r'"([^"]*)"', body)
    return t, arr("hideShelves"), arr("hideTitleWords"), arr("hideItems")


def live_inventory(cfg_text):
    m = LIVE_URL_RE.search(cfg_text)
    if m:
        try:
            with urllib.request.urlopen(m.group(0) + "?action=inventory", timeout=90) as r:
                js = json.loads(r.read().decode("utf-8"))
                if js.get("items"):
                    return js["items"], "live " + str(js.get("generatedAt") or "")
        except Exception as e:  # noqa: BLE001
            print("실시간 재고를 못 읽어 로컬 파일 사용:", e)
    return json.load(open(os.path.join(SITE, "data", "inventory.json"), encoding="utf-8"))["items"], "local"


def big_cover(url):
    """카카오 썸네일(120px) → 원본 이미지 주소."""
    if "kakaocdn.net/thumb" in url:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        if q.get("fname"):
            return q["fname"][0]
    return url


def build():
    cfg, hide_shelves, hide_words, hide_items = site_config()
    items, src = live_inventory(cfg)
    books = json.load(open(os.path.join(SITE, "data", "books.json"), encoding="utf-8"))
    ov = json.load(open(os.path.join(SITE, "data", "overrides.json"), encoding="utf-8"))
    for k, o in ov.items():
        b = dict(books.get(k) or {})
        if o.get("cover"): b["thumbnail"] = o["cover"]
        b["typo"] = bool(o.get("typo"))
        if o.get("desc"): b["contents"] = o["desc"]
        if o.get("title"): b["title"] = o["title"]
        if o.get("author"): b["authors"] = [o["author"]]
        if o.get("publisher"): b["publisher"] = o["publisher"]
        books[k] = b
    out = []
    for i in items:
        if i["shelf"] in hide_shelves or any(w in i["title"] for w in hide_words) \
                or f'{i["shelf"]}|{i["title"].strip()}' in hide_items:
            continue
        if not (i["stock"] > 0 or str(i["cat"]).startswith("새책")):
            continue
        t0, hint = split(i["title"])
        b = books.get(norm(i["title"])) or {}
        isbn = re.findall(r"97[89]\d{10}", str(b.get("isbn") or "")) or re.findall(r"97[89]\d{10}", str(i.get("barcode") or ""))
        cover = b.get("thumbnail") or ""
        out.append({
            "key": f'{i["shelf"]}|{i["title"].strip()}',
            "shelf": i["shelf"], "shelfName": i["shelfName"], "cat": i["cat"], "sheetTitle": i["title"],
            "name": (b.get("title") or t0).strip(),
            "authors": [a for a in (b.get("authors") or ([hint] if hint else [])) if a],
            "translators": b.get("translators") or [],
            "publisher": b.get("publisher") or i.get("publisher") or "",
            "pubdate": (b.get("pubdate") or "")[:10],
            "isbn": isbn[0] if isbn else "",
            "price": int(i["price"] or 0), "listPrice": int(b.get("listPrice") or i.get("listPrice") or 0),
            "stock": max(int(i["stock"] or 0), 0),
            "cover": big_cover(cover) if cover.startswith("http") else cover,
            "typo": bool(b.get("typo")),
            "desc": (b.get("contents") or "").strip(),
        })
    # 같은 책이 여러 서가에 있으면 네이버 중복 등록 금지 → 한 상품으로 합침(새책/중고 따로, ISBN 또는 제목 기준).
    # 재고 = 서가 재고 합, 가격·표지·소개 = 대표 서가(재고 있는 직영 B 우선, 다음은 재고 많은 서가).
    groups = {}
    for x in out:
        gk = ("OLD|" if x["cat"] == "중고" else "NEW|") + (x["isbn"] or "t:" + norm(x["name"]))
        groups.setdefault(gk, []).append(x)
    extra = jload("extra.json", {})   # fill_dates 로 찾은 출간일·ISBN (그룹 키는 바꾸지 않음)
    prods = []
    for gk, ms in groups.items():
        for m in ms:
            e = extra.get(m["key"]) or {}
            if not m["pubdate"] and e.get("pubdate"): m["pubdate"] = e["pubdate"]
            if not m["isbn"] and e.get("isbn"): m["isbn"] = e["isbn"]
        ms.sort(key=lambda m: (m["stock"] <= 0, m["shelf"] != "B", -m["stock"], not m["cover"], m["typo"]))
        p = dict(ms[0])
        p["key"] = gk
        p["stock"] = sum(m["stock"] for m in ms)
        p["members"] = [{"key": m["key"], "shelf": m["shelf"], "stock": m["stock"], "price": m["price"]} for m in ms]
        if not p["cover"]:
            p["cover"] = next((m["cover"] for m in ms if m["cover"]), "")
        if not p["desc"]:
            p["desc"] = next((m["desc"] for m in ms if m["desc"]), "")
        p["priceMismatch"] = len({m["price"] for m in ms if m["stock"] > 0}) > 1
        prods.append(p)
    jsave("catalog.json", {"source": src, "builtAt": time.strftime("%Y-%m-%d %H:%M"), "items": prods})
    used = sum(1 for x in prods if x["cat"] == "중고")
    print(f"사이트 표시 {len(out)}건 → 네이버 상품 {len(prods)}종 (여러 서가 합침 {sum(len(p['members']) > 1 for p in prods)}) / "
          f"재고 있음 {sum(p['stock'] > 0 for p in prods)}, 품절 새책 {sum(p['stock'] == 0 for p in prods)}, 중고 {used} / "
          f"ISBN {sum(bool(p['isbn']) for p in prods)} / 표지 {sum(bool(p['cover']) for p in prods)} — {src}")


# ---------- 네이버 쪽 ----------

class Naver:
    def __init__(self):
        self.tok, _ = api.token()
        self.t0 = time.time()
        self.last = 0.0

    def call(self, method, path, data=None):
        for attempt in range(5):
            wait = 0.55 - (time.time() - self.last)
            if wait > 0: time.sleep(wait)
            if time.time() - self.t0 > 9000:   # 토큰 3시간 → 2.5시간마다 새로
                self.tok, _ = api.token(); self.t0 = time.time()
            self.last = time.time()
            st, js = api.req(method, path, self.tok, data=data)
            if st == 429 or (st >= 500 and attempt < 4):
                time.sleep(2 + attempt * 3); continue
            return st, js
        return st, js

    def upload(self, img_bytes, filename):
        boundary = uuid.uuid4().hex
        ctype = mimetypes.guess_type(filename)[0] or "image/jpeg"
        body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"imageFiles\"; filename=\"{filename}\"\r\n"
                f"Content-Type: {ctype}\r\n\r\n").encode() + img_bytes + f"\r\n--{boundary}--\r\n".encode()
        for attempt in range(4):
            wait = 0.55 - (time.time() - self.last)
            if wait > 0: time.sleep(wait)
            self.last = time.time()
            r = urllib.request.Request(api.BASE + "/v1/product-images/upload", data=body, method="POST", headers={
                "Authorization": "Bearer " + self.tok, "Content-Type": f"multipart/form-data; boundary={boundary}"})
            try:
                with urllib.request.urlopen(r, timeout=60) as res:
                    js = json.loads(res.read().decode())
                    return js["images"][0]["url"]
            except urllib.error.HTTPError as e:
                msg = e.read().decode("utf-8", "replace")[:300]
                if e.code == 429 or e.code >= 500:
                    time.sleep(2 + attempt * 3); continue
                raise RuntimeError(f"이미지 업로드 실패 {e.code}: {msg}")
        raise RuntimeError("이미지 업로드 실패(재시도 초과)")


def fetch_cover(src):
    if not src:
        raise RuntimeError("표지 없음")
    if src.startswith("http"):
        req = urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
        name = "cover.png" if data[:4] == b"\x89PNG" else "cover.jpg"
    else:
        p = os.path.join(SITE, src)
        data = open(p, "rb").read()
        name = os.path.basename(p)
    if len(data) < 2500:
        raise RuntimeError("표지 이미지가 너무 작음")
    if not (data[:3] == b"\xff\xd8\xff" or data[:4] == b"\x89PNG"):   # webp 등 → JPEG 로 변환(macOS sips)
        import subprocess, tempfile
        with tempfile.TemporaryDirectory() as td:
            src_p, out_p = os.path.join(td, "in.img"), os.path.join(td, "out.jpg")
            open(src_p, "wb").write(data)
            subprocess.run(["sips", "-s", "format", "jpeg", src_p, "--out", out_p], check=True, capture_output=True)
            data, name = open(out_p, "rb").read(), "cover.jpg"
    return data, name


def clean(s, n=100):
    """네이버 상품명·도서명에 못 쓰는 문자(\\ * ? " < >) 정리."""
    s = str(s or "").replace("?", "？").replace("*", "＊").replace('"', "'").replace("<", "〈").replace(">", "〉").replace("\\", " ")
    return re.sub(r"\s+", " ", s).strip()[:n]


def esc(s):
    return (str(s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def detail_html(x, img_url):
    meta = []
    if x["authors"]: meta.append("지은이 " + esc(", ".join(x["authors"])))
    if x["translators"]: meta.append("옮긴이 " + esc(", ".join(x["translators"])))
    if x["publisher"]: meta.append("출판사 " + esc(x["publisher"]))
    if x["pubdate"]: meta.append("출간일 " + x["pubdate"])
    if x["isbn"]: meta.append("ISBN " + x["isbn"])
    shelf = "비북스 직영" if x["shelf"] == "B" else f'비북스 0.1평 서가 〈{esc(x["shelfName"])}〉'
    used = x["cat"] == "중고"
    parts = [
        '<div style="max-width:860px;margin:0 auto;padding:24px 16px;font-size:16px;line-height:1.8;color:#222;">',
        f'<p style="text-align:center;"><img src="{img_url}" alt="{esc(x["name"])}" style="max-width:420px;width:100%;"></p>',
        f'<h2 style="font-size:22px;margin:28px 0 8px;">{esc(x["name"])}</h2>',
        f'<p style="color:#666;font-size:14px;">{" · ".join(meta)}</p>' if meta else "",
    ]
    if x["desc"]:
        parts.append(f'<h3 style="font-size:18px;margin:28px 0 8px;">책 소개</h3><p>{esc(x["desc"])}</p>')
    if used:
        parts.append('<p style="background:#f6f6f1;padding:12px 14px;border-radius:8px;">중고 도서입니다. 한 권뿐인 실물이며, 사용감이 있을 수 있어요.</p>')
    parts.append(
        '<hr style="border:0;border-top:1px solid #e5e5e5;margin:32px 0 20px;">'
        f'<p style="font-size:14px;color:#555;">이 책은 부천 원미동 동네책방 <b>비북스</b>의 {shelf}에서 고른 책입니다. '
        '매장과 온라인에서 함께 판매하고 있어 주문이 몰리면 품절 안내를 드릴 수 있어요.</p>'
        '<p style="font-size:14px;color:#555;">학교·회사·도서관 등 단체 도서 주문도 받습니다. 스토어 문의로 연락 주세요.</p>'
        '</div>')
    return "".join(p for p in parts if p)


def payload(x, cat_id, img_url, store):
    used = x["cat"] == "중고"
    authors = [clean(a, 29) for a in (x["authors"] or [x["publisher"] or "비북스"])][:10]
    publisher = x["publisher"] or "비북스"
    pubdate = x["pubdate"] if re.match(r"\d{4}-\d{2}-\d{2}$", x["pubdate"] or "") else ""
    name = clean(("[중고] " if used else "") + x["name"])
    detail = {
        "afterServiceInfo": {"afterServiceTelephoneNumber": store["phone"],
                             "afterServiceGuideContent": "스토어 문의 또는 전화로 연락 주세요."},
        "originAreaInfo": {"originAreaCode": "03", "content": "상세 설명에 표시"} if cat_id in FOREIGN else {"originAreaCode": "00"},
        "minorPurchasable": True,
        "productInfoProvidedNotice": {
            "productInfoProvidedNoticeType": "BOOKS",
            "books": {
                "returnCostReason": "상품 상세 참조", "noRefundReason": "상품 상세 참조",
                "qualityAssuranceStandard": "상품 상세 참조", "compensationProcedure": "상품 상세 참조",
                "troubleShootingContents": "상품 상세 참조",
                "title": clean(x["name"]), "author": clean(", ".join(authors)), "publisher": clean(publisher),
                "size": "상품 상세 참조", "pages": "상품 상세 참조", "components": "상품 상세 참조",
                "description": "상품 상세 참조",
                **({"publishDate": pubdate} if pubdate else {"publishDateText": "상품 상세 참조"}),
            },
        },
        "bookInfo": {
            **({"publishDay": pubdate} if pubdate else {}),
            "publisher": {"text": publisher},
            "authors": [{"text": a} for a in authors],
            **({"translators": [{"text": t} for t in x["translators"]]} if x["translators"] else {}),
        },
    }
    if x["isbn"]:
        detail["isbnInfo"] = {"isbn13": x["isbn"]}
    else:
        detail["isbnInfo"] = {"independentPublicationYn": True}
    return {
        "originProduct": {
            "statusType": "SALE" if x["stock"] > 0 else "OUTOFSTOCK",
            "saleType": "OLD" if used else "NEW",
            "leafCategoryId": cat_id,
            "name": name,
            "detailContent": detail_html(x, img_url),
            "images": {"representativeImage": {"url": img_url}},
            "salePrice": x["price"],
            "stockQuantity": x["stock"],
            "deliveryInfo": {
                "deliveryType": "DELIVERY", "deliveryAttributeType": "NORMAL",
                "deliveryCompany": DELIVERY_COMPANY,
                "deliveryBundleGroupUsable": True, "deliveryBundleGroupId": store["bundle"],
                "deliveryFee": {"deliveryFeeType": "CONDITIONAL_FREE", "baseFee": BASE_FEE,
                                "freeConditionalAmount": FREE_OVER, "deliveryFeePayType": "PREPAID"},
                "claimDeliveryInfo": {"returnDeliveryFee": RETURN_FEE, "exchangeDeliveryFee": EXCHANGE_FEE,
                                      "shippingAddressId": store["release"], "returnAddressId": store["return"]},
            },
            "detailAttribute": detail,
        },
        "smartstoreChannelProduct": {"naverShoppingRegistration": True, "channelProductDisplayStatusType": "ON"},
    }


def store_info(nv):
    st, js = nv.call("GET", "/v1/seller/addressbooks-for-page?page=1&size=20")
    books = js.get("addressBooks") or []
    rel = next(a for a in books if a["addressType"] == "RELEASE")
    ret = next(a for a in books if a["addressType"] == "REFUND_OR_EXCHANGE")
    st, js = nv.call("GET", "/v1/product-delivery-info/bundle-groups?page=1&size=20")
    bundle = next(g["id"] for g in js["contents"] if g.get("baseGroup"))
    return {"release": rel["addressBookNo"], "return": ret["addressBookNo"], "phone": rel["phoneNumber1"], "bundle": bundle}


def err_text(js):
    if not isinstance(js, dict):
        return str(js)[:300]
    inv = js.get("invalidInputs") or []
    s = js.get("message") or js.get("code") or ""
    if inv:
        s += " | " + "; ".join(f'{v.get("name")}: {v.get("message")}' for v in inv[:4])
    return s[:400]


def register(limit, keys, include_soldout):
    cat = jload("catalog.json", None)
    if not cat:
        sys.exit("먼저 build")
    cats = jload("categories.json", {})
    done = jload("registered.json", {})
    failed = jload("failed.json", {})
    todo = [x for x in cat["items"] if x["key"] not in done and (not keys or x["key"] in keys)]
    nv = Naver()
    store = store_info(nv)
    n_ok = n_fail = 0
    by_key = {x["key"]: x for x in cat["items"]}
    isbn_done = {by_key[k]["isbn"] for k in done if k in by_key and by_key[k]["isbn"]}
    for x in todo:
        if limit and n_ok + n_fail >= limit:
            break
        if x["isbn"] and x["isbn"] in isbn_done:
            failed[x["key"]] = "같은 ISBN 상품이 이미 등록됨(서가 합치기 확인 필요)"; n_fail += 1; continue
        if x["stock"] <= 0 and not include_soldout:
            failed[x["key"]] = "재고 0 (품절 새책) — 네이버에서는 살 수 없어 보류"
            continue
        cat_id = cats.get(x["key"]) or (USED_BOOK if x["cat"] == "중고" else None)
        if x["cat"] == "중고" and cat_id not in (USED_BOOK, USED_COMIC):
            cat_id = USED_COMIC if "만화" in cats.get(x["key"] + "#hint", "") else USED_BOOK
        if not cat_id:
            failed[x["key"]] = "카테고리 미지정"; n_fail += 1; continue
        if x["price"] <= 0:
            failed[x["key"]] = "판매가 없음"; n_fail += 1; continue
        if not re.match(r"\d{4}-\d{2}-\d{2}$", x["pubdate"] or ""):
            failed[x["key"]] = "출간일 정보 없음(네이버 필수) — 출간일(또는 ISBN)을 알려 주시면 다시 등록"; n_fail += 1; continue
        if x["price"] < 10 or x["price"] % 10:
            failed[x["key"]] = f"판매가 {x['price']}원 — 네이버는 10원 단위만 가능"; n_fail += 1; continue
        try:
            data, fname = fetch_cover(x["cover"])
            img = nv.upload(data, fname)
        except Exception as e:  # noqa: BLE001
            failed[x["key"]] = f"표지: {e}"; n_fail += 1; jsave("failed.json", failed); continue
        body = payload(x, cat_id, img, store)
        st, js = nv.call("POST", "/v2/products", body)
        if st == 400 and "independentPublicationYn" in err_text(js):   # 잡지 등 독립출판 표시를 못 쓰는 분류
            body["originProduct"]["detailAttribute"].pop("isbnInfo", None)
            st, js = nv.call("POST", "/v2/products", body)
        if st == 200 and js and js.get("originProductNo"):
            done[x["key"]] = {"originProductNo": js["originProductNo"],
                              "channelProductNo": js.get("smartstoreChannelProductNo"),
                              "category": cat_id, "price": x["price"], "stock": x["stock"],
                              "at": time.strftime("%Y-%m-%d %H:%M")}
            failed.pop(x["key"], None)
            n_ok += 1
            print(f"OK  {x['key']}  → {js.get('smartstoreChannelProductNo')}")
            jsave("registered.json", done)
        else:
            failed[x["key"]] = f"등록 실패 {st}: {err_text(js)}"
            n_fail += 1
            print(f"ERR {x['key']}  {failed[x['key']]}")
        jsave("failed.json", failed)
    print(f"이번 실행: 성공 {n_ok}, 실패 {n_fail} / 누적 등록 {len(done)}")


def report():
    cat = {x["key"]: x for x in jload("catalog.json", {"items": []})["items"]}
    failed = jload("failed.json", {})
    done = jload("registered.json", {})
    p = os.path.join(D, "failed.csv")
    with open(p, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["서가", "서가 이름", "구분", "시트 제목", "판매가", "재고", "ISBN", "못 넣은 이유"])
        rows = []
        for k, why in failed.items():
            if k in done: continue
            x = cat.get(k, {})
            shelves = ", ".join(m["shelf"] for m in x.get("members", [])) or x.get("shelf", "")
            rows.append([shelves, x.get("shelfName", ""), x.get("cat", ""), x.get("sheetTitle", k),
                         x.get("price", ""), x.get("stock", ""), x.get("isbn", ""), why])
        for r in sorted(rows, key=lambda r: (r[7], r[0], r[3])):
            w.writerow(r)
    print("등록", len(done), "/ 못 넣음", len([k for k in failed if k not in done]), "→", p)


def fill_dates():
    """출간일 없는 책을 카카오책에서 '제목 완전 일치 + 같은 출판사'로 다시 찾아 data/naver/extra.json 에 저장."""
    key = ""
    for line in open(os.path.join(ROOT, ".env"), encoding="utf-8"):
        if line.startswith("KAKAO_REST_KEY="): key = line.split("=", 1)[1].strip()
    cat = jload("catalog.json", {"items": []})["items"]
    extra = jload("extra.json", {})
    found = 0
    for x in cat:
        if x["pubdate"] or x["stock"] <= 0:
            continue
        for m in x["members"]:
            if m["key"] in extra: continue
            q = urllib.parse.urlencode({"query": x["name"], "size": 10, "target": "title"})
            r = urllib.request.Request("https://dapi.kakao.com/v3/search/book?" + q, headers={"Authorization": "KakaoAK " + key})
            try:
                docs = json.loads(urllib.request.urlopen(r, timeout=20).read().decode())["documents"]
            except Exception as e:  # noqa: BLE001
                print("검색 실패", x["name"], e); continue
            time.sleep(0.15)
            hit = [d for d in docs if norm(d["title"]) == norm(x["name"])
                   and (not x["publisher"] or norm(d["publisher"]) == norm(x["publisher"]))]
            hit.sort(key=lambda d: d.get("datetime") or "", reverse=True)
            if hit and hit[0].get("datetime"):
                d = hit[0]
                isbn = re.findall(r"97[89]\d{10}", d.get("isbn") or "")
                extra[m["key"]] = {"pubdate": d["datetime"][:10], **({"isbn": isbn[0]} if isbn else {})}
                found += 1
            else:
                extra[m["key"]] = {}
    jsave("extra.json", extra)
    print("출간일 찾음", found, "/ 점검", len(extra))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["build", "register", "report", "fill_dates"])
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--keys", nargs="*")
    ap.add_argument("--include-soldout", action="store_true")
    a = ap.parse_args()
    if a.cmd == "build": build()
    elif a.cmd == "register": register(a.limit, set(a.keys or []), a.include_soldout)
    elif a.cmd == "fill_dates": fill_dates()
    else: report()
