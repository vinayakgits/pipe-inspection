"""Green or red, with a reason. Two rules:
1. shape: it must be the expected shape, or, when nobody gave one, the photo's main (most common) shape;
2. size: see size.py. Only ends with the right shape are compared.
"""
from collections import Counter

import numpy as np

from . import size

NAME = {"round": "round pipe", "square": "square tube", "rect": "rectangle tube"}
MIN_VISIBLE = 90       # below this %, square and rectangle cannot be told apart
MIN_RATIO_DIFF = 1.4   # square against rectangle: width/height must differ this many times from nearby tubes


def _whole(e):
    return not e["cutByEdge"] and (e["visiblePercent"] is None or e["visiblePercent"] >= MIN_VISIBLE)


def _ratio_differs(e, others):
    """Seen from the side a square looks like a rectangle and the other way round, but then the tubes next
    to it look the same. So compare width/height with the 3 nearest whole tubes of the main shape."""
    ratio = lambda o: (o["box"][2] - o["box"][0]) / max(o["box"][3] - o["box"][1], 1e-6)
    near = sorted(others, key=lambda o: np.hypot(o["cx"] - e["cx"], o["cy"] - e["cy"]))[:3]
    if not near:
        return True
    return abs(np.log(ratio(e) / np.median([ratio(o) for o in near]))) >= np.log(MIN_RATIO_DIFF)


def main_shape(ends):
    """The most common shape among the whole ends (all ends when none is whole). None on a tie."""
    top = Counter(e["shape"] for e in ([e for e in ends if _whole(e)] or ends)).most_common(2)
    if not top or (len(top) == 2 and top[0][1] == top[1][1]):
        return None
    return top[0][0]


def _sure_shape(e, ends, reference, main, small):
    """(shape, note). From the side, or partly hidden, a square and a rectangle look alike. An end that is not
    sure takes the reference tube shape, and the note says why. note is None when the shape is sure."""
    if main and e["shape"] != main and min(e["width"], e["height"]) < small:
        return main, "too small in the photo to be sure of its shape"
    if reference in (None, "round") or e["shape"] in ("round", reference):
        return e["shape"], None
    if not _whole(e):
        return reference, "partly hidden or cut by the photo edge, square or rectangle is not sure"
    if not _ratio_differs(e, [o for o in ends if o["shape"] == reference and _whole(o)]):
        return reference, "looks like the tubes next to it (square or rectangle is not sure from this angle)"
    return e["shape"], None


def judge(ends, expected=None, size_limit=None, target_size=None, photo_long=None):
    """Adds number, colour, reason and sizePercent to every end.
    size_limit: % of difference that is red (None = size is not checked). target_size: mm, only for the words.
    Returns (ends in number order, main shape, note): note says why size was not checked, or None."""
    main = main_shape(ends)
    target = expected or main
    reference = main if main in ("square", "rect") else expected
    small = size.MIN_PIXELS * (photo_long or 1024) / 1024
    judged = []
    for e in ends:
        shape, note = _sure_shape(e, ends, reference, main, small)
        if target is None:
            colour, reason = "green", "not judged: no shape is the most common in this photo"
        elif shape == target:
            colour = "green"
            reason = note or (f"{NAME[shape]}, as expected" if expected else "same shape as most")
        else:
            colour = "red"
            found = f"found {NAME[shape]}" + (", judged by the tubes next to it" if note else "")
            reason = f"expected {NAME[expected]}, {found}" if expected else f"different shape: {NAME[shape]}, most are {NAME[main]}"
        judged.append(dict(e, colour=colour, reason=reason, sizePercent=None))
    note = size.check(judged, size_limit, target_size, photo_long) if size_limit else None
    return _number(judged), main, note


def _number(ends):
    """1, 2, 3 ... row by row from the top, left to right."""
    if not ends:
        return []
    row_height = 0.5 * float(np.median([e["box"][3] - e["box"][1] for e in ends]))
    rows = []
    for e in sorted(ends, key=lambda e: e["cy"]):
        if rows and e["cy"] - rows[-1][0]["cy"] <= row_height:
            rows[-1].append(e)
        else:
            rows.append([e])
    out = [e for row in rows for e in sorted(row, key=lambda e: e["cx"])]
    return [dict(number=i + 1, **e) for i, e in enumerate(out)]
