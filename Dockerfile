# Local container for the API (docker compose up). Production runs on Lambda: infra/lambda.Dockerfile.
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY requirements.txt requirements-lambda.txt requirements-dev.txt ./
RUN pip install -r requirements-dev.txt
COPY linkvault ./linkvault
RUN useradd --system --uid 10001 lv
USER lv
EXPOSE 8000
CMD ["uvicorn", "linkvault.api:app", "--host", "0.0.0.0", "--port", "8000"]
