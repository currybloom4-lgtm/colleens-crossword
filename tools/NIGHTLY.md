# Nightly puzzle job (instructions for the Claude scheduled task)

Goal: a puzzle exists for each of the next 7 days (New York time), and every puzzle has passed
both checks below before anyone plays it. The app shows a built in spare puzzle on any day with
no file, so a missed night is harmless.

## Check 1: automatic rules (`python3 tools/crossword.py check FILES`)
- Every answer is in `tools/enable1.txt` (the ENABLE word list, public domain).
- Grid shape, numbering, 5 to 8 words, 3 to 8 letters each.
- Clues exist, have no hyphens or dashes, are 60 characters or fewer, are never repeated,
  and never contain an answer or its first 4 letters.

## Check 2: blind solve (a second Claude that never sees the answers)
A clue is fair if a solver who sees only the clue and the letter count can name the answer
within 3 guesses.

## Steps
1. Find today's date in America/New_York. For each date from today through today + 7,
   skip it if `puzzles/YYYY-MM-DD.json` already exists.
2. For each missing date:
   a. Write a fresh candidate list to `/tmp/words.json` as `[["WORD","Clue"], ...]`.
      - 35 to 45 entries. Words 3 to 8 letters, common English, nothing crude or obscure.
        Favor words with common letters (E, A, R, S, T, O, N, I, L).
      - Clues: short, friendly, fair, original, one clear answer. No hyphens. A clue must
        never contain another candidate word. Mix in a few clues about New York, sports,
        food, travel, weddings, running.
      - Do not use any word listed in `tools/used_words.txt`.
   b. Run `python3 tools/crossword.py make --words /tmp/words.json --date YYYY-MM-DD --out puzzles/YYYY-MM-DD.json --avoid tools/used_words.txt`
      (words missing from the ENABLE list are skipped automatically). If it fails, write a
      bigger or friendlier list and try again.
   c. Append the puzzle's answers to `tools/used_words.txt` (one per line). If that file passes
      1500 lines, delete the oldest 500 lines.
3. Run Check 1 on `puzzles/*.json spares.json`. Fix any clue it flags (change only "clue" text).
4. Run Check 2:
   a. `python3 tools/crossword.py quiz puzzles/*.json spares.json --out /tmp/quiz.json`
      (it includes only puzzles not yet marked "reviewed"). If it wrote 0 clues, skip to step 5.
   b. Start ONE fresh subagent with the Agent tool. Its prompt must contain the full text of
      /tmp/quiz.json and these instructions, and nothing about the answers:
      "You are testing crossword clues. For each item, give up to 3 guesses for the answer,
      using the clue and the letter count only. Do not open any files or use any tools.
      Reply with only a JSON object mapping each id to a list of guesses."
   c. Save its reply to `/tmp/guesses.json`, then run
      `python3 tools/crossword.py grade puzzles/*.json spares.json --guesses /tmp/guesses.json --mark`
   d. For each line marked UNFAIR, rewrite that clue so it points clearly to one answer, then
      repeat 4a to 4c (only unreviewed puzzles are quizzed again). Do at most 3 rounds.
   e. If a puzzle for a future date still fails after 3 rounds, delete its file and rebuild it
      (step 2) with different words, then check again. Never rebuild today's puzzle; fix its clues only.
5. Run Check 1 again on `puzzles/*.json spares.json`. It must print ALL OK.
6. Commit only `puzzles/`, `spares.json` and `tools/used_words.txt` with message
   `Add puzzles through YYYY-MM-DD`, and push to `main`.
7. Never change app files (index.html, app.js, styles.css, sw.js, config.js, manifest.json).
   In spares.json change only "clue" text and the "reviewed" flag.
8. In your final summary list any clue you rewrote, as: old clue → new clue (ANSWER).
