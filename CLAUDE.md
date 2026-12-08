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

## 네이버 스마트스토어 연동 (2026-12-02 결정, 2026-12-08 API 연결 확인)
- 방식: 브라우저 조작이 아니라 **네이버 커머스 API**(상품 등록·수정·재고). 키는 .env 등 git 밖에만, 문서·대화에 적지 않는다.
- 연결(2026-12-08): 커머스API센터 '내 스토어 애플리케이션'(판매자 직접 연동, 토큰 type=SELF). 키는 .env `NAVER_COMMERCE_CLIENT_ID`/`NAVER_COMMERCE_CLIENT_SECRET`(사용자가 직접 입력, chmod 600). API 호출 IP는 이 맥의 공인 IP로 등록 — 바뀌면 "허용되지 않은 IP" 오류 → `curl -4 https://api.ipify.org` 로 확인해 센터에서 고친다. 커머스API센터 사이트는 앱 브라우저·크롬 확장 모두 안전 제한으로 열 수 없다(사용자가 직접 조작, 스크린샷으로 안내).
- 도구: `.venv/bin/python tools/naver_api.py check`(토큰+스토어 정보) / `categories 도서`(카테고리 이름 검색). bcrypt 때문에 프로젝트 `.venv`(git 제외) 로 실행. 도서 리프 카테고리 약 500개(도서>소설>한국소설 50010002 등).
- 범위: ~~직영만~~ → **2026-12-08 사용자 결정: 사이트에 보이는 책 전체 등록**(직영+점주, 새책+중고, 고르지 않음). 못 넣은 것만 목록으로 받아 사용자가 따로 처리.
- **2026-12-08 1차 등록 완료: 973종**(스토어 smartstore.naver.com/b-books). 도구 `tools/naver_products.py`:
  `build`(사이트와 같은 기준·숨김 목록 적용, 같은 책 여러 서가는 ISBN/제목으로 한 상품으로 합침 — 재고 합, 가격은 재고 있는 직영 우선) → `fill_dates`(출간일 없는 책 카카오 재검색 → data/naver/extra.json) → `register`(registered.json 에 있는 건 건너뜀, 중복 ISBN 막음) → `report`(data/naver/failed.csv).
  카테고리는 data/naver/categories.json(그룹키→리프ID, 서브에이전트가 제목·소개로 분류, 중고는 도서>중고도서>도서/만화). 새 책이 생기면 build 후 categories.json 에 없는 키만 분류해서 register.
  고정값: 배송 CJ대한통운(CJGLS, 2026-12-08 한진→CJ 변경, 기존 등록분은 `tools/naver_delivery.py all` 로 일괄 변경)·3,000원/3만 원 이상 무료·기본 묶음배송 그룹, 반품 3,000/교환 6,000, 출고지·반품지는 스토어 주소록, 원산지 국산(외국도서 분류는 '상세 설명에 표시'). 품절 새책(재고 0)은 등록 안 함.
  네이버 거절 사유와 처리: 출간일 필수(없으면 못 넣음) / 상품명·도서명 `\ * ? " < >` 금지(전각으로 바꿈) / 저자명 30자 미만 / webp 표지 거절(sips 로 JPEG 변환) / 잡지 등은 독립출판 표시 불가(isbnInfo 빼고 재시도) / 판매가 10원 단위.
- **역할 변경(2026-12-08 사용자)**: 손님용 판매 창구는 네이버 스토어(`bbooks.co.kr/store` → smartstore.naver.com/b-books, 메인 운영 저장소 `store/index.html` 이동 페이지). shop.bbooks.co.kr 은 "스토어로 자료를 백업·연동하는 용도"로 보고, **네이버 연동(재고·주문)이 세팅되면 공개 주소는 빼도 된다**(사용자 허락). 빼는 시점·방법은 그때 확인 후.
- **shop 사이트 = 큐레이션 사이트(2026-12-08 사용자 결정·구현)**: 보이는 책은 ① 비북스 직영(B) ② 써든리 월간 큐레이션 3세트 ③ 0.1평 저자서가(문학상 후보)만. 나머지 점주 서가 책은 숨김(app.js load 필터 `i.shelf === "B" || curOf.has(...)`). 네이버에 등록된 책은 "네이버에서 구매"(smartstore.naver.com/b-books/products/{channelProductNo}, 새 탭) 버튼, 미등록 책은 기존 담기(시트 주문), 재고 목록에 없는 큐레이션 책은 '매장 문의'. 스마트스토어는 외부 장바구니 넘기기 불가라 책마다 상품 페이지로 보냄.
  - 데이터: `python3 tools/build_curation_site.py` → site/data/curation.json(세트·책, 원본은 `../reader-order/data/curation_sets.json`, 시트 항목은 ISBN/제목으로 매칭) + site/data/naver.json(시트키→상품번호, 직영+큐레이션만). **큐레이션이 바뀌거나(매월) 네이버 등록을 더 하면 다시 돌리고 deploy.sh.**
  - 메뉴: 전체 / 12월 큐레이션(`?pick=month`) / 0.1평 저자서가(`?pick=prize`) / 비북스 직영. 월이 바뀌면 index.html 메뉴 글자와 app.js PICKS 이름도 고친다.
- **다음(미구현, 이중 판매 위험)**: 매일 재고·가격을 네이버에 맞추기(registered.json 의 members 서가 재고 합) + 네이버 주문을 시트 '온라인주문'으로 가져오기. 그 전까지 재고 1권짜리가 매장·사이트·네이버에서 겹쳐 팔릴 수 있음.
- 지킬 것: 도서정가제(할인 10%+적립 5% 이내), ISBN 확인된 책부터, 표지 최신판 기준, 상세 하단에 B2B 주문 안내 연결 검토.

## 시트 Apps Script 배포 (clasp, 2026-12-02 확인)
- 통합관리 시트에 붙은 프로젝트는 **여러 파일**(Code.js 18만 자: 정산·POS·대시보드 / Shop.js: 이 사이트 주문·재고 / HTML 4개). `clasp list` 에는 안 나온다 — 스크립트 주소는 시트 → 확장 프로그램 → Apps Script 주소창(ID는 문서에 적지 않음).
- 절차: 빈 임시 폴더에 `npx -y @google/clasp@2.4.2 clone <스크립트ID>` → 받은 Shop.js 에 바뀐 부분만 반영(로컬 apps-script/Shop.gs 와 diff; 시트 쪽에는 HIDE 목록이 없음 — 숨김은 사이트 config.js 가 처리) → `node -e` 로 문법 확인 → `clasp push -f` → `clasp version "설명"` → `clasp deploy -i <config.js 웹앱 배포ID> -V <버전>` (웹앱 주소 유지). 새 전역 이름이 Code.js 와 겹치지 않는지 grep.
- **웹 앱 입구 공유 (2026-12-07)**: 같은 프로젝트의 비북스 Code.js 가 doGet·doPost 를 맡고 주문 사이트 요청(GET ?action=inventory|lookup, POST {action:'order'})만 Shop.js 의 `shopGet_`·`shopPost_` 로 넘긴다. Shop.js 에 doGet·doPost 를 다시 만들지 말 것(뒤 파일이 이겨서 점주 페이지·POS 반영이 멈춤). 새 GET/POST action 을 추가하면 비북스 Code.gs `isShopRequest_` 에도 넣어야 한다(비북스_시스템 저장소).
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
