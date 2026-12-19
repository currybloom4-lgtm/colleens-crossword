"""Mini crossword generator and validator.

Builds a small freeform crossword (5 to 8 words, each 3 to 8 letters,
grid at most 8 by 8) from a list of [word, clue] pairs.

Usage:
  python3 tools/crossword.py make  --words words.json --date 2026-12-20 --out puzzles/2026-12-20.json [--seed N]
  python3 tools/crossword.py check puzzles/2026-12-20.json
  python3 tools/crossword.py spares --words tools/wordbank.json --count 30 --out spares.json
"""
import argparse, json, random, re, sys, hashlib

MIN_WORDS, MAX_WORDS = 5, 8
MIN_LEN, MAX_LEN = 3, 8
MAX_W, MAX_H = 8, 8
CANVAS = 24


def clean(entries):
    seen, out = set(), []
    for w, c in entries:
        w = re.sub(r"[^A-Z]", "", w.upper())
        if MIN_LEN <= len(w) <= MAX_LEN and w not in seen and c.strip():
            seen.add(w)
            out.append((w, c.strip()))
    return out


class Grid:
    def __init__(self):
        self.cells = {}          # (r, c) -> letter
        self.words = []          # (word, clue, r, c, dir)

    def get(self, r, c):
        return self.cells.get((r, c))

    def bbox(self, extra=()):
        pts = list(self.cells) + list(extra)
        rs = [p[0] for p in pts]; cs = [p[1] for p in pts]
        return min(rs), max(rs), min(cs), max(cs)

    def can_place(self, word, r, c, d):
        dr, dc = (0, 1) if d == "across" else (1, 0)
        pr, pc = (1, 0) if d == "across" else (0, 1)
        if self.get(r - dr, c - dc) or self.get(r + dr * len(word), c + dc * len(word)):
            return -1
        crosses = 0
        new_cells = []
        for i, ch in enumerate(word):
            rr, cc = r + dr * i, c + dc * i
            if not (0 <= rr < CANVAS and 0 <= cc < CANVAS):
                return -1
            cur = self.get(rr, cc)
            if cur:
                if cur != ch:
                    return -1
                # must not run along an existing word in the same direction
                if any(w[4] == d and self._covers(w, rr, cc) for w in self.words):
                    return -1
                crosses += 1
            else:
                if self.get(rr + pr, cc + pc) or self.get(rr - pr, cc - pc):
                    return -1
                new_cells.append((rr, cc))
        if self.words and crosses == 0:
            return -1
        if crosses == len(word):
            return -1
        r0, r1, c0, c1 = self.bbox(new_cells) if self.cells else (r, r + dr * (len(word) - 1), c, c + dc * (len(word) - 1))
        if r1 - r0 + 1 > MAX_H or c1 - c0 + 1 > MAX_W:
            return -1
        return crosses

    @staticmethod
    def _covers(w, r, c):
        word, _, wr, wc, d = w
        if d == "across":
            return r == wr and wc <= c < wc + len(word)
        return c == wc and wr <= r < wr + len(word)

    def place(self, word, clue, r, c, d):
        dr, dc = (0, 1) if d == "across" else (1, 0)
        for i, ch in enumerate(word):
            self.cells[(r + dr * i, c + dc * i)] = ch
        self.words.append((word, clue, r, c, d))


