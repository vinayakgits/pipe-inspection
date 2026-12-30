"""Pipe inspection. Run as: python model.py <step> <job folder>     steps: predict, draw, check, train

predict reads job.json in the job folder:
  { "files": { "photo": "photo.jpg", "output": "marks.json", "marked": "marked.jpg" },
    "settings": { "threshold": 0.6, "expected": "square", "sizeLimit": 15, "targetSize": 50 } }     (settings are optional)
expected is round, square or rect: every other shape is red. Without it, red = not the most common shape.
sizeLimit is the % of size difference that is red; without it size is not checked. targetSize (mm) is only used in
the words. "plain": "plain.jpg" in files also writes the photo upright, without marks, at most 1800 px.
and writes the marks and the marked photo. File names are relative to the job folder.
"crops": "crops" in files also writes one small picture per mark: crops/<number>.jpg.

draw makes only the marked photo again, after a person changed a colour. It finds nothing new:
  { "files": { "photo": "photo.jpg", "input": "marks.json", "marked": "marked.jpg" } }
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib.protocol import counting, fail, log, stage, success  # noqa: E402


class Problem(Exception):
    """Something the user can act on; its text is the whole message."""


def read_job(folder):
    try:
        with open(os.path.join(folder, "job.json"), encoding="utf-8-sig") as f:
            return json.load(f)
    except FileNotFoundError:
        raise Problem("job.json is missing in the job folder")
    except json.JSONDecodeError as e:
        raise Problem(f"job.json is not valid JSON: {e}")


def read_photo(folder, files):
    import cv2
    import numpy as np
    if not files.get("photo"):
        raise Problem("job.json names no photo (files.photo)")
    photo = os.path.join(folder, files["photo"])
    if not os.path.isfile(photo):
        raise Problem("the photo named in job.json does not exist")
    img = cv2.imdecode(np.fromfile(photo, np.uint8), cv2.IMREAD_COLOR) if os.path.getsize(photo) else None
    if img is None:
        raise Problem("the photo cannot be read: use a JPG or PNG")
    return img


def number(settings, key, low, high):
    v = settings.get(key)
    if v is None or v == "":
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v < low or (high is not None and v > high):
        raise Problem(f"{key} must be a number" + (f" from {low} to {high}" if high is not None else f" of {low} or more"))
    return v or None


def write_jpg(path, picture):
    import cv2
    ok, jpg = cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not ok:
        raise Problem("a picture could not be made")
    jpg.tofile(path)


def predict(folder):
    from lib import detect, draw, rules

    job = read_job(folder)
    files, settings = job.get("files") or {}, job.get("settings") or {}
    expected = settings.get("expected") or None
    if expected is not None and expected not in rules.NAME:
        raise Problem("the expected shape must be round, square or rect")
    limit, target = number(settings, "sizeLimit", 1, 100), number(settings, "targetSize", 0, None)
    img = read_photo(folder, files)
    stage("Finding the pipe ends")

    def on_found(n):
        stage("Outlining each pipe end")
        return counting(n)

    ends = detect.find_ends(img, settings.get("threshold"), settings.get("threads"), on_found)
    stage("Marking green and red")
    marks, main, size_note = rules.judge(ends, expected, limit, target, max(img.shape[:2]))
    if not marks:
        log("No pipe end was found in this photo", "warning")
    elif main is None and not expected:
        log("No shape is the most common in this photo, so no shape was judged", "warning")
    picture, factor = draw.draw(img, marks)
    write_jpg(os.path.join(folder, files.get("marked") or "marked.jpg"), picture)
    if files.get("plain"):
        write_jpg(os.path.join(folder, files["plain"]), draw.resized(img)[0])
    if files.get("crops"):
        os.makedirs(os.path.join(folder, files["crops"]), exist_ok=True)
        for m in marks:
            write_jpg(os.path.join(folder, files["crops"], f"{m['number']}.jpg"), draw.crop(img, m))
    red = sum(m["colour"] == "red" for m in marks)
    result = dict(imageSize=[img.shape[1], img.shape[0]], markedScale=factor, mainShape=main, expectedShape=expected,
                  total=len(marks), green=len(marks) - red, red=red, sizeLimit=limit, sizeNote=size_note, marks=marks)
    with open(os.path.join(folder, files.get("output") or "marks.json"), "w", encoding="utf-8") as f:
        json.dump(result, f, indent=1)
    success({"rowsWritten": len(marks), "metrics": {k: result[k] for k in ("total", "green", "red", "mainShape")}})


def redraw(folder):
    from lib import draw
    files = read_job(folder).get("files") or {}
    img = read_photo(folder, files)
    if not files.get("input"):
        raise Problem("job.json names no marks (files.input)")
    with open(os.path.join(folder, files["input"]), encoding="utf-8") as f:
        marks = json.load(f)["marks"]
    write_jpg(os.path.join(folder, files.get("marked") or "marked.jpg"), draw.draw(img, marks)[0])
    success({"rowsWritten": len(marks)})


def check(folder):
    """The packages load, the weight files are there, and each one runs once."""
    import numpy as np
    from lib import detect
    missing = [f for f in detect.FILES if not os.path.isfile(os.path.join(detect.WEIGHTS, f))]
    if missing:
        raise Problem("missing in weights/: " + ", ".join(missing))
    blank = np.zeros((96, 96, 3), np.uint8)
    detect.RfDetr().find(blank)
    sam = detect.Sam()
    emb, _, hw = sam.encode(blank)
    sam.outlines(emb, hw, (100, 100, 300, 300))
    success({})


def train(folder):
    raise Problem("training is not used")


STEPS = {"predict": predict, "draw": redraw, "check": check, "train": train}

if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in STEPS:
        fail("run as: python model.py <predict|draw|check|train> <job folder>")
        sys.exit(1)
    try:
        STEPS[sys.argv[1]](sys.argv[2])
    except Problem as e:
        fail(e)
        sys.exit(1)
    except Exception as e:
        fail("the step stopped with an error", f"{type(e).__name__}: {e}")
        sys.exit(1)
