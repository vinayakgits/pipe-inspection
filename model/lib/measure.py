"""From SAM's masks to one clean pipe end: outline, shape, how much of it is visible.

Adapted from vision_service/core/shape.py, visibility.py and cleanup.py. Left out on purpose:
- neighbour_vote (hides odd shapes)
- cap_by_neighbours (calls a tube with unusual proportions "partly hidden", which also hides odd ones)
"""
import cv2
import numpy as np

SHAPES = ["round", "square", "rect"]        # same order as the model's classes

# Limits measured in vision_service (2026-12-14, 2,273 ends); the reasons are in its core/shape.py.
PHOTO_MIN_QUAD = 0.75       # the photo's ends look 4-cornered overall (median) -> a "tube photo"
ROUND_TO_TUBE_QUAD = 0.76
TUBE_QUAD = 0.80
LONE_TUBE_QUAD = 0.80       # one tube among round pipes: outline whole and this clearly 4-cornered
SQUARE_MAX_RATIO = 1.45
SURE_SQUARE_RATIO = 1.2
SURE_RECT_RATIO = 1.7


def box_iou(a, b):
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def _biggest_contour(mask):
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return max(cs, key=cv2.contourArea) if cs else None


# ---------------------------------------------------------------- 4-corner outline
def best_outline(masks, ious, box):
    """The mask that fits the model's box best: dict(c, rect, quad, qratio), or None.
    quad = how well a 4-corner shape of any slant matches (tube about 0.85, circle about 0.65)."""
    best, best_key = None, -1.0
    for m, s in zip(masks, ious):
        c = _biggest_contour(m)
        if c is None or cv2.contourArea(c) < 30:
            continue
        x, y, w, h = cv2.boundingRect(c)
        fit = box_iou((x, y, x + w, y + h), box)
        rect = cv2.minAreaRect(c)
        if fit < 0.5 or min(rect[1]) < 3:
            continue
        if fit + 0.2 * float(s) > best_key:
            best, best_key = dict(c=c, rect=rect), fit + 0.2 * float(s)
    if best:
        best["quad"], q = _quad_fit(best["c"])
        x, y, w, h = cv2.boundingRect(best["c"])
        mh, mw = masks[0].shape
        # whole = no dent and not at the photo edge: a half-hidden round pipe can look 4-cornered
        best["whole"] = bool(x > 2 and y > 2 and x + w < mw - 2 and y + h < mh - 2 and _solidity(best["c"]) >= 0.93)
        rw, rh = best["rect"][1]
        best["qratio"] = _quad_ratio(q) if q is not None else max(rw, rh) / min(rw, rh)
    return best


def _solidity(c):
    return cv2.contourArea(c) / max(cv2.contourArea(cv2.convexHull(c)), 1.0)


def _quad_fit(c):
    hull = cv2.convexHull(c)
    if len(hull) < 4:
        return 0.0, None
    lo, hi, quad = 0.0, 0.5 * cv2.arcLength(hull, True), None
    for _ in range(20):                      # the smallest simplification that leaves 4 corners
        mid = (lo + hi) / 2
        q = cv2.approxPolyDP(hull, mid, True)
        if len(q) > 4:
            lo = mid
        else:
            hi = mid
            if len(q) == 4:
                quad = q
    if quad is None:
        return 0.0, None
    inter, _ = cv2.intersectConvexConvex(hull.astype(np.float32), quad.astype(np.float32))
    return float(inter / max(cv2.contourArea(hull) + cv2.contourArea(quad) - inter, 1e-6)), quad


def _quad_ratio(quad):
    p = quad.reshape(4, 2).astype(np.float32)
    s = [np.linalg.norm(p[i] - p[(i + 1) % 4]) for i in range(4)]
    a, b = (s[0] + s[2]) / 2, (s[1] + s[3]) / 2
    return float(max(a, b) / max(min(a, b), 1e-6))


# ---------------------------------------------------------------- round outline
def best_ellipse(masks, box):
    """The mask that is a (possibly partly hidden) ellipse and fits the box best: dict(c, ell), or None."""
    best, best_fit = None, 0.5
    for m in masks:
        e = _ellipse_of(m)
        if e is None:
            continue
        (x, y), (A, B), _ = e["ell"]
        fit = box_iou((x - A / 2, y - B / 2, x + A / 2, y + B / 2), box)
        fit = fit if e["clean"] else max(fit, 0.5)
        if fit > best_fit or (best is None and fit >= 0.5):
            best, best_fit = e, fit
    return best


def _ellipse_of(mask):
    h, w = mask.shape
    c = _biggest_contour(mask)
    if c is None or len(c) < 20:
        return None
    area = cv2.contourArea(c)
    if area < 30:
        return None
    x, y, bw, bh = cv2.boundingRect(c)
    edge = x <= 1 or y <= 1 or x + bw >= w - 1 or y + bh >= h - 1
    ell, dent = _fit_rim(c, w, h, area)
    if ell is None:
        return None
    (ex, ey), (A, B), ang = ell
    if min(A, B) < 8 or max(A, B) / min(A, B) > (3.0 if dent or edge else 1.8):
        return None
    if not (-0.5 * A < ex < w + 0.5 * A and -0.5 * B < ey < h + 0.5 * B):
        return None
    em = np.zeros((h, w), np.uint8)
    cv2.ellipse(em, ell, 1, -1)
    ma, ea = float(mask.sum()), float(em.sum()) or 1.0
    inter = float(np.count_nonzero(mask & (em > 0)))
    solid = _solidity(c)
    clean = inter / max(ma + ea - inter, 1.0) >= 0.85 and solid >= 0.93 and not edge
    part = inter / max(ma, 1.0) >= 0.85 and 0.2 <= inter / ea < 0.95 and (edge or dent)
    return dict(c=c, ell=ell, clean=clean) if clean or part else None


