(() => {
  const C = window.BB;
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const won = n => n.toLocaleString("ko-KR") + "원";
  const norm = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const split = t => {
    const title = String(t).trim();
    const m = title.match(/^(.*?)\s*[\(（]([^()（）]*)[\)）]\s*$/);
    return m ? [m[1], m[2]] : [title, ""];
  };

  let L = [], BOOKS = {}, cart = store.get("bb-cart", {});
  let SETS = [], NAVER = {};
  const curOf = new Map();   // 시트 항목(서가|제목) → [{set, book}] : 써든리 큐레이션·점주 작가 코너에 든 책
  const st = { q: "", shelf: "", cat: "", price: "", pick: "", sort: "recommend", shown: 48 };
  const NOCOVER = new URLSearchParams(location.search).has("nocover");
  const PAGE = 48, TS = Math.floor(Date.now() / 60000);
  const booksById = new Map(), shelves = new Map();
  const ranges = { under10: [0, 10000], "10to20": [10000, 20000], "20to30": [20000, 30000], over30: [30000, Infinity] };
  let activeDetail = "", listScroll = 0, listFocus, ready = false, loadError = "", homeDrawn = false;
  let activeOverlay, overlayTrigger, draft;
  const baseTitle = document.title;
  history.scrollRestoration = "manual";

  const catOf = i => i.cat === "중고" ? "중고" : "새책";
  const shelfOf = i => i.shelf === "B" ? "비북스 직영" : i.shelf + " · " + i.shelfName;
  const authorOf = i => [i.author, i.pub === i.author ? "" : i.pub].filter(Boolean).join(" · ");
  const byId = id => booksById.get(id);
  const hrefFor = i => "#/book/" + encodeURIComponent(i.id);
  const byNew = (a, b) => (b.added || "").localeCompare(a.added || "");
  const real = i => Boolean(i.cover) && !i.typo;   // 타이포 표지(직접 만든 글자 표지)는 진짜 표지로 치지 않음
  // 품절된 새책은 '재고 없음'으로 보이고 주문 후 입고한다(중고는 품절이면 목록에서 빠짐)
  const soldOut = i => !(i.stock > 0);
  const isNewCat = c => String(c || "").startsWith("새책");
  const MAX_WAIT = 5;   // 재고 없는 책 한 번에 주문할 수 있는 권수(Shop.gs MAX_BACKORDER 와 같게)
  const maxQty = i => soldOut(i) ? MAX_WAIT : i.stock;
  const WAIT_NOTE = "재고 없는 책은 주문 후 입고해 드려요. 택배·매장 픽업 모두 받기까지 시간이 더 걸릴 수 있어요.";
  const waitNote = items => items.some(({ i }) => soldOut(i)) ? `<p class="wait-note">${WAIT_NOTE}</p>` : "";
  const byRecommend = (a, b) => Number(soldOut(a)) - Number(soldOut(b)) || Number(real(b)) - Number(real(a)) || byNew(a, b);
  const defaultSort = NOCOVER ? "title" : "recommend";
  st.sort = defaultSort;
  // 필터 상태를 주소(?shelf=A-0&cat=중고&price=under10&q=…&sort=new)에 담아 그대로 공유할 수 있게 한다
  const URL_KEYS = ["shelf", "cat", "price", "q", "sort", "pick"];
  const sheetKey = i => i.virtual ? i.id : i.shelf + "|" + String(i.title).trim();
  const naverUrl = i => NAVER[sheetKey(i)] ? "https://smartstore.naver.com/b-books/products/" + NAVER[sheetKey(i)] : "";
  const PICKS = { month: "12월 큐레이션", prize: "0.1평 저자서가" };
  const inPick = (i, pick) => (curOf.get(sheetKey(i)) || []).some(c => c.set.kind === pick);
  const P0 = new URLSearchParams(location.search);
  URL_KEYS.forEach(k => { if (P0.get(k)) st[k] = P0.get(k); });
  function listUrl() {
    const p = new URLSearchParams(location.search);
    URL_KEYS.forEach(k => {
      const v = k === "sort" ? (st.sort !== defaultSort ? st.sort : "") : String(st[k] || "").trim();
      v ? p.set(k, v) : p.delete(k);
    });
    const s = p.toString();
    return location.pathname + (s ? "?" + s : "");
  }
  const syncUrl = () => {
    const u = listUrl() + location.hash;
    if (u !== location.pathname + location.search + location.hash) history.replaceState(history.state, "", u);
  };

  async function load() {
    const live = async () => {
      if (!C.inventoryUrl) return null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const r = await fetch(C.inventoryUrl + "?action=inventory", { signal: controller.signal });
        if (!r.ok) return null;
        const j = await r.json();
        return Array.isArray(j.items) && j.items.length ? j : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timeout);
      }
    };
    const data = async name => {
      const r = await fetch("data/" + name + ".json?t=" + TS);
      if (!r.ok) throw new Error(name + " HTTP " + r.status);
      return r.json();
    };

    const [inv, books, overrides, curation, naver] = await Promise.all([
      live().then(snapshot => snapshot || data("inventory")),
      data("books").catch(() => ({})),
      data("overrides").catch(() => ({})),
      data("curation").catch(() => ({ sets: [] })),
      data("naver").catch(() => ({}))
    ]);
    SETS = curation.sets || [];
    NAVER = naver || {};
    SETS.forEach(set => set.books.forEach(book => {
      if (book.key) (curOf.get(book.key) || curOf.set(book.key, []).get(book.key)).push({ set, book });
    }));
    BOOKS = { ...books, ...store.get("bb-kk", {}) };
    for (const [k, o] of Object.entries(overrides)) {
      const b = { ...(BOOKS[k] || {}) };
      if (o.cover) b.thumbnail = o.cover;
      b.typo = Boolean(o.typo);
      if (o.desc) b.contents = o.desc;
      if (o.title) b.title = o.title;
      if (o.author) b.authors = [o.author];
      if (o.publisher) b.publisher = o.publisher;
      if (!b.title) b.title = "";
      BOOKS[k] = b;
    }
    L = inv.items.map(i => {
      const [t0, hint] = split(i.title), b = BOOKS[norm(i.title)];
      return {
        ...i, id: i.shelf + "|" + (i.barcode || norm(i.title)), name: b?.title || t0,
        author: b ? (b.authors || []).join(", ") : hint, pub: b?.publisher || i.publisher,
        cover: b?.thumbnail || "", typo: Boolean(b?.typo), book: b || null
      };
    }).filter(i => (i.stock > 0 || isNewCat(i.cat)) && !(C.hideShelves || []).includes(i.shelf)
      && !(C.hideTitleWords || []).some(w => i.title.includes(w))
      && !(C.hideItems || []).includes(i.shelf + "|" + i.title.trim())
      && (i.shelf === "B" || curOf.has(sheetKey(i))));   // 큐레이션 사이트: 비북스 직영 + 써든리 큐레이션 + 0.1평 저자서가만 보임
    // 시트에 같은 서가·같은 제목 줄이 두 개(재고 있는 줄 + 빈 줄)면 재고 있는 줄만 보인다
    const stocked = new Set(L.filter(i => i.stock > 0).map(sheetKey));
    L = L.filter(i => i.stock > 0 || !stocked.has(sheetKey(i)));
    SETS.forEach(set => set.books.filter(b => !b.key).forEach(b => {
      const key = "cur|" + b.id;
      L.push({ shelf: b.shelf, shelfName: b.shelfLabel.replace(/^\S+\s*/, "") || b.shelf, cat: "새책", title: key, barcode: "",
        price: b.price, listPrice: 0, publisher: b.publisher, stock: 0, added: "", id: key, name: b.title, author: b.author,
        pub: b.publisher, cover: b.cover, typo: false, virtual: true,
        book: { isbn: b.isbn, title: b.title, authors: [b.author], publisher: b.publisher, contents: b.desc, pubdate: b.pubdate } });
      curOf.set(key, [{ set, book: b }]);
    }));

    for (const i of L) {
      if (!booksById.has(i.id)) booksById.set(i.id, i);
      if (!shelves.has(i.shelf)) shelves.set(i.shelf, { i, units: 0, books: [] });
      const shelf = shelves.get(i.shelf);
      shelf.units += Number(i.stock);
      shelf.books.push(i);
    }

    const owners = [...shelves.values()].filter(s => s.i.shelf !== "B")
      .sort((a, b) => a.i.shelf.localeCompare(b.i.shelf, "ko", { numeric: true }));
    $("#shelf").insertAdjacentHTML("beforeend", owners.map(({ i, books }) =>
      `<option value="${esc(i.shelf)}">${esc(shelfOf(i))} (${books.length.toLocaleString()}종)</option>`).join(""));
    if (st.shelf && st.shelf !== "B" && !shelves.has(st.shelf)) {   // ?shelf=레퍼런스북샵 처럼 이름으로 와도 찾아 준다
      const hit = [...shelves.values()].find(s => norm(s.i.shelfName).includes(norm(st.shelf)));
      if (hit) st.shelf = hit.i.shelf;
    }
    $("#stats").innerHTML =`<span><b>${L.reduce((a, i) => a + Number(i.stock), 0).toLocaleString()}</b>권 주문 가능</span>
      <span><b>${[...shelves.values()].filter(s => s.units > 0).length.toLocaleString()}</b>개 운영 서가</span>`;
    if (NOCOVER) {
      $("#workView").hidden = false;
      $("#workView").textContent = `표지 등록 작업용 · 표지가 없는 책 ${L.filter(i => !real(i)).length.toLocaleString()}종`;
    }
    ready = true;
    $("#grid").setAttribute("aria-busy", "false");
    render();
    renderRoute();
    updateCart();
  }

  function filtered() {
    const q = norm(st.q);
    const range = ranges[st.price];
    const r = L.filter(i => (!NOCOVER || !real(i)) && (!st.shelf || i.shelf === st.shelf) && (!st.pick || inPick(i, st.pick))
      && (!st.cat || catOf(i) === st.cat) && (!range || (i.price >= range[0] && i.price < range[1]))
      && (!q || norm([i.name, i.title, i.author, i.pub, i.shelfName, i.shelf].join(" ")).includes(q)));
    const by = {
      recommend: byRecommend, new: byNew, low: (a, b) => a.price - b.price,
      high: (a, b) => b.price - a.price, title: (a, b) => a.name.localeCompare(b.name, "ko")
    };
    return r.sort((a, b) => Number(soldOut(a)) - Number(soldOut(b)) || by[st.sort](a, b));   // 재고 없는 책은 뒤로
  }

  function coverHtml(i) {
    return i.cover
      ? `<img src="${esc(i.cover)}" data-cover alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
      : `<span class="ph">${esc(i.name)}</span>`;
  }

  function bookCover(i, className) {
    return `<span class="${className}" data-book-cover="${esc(i.id)}" data-title="${esc(i.name)}" aria-hidden="true">${coverHtml(i)}</span>`;
  }

  function priceHtml(i) {
    return `${i.listPrice > i.price ? `<s>${won(i.listPrice)}</s>` : ""}<span>${won(i.price)}</span>`;
  }

  function tagHtml(i) {
    return `<span class="tag${i.cat === "중고" ? " used" : ""}">${i.cat === "중고" ? "중고책" : "새책"}</span>`;
  }

  function stockHtml(i) {
    if (soldOut(i)) return `<span class="stock out">재고 없음 · 주문 후 입고</span>`;
    if (i.stock === 1) return `<span class="stock">마지막 1권</span>`;
    return i.stock === 2 ? `<span class="stock">2권 남음</span>` : `<span class="stock" aria-hidden="true">&nbsp;</span>`;
  }

  function card(i) {
    return `<article class="card" data-id="${esc(i.id)}">
      <a class="card-link" href="${hrefFor(i)}" data-open>
        ${bookCover(i, "cov")}<h3 class="card-heading ttl">${esc(i.name)}</h3>
      </a>
      <div class="info">
        <p class="au">${esc(authorOf(i)) || "&nbsp;"}</p>
        <div class="book-meta">${tagHtml(i)}<span class="shelf">${esc(shelfOf(i))}</span></div>
        ${NOCOVER ? `<p class="au sheet-title">시트 제목 · ${esc(i.title)}</p>` : ""}
        <p class="price">${priceHtml(i)}</p>${i.virtual ? `<span class="stock">매장 문의</span>` : stockHtml(i)}
        ${buyHtml(i)}
      </div>
    </article>`;
  }

  // 네이버 스토어에 등록된 책은 네이버에서 결제, 아니면 기존 주문(담기), 재고에 없는 큐레이션 책은 매장 문의
  function buyHtml(i, big = false) {
    const url = naverUrl(i);
    if (url) return `<a class="button naver${big ? " big" : ""}" href="${esc(url)}" target="_blank" rel="noopener" aria-label="${esc(i.name)} 네이버 스토어에서 구매">네이버에서 구매</a>`;
    if (i.virtual) return big ? "" : `<span class="button add ghost" aria-hidden="true">매장 문의</span>`;
    return `<button type="button" class="button add" data-add>담기</button>`;
  }

  function hasFilters() {
    return Boolean(st.q.trim() || st.shelf || st.cat || st.price || st.pick);
  }

  function drawHome() {
    if (homeDrawn || NOCOVER) return;
    homeDrawn = true;
    const itemOf = new Map();
    curOf.forEach((list, key) => list.forEach(({ book }) => { const i = L.find(x => sheetKey(x) === key || x.id === key); if (i) itemOf.set(book.id, i); }));
    // 써든리 큐레이션 세트·점주 작가 코너: 세트 순서 그대로, 세트 소개 글과 함께
    $("#curSections").innerHTML = SETS.map((set, n) => {
      const books = set.books.map(b => itemOf.get(b.id)).filter(Boolean);
      if (!books.length) return "";
      const railId = "curRail" + n;
      return `<section class="home-section cur-section${set.kind === "prize" ? " prize" : ""}" aria-labelledby="curTitle${n}">
        <div class="section-head">
          <div><p class="cur-kicker">${set.kind === "prize" ? "0.1평 저자서가" : "써든리의 12월 큐레이션"}</p>
            <h2 id="curTitle${n}">${esc(set.name)}</h2></div>
          <div class="section-actions">
            <button type="button" class="text-button" data-pick="${set.kind}">${set.kind === "prize" ? "저자서가 전체" : "큐레이션 전체"} <span aria-hidden="true">→</span></button>
            <div class="rail-controls" role="group" data-rail-controls="${railId}" aria-label="${esc(set.name)} 이동">
              <button type="button" data-slide="-1" aria-controls="${railId}" aria-label="이전 책">←</button>
              <button type="button" data-slide="1" aria-controls="${railId}" aria-label="다음 책">→</button>
            </div>
          </div>
        </div>
        ${set.desc ? `<p class="cur-desc">${esc(set.desc)}</p>` : ""}
        <div class="rail book-rail" id="${railId}" tabindex="0" aria-label="${esc(set.name)} 가로 목록">${books.map(card).join("")}</div>
      </section>`;
    }).join("");
    $$("#curSections [data-rail-controls]").forEach(controls => {
      document.getElementById(controls.dataset.railControls).addEventListener("scroll", updateRailControls, { passive: true });
    });
    const direct = L.filter(i => i.shelf === "B" && !soldOut(i)).sort(byRecommend).slice(0, 12);
    $("#directSection").hidden = !direct.length;
    $("#directBooks").innerHTML = direct.map(card).join("");
  }

  function render({ append = false } = {}) {
    const searching = hasFilters();
    $("#home").hidden = searching || NOCOVER;
    $("#catalogTitle").hidden = !searching;
    $("#allTitle").hidden = searching;
    $("#catalog").setAttribute("aria-labelledby", searching ? "catalogTitle" : "allTitle");
    $$("#cats [data-c], #cats [data-direct], #cats [data-pick]").forEach(button => {
      const on = button.hasAttribute("data-direct") ? st.shelf === "B"
        : button.hasAttribute("data-pick") ? st.pick === button.dataset.pick
        : button.dataset.c ? button.dataset.c === st.cat : !searching;
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
    });
    $("#shelf").value = st.shelf === "B" ? "" : st.shelf;
    $("#priceRange").value = st.price;
    $("#sort").value = st.sort;
    $("#shelf").classList.toggle("on", Boolean($("#shelf").value));
    $("#priceRange").classList.toggle("on", Boolean(st.price));
    const filters = [
      ["q", st.q.trim() && `검색어 ‘${st.q.trim()}’`],
      ["cat", st.cat && (st.cat === "중고" ? "중고책" : st.cat)],
      ["shelf", st.shelf && (shelves.has(st.shelf) ? shelfOf(shelves.get(st.shelf).i) : st.shelf)],
      ["pick", st.pick && PICKS[st.pick]],
      ["price", st.price && $("#priceRange").selectedOptions[0]?.textContent]
    ];
    $("#filters").hidden = !searching;
    $("#filters").innerHTML = filters.filter(([, label]) => label).map(([key, label]) =>
      `<button type="button" class="chip" data-clear="${key}" aria-label="${esc(label)} 필터 해제">${esc(label)} <span aria-hidden="true">×</span></button>`).join("")
      + (searching ? `<button type="button" class="chip chip-share" data-share>이 목록 링크 복사</button>` : "");
    if (!ready) return;
    syncUrl();

    if (!searching && !NOCOVER) drawHome();
    const r = filtered(), vis = r.slice(append ? st.shown - PAGE : 0, st.shown);
    const grid = $("#grid");
    const count = `${r.length.toLocaleString()}종${r.length > st.shown ? ` 중 ${st.shown.toLocaleString()}종 표시` : ""}`;
    $("#count").textContent = count;
    if (append) {
      const oldSize = grid.children.length;
      grid.insertAdjacentHTML("beforeend", vis.map(card).join(""));
      if (vis.length && document.activeElement === $("#more")) {
        $(".card-link", grid.children[oldSize])?.focus();
      }
    } else {
      grid.innerHTML = vis.length ? vis.map(card).join("") : `<p class="empty">조건에 맞는 책이 없어요.</p>`;
    }
    $("#more").hidden = r.length <= st.shown;
    markCartButtons();
    if (routeId() === null) enrich(vis);
    requestAnimationFrame(updateRailControls);
  }

  // 카카오책 보충 (정적 연결에 없는 새 제목)
  const q2 = [], tried = new Set();
  let busy = 0;
  function enrich(list) {
    if (!C.kakaoProxy) return;
    list.filter(i => !i.book && !tried.has(i.id)).slice(0, 24).forEach(i => {
      tried.add(i.id);
      q2.push(i);
    });
    pump();
  }

  async function pump() {
    while (busy < 3 && q2.length) {
      const i = q2.shift();
      if (i.book) continue;
      busy++;
      (async () => {
        try {
          const [t] = split(i.title), key = norm(i.title);
          const j = await (await fetch(`${C.kakaoProxy}?query=${encodeURIComponent(t)}`)).json();
          const d = (j.documents || []).find(d => norm(d.title).includes(norm(t)) || norm(t).includes(norm(d.title)));
          if (!d) return;
          const b = { isbn: (d.isbn || "").split(" ").pop(), title: d.title, authors: d.authors, publisher: d.publisher, thumbnail: d.thumbnail, contents: d.contents, url: d.url, listPrice: d.price };
          const kk = store.get("bb-kk", {});
          kk[key] = b;
          store.set("bb-kk", kk);
          L.filter(x => norm(x.title) === key).forEach(x => {
            Object.assign(x, { book: b, cover: b.thumbnail, name: b.title, author: (b.authors || []).join(", "), pub: b.publisher });
            $$(`[data-book-cover="${CSS.escape(x.id)}"]`).forEach(el => {
              el.dataset.title = x.name;
              el.innerHTML = coverHtml(x);
            });
            $$(`.card[data-id="${CSS.escape(x.id)}"]`).forEach(el => {
              $(".ttl", el).textContent = x.name;
              $(".au", el).textContent = authorOf(x) || "\u00a0";
            });
          });
          if (NOCOVER && !activeDetail) {
            $("#workView").textContent = `표지 등록 작업용 · 표지가 없는 책 ${L.filter(x => !real(x)).length.toLocaleString()}종`;
            render();
          }
        } catch {} finally {
          busy--;
          pump();
        }
      })();
    }
  }

  function routeId() {
    const match = location.hash.match(/^#\/book\/(.*)$/);
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch { return ""; }
  }

  function renderRoute() {
    const id = routeId(), isBook = id !== null;
    const wasBook = !$("#detailView").hidden;
    activeDetail = "";
    if (isBook && !wasBook) {
      listScroll = window.scrollY;
      listFocus = $("#catalogView").contains(document.activeElement) ? document.activeElement : null;
    }
    $("#catalogView").hidden = isBook;
    $("#detailView").hidden = !isBook;
    if (isBook) {
      if (ready || loadError) {
        const i = byId(id);
        if (i) detail(id);
        else $("#detailView").innerHTML = `<div class="detail-error"><h1 tabindex="-1">${loadError
          ? "서가를 불러오지 못했어요." : "현재 주문할 수 없는 책이에요."}</h1>
          <a class="button" href="./" data-back>도서 목록 보기</a></div>`;
        window.scrollTo(0, 0);
        $("h1", $("#detailView"))?.focus({ preventScroll: true });
      } else {
        $("#detailView").innerHTML = `<p class="empty" role="status">책 정보를 불러오는 중…</p>`;
      }
    } else {
      if (wasBook) {
        enrich(filtered().slice(0, st.shown));
        window.scrollTo(0, listScroll);
        const target = listFocus?.isConnected ? listFocus : $("#main");
        target.focus({ preventScroll: true });
      }
    }
    document.title = isBook && byId(id) ? `${byId(id).name} | ${baseTitle}` : baseTitle;
    requestAnimationFrame(updateRailControls);
  }

  function detail(id) {
    const i = byId(id), b = i.book;
    activeDetail = id;
    const nameKey = norm(i.name);
    const others = L.filter(x => x !== i && ((b?.isbn && x.book?.isbn === b.isbn)
      || (nameKey.length >= 2 && norm(x.name) === nameKey)));
    const related = shelves.get(i.shelf).books.filter(x => x !== i).sort(byRecommend).slice(0, 6);
    $("#detailView").innerHTML = `
      <div class="breadcrumb"><a href="./" data-back>← 도서 목록</a></div>
      <article>
        <div class="det" data-id="${esc(id)}">
          ${bookCover(i, "cov det-cover")}
          <div class="det-info">
            ${tagHtml(i)}
            <h1 tabindex="-1">${esc(i.name)}</h1>
            <p class="au">${esc([authorOf(i), b?.pubdate?.slice(0, 4)].filter(Boolean).join(" · "))}</p>
            <p class="price">${priceHtml(i)}</p>
            <dl><dt>판매 서가</dt><dd><button type="button" class="text-button" data-shelf="${esc(i.shelf)}">${esc(shelfOf(i))} <span aria-hidden="true">→</span></button></dd>
            <dt>재고</dt><dd>${i.virtual ? "매장 문의" : soldOut(i) ? `<span class="stock out">재고 없음</span>` : i.stock === 1 ? stockHtml(i) : i.stock + "권"}</dd></dl>
            ${naverUrl(i) ? `<div class="det-actions">${buyHtml(i, true)}</div>
            <p class="naver-note">결제와 배송은 비북스 네이버 스마트스토어에서 진행돼요. (택배 ${won(C.shipping.fee)} · ${won(C.shipping.freeOver)} 이상 무료)</p>`
            : i.virtual ? `<p class="wait-note">지금은 온라인 재고가 없어요. 매장이나 비북스 인스타그램으로 문의해 주세요.</p>` : `
            ${soldOut(i) ? `<p class="wait-note">지금은 재고가 없어 주문 후 입고해 드려요. 택배·매장 픽업 모두 받기까지 시간이 더 걸릴 수 있어요.</p>` : ""}
            <div class="qty">
              <label class="qty-label" for="detailQty">수량</label>
              <button type="button" data-detail-qty="-1" aria-label="수량 줄이기">−</button>
              <input id="detailQty" type="number" min="1" max="${maxQty(i)}" step="1" inputmode="numeric" value="1">
              <button type="button" data-detail-qty="1" aria-label="수량 늘리기">+</button>
            </div>
            <div class="det-actions">
              <button type="button" class="button add" data-add>장바구니에 담기</button>
              <button type="button" class="button primary" data-buy>바로 주문</button>
            </div>`}
          </div>
        </div>
        ${(curOf.get(sheetKey(i)) || curOf.get(i.id) || []).map(({ set, book }) => `<section class="detail-related cur-note" aria-label="큐레이션 노트">
          <p class="cur-kicker">${set.kind === "prize" ? "0.1평 저자서가" : "써든리의 12월 큐레이션"} · ${esc(set.name)}</p>
          ${book.desc ? `<p class="desc">${esc(book.desc)}</p>` : ""}
          ${book.tags?.length ? `<p class="cur-tags">${book.tags.map(esc).join(" ")}</p>` : ""}
        </section>`).join("")}
        <section class="detail-related" aria-labelledby="descriptionTitle">
          <h2 id="descriptionTitle">책 소개</h2>
          <p class="desc">${b?.contents ? esc(b.contents) : "등록된 책 소개가 없어요."}</p>
          ${b?.url ? `<a class="text-button" href="${esc(b.url)}" target="_blank" rel="noopener">카카오 책 정보 보기 ↗</a>` : ""}
        </section>
        ${others.length ? `<section class="detail-related others" aria-labelledby="otherTitle">
          <h2 id="otherTitle">다른 서가에도 있어요</h2>
          ${others.map(o => `<a href="${hrefFor(o)}" data-open>
            <span>${esc(shelfOf(o))} · ${catOf(o)} · ${soldOut(o) ? "재고 없음" : "재고 " + o.stock + "권"}</span><b>${won(o.price)}</b>
          </a>`).join("")}
        </section>` : ""}
        ${related.length ? `<section class="detail-related" aria-labelledby="relatedTitle">
          <div class="section-head"><h2 id="relatedTitle">이 서가의 다른 책</h2>
            <button type="button" class="text-button" data-shelf="${esc(i.shelf)}">서가 전체 보기 <span aria-hidden="true">→</span></button></div>
          <div class="rail book-rail" tabindex="0" aria-label="이 서가의 다른 책 가로 목록">${related.map(card).join("")}</div>
        </section>` : ""}
      </article>`;
    if ($("#detailQty")) setDetailQty(i);
    markCartButtons();
    enrich([i, ...related]);
  }

  function setDetailQty(i, delta = 0) {
    const input = $("#detailQty");
    input.value = Math.max(1, Math.min(maxQty(i), Math.trunc(Number(input.value) || 1) + delta));
    const value = Number(input.value);
    $("[data-detail-qty='-1']").setAttribute("aria-disabled", String(value <= 1));
    $("[data-detail-qty='1']").setAttribute("aria-disabled", String(value >= maxQty(i)));
    return value;
  }


  // 장바구니와 주문
  const lines = () => Object.entries(cart).flatMap(([id, value]) => {
    const i = byId(id);
    const q = i ? Math.min(Math.trunc(Number(value) || 0), maxQty(i)) : 0;
    return q > 0 ? [{ i, q }] : [];
  });

  function shipFee(sub, method) {
    return method === "pickup" || !sub || sub >= C.shipping.freeOver ? 0 : C.shipping.fee;
  }

  function totals(items = lines(), method = "parcel") {
    const sub = items.reduce((sum, { i, q }) => sum + i.price * q, 0);
    return { sub, ship: shipFee(sub, method) };
  }

  function setQty(id, q) {
    const i = byId(id);
    if (!i) return;
    q = Math.min(Math.trunc(q), maxQty(i));
    if (q > 0) cart[id] = q;
    else delete cart[id];
    store.set("bb-cart", cart);
    updateCart();
  }

  function markCartButtons() {
    $$("[data-add]", $("#main")).forEach(button => {
      const id = button.closest("[data-id]").dataset.id, inCart = cart[id] > 0;
      const inDetail = button.closest(".det");
      button.classList.toggle("in", inCart);
      button.textContent = inDetail ? (inCart ? "장바구니에 더 담기" : "장바구니에 담기") : (inCart ? "담김 ✓" : "담기");
      button.setAttribute("aria-label", `${byId(id).name} ${inCart && !inDetail ? "장바구니에서 보기" : "장바구니에 담기"}`);
    });
  }

  function updateCart() {
    $("#cartCount").textContent = lines().reduce((a, x) => a + x.q, 0);
    markCartButtons();
    if (!$("#drawer").hidden) drawCart();
  }

  function open(el, target, trigger = document.activeElement) {
    if (!activeOverlay) overlayTrigger = trigger;
    activeOverlay = el;
    for (const pane of [$("#drawer"), $("#modal")]) pane.hidden = pane !== el;
    $("#scrim").hidden = false;
    $("#page").inert = true;
    document.body.classList.add("overlay-open");
    el.scrollTop = 0;
    (target || $("[data-close]", el) || el).focus();
  }

  function closeAll() {
    if (!activeOverlay || draft?.pending) return;
    $("#modal").hidden = true;
    $("#drawer").hidden = true;
    $("#scrim").hidden = true;
    $("#page").inert = false;
    document.body.classList.remove("overlay-open");
    activeOverlay = null;
    draft = null;
    (overlayTrigger?.isConnected && !overlayTrigger.closest("[hidden]") ? overlayTrigger : $("#cartBtn"))
      .focus({ preventScroll: true });
  }

  function summaryHtml(t, totalLabel = "합계") {
    return `<div class="sum"><span>상품 소계</span><b>${won(t.sub)}</b></div>
      <div class="sum"><span>배송비</span><b>${won(t.ship)}</b></div>
      <div class="sum big"><span>${totalLabel}</span><b>${won(t.sub + t.ship)}</b></div>`;
  }

  function closeButton() {
    return '<button type="button" class="x" data-close aria-label="닫기">×</button>';
  }

  function drawCart() {
    const drawer = $("#drawer"), ls = lines(), t = totals(ls);
    const active = document.activeElement;
    const focusInDrawer = drawer.contains(active);
    const action = focusInDrawer && ["inc", "dec", "rm"].find(key => active.dataset[key]);
    const id = action && active.dataset[action];
    const scroll = $(".db", drawer)?.scrollTop || 0;
    const remaining = Math.max(0, C.shipping.freeOver - t.sub);
    drawer.innerHTML = `<div class="dh"><h2 id="drawerTitle">장바구니</h2>${closeButton()}</div>
      <div class="db">${ls.length ? ls.map(({ i, q }) => `
        <div class="line">
          ${bookCover(i, "shelf-thumb")}
          <div>
            <div class="t">${esc(i.name)}</div>
            <div class="s">${esc(shelfOf(i))} · ${catOf(i)}${soldOut(i) ? ' · <span class="stock out">재고 없음 · 주문 후 입고</span>' : ""}</div>
            <div class="qty">
              <button type="button" data-dec="${esc(i.id)}" aria-label="${esc(i.name)} 수량 줄이기">−</button>
              <output aria-label="${esc(i.name)} 수량">${q}</output>
              <button type="button" data-inc="${esc(i.id)}" aria-label="${esc(i.name)} 수량 늘리기" aria-disabled="${q >= maxQty(i)}">+</button>
              <button type="button" class="rm" data-rm="${esc(i.id)}" aria-label="${esc(i.name)} 삭제">삭제</button>
            </div>
          </div>
          <b>${won(i.price * q)}</b>
        </div>`).join("") : `<p class="empty">담긴 책이 없어요.</p>`}</div>
      <div class="df">
        <div class="sum"><span>상품 소계</span><b>${won(t.sub)}</b></div>
        <div class="sum"><span>예상 배송비</span><b>${won(t.ship)}</b></div>
        <div class="sum"><span>매장 픽업</span><span>무료</span></div>
        ${waitNote(ls)}
        ${ls.length && C.shipping.freeOver > 0 ? `<div class="ship-progress">
          <span>${remaining ? `무료배송까지 <b>${won(remaining)}</b> 남았어요.` : "<b>무료배송</b>이 적용돼요."}</span>
          <progress max="${C.shipping.freeOver}" value="${Math.min(t.sub, C.shipping.freeOver)}" aria-label="무료배송 기준까지 담은 금액"></progress>
        </div>` : ""}
        <button type="button" class="button primary cta" data-checkout ${ls.length ? "" : "disabled"}>주문하기</button>
      </div>`;
    $(".db", drawer).scrollTop = scroll;
    if (focusInDrawer) {
      const button = id ? $(`[data-${action}="${CSS.escape(id)}"]`, drawer)
        : active.hasAttribute("data-checkout") && $("[data-checkout]:enabled", drawer);
      (button || $("[data-close]", drawer)).focus({ preventScroll: true });
    }
  }

  function stepsHtml(step) {
    return `<ol class="steps" aria-label="주문 단계">${["정보 입력", "주문 확인", "접수 완료"].map((label, i) =>
      `<li${i === step ? ' aria-current="step"' : ""}>${label}</li>`).join("")}</ol>`;
  }

  function modalHtml(title, content, className = "") {
    const modal = $("#modal");
    modal.innerHTML = `<div class="sheet ${className}"><div class="sheet-head">
      <h2 id="modalTitle" tabindex="-1">${title}</h2>${closeButton()}</div>${content}</div>`;
    return modal;
  }

  function checkout(directItem, trigger) {
    const items = directItem ? [directItem] : lines();
    if (!items.length || draft?.pending) return;
    draft = { items, direct: Boolean(directItem), fields: { method: "pickup", name: "", phone: "", email: "", address: "", depositor: "", memo: "" } };
    showOrderForm(trigger);
  }

  function showOrderForm(trigger) {
    const f = draft.fields;
    const modal = modalHtml("주문 정보 입력", `${stepsHtml(0)}
      <form class="form" id="orderForm" novalidate>
        <fieldset><legend>받는 방법</legend>
          <div class="seg">
            <label><input type="radio" name="m" value="pickup" ${f.method === "pickup" ? "checked" : ""}>
              <span>매장 픽업 <small>${esc(C.pickupPlace)} · 무료</small></span></label>
            <label><input type="radio" name="m" value="parcel" ${f.method === "parcel" ? "checked" : ""}>
              <span>택배 <small>${won(C.shipping.fee)} · ${won(C.shipping.freeOver)} 이상 무료</small></span></label>
          </div>
        </fieldset>
        <div id="addrBox" hidden><label for="addr">받을 주소</label><input id="addr" autocomplete="street-address" value="${esc(f.address)}"></div>
        <div class="field-pair">
          <div><label for="nm">이름</label><input id="nm" autocomplete="name" required value="${esc(f.name)}"></div>
          <div><label for="ph">연락처</label><input id="ph" type="tel" autocomplete="tel" required value="${esc(f.phone)}" placeholder="010-0000-0000"></div>
        </div>
        <label for="em">이메일</label><input id="em" type="email" autocomplete="email" required value="${esc(f.email)}" placeholder="name@example.com">
        <label for="dep">입금자명 (주문자와 다를 때)</label><input id="dep" value="${esc(f.depositor)}">
        <label for="memo">요청사항 (선택)</label><textarea id="memo" rows="2">${esc(f.memo)}</textarea>
        <div class="box" id="sumBox" aria-live="polite"></div>
        ${waitNote(draft.items)}
        <p class="error" id="formError" role="alert" hidden></p>
        <div class="form-actions"><button type="submit" class="button primary cta">주문 확인으로</button></div>
      </form>`);
    const form = $("#orderForm");
    const update = () => {
      const m = $("[name=m]:checked", form).value;
      $("#addrBox").hidden = m !== "parcel";
      $("#addr").required = m === "parcel";
      $("#sumBox").innerHTML = summaryHtml(totals(draft.items, m), "입금하실 금액");
    };
    form.addEventListener("change", e => {
      if (e.target.name === "m") update();
    });
    form.addEventListener("submit", e => {
      e.preventDefault();
      const fields = {
        method: $("[name=m]:checked", form).value, name: $("#nm").value.trim(), phone: $("#ph").value.replace(/[^\d]/g, ""),
        email: $("#em").value.trim(), address: $("#addr").value.trim(), depositor: $("#dep").value.trim(), memo: $("#memo").value.trim()
      };
      const checks = [
        [!fields.name, "#nm", "이름을 입력해 주세요."],
        [fields.phone.length < 9, "#ph", "연락처를 확인해 주세요."],
        [!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email), "#em", "이메일을 확인해 주세요."],
        [fields.method === "parcel" && !fields.address, "#addr", "택배 받을 주소를 입력해 주세요."]
      ];
      $$("[aria-invalid]", form).forEach(el => {
        el.removeAttribute("aria-invalid");
        el.removeAttribute("aria-describedby");
      });
      const invalid = checks.find(([failed]) => failed);
      if (invalid) {
        const input = $(invalid[1], form), error = $("#formError");
        error.hidden = false;
        error.textContent = invalid[2];
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", "formError");
        input.focus();
        return;
      }
      draft.fields = fields;
      showOrderReview();
    });
    update();
    open(modal, $("#modalTitle"), trigger);
  }

  function showOrderReview() {
    const f = draft.fields, pickup = f.method === "pickup";
    const modal = modalHtml("주문 확인", `${stepsHtml(1)}
      <div class="box"><h3>주문 도서</h3><ul class="review-lines">${draft.items.map(({ i, q }) =>
        `<li><div class="sum"><span>${esc(i.name)} × ${q}${soldOut(i) ? ' <small class="stock out">재고 없음 · 주문 후 입고</small>' : ""}</span><b>${won(i.price * q)}</b></div></li>`).join("")}</ul>
        ${waitNote(draft.items)}
      </div>
      <div class="box"><h3>받는 분</h3><dl>
        <dt>받는 방법</dt><dd>${pickup ? "매장 픽업 · " + esc(C.pickupPlace) : "택배 · " + esc(f.address)}</dd>
        <dt>이름</dt><dd>${esc(f.name)}</dd><dt>연락처</dt><dd>${esc(f.phone)}</dd>
        <dt>이메일</dt><dd>${esc(f.email)}</dd><dt>입금자명</dt><dd>${esc(f.depositor || f.name)}</dd>
        ${f.memo ? `<dt>요청사항</dt><dd>${esc(f.memo)}</dd>` : ""}
      </dl></div>
      <div class="box">${summaryHtml(totals(draft.items, f.method), "입금하실 금액")}
        <p>주문 접수 후 24시간 안에 무통장입금해 주세요.</p>
      </div>
      <p class="error" id="orderError" role="alert" hidden></p>
      <div class="form-actions">
        <button type="button" class="button" id="editOrder">정보 수정</button>
        <button type="button" class="button primary" id="submit">주문 접수하기</button>
      </div>`);
    $("#editOrder").onclick = () => showOrderForm();
    $("#submit").onclick = submit;
    open(modal, $("#modalTitle"));
  }

  async function submit() {
    if (!draft || draft.pending) return;
    const f = draft.fields, m = f.method, t = totals(draft.items, m);
    const order = {
      name: f.name, phone: f.phone, email: f.email, method: m, address: m === "parcel" ? f.address : "",
      depositor: f.depositor || f.name, memo: f.memo, shipping: t.ship, total: t.sub + t.ship,
      lines: draft.items.map(({ i, q }) => ({
        shelf: i.shelf, shelfName: i.shelfName, barcode: i.barcode, title: i.title, cat: i.cat, price: i.price, qty: q,
        ...(soldOut(i) ? { wait: true } : {})
      }))
    };
    const btn = $("#submit"), edit = $("#editOrder"), close = $("[data-close]", $("#modal"));
    draft.pending = true;
    btn.setAttribute("aria-disabled", "true");
    edit.disabled = true;
    close.setAttribute("aria-disabled", "true");
    btn.textContent = "접수 중…";
    $("#orderError").hidden = true;
    let no;
    const demo = !C.ordersUrl;
    try {
      if (demo) {
        no = "BB-" + new Date().toISOString().slice(2, 10).replace(/-/g, "") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
        const o = store.get("bb-orders", []);
        o.push({ no, at: new Date().toISOString(), ...order });
        store.set("bb-orders", o);
      } else {
        const r = await (await fetch(C.ordersUrl, {
          method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ action: "order", order })
        })).json();
        if (!r.ok || !r.no) throw new Error(r.error || "접수 실패");
        no = r.no;
      }
    } catch (e) {
      const error = $("#orderError");
      error.hidden = false;
      error.textContent = "주문을 접수하지 못했어요. " + e.message;
      btn.removeAttribute("aria-disabled");
      edit.disabled = false;
      close.removeAttribute("aria-disabled");
      btn.textContent = "주문 접수하기";
      return;
    } finally {
      draft.pending = false;
    }
    if (!draft.direct) {
      cart = {};
      store.set("bb-cart", cart);
      updateCart();
    }
    draft = null;
    const modal = modalHtml("주문이 접수됐어요", `${stepsHtml(2)}
      ${demo ? '<p class="demo">데모 모드 · 테스트 주문이 이 브라우저에 저장됐어요.</p>' : ""}
      <div class="box"><h3>주문번호</h3>
        <div class="copy-row"><strong class="ono" id="orderNumber">${esc(no)}</strong>
          <button type="button" class="button" data-copy="orderNumber">주문번호 복사</button></div>
      </div>
      <div class="box"><h3>무통장입금</h3><div class="sum"><span>입금하실 금액</span><b>${won(order.total)}</b></div>
        ${C.bank.account ? `<p>${esc(C.bank.name)} · ${esc(C.bank.holder)}</p>
          <div class="copy-row"><strong class="account" id="accountNumber">${esc(C.bank.account)}</strong>
            <button type="button" class="button" data-copy="accountNumber">계좌번호 복사</button></div>`
        : "<p>입금 계좌는 문자로 안내해 드려요.</p>"}
      </div>
      <p>24시간 안에 입금해 주세요. 입금 확인 후 ${m === "pickup" ? "픽업 안내를" : "발송 안내를"} 드려요.</p>
      ${order.lines.some(l => l.wait) ? `<p class="wait-note">재고 없는 책은 입고되는 대로 ${m === "pickup" ? "픽업" : "발송"} 안내를 드려요. 받기까지 시간이 더 걸릴 수 있어요.</p>` : ""}
      <p class="copy-status" role="status"></p>
      <button type="button" class="button primary cta" data-close>계속 둘러보기</button>`, "ok");
    open(modal, $("#modalTitle"));
  }

  async function copyText(id) {
    const target = document.getElementById(id), status = $(".copy-status");
    try {
      await navigator.clipboard.writeText(target.textContent);
      status.textContent = "복사했어요.";
    } catch {
      const range = document.createRange(), selection = window.getSelection();
      range.selectNodeContents(target);
      selection.removeAllRanges();
      selection.addRange(range);
      let copied = false;
      try { copied = document.execCommand("copy"); } catch {}
      if (copied) selection.removeAllRanges();
      status.textContent = copied ? "복사했어요." : "선택된 내용을 복사해 주세요.";
    }
  }

  function lookup() {
    const modal = modalHtml("주문 조회", `
      <form class="form" id="lookupForm">
        <label for="lno">주문번호</label><input id="lno" autocapitalize="characters" placeholder="BB-…" required>
        <label for="lph">연락처</label><input id="lph" type="tel" autocomplete="tel" required>
        <div class="form-actions"><button type="submit" class="button primary cta" id="lgo">조회</button></div>
        <div id="lres" class="box" role="status" hidden></div>
      </form>`);
    const form = $("#lookupForm");
    open(modal, $("#lno"), $("#lookupBtn"));
    form.onsubmit = async e => {
      e.preventDefault();
      const no = $("#lno", form).value.trim(), ph = $("#lph", form).value.replace(/[^\d]/g, "");
      const el = $("#lres", form), btn = $("#lgo", form);
      if (btn.getAttribute("aria-disabled") === "true") return;
      el.hidden = false;
      if (!no || ph.length < 9) {
        el.textContent = "주문번호와 연락처를 확인해 주세요.";
        (!no ? $("#lno", form) : $("#lph", form)).focus();
        return;
      }
      btn.setAttribute("aria-disabled", "true");
      el.textContent = "주문을 조회하는 중이에요.";
      let o;
      try {
        if (!C.ordersUrl) o = store.get("bb-orders", []).find(x => x.no === no && x.phone === ph);
        else {
          const r = await (await fetch(`${C.ordersUrl}?action=lookup&no=${encodeURIComponent(no)}&phone=${ph}`)).json();
          o = r.ok ? r.order : null;
        }
        el.innerHTML = o ? `<b>${esc(o.status || "접수")}</b> · ${o.lines.map(l => esc(split(l.title)[0]) + " ×" + esc(l.qty)).join(", ")}
          <br>합계 ${won(o.total)}` : "일치하는 주문이 없어요.";
      } catch {
        el.textContent = "주문을 조회하지 못했어요. 다시 시도해 주세요.";
      } finally {
        btn.removeAttribute("aria-disabled");
      }
    };
  }


  // 카탈로그 탐색
  function updateRailControls() {
    $$("[data-rail-controls]").forEach(controls => {
      const rail = document.getElementById(controls.dataset.railControls);
      const max = rail.scrollWidth - rail.clientWidth;
      $("[data-slide='-1']", controls).setAttribute("aria-disabled", String(rail.scrollLeft <= 1));
      $("[data-slide='1']", controls).setAttribute("aria-disabled", String(rail.scrollLeft >= max - 1));
    });
  }

  function showCatalog() {
    $("#catalog").scrollIntoView({ block: "start" });
    $(hasFilters() ? "#catalogTitle" : "#allTitle").focus({ preventScroll: true });
  }

  function returnToList() {
    if (routeId() === null) return;
    history.pushState(null, "", location.pathname + location.search);
    renderRoute();
  }

  function browse(changes, target) {
    returnToList();
    Object.assign(st, changes, { shown: PAGE });
    if ($("#q").value !== st.q) $("#q").value = st.q;
    render();
    if (target === "results") showCatalog();
    if (target === "top") window.scrollTo(0, 0);
  }

  function resetBrowse() {
    browse({ q: "", shelf: "", cat: "", price: "", pick: "", sort: defaultSort }, "top");
  }

  document.addEventListener("click", e => {
    const el = e.target.closest("button, a[data-home], a[data-back], a[data-catalog], a.skip, #scrim");
    if (!el) return;
    if (el.matches("[data-close], #scrim")) return closeAll();
    if (el.getAttribute("aria-disabled") === "true") return;
    const d = el.dataset;
    if (el.matches("a") && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return;
    if (el.matches(".skip")) {
      e.preventDefault();
      $("#main").scrollIntoView({ block: "start" });
      return $("#main").focus({ preventScroll: true });
    }
    if ("home" in d || ("c" in d && !d.c)) {
      e.preventDefault();
      return resetBrowse();
    }
    if ("back" in d) {
      e.preventDefault();
      return returnToList();
    }
    if ("catalog" in d) {
      e.preventDefault();
      return showCatalog();
    }
    if ("c" in d) return browse({ cat: d.c }, "results");
    if ("direct" in d) return browse({ shelf: "B", pick: "" }, "results");
    if ("pick" in d) return browse({ pick: d.pick, shelf: "" }, "results");
    if ("shelf" in d) return browse({ shelf: d.shelf }, "results");
    if ("new" in d) return browse({ sort: "new" }, "results");
    if ("clear" in d) return browse({ [d.clear]: "" }, "results");
    if ("share" in d) {
      const url = location.origin + listUrl(), done = t => { el.textContent = t; setTimeout(() => { el.textContent = "이 목록 링크 복사"; }, 2000); };
      return navigator.clipboard.writeText(url).then(() => done("링크를 복사했어요"), () => { window.prompt("이 주소를 복사해 주세요", url); });
    }
    if ("shelfPicker" in d) {
      window.scrollTo(0, 0);
      const select = $("#shelf");
      select.focus();
      try { select.showPicker(); } catch {}
      return;
    }
    if ("slide" in d) {
      const rail = document.getElementById(el.getAttribute("aria-controls"));
      const distance = Math.max(rail.clientWidth * .8, 1);
      rail.scrollBy({ left: Number(d.slide) * distance });
      return;
    }
    if ("add" in d || "buy" in d || "detailQty" in d) {
      const itemContainer = el.closest("[data-id]");
      const i = byId(itemContainer.dataset.id), inDetail = itemContainer.matches(".det");
      if ("detailQty" in d) return setDetailQty(i, Number(d.detailQty));
      const q = inDetail ? setDetailQty(i) : 1;
      if ("buy" in d) return checkout({ i, q }, el);
      if (inDetail || !(cart[i.id] > 0)) setQty(i.id, (Number(cart[i.id]) || 0) + q);
      drawCart();
      return open($("#drawer"), undefined, el);
    }
    if (d.inc) return setQty(d.inc, Math.min(cart[d.inc], maxQty(byId(d.inc))) + 1);
    if (d.dec) return setQty(d.dec, Math.min(cart[d.dec], maxQty(byId(d.dec))) - 1);
    if (d.rm) return setQty(d.rm, 0);
    if ("checkout" in d) return checkout();
    if (d.copy) return copyText(d.copy);
  });

  $("#modal").addEventListener("click", e => {
    if (e.target === $("#modal")) closeAll();
  });
  $("#detailView").addEventListener("change", e => {
    if (e.target.id === "detailQty") setDetailQty(byId(activeDetail));
  });
  $("#cartBtn").onclick = e => { drawCart(); open($("#drawer"), undefined, e.currentTarget); };
  $("#lookupBtn").onclick = lookup;
  $("#q").oninput = e => browse({ q: e.target.value }, "top");
  $("#search").onsubmit = e => {
    e.preventDefault();
    browse({ q: $("#q").value }, "results");
  };
  $("#shelf").onchange = e => browse({ shelf: e.target.value }, "results");
  $("#priceRange").onchange = e => browse({ price: e.target.value }, "results");
  $("#sort").onchange = e => {
    st.sort = e.target.value;
    st.shown = PAGE;
    render();
  };
  $("#more").onclick = () => {
    st.shown += PAGE;
    render({ append: true });
  };
  $$("[data-rail-controls]").forEach(controls => {
    document.getElementById(controls.dataset.railControls).addEventListener("scroll", updateRailControls, { passive: true });
  });
  window.addEventListener("resize", updateRailControls);
  window.addEventListener("hashchange", renderRoute);
  document.addEventListener("error", e => {
    if (!e.target.matches?.("img[data-cover]")) return;
    const image = e.target, placeholder = document.createElement("span");
    placeholder.className = "ph";
    placeholder.textContent = image.parentElement.dataset.title;
    image.replaceWith(placeholder);
  }, true);
  document.addEventListener("keydown", e => {
    if (!activeOverlay) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeAll();
    }
    if (e.key !== "Tab") return;
    const tabbable = $$("button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]", activeOverlay)
      .filter(el => !el.closest("[hidden]") && (el.type !== "radio" || el.checked));
    const first = tabbable[0], last = tabbable.at(-1);
    const current = document.activeElement;
    if (!tabbable.includes(current) || (e.shiftKey ? current === first : current === last)) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  });

  const shippingText = `${won(C.shipping.fee)} · ${won(C.shipping.freeOver)} 이상 무료`;
  $("#deliveryGuide").innerHTML = `<div><dt>택배</dt><dd>${shippingText}</dd></div>
    <div><dt>매장 픽업</dt><dd>${esc(C.pickupPlace)} · 무료</dd></div>`;
  $("#footerShipping").textContent = `택배 ${shippingText} · 매장 픽업 무료`;
  $("#footerBank").textContent = C.bank.account
    ? `입금 계좌 ${C.bank.name} ${C.bank.account} (예금주 ${C.bank.holder})`
    : "입금 계좌는 주문 접수 후 안내해 드려요.";
  render();
  renderRoute();
  load().catch(e => {
    loadError = e.message || "재고 연결 오류";
    $("#grid").setAttribute("aria-busy", "false");
    $("#grid").innerHTML = '<p class="empty" role="status">서가를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</p>';
    renderRoute();
  });
})();
