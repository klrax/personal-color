# Testing & Offline Tooling

## Automated Checks (CI)

| Suite | Location | Command |
| :--- | :--- | :--- |
| Mobile lint, typecheck & Jest | [`mobile/`](../../mobile) | `npm run lint && npm run typecheck && npm test` |
| Native mocks | [`mobile/__mocks__/`](../../mobile/__mocks__) | Mocks `react-native-fast-tflite` and `react-native-vision-camera` for Jest |
| Backend checks | [`backend/`](../../backend) | `uv run pytest && uv run ruff check . && uv run ruff format --check .` |

## Offline Tools ([`mobile/tools/`](../../mobile/tools))

- `golden/` — Golden dataset regression and prototype parity checks (`jest.tools.config.js`).
- `models/` — Local model runners for batch evaluation.
- `refit/` — Axis and calibration refitting scripts.
- `stability/` & `live/` — Reading stability variance and live-check agreement evaluation tools.

---

[← Camera, Results & Palettes](./app-and-ui.md) | [Wiki Home](./README.md)
