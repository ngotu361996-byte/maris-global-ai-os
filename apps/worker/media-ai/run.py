"""MARIS Media AI: fixed image operations with ONNX models (Sprint 52).

    run.py remove_bg     image on stdin -> PNG with a transparent background on stdout (BiRefNet)
    run.py upscale       image on stdin -> PNG four times larger on stdout (Swin2SR)
    run.py transcribe L  16 kHz mono WAV on stdin -> JSON of timed text on stdout (Whisper; L is a
                         language code or auto); progress lines "progress <seconds>" go to stderr
    run.py selftest      checks both operations with tiny models made on the spot

Models are read from /models (MARIS_MODELS to change it). Errors go to stderr with exit code 2.
"""
import io
import json
import os
import sys

import numpy as np
from PIL import Image

MODELS = os.environ.get("MARIS_MODELS", "/models")
# Languages Whisper is asked for (TRANSCRIBE_LANGUAGES in the contracts); "auto" detects it.
LANGUAGES = ("auto", "vi", "en", "zh", "th", "id", "ms", "ko", "ja", "fr", "de", "es")
SAMPLE_RATE = 16000
Image.MAX_IMAGE_PIXELS = 100_000_000
# Largest longer side the upscaler takes (UPSCALE_MAX_INPUT in the contracts).
UPSCALE_MAX_INPUT = 1024
TILE = 128
MARGIN = 16
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


SHAPES = {}


class Refused(Exception):
    pass


def session(name):
    import onnxruntime as ort

    ort.set_default_logger_severity(3)
    path = os.path.join(MODELS, name)
    if not os.path.isfile(path):
        raise Refused(f"thiếu mô hình {name}: chạy maris-worker media-ai setup")
    opts = ort.SessionOptions()
    # One run per container: no memory arena or reuse plan, which on CPU can hold several GB more
    # than the model needs at its peak.
    opts.enable_cpu_mem_arena = False
    opts.enable_mem_pattern = False
    threads = int(os.environ.get("MARIS_THREADS", "0") or 0)
    if threads > 0:
        opts.intra_op_num_threads = threads
    s = ort.InferenceSession(path, opts, providers=["CPUExecutionProvider"])
    SHAPES[name] = s.get_inputs()[0].shape
    return s


def read_image(data):
    try:
        img = Image.open(io.BytesIO(data))
        if img.format not in ("PNG", "JPEG", "WEBP", "GIF"):
            raise Refused(f"định dạng ảnh không hỗ trợ: {img.format}")
        img.load()
    except Refused:
        raise
    except Exception as e:  # noqa: BLE001 - any decoder error is a bad input
        raise Refused(f"không đọc được ảnh: {e}") from e
    return img


def png(img):
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


