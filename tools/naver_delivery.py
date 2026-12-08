#!/usr/bin/env python3
"""이미 등록한 네이버 상품의 택배사 바꾸기 (2026-12-08: 한진 → CJ대한통운).

  .venv/bin/python tools/naver_delivery.py test            # 첫 상품 1개만 바꾸고 결과 확인
  .venv/bin/python tools/naver_delivery.py all             # registered.json 전체 (이미 바뀐 건 건너뜀)

상품마다 GET → deliveryInfo.deliveryCompany 만 바꿔 → PUT (다른 값은 그대로 돌려보냄).
진행 기록: data/naver/delivery_done.json (다시 돌리면 이어서), 실패: data/naver/delivery_failed.json
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import naver_products as npd

TARGET = "CJGLS"   # 네이버 택배사 코드: CJ대한통운


def update(nv, no):
    st, js = nv.call("GET", f"/v2/products/origin-products/{no}")
    if st != 200:
        return False, f"GET {st} {npd.err_text(js)}"
    di = js["originProduct"].get("deliveryInfo") or {}
    if di.get("deliveryCompany") == TARGET:
        return True, "이미 CJ"
    di["deliveryCompany"] = TARGET
    body = {"originProduct": js["originProduct"], "smartstoreChannelProduct": js.get("smartstoreChannelProduct")}
    if body["smartstoreChannelProduct"] is None:
        body.pop("smartstoreChannelProduct")
    st, res = nv.call("PUT", f"/v2/products/origin-products/{no}", body)
    if st != 200:
        return False, f"PUT {st} {npd.err_text(res)}"
    st, chk = nv.call("GET", f"/v2/products/origin-products/{no}")
    now = (chk.get("originProduct", {}).get("deliveryInfo") or {}).get("deliveryCompany") if st == 200 else None
    return now == TARGET, f"확인 {now}"


def main(mode):
    reg = npd.jload("registered.json", {})
    done = npd.jload("delivery_done.json", {})
    failed = {}
    nv = npd.Naver()
    keys = [k for k in reg if k not in done]
    if mode == "test":
        keys = keys[:1]
    for i, k in enumerate(keys, 1):
        no = reg[k]["originProductNo"]
        ok, msg = update(nv, no)
        if ok:
            done[k] = no
        else:
            failed[k] = {"no": no, "error": msg}
        print(f"{i}/{len(keys)} {'OK ' if ok else 'ERR'} {k} {no} {msg}", flush=True)
        if i % 20 == 0:
            npd.jsave("delivery_done.json", done)
    npd.jsave("delivery_done.json", done)
    npd.jsave("delivery_failed.json", failed)
    print(f"끝: 성공 누적 {len(done)}/{len(reg)}, 이번 실패 {len(failed)}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "test")
