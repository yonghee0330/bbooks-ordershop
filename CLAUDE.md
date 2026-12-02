# 비북스 도서 주문 (bbooks-ordershop)
shop.bbooks.co.kr 교체용(GitHub Pages, docs/CNAME). 입금: 카카오뱅크 7942-33-45474 경규환, 사업자 697-05-03470, 배송 3,000원/3만원 이상 무료. 비북스 직영 + 0.1평 점주 서가의 재고를 한 곳에서 주문. 사용자는 한국어(비개발자). 톤은 비북스 메인(흰·옅은 그린 + 딜 그린 #4E6813), 헌책방 스타일 아님.
- 재고 원본: 구글시트 「비북스 0.1평 서가 통합관리」 1PwAYaYTmrRVT5jdgeZo3c1yJBwzIGdeUDgPDiLjNYeY (링크 공유 열림). 서가 탭 = `A-1 여백공작소` 식 + `비북스 직영`. 현재고(I열)가 시트 수식으로 계산됨.
- 갱신: `curl -L -o live.xlsx ".../export?format=xlsx"` → `python3 tools/build_inventory.py live.xlsx` (굿즈·기타·대관 제외, 연락처 등 비공개 정보는 내보내지 않음) → `python3 tools/kakao_link.py` (KAKAO_REST_KEY 필요, .env) → site/data/ 로 복사.
- 바코드는 대부분 내부코드(7777…)라 카카오책 연결은 제목(+괄호 속 저자) 검색. ISBN 이 있으면 isbn 검색.
- 라이브: apps-script/Shop.gs 를 통합관리 시트에 붙여 웹앱 배포 → site/config.js 의 inventoryUrl/ordersUrl. 비우면 데모 모드(주문은 브라우저에만 저장).
- 미리보기: `python3 -m http.server 8880 --directory site`. 배포: Vercel(api/kakao.js 프록시 포함), push·도메인 교체는 사용자 확인 후.
- 사업자 정보·입금계좌는 사용자가 직접 줌(config.js bank). 찾아 넣지 말 것.

## 주문 처리 흐름 (Shop.gs, '온라인주문' 탭 C열 드롭다운)
접수 → 입금확인(사이트 재고에서 빠짐) → 준비·발송(손님 안내 메일 자동·1회) → 완료(서가 탭 판매 표 T~Y열에 자동 기록·1회, 비고=주문번호) / 취소(재고 복귀).
접수 상태는 재고를 잡지 않음. 완료 후 취소·변경은 판매 행을 자동 삭제하지 않음(사용자가 서가 탭에서 직접). 코드 수정 후엔 시트 Apps Script 에 붙여넣고 setup 실행 + 배포 관리에서 새 버전.

## 시트 Apps Script 배포 (clasp, 2026-12-02 확인)
- 통합관리 시트에 붙은 프로젝트는 **여러 파일**(Code.js 18만 자: 정산·POS·대시보드 / Shop.js: 이 사이트 주문·재고 / HTML 4개). `clasp list` 에는 안 나온다 — 스크립트 주소는 시트 → 확장 프로그램 → Apps Script 주소창(ID는 문서에 적지 않음).
- 절차: 빈 임시 폴더에 `npx -y @google/clasp@2.4.2 clone <스크립트ID>` → 받은 Shop.js 에 바뀐 부분만 반영(로컬 apps-script/Shop.gs 와 diff; 시트 쪽에는 HIDE 목록이 없음 — 숨김은 사이트 config.js 가 처리) → `node -e` 로 문법 확인 → `clasp push -f` → `clasp version "설명"` → `clasp deploy -i <config.js 웹앱 배포ID> -V <버전>` (웹앱 주소 유지). 새 전역 이름이 Code.js 와 겹치지 않는지 grep.
- 재고 스냅샷은 10분 트리거라 반영 확인은 최대 10분 뒤 `?action=inventory`.

## 재고 없음(품절 새책) 주문 (2026-12-02)
- 시트 현재고(I열)가 0 이하인 **새책·새책(도매)** 는 사이트에 '재고 없음 · 주문 후 입고'로 남는다(중고는 한 권뿐이라 품절이면 숨김). 목록·추천에서 맨 뒤, 첫 화면 선반에는 안 나옴.
- 주문 가능(한 번에 최대 5권, app.js MAX_WAIT = Shop.gs MAX_BACKORDER). 장바구니·주문서·확인·완료 화면에 "택배·매장 픽업 모두 받기까지 시간이 더 걸릴 수 있어요" 안내.
- Shop.gs 는 품절분을 줄마다 `backorder` 로 표시하고 주문 요청란 앞에 `[입고 필요] 서가 제목 n권` 을 붙인다 → 운영자는 이 표시를 보고 점주/도매 입고 후 발송.

## 표지는 기본적으로 최신판 (사용자 지침 2026-12-02)
- 같은 책(제목 완전 일치·같은 출판사·저자 겹침)의 여러 판이 있으면 출간일이 가장 늦은 판 표지·소개를 쓴다. 한정판·특별판·코멘터리북·빅북·큰글씨·세트·[할인] 등 제목이 다른 상품은 다른 책으로 본다.
- `kakao_link.py` 가 새로 연결할 때 자동 적용. 이미 연결된 책 다시 점검: `python3 tools/kakao_link.py --latest` (바뀐 목록 출력, 결과 표지 이미지는 눈으로 한 번 확인).
- 직접 찾을 때(교보·알라딘)도 최신판(개정판·최근 출간) 표지를 고른다. 사용자가 특정 판 이미지를 주면 그것이 우선.

## 표지·소개 수동 입력 (카카오책에서 못 찾은 책)
`python3 tools/edit_book.py missing`(목록) / `set "제목" --cover 이미지|URL --desc "소개" [--author --publisher --title]` / `show` / `unset`. 값은 site/data/overrides.json + site/covers/ (update.sh·kakao_link.py 를 다시 돌려도 유지, 수동 값이 우선). 이미지는 가로 600px JPEG 로 자동 축소. 사용자가 채팅에 이미지·소개글을 주면 이 도구로 넣고 deploy.sh → 확인 후 push.
- 타이포 표지: 끝내 못 찾은 상품은 `python3 tools/typo_cover.py apply` 가 제목·저자·서가를 넣은 글자 표지(비북스 5색)를 만들어 `--typo` 로 등록(overrides 에 "typo": true, 목록 data/typo_covers.txt). 화면은 타이포 표지를 추천순·첫 화면 선반에서 뒤로 미루고, `?nocover=1` 작업 보기에는 계속 보여 준다. 진짜 표지를 넣으면(set --cover) typo 표시가 자동으로 지워진다.
- 표지 직접 찾기(2026-12-02 정리): 브라우저 패널에서 ① 교보 search.kyobobook.co.kr(스크립트 연속 요청은 차단됨 → 브라우저 탭 안 fetch, 6초 간격, 표지 `contents.kyobobook.co.kr/sih/fit-in/458x0/pdt/{ISBN}.jpg`) ② 알라딘 검색(독립출판·잡지도 많음, 표지 `image.aladin.co.kr/product/…/cover500/{코드}_1.jpg`) ③ 인디펍 indiepub.kr·주책공사 lordbook04.com(Cafe24 `/product/search.html?keyword=`, 상세의 `img.BigImage`) ④ 구글 이미지(인스타 사진만 있는 점주 자작 책, 썸네일 품질). ISBN 을 찾으면 카카오 ISBN 검색으로 소개를 붙인다. 네이버 검색은 브라우저 패널에서 막혀 있음. 인디펍 이미지는 흰 여백이 넓어 잘라서 씀.