def try_build(pool, rng, target):
    g = Grid()
    order = pool[:]
    rng.shuffle(order)
    first = order.pop(0)
    d0 = rng.choice(["across", "down"])
    if d0 == "across":
        g.place(first[0], first[1], CANVAS // 2, CANVAS // 2 - len(first[0]) // 2, d0)
    else:
        g.place(first[0], first[1], CANVAS // 2 - len(first[0]) // 2, CANVAS // 2, d0)
    progress = True
    while progress and len(g.words) < target:
        progress = False
        best = None
        for w, clue in order:
            for (r, c), ch in list(g.cells.items()):
                for i, wc in enumerate(w):
                    if wc != ch:
                        continue
                    for d in ("across", "down"):
                        sr, sc = (r, c - i) if d == "across" else (r - i, c)
                        x = g.can_place(w, sr, sc, d)
                        if x > 0:
                            score = x * 10 + rng.random() * 6
                            if best is None or score > best[0]:
                                best = (score, w, clue, sr, sc, d)
        if best:
            _, w, clue, sr, sc, d = best
            g.place(w, clue, sr, sc, d)
            order = [o for o in order if o[0] != w]
            progress = True
    return g


def to_puzzle(g, date):
    r0, r1, c0, c1 = g.bbox()
    h, w = r1 - r0 + 1, c1 - c0 + 1
    rows = []
    for r in range(r0, r1 + 1):
        rows.append("".join(g.get(r, c) or "." for c in range(c0, c1 + 1)))
    clue_of = {(word, rr - r0, cc - c0, d): clue for word, clue, rr, cc, d in g.words}
    puzzle = {"date": date, "width": w, "height": h, "grid": rows, "clues": {"across": [], "down": []}}
    entries = extract(rows)
    for e in entries:
        key = (e["answer"], e["row"], e["col"], e["dir"])
        e["clue"] = clue_of.get(key, "")
        puzzle["clues"][e["dir"]].append({k: e[k] for k in ("num", "row", "col", "answer", "clue")})
    return puzzle


def extract(rows):
    """Return every run of 2+ letters with standard numbering."""
    h, w = len(rows), len(rows[0])
    L = lambda r, c: 0 <= r < h and 0 <= c < w and rows[r][c] != "."
    out, num = [], 0
    for r in range(h):
        for c in range(w):
            if not L(r, c):
                continue
            starts_a = not L(r, c - 1) and L(r, c + 1)
            starts_d = not L(r - 1, c) and L(r + 1, c)
            if starts_a or starts_d:
                num += 1
            for d, ok, (dr, dc) in (("across", starts_a, (0, 1)), ("down", starts_d, (1, 0))):
                if ok:
                    s, rr, cc = "", r, c
                    while L(rr, cc):
                        s += rows[rr][cc]; rr += dr; cc += dc
                    out.append({"num": num, "row": r, "col": c, "answer": s, "dir": d})
    return out


def check(p):
    errs = []
    rows = p["grid"]
    if len(rows) != p["height"] or any(len(x) != p["width"] for x in rows):
        errs.append("grid size mismatch")
    if p["width"] > MAX_W or p["height"] > MAX_H:
        errs.append("grid too big")
    found = extract(rows)
    listed = [(d, e["num"], e["row"], e["col"], e["answer"]) for d in ("across", "down") for e in p["clues"][d]]
    actual = [(e["dir"], e["num"], e["row"], e["col"], e["answer"]) for e in found]
    if sorted(listed) != sorted(actual):
        errs.append(f"clue list does not match grid: listed={listed} actual={actual}")
    n = len(found)
    if not (MIN_WORDS <= n <= MAX_WORDS):
        errs.append(f"{n} words, need {MIN_WORDS} to {MAX_WORDS}")
    for e in found:
        if not (MIN_LEN <= len(e["answer"]) <= MAX_LEN):
            errs.append(f"bad length: {e['answer']}")
    for d in ("across", "down"):
        for e in p["clues"][d]:
            if not e.get("clue"):
                errs.append(f"missing clue: {e['answer']}")
    answers = [e["answer"] for e in found]
    if len(set(answers)) != len(answers):
        errs.append("repeated answer")
    for d in ("across", "down"):
        for e in p["clues"][d]:
            ctext = re.sub(r"[^A-Z]", " ", e.get("clue", "").upper())
            for a in answers:
                if re.search(r"\b" + a + r"S?\b", ctext) or (a in ctext.replace(" ", "") and len(a) >= 5):
                    errs.append(f"clue for {e['answer']} gives away {a}")
    # connected
    cells = {(r, c) for r in range(len(rows)) for c in range(len(rows[0])) if rows[r][c] != "."}
    if cells:
        stack, seen = [next(iter(cells))], set()
        while stack:
            x = stack.pop()
            if x in seen: continue
            seen.add(x)
            r, c = x
            stack += [y for y in ((r+1,c),(r-1,c),(r,c+1),(r,c-1)) if y in cells]
        if seen != cells:
            errs.append("grid not connected")
        # every letter must belong to at least one word
        covered = set()
        for e in found:
            dr, dc = (0, 1) if e["dir"] == "across" else (1, 0)
            for i in range(len(e["answer"])):
                covered.add((e["row"] + dr*i, e["col"] + dc*i))
        if covered != cells:
            errs.append("stray letter")
    return errs


def make(entries, date, seed=None, avoid=()):
    pool = [e for e in clean(entries) if e[0] not in set(avoid)]
    if seed is None:
        seed = int(hashlib.sha256(date.encode()).hexdigest(), 16) % (2**32)
    rng = random.Random(seed)
    best = None
    for attempt in range(4000):
        sample = rng.sample(pool, min(len(pool), 40))
        target = rng.randint(6, MAX_WORDS)
        g = try_build(sample, rng, target)
        if len(g.words) < MIN_WORDS:
            continue
        p = to_puzzle(g, date)
        if check(p):
            continue
        r0, r1, c0, c1 = g.bbox()
        area = (r1 - r0 + 1) * (c1 - c0 + 1)
        crosses = sum(len(w[0]) for w in g.words) - len(g.cells)
        score = len(g.words) * 3 + crosses * 4 - area * 0.15 + (2 if abs((r1-r0)-(c1-c0)) <= 2 else 0)
        if best is None or score > best[0]:
            best = (score, p)
        if attempt > 300 and best:
            break
    if not best:
        raise SystemExit("could not build a valid puzzle; add more words")
    return best[1]


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("make"); m.add_argument("--words", required=True); m.add_argument("--date", required=True)
    m.add_argument("--out", required=True); m.add_argument("--seed", type=int); m.add_argument("--avoid")
    c = sub.add_parser("check"); c.add_argument("files", nargs="+")
    s = sub.add_parser("spares"); s.add_argument("--words", required=True); s.add_argument("--count", type=int, default=30)
    s.add_argument("--out", required=True)
    a = ap.parse_args()
    if a.cmd == "make":
        avoid = []
        if a.avoid:
            avoid = [x.strip().upper() for x in open(a.avoid) if x.strip()]
        p = make(json.load(open(a.words)), a.date, a.seed, avoid)
        json.dump(p, open(a.out, "w"), indent=1)
        print_grid(p)
    elif a.cmd == "check":
        bad = 0
        for f in a.files:
            data = json.load(open(f))
            for p in (data if isinstance(data, list) else [data]):
                e = check(p)
                if e:
                    bad += 1; print(f, p.get("date"), e)
        print("ALL OK" if not bad else f"{bad} BAD"); sys.exit(1 if bad else 0)
    elif a.cmd == "spares":
        words = json.load(open(a.words)); out = []; used = set()
        for i in range(a.count):
            p = make(words, f"spare-{i+1}", seed=1000 + i, avoid=used)
            used |= {e["answer"] for d in ("across", "down") for e in p["clues"][d]}
            out.append(p)
        json.dump(out, open(a.out, "w"), indent=1)
        print(f"wrote {len(out)} spares, {len(used)} words used")


def print_grid(p):
    for row in p["grid"]:
        print(" ".join(ch if ch != "." else "#" for ch in row))
    for d in ("across", "down"):
        print(d.upper())
        for e in p["clues"][d]:
            print(f"  {e['num']}. {e['clue']} ({e['answer']})")


if __name__ == "__main__":
    main()