def _fit_rim(c, w, h, area):
    """The full rim, fitted without the dents (a pipe in front) and without the photo's border."""
    pts = c[:, 0, :]
    keep = np.ones(len(pts), bool)
    dent = False
    try:
        idx = cv2.convexHull(c, returnPoints=False)
        defects = cv2.convexityDefects(c, idx) if len(idx) > 3 else None
    except cv2.error:
        defects = None
    if defects is not None:
        for s, e, _, d in np.asarray(defects).reshape(-1, 4):
            if d / 256.0 > 0.06 * np.sqrt(max(area, 1)):
                dent = True
                if s <= e:
                    keep[s + 1:e] = False
                else:
                    keep[s + 1:] = False
                    keep[:e] = False
    keep &= (pts[:, 0] > 1) & (pts[:, 1] > 1) & (pts[:, 0] < w - 2) & (pts[:, 1] < h - 2)
    if keep.sum() < 12:
        return None, dent
    try:
        return cv2.fitEllipse(pts[keep].reshape(-1, 1, 2).astype(np.int32)), dent
    except cv2.error:
        return None, dent


# ---------------------------------------------------------------- shape and visible %
def _decide_shape(model_shape, o, tube_photo):
    """The model's shape, changed only when the outline is clear."""
    if o is None:
        return model_shape
    if model_shape == "round":
        lone = o["quad"] >= LONE_TUBE_QUAD and o["whole"]
        if lone or (tube_photo and o["quad"] >= ROUND_TO_TUBE_QUAD):
            return "square" if o["qratio"] < SQUARE_MAX_RATIO else "rect"
    elif o["quad"] >= TUBE_QUAD:
        if o["qratio"] < SURE_SQUARE_RATIO:
            return "square"
        if o["qratio"] > SURE_RECT_RATIO:
            return "rect"
    return model_shape


def _visible_tube(c):
    """Something in front of a corner leaves a dent. A whole side covered leaves none: not seen here."""
    return min(1.0, _solidity(c) + 0.07)


def _visible_round(c, ell, hw, n=96):
    """Share of the full rim that the visible outline reaches."""
    h, w = hw
    m = np.ones((h, w), np.uint8)
    cv2.drawContours(m, [c], -1, 0, -1)
    dist = cv2.distanceTransform(m, cv2.DIST_L2, 3)
    (cx, cy), (A, B), ang = ell
    t, r = np.linspace(0, 2 * np.pi, n, endpoint=False), np.deg2rad(ang)
    x = cx + A / 2 * np.cos(t) * np.cos(r) - B / 2 * np.sin(t) * np.sin(r)
    y = cy + A / 2 * np.cos(t) * np.sin(r) + B / 2 * np.sin(t) * np.cos(r)
    inside = (x >= 0) & (x <= w - 1) & (y >= 0) & (y <= h - 1)
    near = np.zeros(n, bool)
    near[inside] = dist[y[inside].round().astype(int), x[inside].round().astype(int)] <= max(2.0, 0.15 * (A + B) / 4)
    return float(near.mean())


def build_ends(raw, hw, scale):
    """Raw finds (SAM pixels) -> pipe ends in photo pixels, best first, one per real end."""
    h, w = hw
    quads = [r["outline"]["quad"] for r in raw if r["outline"]]
    tube_photo = bool(quads) and float(np.median(quads)) >= PHOTO_MIN_QUAD
    ends = []
    for r in sorted(raw, key=lambda r: -r["score"]):
        o = r["outline"]
        shape = _decide_shape(r["model_shape"], o, tube_photo)
        x1, y1, x2, y2 = (float(v) for v in r["box"])
        geo, c = (((x1 + x2) / 2, (y1 + y2) / 2), (x2 - x1, y2 - y1), 0.0), None      # no outline: the box
        if shape == "round" and r["ellipse"]:
            geo, c = r["ellipse"]["ell"], r["ellipse"]["c"]
        elif shape != "round" and o:
            geo, c = o["rect"], o["c"]
        (cx, cy), (A, B), ang = geo
        rad = (A + B) / 4
        if any(np.hypot(cx - e["_c"][0], cy - e["_c"][1]) <= 0.5 * max(rad, e["_r"]) for e in ends):
            continue                                       # the same end found twice
        if c is None:
            bx, by, ex, ey = x1, y1, x2, y2
            visible = None
        else:
            bx, by, bw, bh = cv2.boundingRect(c)
            ex, ey = bx + bw, by + bh
            visible = _visible_round(c, geo, hw) if shape == "round" else _visible_tube(c)
        ends.append(dict(
            _c=(cx, cy), _r=rad, shape=shape, score=round(r["score"], 3),
            cx=round(cx / scale, 1), cy=round(cy / scale, 1), width=round(A / scale, 1), height=round(B / scale, 1),
            angle=round(float(ang), 1), box=[round(float(v) / scale, 1) for v in (bx, by, ex, ey)],
            visiblePercent=None if visible is None else round(100 * visible),
            cutByEdge=bool(bx <= 2 or by <= 2 or ex >= w - 2 or ey >= h - 2),
            modelShape=r["model_shape"], fourCorner=None if o is None else round(o["quad"], 2)))
    for e in ends:
        del e["_c"], e["_r"]
    return ends
