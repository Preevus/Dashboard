FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
COPY requirements.txt .
# riskfolio-lib lists vectorbt (numba, plotly) as a dependency. Measured: dropping them cut the install from 1.1 GB to
# 878 MB and Riskfolio still optimised. Re-run tests/test_service.py after changing this line.
RUN pip install -r requirements.txt && pip uninstall -y vectorbt numba llvmlite plotly || true
COPY main.py .
ENV PORT=8080
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
