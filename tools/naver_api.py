#!/usr/bin/env python3
"""네이버 커머스 API 연결 도구 (비북스 스마트스토어).

키는 프로젝트 .env 의 NAVER_COMMERCE_CLIENT_ID / NAVER_COMMERCE_CLIENT_SECRET 에서만 읽고,
키·토큰 값은 화면에 찍지 않는다. bcrypt 가 필요하므로 프로젝트 .venv 로 실행:

  .venv/bin/python tools/naver_api.py check            # 토큰 발급 + 스토어 정보 (읽기만)
  .venv/bin/python tools/naver_api.py categories 도서   # 이름에 '도서' 가 든 카테고리 (읽기만)
"""
import base64, json, os, sys, time, urllib.error, urllib.parse, urllib.request

import bcrypt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://api.commerce.naver.com/external"


def env():
    vals = {}
    with open(os.path.join(ROOT, ".env"), encoding="utf-8") as f:
        for line in f:
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.rstrip("\n").split("=", 1)
                vals[k.strip()] = v.strip().strip('"').strip("'")
    cid, sec = vals.get("NAVER_COMMERCE_CLIENT_ID"), vals.get("NAVER_COMMERCE_CLIENT_SECRET")
    if not cid or not sec:
        sys.exit(".env 에 NAVER_COMMERCE_CLIENT_ID / NAVER_COMMERCE_CLIENT_SECRET 이 비어 있어요.")
    return cid, sec


def req(method, path, token=None, data=None, form=False):
    headers = {"Accept": "application/json"}
    body = None
    if token:
        headers["Authorization"] = "Bearer " + token
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
    r = urllib.request.Request(BASE + path, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as res:
            txt = res.read().decode("utf-8")
            return res.status, (json.loads(txt) if txt else None)
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(txt)
        except ValueError:
            return e.code, {"raw": txt[:500]}


def token():
    cid, sec = env()
    ts = str(int(time.time() * 1000))
    sign = base64.b64encode(bcrypt.hashpw(f"{cid}_{ts}".encode(), sec.encode())).decode()
    st, js = req("POST", "/v1/oauth2/token", data={
        "client_id": cid, "timestamp": ts, "client_secret_sign": sign,
        "grant_type": "client_credentials", "type": "SELF"}, form=True)
    if st != 200 or not js or "access_token" not in js:
        sys.exit(f"토큰 발급 실패 ({st}): {json.dumps(js, ensure_ascii=False)[:400]}")
    return js["access_token"], js.get("expires_in")


def check():
    tok, exp = token()
    print(f"토큰 발급 OK (유효 {exp}초)")
    st, js = req("GET", "/v1/seller/account", tok)
    print(f"스토어 정보 ({st}):", json.dumps(js, ensure_ascii=False)[:600])


def categories(word):
    tok, _ = token()
    st, js = req("GET", "/v1/categories?last=true", tok)
    if st != 200:
        sys.exit(f"카테고리 조회 실패 ({st}): {json.dumps(js, ensure_ascii=False)[:400]}")
    hits = [c for c in js if word in (c.get("wholeCategoryName") or "")]
    print(f"전체 {len(js)}개 중 '{word}' {len(hits)}개")
    for c in hits[:60]:
        print(c.get("id"), c.get("wholeCategoryName"))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "check"
    if cmd == "check":
        check()
    elif cmd == "categories":
        categories(sys.argv[2] if len(sys.argv) > 2 else "도서")
    else:
        sys.exit(__doc__)