def remove_bg(img, model="birefnet-lite.onnx"):
    """The subject stays, the background becomes transparent (an existing alpha is kept too)."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    s = session(model)
    inp = s.get_inputs()[0]
    dims = [d if isinstance(d, int) and d > 0 else 1024 for d in inp.shape[2:4]]
    x = np.asarray(rgb.resize((dims[1], dims[0]), Image.BILINEAR), dtype=np.float32) / 255.0
    x = ((x - MEAN) / STD).transpose(2, 0, 1)[None].astype(np.float32)
    logits = s.run(None, {inp.name: x})[-1][0, 0]
    mask = 1.0 / (1.0 + np.exp(-logits))
    alpha = Image.fromarray((np.clip(mask, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((w, h), Image.BILINEAR)
    if "A" in img.getbands():
        alpha = Image.fromarray(
            (np.asarray(alpha, dtype=np.uint16) * np.asarray(img.getchannel("A"), dtype=np.uint16) // 255).astype(np.uint8)
        )
    out = rgb.copy()
    out.putalpha(alpha)
    return out


def upscale(img, model="swin2sr-x4.onnx"):
    """Four times larger, tile by tile (with a margin so tiles meet without seams)."""
    w, h = img.size
    if max(w, h) > UPSCALE_MAX_INPUT:
        raise Refused(f"ảnh lớn hơn {UPSCALE_MAX_INPUT} px, không cần phóng to")
    alpha = img.getchannel("A") if "A" in img.getbands() else None
    rgb = np.asarray(img.convert("RGB"), dtype=np.float32) / 255.0
    s = session(model)
    name = s.get_inputs()[0].name
    out = None
    scale = None
    for y0 in range(0, h, TILE):
        for x0 in range(0, w, TILE):
            y1, x1 = min(y0 + TILE, h), min(x0 + TILE, w)
            ya, xa = max(0, y0 - MARGIN), max(0, x0 - MARGIN)
            yb, xb = min(h, y1 + MARGIN), min(w, x1 + MARGIN)
            tile = rgb[ya:yb, xa:xb].transpose(2, 0, 1)[None]
            ph, pw = (-tile.shape[2]) % 8, (-tile.shape[3]) % 8
            if ph or pw:
                tile = np.pad(tile, ((0, 0), (0, 0), (0, ph), (0, pw)), mode="edge")
            r = s.run(None, {name: np.ascontiguousarray(tile, dtype=np.float32)})[0][0]
            if scale is None:
                scale = r.shape[1] // tile.shape[2]
                if scale < 1:
                    raise Refused("mô hình phóng to trả kết quả sai cỡ")
                out = np.zeros((3, h * scale, w * scale), dtype=np.float32)
            out[:, y0 * scale : y1 * scale, x0 * scale : x1 * scale] = r[
                :, (y0 - ya) * scale : (y1 - ya) * scale, (x0 - xa) * scale : (x1 - xa) * scale
            ]
    res = Image.fromarray((np.clip(out, 0, 1).transpose(1, 2, 0) * 255 + 0.5).astype(np.uint8))
    if alpha is not None:
        res.putalpha(alpha.resize(res.size, Image.LANCZOS))
    return res


def read_wav(data):
    """16-bit mono 16 kHz WAV (as the Worker's FFmpeg makes it) to float samples."""
    import wave

    try:
        with wave.open(io.BytesIO(data)) as w:
            if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != SAMPLE_RATE:
                raise Refused("âm thanh phải là WAV 16 bit, 1 kênh, 16 kHz")
            frames = w.readframes(w.getnframes())
    except Refused:
        raise
    except Exception as e:  # noqa: BLE001 - any decoder error is a bad input
        raise Refused(f"không đọc được âm thanh: {e}") from e
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


def transcribe(audio, language, model_dir=None):
    """Speech to timed text with faster-whisper (CPU, int8), skipping silence (Silero VAD)."""
    if language not in LANGUAGES:
        raise Refused(f"ngôn ngữ không hỗ trợ: {language}")
    from faster_whisper import WhisperModel

    path = model_dir or MODELS
    if not os.path.isfile(os.path.join(path, "model.bin")):
        raise Refused("thiếu mô hình nhận dạng lời nói: chạy maris-worker media-ai setup")
    threads = int(os.environ.get("MARIS_THREADS", "0") or 0)
    model = WhisperModel(path, device="cpu", compute_type="int8", cpu_threads=threads, local_files_only=True)
    segments, info = model.transcribe(
        audio,
        language=None if language == "auto" else language,
        beam_size=5,
        vad_filter=True,
        condition_on_previous_text=False,
    )
    out = []
    for seg in segments:
        text = seg.text.strip()
        if text:
            out.append({"start": round(seg.start, 3), "end": round(seg.end, 3), "text": text})
        print(f"progress {seg.end:.1f}", file=sys.stderr, flush=True)
    return {
        "language": info.language,
        "languageProbability": round(float(info.language_probability), 3),
        "durationSec": round(float(info.duration), 3),
        "segments": out,
    }


def selftest():
    """Both operations end to end with tiny stand-in models (no download needed)."""
    import onnx
    from onnx import TensorProto, helper

    d = "/tmp/selftest-models"
    os.makedirs(d, exist_ok=True)
    # Background removal stand-in: brightness of the normalized image as logits.
    g = helper.make_graph(
        [
            helper.make_node("ReduceMean", ["input_image", "axes"], ["m"], keepdims=1),
            helper.make_node("Mul", ["m", "k"], ["output_image"]),
        ],
        "bg",
        [helper.make_tensor_value_info("input_image", TensorProto.FLOAT, [1, 3, 1024, 1024])],
        [helper.make_tensor_value_info("output_image", TensorProto.FLOAT, [1, 1, 1024, 1024])],
        [helper.make_tensor("axes", TensorProto.INT64, [1], [1]), helper.make_tensor("k", TensorProto.FLOAT, [], [5.0])],
    )
    onnx.save(helper.make_model(g, opset_imports=[helper.make_opsetid("", 18)]), f"{d}/bg.onnx")
    # Upscaler stand-in: nearest neighbour, four times.
    g = helper.make_graph(
        [helper.make_node("Resize", ["pixel_values", "", "scales"], ["reconstruction"], mode="nearest")],
        "up",
        [helper.make_tensor_value_info("pixel_values", TensorProto.FLOAT, [1, 3, "h", "w"])],
        [helper.make_tensor_value_info("reconstruction", TensorProto.FLOAT, [1, 3, "H", "W"])],
        [helper.make_tensor("scales", TensorProto.FLOAT, [4], [1.0, 1.0, 4.0, 4.0])],
    )
    onnx.save(helper.make_model(g, opset_imports=[helper.make_opsetid("", 18)]), f"{d}/up.onnx")
    global MODELS
    MODELS = d
    img = Image.new("RGB", (300, 200), (10, 10, 10))
    img.paste((250, 250, 250), (100, 50, 200, 150))
    cut = read_image(png(remove_bg(img, "bg.onnx")))
    a = np.asarray(cut.getchannel("A"))
    assert cut.size == (300, 200) and a[100, 150] > 200 and a[10, 10] < 50, "remove_bg"
    big = read_image(png(upscale(cut, "up.onnx")))
    assert big.size == (1200, 800) and big.mode == "RGBA", "upscale size"
    assert np.asarray(big)[400, 600, 0] > 200 and np.asarray(big)[40, 40, 3] < 50, "upscale pixels"
    try:
        upscale(Image.new("RGB", (UPSCALE_MAX_INPUT + 1, 10)), "up.onnx")
        raise AssertionError("upscale limit")
    except Refused:
        pass
    # Speech: the WAV reader and the runtime load (the model itself is checked with the real pack).
    buf = io.BytesIO()
    import wave

    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes((np.sin(np.arange(SAMPLE_RATE) / 10) * 8000).astype(np.int16).tobytes())
    assert read_wav(buf.getvalue()).shape == (SAMPLE_RATE,), "read_wav"
    import faster_whisper  # noqa: F401

    try:
        transcribe(np.zeros(SAMPLE_RATE, dtype=np.float32), "xx")
        raise AssertionError("transcribe language")
    except Refused:
        pass
    return "selftest ok"


def main(argv):
    op = argv[1] if len(argv) > 1 else ""
    if op == "selftest":
        print(selftest())
        return 0
    if op == "transcribe":
        result = transcribe(read_wav(sys.stdin.buffer.read()), argv[2] if len(argv) > 2 else "auto")
        sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode("utf-8"))
        report_memory(op)
        return 0
    if op not in ("remove_bg", "upscale"):
        raise Refused("lệnh không có: dùng remove_bg, upscale, transcribe hoặc selftest")
    img = read_image(sys.stdin.buffer.read())
    out = remove_bg(img) if op == "remove_bg" else upscale(img)
    sys.stdout.buffer.write(png(out))
    report_memory(op)
    return 0


def report_memory(op):
    if os.environ.get("MARIS_REPORT_MEM"):
        import resource

        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024
        print(f"{op}: model input {SHAPES}, peak memory {peak} MB", file=sys.stderr)


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Refused as e:
        print(str(e), file=sys.stderr)
        sys.exit(2)
