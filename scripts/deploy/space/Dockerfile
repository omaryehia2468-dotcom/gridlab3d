# GridLab 3D on Hugging Face Spaces (Docker SDK). One process: the FastAPI solver serves /api and the built
# frontend (static/, built locally by scripts/deploy/build_space.py with the same build the tests use).
FROM python:3.12-slim
RUN useradd -m -u 1000 user
USER user
ENV PATH="/home/user/.local/bin:$PATH" PYTHONUNBUFFERED=1 GRIDLAB_STATIC=/home/user/app/static
WORKDIR /home/user/app
COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt
COPY --chown=user backend/app ./app
COPY --chown=user static ./static
EXPOSE 7860
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
