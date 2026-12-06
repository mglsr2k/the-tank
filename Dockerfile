# The Tank on Cloud Run. Built by Cloud Build on every push to main (continuous deployment).
FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /uvx /bin/
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1

WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . .

# Cloud Run sets PORT; the app must listen on 0.0.0.0
ENV PORT=8080
CMD ["sh", "-c", "uv run --no-dev uvicorn app:app --host 0.0.0.0 --port ${PORT} --timeout-keep-alive 75"]
