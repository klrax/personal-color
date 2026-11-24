# Personal Color App — Agent Instructions

Production iOS + Android app (Expo React Native) with a Python (FastAPI) backend. The prototype at
`~/Documents/ct-prototype` is a spec and answer key only; code is rewritten, not copied.


## Repo layout

| Folder | What | Checks before declaring work ready |
|---|---|---|
| `mobile/` | Expo app, TypeScript. Also follow `mobile/AGENTS.md` (Expo-specific rules) | `npm run lint`, `npm run typecheck`, `npm test` |
| `backend/` | FastAPI service, Python 3.12, uv, src layout (`src/personal_color_backend/`) | `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .` |

CI (`.github/workflows/ci.yml`) runs these same checks on every push to `main` and every pull request.

## Code style (since 2026-10-14)

- **Shallow nesting:** at most **2 levels** of nested blocks (`if`, `for`, `while`, `switch`, callbacks
  with a block body) inside a function. Ways to get there:
  - Return or `continue` early (guard clauses) instead of wrapping the rest in an `if`.
  - Move an inner loop or a branch into a small named function.
  - Use expressions (`Math.min`, one-level `?:`, `map` / `filter` / `some`) instead of `if` chains.
    No nested ternaries.
- Per-pixel hot loops still use plain `for` loops with no allocation
  inside; keep them flat with helpers that take indices, or loop over one flat index.
- Existing code is brought in line when a file is next changed, not in separate refactor commits.

## Manual code review (required, since 2026-10-09)

The user reviews every code change **one file at a time, before it is made**.

- **Ask before each file change.** Before creating, editing or deleting any code or config file
  (anything in `mobile/`, `backend/`, `.github/`, or other source/config), show the user the proposed
  change for **that one file**: the backlog item ID, the diff (or full content for a new file), and why.
  Wait for the user's approval before writing it. Then move on to the next file.
- **One file per approval.** Don't bundle several files into one request, and don't treat approval of
  one file as approval of another.
- **Commands that change files** (installing packages, generators, formatters, lockfile updates): say
  which command, which files it will change and why, and wait for approval before running it.
  Lockfiles and other generated output don't need a line-by-line review.
- **Log right after each approval (since 2026-10-28, S1 retro):** as soon as a file change is approved
  and written, add a line to the current sprint file's session log (file, item ID, what changed)
  before starting the next file, so a session cut short loses nothing.
- **Pending drafts survive the session (since 2026-10-29, S2 retro):** a draft still waiting for
  approval when a session ends goes into the sprint log (file, item ID, the full draft), not only a
  scratchpad, which is lost between sessions.
- **Requested changes:** revise that file's proposal and ask again.
- **Commits (since 2026-10-29):** commit to `main` without asking once work is written (approved code,
  scrum/log updates), and report the hash. **Never push or merge** without the user's explicit approval.
- **Keep changes small:** one backlog item (or part of one) at a time. Don't mix refactors, formatting
  or unrelated fixes into a change.
- **When an item's files are all written,** run the checks, report the results, and move the item to
  `review`. It becomes `done` (and its points count) only when the user approves the whole item.
- Record review outcomes in the sprint session log.

## Asking the user questions (since 2026-10-12)

Ask in a **1-by-1 interview format**: one question per message, wait for the answer, then ask the
next. Give each question enough context to answer it on its own, offer options (with a
recommendation) when they make sense, and say how many questions are left. Never send a numbered list
of open questions. When reviewing a document with the user, go point by point: one question per
decision in the section, not one approval question for the whole section.

## Writing longer replies (since 2026-10-28)

Make anything longer than a few lines easy to scan:

- **Lead with the answer** in one line, then the details.
- **Short sections** with headings. One idea per bullet, at most ~2 lines each. No paragraphs
  longer than 3 lines.
- **Tables** for status, comparisons and anything with repeated fields.
- **Color markers** (the terminal can't color text, so use these emoji) at the start of status lines:
  - 🟢 done / working / good
  - 🟡 in progress / needs a decision / caveat
  - 🔴 blocked / broken / risk
  - 🔵 next step / info
  Use them for status, not decoration.
- **Bold** the key term of a bullet; `code` for files, commands and IDs.
- Spell out jargon and abbreviations the first time.
