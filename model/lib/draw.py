"""The marked photo: a circle for round, a box for tubes, green or red, a number on each."""
import cv2
import numpy as np

BGR = {"green": (60, 200, 0), "red": (0, 0, 255)}
MIN_LONG = 1100        # small photos are enlarged so the numbers stay readable
MAX_LONG = 1800        # big phone photos are made smaller, so the picture opens fast
CROP = 240             # one pipe's own little picture, px


def resized(img):
    """Returns (a copy of the photo at the marked picture's size, factor)."""
    long = max(img.shape[:2])
    f = MIN_LONG / long if long < MIN_LONG else min(1.0, MAX_LONG / long)
    if f == 1:
        return img.copy(), f
    return cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_CUBIC if f > 1 else cv2.INTER_AREA), f


def draw(img, marks):
    """Returns (picture, factor): a mark's place in the picture = its pixels x factor."""
    vis, f = resized(img)
    line = max(2, round(max(vis.shape[:2]) / 500))
    font = cv2.FONT_HERSHEY_SIMPLEX
    for m in sorted(marks, key=lambda m: m["colour"] == "red"):        # red last, so it is on top
        col = BGR[m["colour"]]
        geo = ((m["cx"] * f, m["cy"] * f), (m["width"] * f, m["height"] * f), m["angle"])
        if m["shape"] == "round":
            cv2.ellipse(vis, geo, col, line, cv2.LINE_AA)
        else:
            cv2.polylines(vis, [cv2.boxPoints(geo).round().astype(np.int32)], True, col, line, cv2.LINE_AA)
        text = str(m["number"])
        size = min(m["width"], m["height"]) * f
        (tw, th), _ = cv2.getTextSize(text, font, 1.0, 2)
        fs = float(np.clip(0.55 * size / max(tw, th), 0.35, max(vis.shape[:2]) / 1200))
        at = (int(geo[0][0] - tw * fs / 2), int(geo[0][1] + th * fs / 2))
        cv2.putText(vis, text, at, font, fs, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(vis, text, at, font, fs, (255, 255, 255), 1, cv2.LINE_AA)
    return vis, f


def crop(img, m):
    """A square picture of one mark and what is around it. Its line is yellow, not green or red: a person's
    answer can change the colour later, and this picture stays right."""
    half = max(12.0, 1.1 * max(m["box"][2] - m["box"][0], m["box"][3] - m["box"][1]))
    k = CROP / (2 * half)
    x0, y0 = (m["box"][0] + m["box"][2]) / 2 - half, (m["box"][1] + m["box"][3]) / 2 - half
    out = cv2.warpAffine(img, np.float32([[k, 0, -x0 * k], [0, k, -y0 * k]]), (CROP, CROP),
                         flags=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC, borderValue=(40, 40, 40))
    geo = (((m["cx"] - x0) * k, (m["cy"] - y0) * k), (m["width"] * k, m["height"] * k), m["angle"])
    if m["shape"] == "round":
        cv2.ellipse(out, geo, (0, 220, 255), 3, cv2.LINE_AA)
    else:
        cv2.polylines(out, [cv2.boxPoints(geo).round().astype(np.int32)], True, (0, 220, 255), 3, cv2.LINE_AA)
    return out
