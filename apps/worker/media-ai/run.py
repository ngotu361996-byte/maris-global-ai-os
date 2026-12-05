"""MARIS Media AI: fixed image operations with ONNX models (Sprint 52).

    run.py remove_bg     image on stdin -> PNG with a transparent background on stdout (BiRefNet)
    run.py upscale       image on stdin -> PNG four times larger on stdout (Swin2SR)
    run.py transcribe L  16 kHz mono WAV on stdin -> JSON of timed text on stdout (Whisper; L is a
                         language code or auto); progress lines "progress <seconds>" go to stderr
    run.py find_text W H raw RGB frames of W x H on stdin -> JSON of the areas where text is printed
                         in the picture (old subtitles, a watermark), in percent of the frame
    run.py selftest      checks the operations with tiny models made on the spot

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


# Text detection (Sprint 55): the detector of PP-OCRv4, read from the wheel of rapidocr-onnxruntime.
TEXT_WHEEL = "rapidocr.whl"
TEXT_MODEL = "rapidocr_onnxruntime/models/ch_PP-OCRv4_det_infer.onnx"
# Text recognition (Sprint 97): the reader of PP-OCRv4 from the same wheel, which knows its letters.
TEXT_READER = "rapidocr_onnxruntime/models/ch_PP-OCRv4_rec_infer.onnx"
TEXT_READ_HEIGHT = 48
TEXT_READ_MAX_WIDTH = 960
TEXT_READ_FRAMES = 4
# A place is kept as text when a reading has this many letters at least, read this surely.
TEXT_READ_LETTERS = 2
TEXT_READ_SURE = 0.5
TEXT_MAX_SIDE = 960
TEXT_MAX_FRAMES = 120
# At most this many places of text (Sprint 111: 12, was 4; a product video had a logo, two titles and
# three lines of features, and the fifth went uncovered).
TEXT_AREAS_MAX = 12
# Text seen in a few frames only (Sprint 101) is kept when it reads this well.
TEXT_BRIEF_LETTERS = 3
TEXT_BRIEF_SURE = 0.8
# A place lit in more stretches of frames than this is the picture's own, not titles (Sprint 111).
TEXT_BRIEF_STRETCHES = 3
TEXT_CELL = 8
# Where the text of an area is in each frame (Sprint 104), so it is erased just where and while
# it shows: at most this many pieces an area; a box that moves less than this share of the frame's
# width (or 8 pixels) is the same text.
TEXT_PIECES_MAX = 60
TEXT_PIECE_SAME = 0.03


def text_session(model=None, name=TEXT_MODEL):
    import zipfile

    import onnxruntime as ort

    ort.set_default_logger_severity(3)
    if model is None:
        path = os.path.join(MODELS, TEXT_WHEEL)
        if not os.path.isfile(path):
            raise Refused("thiếu mô hình tìm chữ: chạy maris-worker media-ai setup")
        with zipfile.ZipFile(path) as z:
            model = z.read(name)
    opts = ort.SessionOptions()
    threads = int(os.environ.get("MARIS_THREADS", "0") or 0)
    if threads > 0:
        opts.intra_op_num_threads = threads
    return ort.InferenceSession(model, opts, providers=["CPUExecutionProvider"])


def text_areas(heat, share, shots=None, limit=TEXT_AREAS_MAX):
    """Boxes around the places of a heat map (share of frames with text there), in percent.

    Places with text in at least `share` of the frames are joined when they are close (the letters
    and words of a line, lines of one block); the strongest `limit` boxes are returned.
    With `shots` (frames x height x width, true where a frame has text), each box also says in
    which frames its text shows: the first and the last of them, counted from 0.
    """
    h, w = heat.shape
    c = TEXT_CELL
    gh, gw = h // c, w // c
    cells = heat[: gh * c, : gw * c].reshape(gh, c, gw, c).max(axis=(1, 3))
    on = cells >= share
    # Join across gaps of up to 3 cells sideways and 1 cell up and down.
    grown = on.copy()
    for d in (1, 2, 3):
        grown[:, d:] |= on[:, :-d]
        grown[:, :-d] |= on[:, d:]
    wide = grown.copy()
    grown[1:, :] |= wide[:-1, :]
    grown[:-1, :] |= wide[1:, :]
    seen = np.zeros_like(grown)
    boxes = []
    for y0, x0 in zip(*np.nonzero(grown)):
        if seen[y0, x0]:
            continue
        seen[y0, x0] = True
        todo = [(y0, x0)]
        top, left, bottom, right, weight, n = gh, gw, -1, -1, 0.0, 0
        while todo:
            y, x = todo.pop()
            if on[y, x]:
                top, left, bottom, right = min(top, y), min(left, x), max(bottom, y), max(right, x)
                weight += float(cells[y, x])
                n += 1
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= ny < gh and 0 <= nx < gw and grown[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    todo.append((ny, nx))
        # A speck of two cells or less is noise, not a word.
        if n > 2:
            boxes.append((weight, left, top, right + 1, bottom + 1))
    boxes.sort(reverse=True)
    out = []
    for weight, left, top, right, bottom in boxes[:limit]:
        # The exact pixels with text inside the box of cells.
        part = heat[top * c : bottom * c, left * c : right * c] >= share
        rows = np.nonzero(part.any(axis=1))[0]
        cols = np.nonzero(part.any(axis=0))[0]
        py1, py2 = top * c + int(rows[0]), top * c + int(rows[-1]) + 1
        px1, px2 = left * c + int(cols[0]), left * c + int(cols[-1]) + 1
        # A line of subtitles changes from frame to frame, and a longer line shows its ends in a
        # frame or two only: the box reaches as far as any text was seen in its rows, across gaps
        # of up to 3 cells, so the ends of the longest line are covered too.
        faint = (heat[py1:py2, : gw * c] > 0).any(axis=0).reshape(gw, c).any(axis=1)
        first, last = px1 // c, (px2 - 1) // c
        for step in (-1, 1):
            at, gap = (first if step < 0 else last) + step, 0
            while 0 <= at < gw and gap <= 3:
                if faint[at]:
                    gap = 0
                    if step < 0:
                        first = at
                    else:
                        last = at
                else:
                    gap += 1
                at += step
        # When the text shows: the frames with text on a tenth at least of the box's own place.
        span = None
        if shots is not None:
            place = shots[:, py1:py2, px1:px2][:, part[rows[0] : rows[-1] + 1, cols[0] : cols[-1] + 1]]
            shown = np.nonzero(place.mean(axis=1) >= 0.1)[0]
            if len(shown):
                span = (int(shown[0]), int(shown[-1]))
        px1, px2 = min(px1, first * c), max(px2, (last + 1) * c)
        # The detector marks the core of a line, thinner than its letters: the letters reach about
        # 0.8 of the core's height further on each side (for a block of lines, 2% of the frame).
        grow = min(0.8 * (py2 - py1), 0.02 * max(h, w)) + 1
        x1, y1 = max(0.0, px1 - grow), max(0.0, py1 - grow)
        x2, y2 = min(float(w), px2 + grow), min(float(h), py2 + grow)
        x, y = round(x1 / w * 100, 1), round(y1 / h * 100, 1)
        out.append(
            {
                "x": x,
                "y": y,
                "w": round(min(100.0, x2 / w * 100) - x, 1),
                "h": round(min(100.0, y2 / h * 100) - y, 1),
                # Share of the frames in which this text shows, at its strongest place.
                "share": round(float(cells[top:bottom, left:right].max()), 2),
            }
        )
        if span:
            out[-1]["first"], out[-1]["last"] = span
    return out


class TextReader:
    """Reads the letters of a picture of one line or block of text (PP-OCRv4 recognition)."""

    def __init__(self, model=None):
        self.s = text_session(model, TEXT_READER)
        self.name = self.s.get_inputs()[0].name
        letters = self.s.get_modelmeta().custom_metadata_map.get("character", "")
        # Index 0 is the blank of CTC, the dictionary follows, and the last one is a space.
        self.letters = [""] + letters.splitlines() + [" "]

    def read(self, crop):
        """(text, sureness 0..1) of an RGB crop, rows of text read as one line."""
        h, w = crop.shape[:2]
        if h < 4 or w < 4:
            return "", 0.0
        to_w = int(min(TEXT_READ_MAX_WIDTH, max(TEXT_READ_HEIGHT, round(w * TEXT_READ_HEIGHT / h))))
        from PIL import Image

        img = Image.fromarray(crop).resize((to_w, TEXT_READ_HEIGHT), Image.BILINEAR)
        x = ((np.asarray(img)[:, :, ::-1].astype(np.float32) / 255.0 - 0.5) / 0.5).transpose(2, 0, 1)[None]
        prob = self.s.run(None, {self.name: x})[0][0]
        best = prob.argmax(axis=1)
        text, sure, last = [], [], 0
        for i, k in enumerate(best):
            if k != 0 and k != last:
                text.append(self.letters[k] if k < len(self.letters) else "")
                sure.append(float(prob[i, k]))
            last = k
        return "".join(text).strip(), (sum(sure) / len(sure) if sure else 0.0)


def text_rows(mask):
    """(top, bottom) of each row of text in a detector mask: the runs of lines with text marked."""
    on = mask.any(axis=1)
    rows, start = [], None
    for y, v in enumerate(list(on) + [False]):
        if v and start is None:
            start = y
        elif not v and start is not None:
            if y - start >= 2:
                rows.append((start, y))
            start = None
    return rows


def read_place(frame, mask, reader):
    """(text, sureness) of one area of a frame, read row by row: the reader reads one line at once."""
    h = frame.shape[0]
    rows = text_rows(mask) or [(0, h)]
    texts, sure = [], []
    for top, bottom in rows:
        # The detector marks the core of a line: the letters reach about 0.8 of its height further.
        grow = int(0.8 * (bottom - top)) + 1
        text, s = reader.read(np.ascontiguousarray(frame[max(0, top - grow) : min(h, bottom + grow)]))
        if text:
            texts.append(text)
            sure.append(s)
    return " ".join(texts), (min(sure) if sure else 0.0)


def read_areas(frames, areas, reader, shots=None, letters_min=None, sure_min=None):
    """Reads each area in a few of the frames it shows in; areas nothing could be read in are dropped.

    The detector also marks things that only look like letters (a fence, a pattern, leaves): the
    reader finds no letters there, or none it is sure of (Sprint 97). Text that shows briefly is
    held to a stricter reading (`letters_min`, `sure_min`; Sprint 101).
    """
    letters_min = TEXT_READ_LETTERS if letters_min is None else letters_min
    sure_min = TEXT_READ_SURE if sure_min is None else sure_min
    count, height, width = frames.shape[:3]
    kept = []
    for a in areas:
        x1, y1 = int(a["x"] / 100 * width), int(a["y"] / 100 * height)
        x2, y2 = int(round((a["x"] + a["w"]) / 100 * width)), int(round((a["y"] + a["h"]) / 100 * height))
        first, last = a.get("first", 0), a.get("last", count - 1)
        picks = sorted(set(np.linspace(first, last, min(TEXT_READ_FRAMES, last - first + 1)).round().astype(int)))
        best = ("", 0.0)
        for i in picks:
            if shots is None:
                text, sure = reader.read(np.ascontiguousarray(frames[i, y1:y2, x1:x2]))
            else:
                text, sure = read_place(frames[i, y1:y2, x1:x2], shots[i, y1:y2, x1:x2], reader)
            letters = sum(ch.isalnum() for ch in text)
            if letters >= letters_min and sure >= sure_min and (len(text), sure) > (len(best[0]), best[1]):
                best = (text, sure)
        if best[0]:
            kept.append({**a, "text": best[0][:80], "sure": round(best[1], 2)})
    return kept


def text_pieces(shots, area):
    """The text of an area frame by frame (Sprint 104): runs of frames where its letters stay in
    one place, each with the box they take then, in percent of the frame (reaching past the area
    where the letters do, Sprint 111).

    A line of subtitles is replaced by the next every few seconds: the area holds the longest of
    them, a piece holds one. Frames without text in the area start a new piece.
    """
    count, h, w = shots.shape
    x1, y1 = int(area["x"] / 100 * w), int(area["y"] / 100 * h)
    x2 = int(np.ceil((area["x"] + area["w"]) / 100 * w))
    y2 = int(np.ceil((area["y"] + area["h"]) / 100 * h))
    first, last = area.get("first", 0), area.get("last", count - 1)
    same = max(8.0, TEXT_PIECE_SAME * w)
    pieces, run = [], None
    for i in range(first, last + 1):
        mask = shots[i, y1:y2, x1:x2]
        box = None
        if mask.sum() >= 8:
            rows = text_rows(mask) or [(int(np.nonzero(mask.any(axis=1))[0][0]), int(np.nonzero(mask.any(axis=1))[0][-1]) + 1)]
            cols = np.nonzero(mask.any(axis=0))[0]
            # The letters reach about 0.8 of a line's core further than the detector marks it.
            grow = min(0.8 * max(b - t for t, b in rows), 0.02 * max(h, w)) + 1
            # Grown past the area's box (Sprint 111), which holds the detector's core of the
            # letters only: a band kept inside it missed the top and bottom of big titles.
            box = (
                max(0, x1 + cols[0] - grow),
                max(0, y1 + rows[0][0] - grow),
                min(w, x1 + cols[-1] + 1 + grow),
                min(h, y1 + rows[-1][1] + grow),
            )
        if box is not None and run is not None and run["end"] == i - 1 and all(
            abs(a - b) <= same for a, b in zip(box, run["box"])
        ):
            run["end"] = i
            run["union"] = (
                min(run["union"][0], box[0]),
                min(run["union"][1], box[1]),
                max(run["union"][2], box[2]),
                max(run["union"][3], box[3]),
            )
            continue
        if run is not None:
            pieces.append(run)
            run = None
        if box is not None:
            run = {"start": i, "end": i, "box": box, "union": box}
    if run is not None:
        pieces.append(run)
    # Too many pieces: the closest neighbours in time are joined.
    while len(pieces) > TEXT_PIECES_MAX:
        j = min(range(len(pieces) - 1), key=lambda k: pieces[k + 1]["start"] - pieces[k]["end"])
        a, b = pieces[j], pieces.pop(j + 1)
        a["end"] = b["end"]
        a["union"] = (
            min(a["union"][0], b["union"][0]),
            min(a["union"][1], b["union"][1]),
            max(a["union"][2], b["union"][2]),
            max(a["union"][3], b["union"][3]),
        )
    out = []
    for p in pieces:
        bx1, by1, bx2, by2 = p["union"]
        x, y = round(bx1 / w * 100, 1), round(by1 / h * 100, 1)
        out.append(
            {
                "x": x,
                "y": y,
                "w": round(min(100.0, bx2 / w * 100) - x, 1),
                "h": round(min(100.0, by2 / h * 100) - y, 1),
                "first": int(p["start"]),
                "last": int(p["end"]),
            }
        )
    return out


def brief_stretches(shots, area, longest, free=None, most=TEXT_BRIEF_STRETCHES):
    """The brief texts of a place (Sprint 111): each stretch of frames it is lit in, at most
    `longest` frames long, as an area of its own boxed around what is lit then.

    Two titles shown one after the other at about the same place (a logo, then a line) light it
    longer than a brief text, and were dropped as the picture's own; a place lit in more than
    `most` stretches is the picture's own (a reflection, a box turned about) and gives none.
    Only what is lit where `free` is true counts (outside the boxes of the steady text).
    """
    count, h, w = shots.shape
    x1, y1 = int(area["x"] / 100 * w), int(area["y"] / 100 * h)
    x2 = int(np.ceil((area["x"] + area["w"]) / 100 * w))
    y2 = int(np.ceil((area["y"] + area["h"]) / 100 * h))
    seen = shots[:, y1:y2, x1:x2] & (True if free is None else free[y1:y2, x1:x2])
    same = max(8.0, TEXT_PIECE_SAME * w)

    def box(i):
        rows, cols = np.nonzero(seen[i].any(axis=1))[0], np.nonzero(seen[i].any(axis=0))[0]
        return (cols[0], rows[0], cols[-1], rows[-1])

    runs = []
    for i in range(count):
        if seen[i].sum() < 8:
            continue
        b = box(i)
        # A frame missed in between (the detector blinks) does not end a stretch; text in another
        # place (a logo, then a line under it) does.
        if runs and i - runs[-1][1] <= 2 and all(abs(p - q) <= same for p, q in zip(b, runs[-1][2])):
            runs[-1][1] = i
        else:
            runs.append([i, i, b])
    if not runs or len(runs) > most:
        return []
    out = []
    for first, last, _ in runs:
        if last - first + 1 > longest:
            continue
        # Boxed around all that is lit then, inside the place: a title just over a line of
        # steady text is not cut where that line's box begins.
        mask = shots[first : last + 1, y1:y2, x1:x2].any(axis=0)
        rows, cols = np.nonzero(mask.any(axis=1))[0], np.nonzero(mask.any(axis=0))[0]
        # The detector marks the core of the letters: grown by 0.6 of the line's height all round,
        # the box holds them whole, and the reader reads them (a faint title read 0.74 in the
        # core's box, 0.99 grown; Sprint 111).
        g = int(round(0.6 * (rows[-1] + 1 - rows[0])))
        bx1, by1 = max(0, x1 + cols[0] - g), max(0, y1 + rows[0] - g)
        bx2, by2 = min(w, x1 + cols[-1] + 1 + g), min(h, y1 + rows[-1] + 1 + g)
        x, y = round(bx1 / w * 100, 1), round(by1 / h * 100, 1)
        out.append(
            {
                **area,
                "x": x,
                "y": y,
                "w": round(bx2 / w * 100 - x, 1),
                "h": round(by2 / h * 100 - y, 1),
                "first": int(first),
                "last": int(last),
                "share": round((last - first + 1) / count, 3),
            }
        )
    return out


def find_text(raw, width, height, model=None, reader=None):
    """Where text is printed in the frames of a video: the same place in several frames.

    With the reader, each area also says what it reads, and places with no letters are dropped.
    `reader` is the reader's model (bytes); without a model for the detector either, both are read
    from the wheel. A stand-in detector with no reader only finds places (the self-test).
    """
    if not (32 <= width <= TEXT_MAX_SIDE and 32 <= height <= TEXT_MAX_SIDE) or width % 32 or height % 32:
        raise Refused(f"cỡ khung hình không hợp lệ: {width}x{height}")
    size = width * height * 3
    count = len(raw) // size
    if count < 1 or len(raw) != count * size or count > TEXT_MAX_FRAMES:
        raise Refused("dữ liệu khung hình không hợp lệ")
    frames = np.frombuffer(raw, dtype=np.uint8).reshape(count, height, width, 3)
    s = text_session(model)
    name = s.get_inputs()[0].name
    shots = np.zeros((count, height, width), dtype=bool)
    for i, frame in enumerate(frames):
        # The detector was trained on BGR pictures scaled to -1..1.
        x = ((frame[:, :, ::-1].astype(np.float32) / 255.0 - 0.5) / 0.5).transpose(2, 0, 1)[None]
        prob = s.run(None, {name: x})[0][0, 0]
        shots[i] = prob[:height, :width] > 0.3
        print(f"progress {i + 1}", file=sys.stderr, flush=True)
    heat = shots.mean(axis=0, dtype=np.float32)
    # Printed text stays in place: in two frames at least, and in a seventh of them (a picture that
    # moves gives the detector a false word here and there, in a frame or two).
    share = max(min(2, count) / count, 1 / 7)
    if model is not None and reader is None:
        areas = text_areas(heat, share - 1e-6, shots)
        return {"frames": count, "areas": [{**a, "pieces": text_pieces(shots, a)} for a in areas]}
    # With the reader (Sprint 101), text seen in one frame only is looked at too, so a title that
    # shows for a moment (one that flashes in the first frames) is found; the reader drops what only looks like letters. It is
    # looked for outside the boxes of the steady text, which stay as tight as before: a title just
    # above a subtitle line would otherwise join it into one tall box.
    steady = text_areas(heat, share - 1e-6, shots, TEXT_AREAS_MAX * 3)
    rest = heat.copy()
    free = np.ones((height, width), dtype=bool)
    for a in steady:
        x1, y1 = int(a["x"] / 100 * width), int(a["y"] / 100 * height)
        x2 = int(np.ceil((a["x"] + a["w"]) / 100 * width))
        y2 = int(np.ceil((a["y"] + a["h"]) / 100 * height))
        rest[y1:y2, x1:x2] = 0
        free[y1:y2, x1:x2] = False
    brief = text_areas(rest, 1 / count - 1e-6, shots, TEXT_AREAS_MAX * 3)
    # Brief means at one stretch of the video: a place lit here and there all along is the
    # picture's own (a reflection, a box turned about), not a title.
    brief = [s for b in brief for s in brief_stretches(shots, b, max(2, count / 7), free)]
    # A moving picture gives the detector false words in a few frames: brief text must read as
    # three letters at least, surely.
    read = TextReader(reader)
    areas = read_areas(frames, steady, read, shots)
    areas += read_areas(frames, brief, read, shots, TEXT_BRIEF_LETTERS, TEXT_BRIEF_SURE)
    areas = areas[:TEXT_AREAS_MAX]
    # Each area also says where its text is frame by frame (Sprint 104).
    areas = [{**a, "pieces": text_pieces(shots, a)} for a in areas]
    return {"frames": count, "areas": areas}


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
    # Text areas: two words of a line join, far text stays apart, a speck and rare text are dropped.
    heat = np.zeros((320, 320), dtype=np.float32)
    heat[240:256, 80:140] = 1.0
    heat[240:256, 156:230] = 0.5
    heat[16:32, 16:80] = 0.9
    heat[152:158, 304:310] = 1.0
    heat[100:116, 100:200] = 0.05
    areas = text_areas(heat, 0.2)
    assert len(areas) == 2, f"text areas {areas}"
    line = areas[0]
    assert line["x"] < 25 and line["x"] + line["w"] > 72 and 70 < line["y"] < 75 and line["h"] < 14, f"line {line}"
    assert areas[1]["x"] < 5 and areas[1]["y"] < 5 and areas[1]["share"] == 0.9, f"mark {areas[1]}"
    # A longer line seen in one frame only: the box of its place reaches to the ends of that line,
    # but not to rare text elsewhere in the picture.
    heat[240:256, 40:72] = 0.05
    heat[240:256, 240:280] = 0.05
    heat[60:76, 16:80] = 0.05
    longer = text_areas(heat, 0.2)
    assert len(longer) == 2, f"text areas {longer}"
    assert longer[0]["x"] < 12.5 and longer[0]["x"] + longer[0]["w"] > 87.5, f"longer line {longer[0]}"
    assert longer[0]["h"] == line["h"] and longer[1] == areas[1], f"longer {longer}"
    # The detector's stand-in: bright pixels are text.
    g = helper.make_graph(
        [
            helper.make_node("ReduceMean", ["x", "axes"], ["m"], keepdims=1),
            helper.make_node("Sigmoid", ["m"], ["p"]),
        ],
        "det",
        [helper.make_tensor_value_info("x", TensorProto.FLOAT, [1, 3, "h", "w"])],
        [helper.make_tensor_value_info("p", TensorProto.FLOAT, [1, 1, "h", "w"])],
        [helper.make_tensor("axes", TensorProto.INT64, [1], [1])],
    )
    det = helper.make_model(g, opset_imports=[helper.make_opsetid("", 18)]).SerializeToString()
    frames = np.zeros((3, 64, 96, 3), dtype=np.uint8)
    frames[:2, 40:56, 16:80] = 255
    found = find_text(frames.tobytes(), 96, 64, det)
    assert found["frames"] == 3 and len(found["areas"]) == 1, f"find_text {found}"
    assert (found["areas"][0]["first"], found["areas"][0]["last"]) == (0, 1), f"find_text frames {found}"
    # Text in two places at different times: each area says when its own text shows.
    frames = np.zeros((8, 160, 96, 3), dtype=np.uint8)
    frames[1:3, 8:24, 16:80] = 255
    frames[4:8, 128:144, 16:80] = 255
    timed = sorted(find_text(frames.tobytes(), 96, 160, det)["areas"], key=lambda a: a["y"])
    assert [(a["first"], a["last"]) for a in timed] == [(1, 2), (4, 7)], f"find_text times {timed}"
    # A long line, then a short one in the same place, then none (Sprint 104): one area, a piece
    # for each line, each as wide as its own letters.
    lines = np.zeros((8, 160, 96, 3), dtype=np.uint8)
    lines[0:4, 128:144, 8:88] = 255
    lines[4:6, 128:144, 36:60] = 255
    (line,) = find_text(lines.tobytes(), 96, 160, det)["areas"]
    pieces = line["pieces"]
    assert [(p["first"], p["last"]) for p in pieces] == [(0, 3), (4, 5)], f"pieces {pieces}"
    assert pieces[0]["w"] > 80 and 25 < pieces[1]["w"] < 40 and pieces[1]["x"] > 30, f"pieces {pieces}"
    # Each piece holds the line's letters, and may reach past the area (Sprint 111) by less than a
    # line's height.
    assert all(
        line["y"] - line["h"] < p["y"] <= line["y"] and line["y"] + line["h"] <= p["y"] + p["h"] < line["y"] + 2 * line["h"]
        for p in pieces
    ), f"pieces {pieces} line {line}"
    # The reader's stand-in reads "ab" surely in whatever it is shown (blank a a blank b), and knows
    # its letters from the model's own list, as the real one does.
    probs = np.full((1, 5, 4), 0.01, dtype=np.float32)
    for t, k in enumerate((0, 1, 1, 0, 2)):
        probs[0, t, k] = 0.97
    g = helper.make_graph(
        [helper.make_node("Constant", [], ["p"], value=helper.make_tensor("v", TensorProto.FLOAT, [1, 5, 4], probs.ravel()))],
        "rec",
        [helper.make_tensor_value_info("x", TensorProto.FLOAT, [1, 3, 48, "w"])],
        [helper.make_tensor_value_info("p", TensorProto.FLOAT, [1, 5, 4])],
    )
    rec = helper.make_model(g, opset_imports=[helper.make_opsetid("", 18)])
    helper.set_model_props(rec, {"character": "a\nb"})
    reader = TextReader(rec.SerializeToString())
    text, sure = reader.read(np.zeros((16, 64, 3), dtype=np.uint8))
    assert text == "ab" and sure > 0.9, f"reader {text} {sure}"
    read = find_text(frames.tobytes(), 96, 160, det, rec.SerializeToString())["areas"]
    assert [a["text"] for a in read] == ["ab", "ab"] and all(a["sure"] > 0.9 for a in read), f"read {read}"
    # With the reader, a title in 2 frames of 24 is found too (a seventh would be 4 frames).
    short = np.zeros((24, 160, 96, 3), dtype=np.uint8)
    short[0:2, 8:24, 16:80] = 255
    short[:, 128:144, 16:80] = 255
    # Brief text must read as three letters: a reader of "abc" this time.
    probs3 = np.full((1, 6, 4), 0.01, dtype=np.float32)
    for t, k in enumerate((1, 0, 2, 0, 3, 0)):
        probs3[0, t, k] = 0.97
    g = helper.make_graph(
        [helper.make_node("Constant", [], ["p"], value=helper.make_tensor("v", TensorProto.FLOAT, [1, 6, 4], probs3.ravel()))],
        "rec3",
        [helper.make_tensor_value_info("x", TensorProto.FLOAT, [1, 3, 48, "w"])],
        [helper.make_tensor_value_info("p", TensorProto.FLOAT, [1, 6, 4])],
    )
    rec3 = helper.make_model(g, opset_imports=[helper.make_opsetid("", 18)])
    helper.set_model_props(rec3, {"character": "a\nb\nc"})
    both = sorted(find_text(short.tobytes(), 96, 160, det, rec3.SerializeToString())["areas"], key=lambda a: a["y"])
    assert [(a["first"], a["last"]) for a in both] == [(0, 1), (0, 23)], f"short title {both}"
    assert len(find_text(short.tobytes(), 96, 160, det)["areas"]) == 1, "short title without the reader"
    # Read as two letters only ("ab"), the brief title is dropped; the steady line is kept.
    kept = find_text(short.tobytes(), 96, 160, det, rec.SerializeToString())["areas"]
    assert [(a["first"], a["last"]) for a in kept] == [(0, 23)], f"brief text read as two letters {kept}"
    # Two rows of an area are read one by one, and a place with no letters is dropped.
    mask = np.zeros((40, 64), dtype=bool)
    mask[4:10, :] = mask[24:30, :] = True
    assert text_rows(mask) == [(4, 10), (24, 30)], "text rows"
    assert read_place(np.zeros((40, 64, 3), dtype=np.uint8), mask, reader)[0] == "ab ab", "two rows"

    class Blank:
        def read(self, crop):
            return ("川", 0.39) if crop.mean() > 0 else ("", 0.0)

    assert read_areas(frames, timed, Blank(), None) == [], "no letters"
    for bad in ((b"", 96, 64), (frames.tobytes(), 100, 64), (frames.tobytes()[:-1], 96, 64)):
        try:
            find_text(*bad, det)
            raise AssertionError("find_text input")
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
    if op == "find_text":
        try:
            width, height = int(argv[2]), int(argv[3])
        except (IndexError, ValueError) as e:
            raise Refused("find_text cần chiều rộng và chiều cao của khung hình") from e
        result = find_text(sys.stdin.buffer.read(), width, height)
        sys.stdout.buffer.write(json.dumps(result).encode("utf-8"))
        report_memory(op)
        return 0
    if op not in ("remove_bg", "upscale"):
        raise Refused("lệnh không có: dùng remove_bg, upscale, transcribe, find_text hoặc selftest")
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
