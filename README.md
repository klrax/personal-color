# Personal Color App

Finds a person's personal color season from a selfie. iOS + Android.

| Folder | What |
|---|---|
| `mobile/` | Expo (React Native) app, TypeScript — see `mobile/package.json` scripts |
| `backend/` | Python 3.12 FastAPI analysis service — see `backend/README.md` |

## Quick start

```bash
cd backend && uv sync && uv run uvicorn personal_color_backend.main:app --reload
cd mobile && npm install && npx expo start
```
