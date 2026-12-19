/* Colleen's Crossword: a daily mini crossword you race against each other. */
(() => {
  const CFG = window.MINI_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // ---------- dates ----------
  function todayKey(offsetDays = 0) {
    const d = new Date(Date.now() + offsetDays * 86400000);
    return new Intl.DateTimeFormat("en-CA", { timeZone: CFG.timeZone || "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
  function prettyDate(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US",
      { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  }
  const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  // ---------- state ----------
  let player = LS.get("mini:player", null);
  let date = todayKey();
  let puzzle = null;      // loaded puzzle json
  let cells = [];         // [r][c] -> {letter, block, num, across, down}
  let words = [];         // {dir, num, clue, answer, cells:[[r,c]...]}
  let st = null;          // saved progress {entries, elapsed, done, finishedMs}
  let sel = { r: 0, c: 0, dir: "across" };
  let running = false, lastTick = 0, tickTimer = null;

  const stateKey = () => `mini:state:${date}:${player}`;
  const save = () => LS.set(stateKey(), st);

  function show(id) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.add("hidden"));
    $(id).classList.remove("hidden");
  }

  // ---------- puzzle loading ----------
  function hash(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

  async function loadPuzzle(key) {
    try {
      const res = await fetch(`puzzles/${key}.json`, { cache: "no-cache" });
      if (res.ok) return await res.json();
    } catch {}
    // Backup: everyone computes the same spare for the same date.
    const spares = await (await fetch("spares.json")).json();
    const p = spares[hash(key) % spares.length];
    return { ...p, date: key, spare: true };
  }

  function prefetchAhead() {
    for (let i = 1; i <= 7; i++) fetch(`puzzles/${todayKey(i)}.json`, { cache: "no-cache" }).catch(() => {});
  }

  function build(p) {
    puzzle = p;
    cells = p.grid.map((row) => [...row].map((ch) => ({ letter: ch, block: ch === ".", num: null, across: null, down: null })));
    words = [];
    for (const dir of ["across", "down"]) {
      for (const e of p.clues[dir]) {
        const w = { dir, num: e.num, clue: e.clue, answer: e.answer, cells: [] };
        for (let i = 0; i < e.answer.length; i++) {
          const r = e.row + (dir === "down" ? i : 0), c = e.col + (dir === "across" ? i : 0);
          w.cells.push([r, c]);
          cells[r][c][dir] = w;
        }
        cells[e.row][e.col].num = e.num;
        words.push(w);
      }
    }
    words.sort((a, b) => (a.dir === b.dir ? a.num - b.num : a.dir === "across" ? -1 : 1));
  }

  // ---------- rendering ----------
  function sizeGrid() {
    const wrap = $("grid-wrap");
    const W = wrap.clientWidth - 20, H = wrap.clientHeight - 20;
    const size = Math.floor(Math.min(W / puzzle.width, H / puzzle.height, 72));
    const g = $("grid");
    g.style.gridTemplateColumns = `repeat(${puzzle.width}, ${size}px)`;
    g.style.gridTemplateRows = `repeat(${puzzle.height}, ${size}px)`;
    g.style.fontSize = `${Math.round(size * 0.6)}px`;
  }

  function drawGrid() {
    const g = $("grid");
    g.innerHTML = "";
    cells.forEach((row, r) => row.forEach((cell, c) => {
      const d = document.createElement("div");
      d.className = "cell" + (cell.block ? " block" : "");
      d.dataset.r = r; d.dataset.c = c;
      if (!cell.block) {
        if (cell.num) d.innerHTML = `<span class="num">${cell.num}</span>`;
        d.innerHTML += `<span class="ch"></span>`;
        d.addEventListener("pointerdown", (ev) => { ev.preventDefault(); tapCell(r, c); });
      }
      g.appendChild(d);
    }));
    sizeGrid();
    paint();
  }

  function cellEl(r, c) { return $("grid").children[r * puzzle.width + c]; }

  function paint() {
    const w = curWord();
    const inWord = new Set(w ? w.cells.map(([r, c]) => `${r},${c}`) : []);
    cells.forEach((row, r) => row.forEach((cell, c) => {
      if (cell.block) return;
      const el = cellEl(r, c);
      el.classList.toggle("word", inWord.has(`${r},${c}`));
      el.classList.toggle("sel", r === sel.r && c === sel.c);
      el.querySelector(".ch").textContent = st.entries[r][c] || "";
    }));
    $("clue-text").innerHTML = w ? `<b>${w.num}${w.dir === "across" ? "A" : "D"}</b>${escapeHtml(w.clue)}` : "";
    $("grid").classList.toggle("solved", !!st.done);
    $("btn-pause").textContent = st.done ? "‹" : "❚❚";
  }
  const escapeHtml = (s) => s.replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

  // ---------- selection & typing ----------
  function curWord() { const cell = cells[sel.r][sel.c]; return cell[sel.dir] || cell[sel.dir === "across" ? "down" : "across"]; }

  function tapCell(r, c) {
    if (st.done) return;
    const cell = cells[r][c];
    if (sel.r === r && sel.c === c) {
      const other = sel.dir === "across" ? "down" : "across";
      if (cell[other]) sel.dir = other;
    } else {
      sel.r = r; sel.c = c;
      if (!cell[sel.dir]) sel.dir = sel.dir === "across" ? "down" : "across";
    }
    paint();
  }

  function selectWord(w, preferEmpty = true) {
    sel.dir = w.dir;
    let target = w.cells[0];
    if (preferEmpty) { const e = w.cells.find(([r, c]) => !st.entries[r][c]); if (e) target = e; }
    [sel.r, sel.c] = target;
    paint();
  }

  function stepWord(delta) {
    const w = curWord();
    const i = words.indexOf(w);
    selectWord(words[(i + delta + words.length) % words.length]);
  }

  function typeLetter(ch) {
    if (st.done) return;
    const w = curWord(); sel.dir = w.dir;
    st.entries[sel.r][sel.c] = ch;
    const idx = w.cells.findIndex(([r, c]) => r === sel.r && c === sel.c);
    // next empty cell later in this word, else next word with an empty cell
    const after = w.cells.slice(idx + 1).find(([r, c]) => !st.entries[r][c]);
    if (after) { [sel.r, sel.c] = after; }
    else {
      const before = w.cells.slice(0, idx).find(([r, c]) => !st.entries[r][c]);
      if (before) { [sel.r, sel.c] = before; }
      else {
        const i = words.indexOf(w);
        for (let k = 1; k <= words.length; k++) {
          const nw = words[(i + k) % words.length];
          if (nw.cells.some(([r, c]) => !st.entries[r][c])) { selectWord(nw); break; }
        }
      }
    }
    save(); paint(); checkDone();
  }

  function backspace() {
    if (st.done) return;
    const w = curWord(); sel.dir = w.dir;
    if (st.entries[sel.r][sel.c]) { st.entries[sel.r][sel.c] = ""; }
    else {
      const idx = w.cells.findIndex(([r, c]) => r === sel.r && c === sel.c);
      if (idx > 0) { [sel.r, sel.c] = w.cells[idx - 1]; st.entries[sel.r][sel.c] = ""; }
    }
    save(); paint();
  }

  function checkDone() {
    const all = cells.every((row, r) => row.every((cell, c) => cell.block || st.entries[r][c]));
    if (!all) return;
    const right = cells.every((row, r) => row.every((cell, c) => cell.block || st.entries[r][c] === cell.letter));
    if (right) finish();
    else toast("Not quite. Something's off.");
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.remove("hidden");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("hidden"), 2200);
  }

  function buildKeyboard() {
    const kb = $("keyboard"); kb.innerHTML = "";
    ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM⌫"].forEach((row) => {
      const div = document.createElement("div"); div.className = "krow";
      for (const k of row) {
        const b = document.createElement("button");
        b.className = "key" + (k === "⌫" ? " wide" : "");
        b.textContent = k;
        b.addEventListener("pointerdown", (ev) => { ev.preventDefault(); k === "⌫" ? backspace() : typeLetter(k); });
        div.appendChild(b);
      }
      kb.appendChild(div);
    });
  }

  // physical keyboard (handy when testing on a computer)
  document.addEventListener("keydown", (e) => {
    if ($("screen-play").classList.contains("hidden")) return;
    if (/^[a-z]$/i.test(e.key)) typeLetter(e.key.toUpperCase());
    else if (e.key === "Backspace") backspace();
    else if (e.key === "Tab") { e.preventDefault(); stepWord(e.shiftKey ? -1 : 1); }
  });

  // ---------- timer ----------
  function startClock() {
    if (running || st.done) return;
    running = true; lastTick = performance.now();
    tickTimer = setInterval(tick, 250);
  }
  function stopClock() {
    if (!running) return;
    tick(); running = false; clearInterval(tickTimer); save();
  }
  function tick() {
    const now = performance.now();
    st.elapsed += now - lastTick; lastTick = now;
    $("timer").textContent = fmt(st.elapsed);
    if (Math.floor(st.elapsed / 1000) % 5 === 0) save();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (running) { stopClock(); show("screen-paused"); }
    } else if (todayKey() !== date) {
      location.reload();
    }
  });

  // ---------- scores ----------
  const syncOn = () => !!(CFG.supabaseUrl && CFG.supabaseKey);
  const api = (path, opts = {}) => fetch(`${CFG.supabaseUrl.replace(/\/$/, "")}/rest/v1/${path}`, {
    ...opts, headers: { apikey: CFG.supabaseKey, "Content-Type": "application/json", ...(opts.headers || {}) },
  });

  async function flushQueue() {
    if (!syncOn()) return;
    const q = LS.get("mini:queue", []);
    const left = [];
    for (const item of q) {
      try {
        const res = await api("scores?on_conflict=puzzle_date,player", {
          method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(item),
        });
        if (!res.ok && res.status !== 409) left.push(item);
      } catch { left.push(item); }
    }
    LS.set("mini:queue", left);
    return left.length === 0;
  }

  async function fetchTimes() {
    if (!syncOn()) return null;
    try {
      const res = await api(`scores?puzzle_date=eq.${date}&select=player,seconds_ms`);
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  }

  function finish() {
    stopClock();
    st.done = true; st.finishedMs = Math.round(st.elapsed); save();
    const q = LS.get("mini:queue", []);
    q.push({ puzzle_date: date, player, seconds_ms: st.finishedMs });
    LS.set("mini:queue", q);
    paint();
    setTimeout(showResults, 900);
  }

  async function showResults() {
    show("screen-done");
    $("done-date").textContent = prettyDate(date);
    const me = { player, ms: st.finishedMs };
    renderResults([me], "Checking for the other time…");
    if (!syncOn()) { renderResults([me], "Score sync isn't set up yet. See Step 3 of the guide."); return; }
    await flushQueue();
    const rows = await fetchTimes();
    const pending = LS.get("mini:queue", []).length > 0;
    if (!rows) { renderResults([me], pending ? "No connection. Your time will send when you're back online." : "Couldn't reach the scoreboard. Try Refresh."); return; }
    const list = (CFG.players || []).map((name) => {
      const row = rows.find((x) => x.player === name);
      if (name === player) return me;
      return { player: name, ms: row ? row.seconds_ms : null };
    });
    renderResults(list, pending ? "Your time will send when you're back online." : "");
  }

  function renderResults(list, note) {
    const secs = (x) => Math.floor(x.ms / 1000);
    const done = list.filter((x) => x.ms != null);
    const best = done.length > 1 ? Math.min(...done.map(secs)) : null;
    const winners = best == null ? [] : done.filter((x) => secs(x) === best);
    $("results").innerHTML = list.map((x) => `
      <div class="res ${winners.length === 1 && winners[0] === x ? "win" : ""}">
        <span class="name">${escapeHtml(x.player)}${x.player === player ? " (you)" : ""}</span>
        <span class="t">${x.ms == null ? "not done yet" : fmt(x.ms)}</span>
      </div>`).join("") + verdict(list);
    $("sync-note").textContent = note || "";
  }

  function verdict(list) {
    const me = list.find((x) => x.player === player);
    const them = list.filter((x) => x.player !== player && x.ms != null);
    if (!them.length || !me) return "";
    const o = them[0];
    const diff = Math.abs(Math.floor(me.ms / 1000) - Math.floor(o.ms / 1000));
    if (diff === 0) return `<div class="verdict">Dead heat!</div>`;
    return me.ms < o.ms
      ? `<div class="verdict">You won by ${fmt(diff * 1000)}</div>`
      : `<div class="verdict">${escapeHtml(o.player)} won by ${fmt(diff * 1000)}</div>`;
  }

  // ---------- screens ----------
  function whoScreen() {
    const box = $("who-buttons"); box.innerHTML = "";
    (CFG.players || ["Player 1", "Player 2"]).forEach((name) => {
      const b = document.createElement("button"); b.className = "big"; b.textContent = name;
      b.onclick = () => { player = name; LS.set("mini:player", name); start(); };
      box.appendChild(b);
    });
    show("screen-who");
  }

  async function start() {
    if (!player) return whoScreen();
    date = todayKey();
    build(await loadPuzzle(date));
    const blank = puzzle.grid.map((row) => [...row].map(() => ""));
    st = LS.get(stateKey(), null) || { entries: blank, elapsed: 0, done: false, finishedMs: null };
    const first = words[0]; sel = { r: first.cells[0][0], c: first.cells[0][1], dir: first.dir };
    $("play-date").textContent = date.slice(5).replace("-", "/");
    $("timer").textContent = fmt(st.elapsed);
    flushQueue();
    prefetchAhead();
    if (st.done) return showResults();
    $("start-date").textContent = prettyDate(date);
    $("start-hello").textContent = `Hi ${player}.`;
    $("start-note").textContent = st.elapsed > 0 ? `In progress: ${fmt(st.elapsed)}` : "The clock starts when you tap Play.";
    $("btn-play").textContent = st.elapsed > 0 ? "Keep going" : "Play";
    show("screen-start");
  }

  function play() {
    show("screen-play");
    drawGrid();
    selectWord(words[0]);
    startClock();
  }

  $("btn-play").onclick = play;
  $("btn-switch").onclick = whoScreen;
  $("btn-pause").onclick = () => { if (st.done) return showResults(); stopClock(); show("screen-paused"); };
  $("btn-resume").onclick = () => { show("screen-play"); sizeGrid(); paint(); startClock(); };
  $("clue-prev").onclick = () => stepWord(-1);
  $("clue-next").onclick = () => stepWord(1);
  $("clue-text").onclick = () => { const cell = cells[sel.r][sel.c]; const o = sel.dir === "across" ? "down" : "across"; if (cell[o]) { sel.dir = o; paint(); } };
  $("btn-refresh").onclick = showResults;
  $("btn-view").onclick = () => { show("screen-play"); drawGrid(); $("clue-text").textContent = "Solved in " + fmt(st.finishedMs); };
  window.addEventListener("online", flushQueue);
  window.addEventListener("resize", () => puzzle && !$("screen-play").classList.contains("hidden") && sizeGrid());

  buildKeyboard();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  start();
})();
