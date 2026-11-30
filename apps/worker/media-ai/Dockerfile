# MARIS Media AI (Sprint 52): the AI models of image editing (media.ai.image) and, since Sprint 53,
# speech to text (media.transcribe, faster-whisper), run by the Worker.
# The Worker runs this image with no network, a read-only file system, the model pack mounted
# read-only at /models, no capabilities and a non-root user; the image or sound goes in on stdin and the
# result comes out on stdout. Only the commands of run.py exist: no shell is reachable from a job.
#
#   docker build -t maris/media-ai:<version> apps/worker/media-ai      (maris-worker media-ai setup)
# Behind a TLS-inspecting proxy: pass its CA bundle with --secret id=ca,src=<file>.
FROM python:3.12-slim
RUN --mount=type=secret,id=ca,target=/etc/ssl/certs/ca-certificates.crt,required=false \
    PIP_CERT=/etc/ssl/certs/ca-certificates.crt pip install --no-cache-dir onnxruntime==1.32.0 numpy==2.5.5 pillow==13.0.0 onnx==1.23.2 \
      faster-whisper==1.2.1 ctranslate2==4.9.1
COPY run.py /app/run.py
USER 65534:65534
ENTRYPOINT ["python", "-I", "/app/run.py"]
