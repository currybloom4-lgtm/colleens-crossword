# Nightly puzzle job (instructions for the Claude scheduled task)

Goal: make sure a puzzle exists for each of the next 7 days (New York time).
The app shows a built in spare puzzle on any day with no file, so a missed night is harmless.

Steps:
1. Find today's date in America/New_York. For each date from today through today + 7,
   skip it if `puzzles/YYYY-MM-DD.json` already exists.
2. For each missing date:
   a. Write a fresh candidate list to `/tmp/words.json` as `[["WORD","Clue"], ...]`.
      - 35 to 45 entries. Words 3 to 8 letters, common English, no proper nouns that are obscure,
        nothing crude. Favor words with common letters (E, A, R, S, T, O, N, I, L).
      - Clues: short, friendly, fair, original. No hyphens. A clue must never contain
        another candidate word. Mix in a few clues about New York, sports, food, travel, weddings, running.
      - Do not use any word listed in `tools/used_words.txt`.
   b. Run `python3 tools/crossword.py make --words /tmp/words.json --date YYYY-MM-DD --out puzzles/YYYY-MM-DD.json --avoid tools/used_words.txt`
      If it fails, write a bigger or friendlier word list and try again.
   c. Read the printed grid and clues. If a clue is wrong, unclear, or gives away an answer, fix it
      in the JSON (change only the "clue" text).
   d. Append the puzzle's answers to `tools/used_words.txt` (one per line). If that file passes
      1500 lines, delete the oldest 500 lines.
3. Run `python3 tools/crossword.py check puzzles/*.json`. It must print ALL OK.
4. Commit only `puzzles/` and `tools/used_words.txt` with message `Add puzzles through YYYY-MM-DD`, and push to `main`.
5. Never change app files (index.html, app.js, styles.css, sw.js, config.js).
