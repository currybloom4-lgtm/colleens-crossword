# Colleen's Crossword

A daily mini crossword for two. Same puzzle on both phones, each person's time stays hidden until they finish.

## Files
- `index.html`, `styles.css`, `app.js`: the app
- `config.js`: player names and the Supabase settings (the only file you edit)
- `sw.js`: lets the app work with no signal. Change `VERSION` when app files change.
- `puzzles/YYYY-MM-DD.json`: one puzzle per day, added each night by a Claude scheduled task
- `spares.json`: 30 backup puzzles, used on any day with no puzzle file
- `supabase.sql`: makes the scores table
- `tools/crossword.py`: makes and checks puzzles
- `tools/enable1.txt`: the ENABLE word list (public domain). Every answer must be in it.
- `tools/NIGHTLY.md`: what the nightly task does

## Make a puzzle by hand
```
python3 tools/crossword.py make --words tools/wordbank.json --date 2027-01-01 --out puzzles/2027-01-01.json
python3 tools/crossword.py check puzzles/*.json
```
