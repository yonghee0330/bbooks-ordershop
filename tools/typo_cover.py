"""표지를 못 찾은 상품용 '타이포 표지' 만들기 (비북스 톤, 600x840 JPEG)

usage:
  python3 tools/typo_cover.py preview OUT.jpg [제목 ...]   # 시안 모아보기
  python3 tools/typo_cover.py apply [--dry]                # 표지 없는 상품 전부 만들어 edit_book 으로 등록
등록된 타이포 표지는 data/typo_covers.txt 에 제목을 남긴다(나중에 진짜 표지로 바꿀 목록).
진짜 표지를 구하면 평소처럼 edit_book.py set "제목" --cover … 로 덮어쓰면 된다.
"""
import hashlib, json, os, re, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = "/System/Library/Fonts/AppleSDGothicNeo.ttc"
W, H = 600, 840
PALETTES = [  # (배경, 제목, 보조글, 선)
    ("#4E6813", "#FFFFFF", "#DDE6C8", "#8FA35C"),   # 딜 그린
    ("#EEF2E4", "#2E3B12", "#5C6B3C", "#B9C69A"),   # 옅은 그린
    ("#F2EDE3", "#33301F", "#6E6650", "#CFC4AE"),   # 모래
    ("#DCE5CF", "#26330E", "#4F5E33", "#A7B68A"),   # 세이지
    ("#2F3A1E", "#F4F1E6", "#C9CDB3", "#6B7A4A"),   # 짙은 올리브
]

def font(size, w=6): return ImageFont.truetype(FONT, size, index=w)   # 6 Bold, 2 Medium, 0 Regular

def split_title(t):
    """'제목 (저자)' → (제목, 저자). 끝에 붙은 괄호 하나만 저자로 본다."""
    t = t.replace("(중고)", "").strip()
    m = re.match(r"^(.*?)[\s]*\(([^()]{1,20})\)\s*$", t)
    if m and m.group(1).strip():
        return m.group(1).strip(), m.group(2).strip()
    return t, ""

def wrap(draw, text, f, maxw):
    """한글은 글자 단위, 공백 우선으로 줄바꿈."""
    lines, cur = [], ""
    for word in re.split(r"(\s+)", text):
        if not word: continue
        trial = cur + word
        if draw.textlength(trial.strip(), font=f) <= maxw:
            cur = trial; continue
        if cur.strip(): lines.append(cur.strip()); cur = ""
        for ch in word.strip():                 # 한 단어가 너무 길면 글자 단위로
            if draw.textlength(cur + ch, font=f) > maxw:
                lines.append(cur); cur = ch
            else:
                cur += ch
        cur += " " if word.isspace() else ""
    if cur.strip(): lines.append(cur.strip())
    return lines

def make(title, author="", shelf="", label=""):
    t, a = split_title(title)
    author = author or a
    pal = PALETTES[int(hashlib.md5(title.encode()).hexdigest(), 16) % len(PALETTES)]
    bg, fg, sub, line = pal
    im = Image.new("RGB", (W, H), bg); d = ImageDraw.Draw(im)
    X, maxw = 64, W - 128
    # 위: 작은 분류 표시
    if label:
        d.text((X, 70), label, font=font(22, 2), fill=sub)
    # 제목: 길이에 맞춰 글자 크기 조절
    for size in (64, 56, 50, 44, 38, 34):
        f = font(size, 6); lines = wrap(d, t, f, maxw)
        if len(lines) <= 5: break
    lines = lines[:6]
    y = 150; lh = int(size * 1.32)
    for ln in lines:
        d.text((X, y), ln, font=f, fill=fg); y += lh
    # 저자
    y += 18
    d.line((X, y, X + 56, y), fill=line, width=3)
    if author:
        for al in wrap(d, author, font(26, 2), maxw)[:2]:
            y += 18; d.text((X, y), al, font=font(26, 2), fill=sub); y += 18
    # 아래: 브랜드 + 서가
    d.line((X, H - 118, W - X, H - 118), fill=line, width=2)
    d.text((X, H - 92), "b.books", font=font(30, 6), fill=fg)
    if shelf:
        sf = font(20, 2); s = shelf
        while d.textlength(s, font=sf) > maxw - 150 and len(s) > 4: s = s[:-2] + "…"
        d.text((W - X - d.textlength(s, font=sf), H - 84), s, font=sf, fill=sub)
    return im

def missing_items():
    out = subprocess.run([sys.executable, os.path.join(ROOT, "tools/edit_book.py"), "missing"], capture_output=True, text=True).stdout
    titles = [l.strip() for l in out.splitlines()[1:] if l.strip()]
    inv = json.load(open(os.path.join(ROOT, "data/inventory.json")))["items"]
    info = {}
    for i in inv:
        info.setdefault(i["title"], i)
    return [(t, info.get(t, {})) for t in titles]

def label_of(i):
    c = i.get("cat", "")
    return "중고" if c == "중고" else ("독립출판" if i.get("publisher") == "독립출판" else "새책")

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "preview":
        out = sys.argv[2]; items = missing_items()
        if sys.argv[3:]: items = [x for x in items if any(q in x[0] for q in sys.argv[3:])]
        items = items[:12]
        sheet = Image.new("RGB", (4 * 300 + 50, ((len(items) + 3) // 4) * 430 + 10), "#ffffff")
        for n, (t, i) in enumerate(items):
            im = make(t, shelf=f"{i.get('shelf','')} {i.get('shelfName','')}".strip(), label=label_of(i)).resize((290, 406))
            sheet.paste(im, (10 + (n % 4) * 300, 10 + (n // 4) * 430))
        sheet.save(out, quality=85); print(len(items), "장 →", out)
    elif cmd == "apply":
        dry = "--dry" in sys.argv; done = []
        tmp = tempfile.mkdtemp()
        for t, i in missing_items():
            p = os.path.join(tmp, hashlib.md5(t.encode()).hexdigest()[:10] + ".jpg")
            make(t, shelf=f"{i.get('shelf','')} {i.get('shelfName','')}".strip(), label=label_of(i)).save(p, quality=90)
            if dry: print("만듦:", t); continue
            r = subprocess.run([sys.executable, os.path.join(ROOT, "tools/edit_book.py"), "set", t, "--cover", p, "--typo"], capture_output=True, text=True)
            print((r.stdout or r.stderr).strip().splitlines()[-1][:80]); done.append(t)
        if done:
            with open(os.path.join(ROOT, "data/typo_covers.txt"), "a") as fh:
                fh.write("".join(x + "\n" for x in done))
        print("완료", len(done), "종")
    else:
        print(__doc__)
