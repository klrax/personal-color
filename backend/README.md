# Backend

FastAPI service for photo analysis. Python 3.12, managed with [uv](https://docs.astral.sh/uv/).

```bash
uv sync                                                        # install
uv run uvicorn personal_color_backend.main:app --reload        # run on http://127.0.0.1:8000
uv run pytest                                                  # test
uv run ruff check . && uv run ruff format --check .            # lint
```
