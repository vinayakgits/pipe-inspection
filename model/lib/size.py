"""Is a pipe end bigger or smaller than the others?

A photo has no millimetres, so every end is compared with the other ends of the same photo. The camera is
seldom exactly in front: ends further away look smaller. On a flat stack that change follows a straight
line over the photo (size = a + b*x + c*y), so that line is fitted first and each end is compared with
the size the line gives for its place. A pipe pushed inside is further away and looks smaller: from one photo
it cannot be told from a smaller pipe, so the reason names both.
"""
import numpy as np

MIN_VISIBLE = 90        # %: with less of the end visible its size is not sure
MIN_VISIBLE_ROUND = 75  # a pushed pipe is often a little covered; a round rim is still found from this much,
                        # and then only "smaller" counts
SPREAD = 4              # the limit is never below this many times the photo's own spread of sizes (a noisy photo)
MIN_ENDS = 5            # fewer ends to compare with: no size check
MIN_ENDS_LINE = 8       # fewer: one size for the whole photo, no line
MIN_SAME = 0.6          # at least this share must have the same size, or the photo is a mix of sizes
MAX_LIMIT = 25          # %: a spread that pushes the limit over this also means a mix of sizes
MIN_PIXELS = 20         # smaller ends (px, in a photo of 1024 px) are measured too roughly
CLOSE = 0.08            # this near the line counts as the same size while fitting


def _measure(e):
    return float(np.sqrt(e["width"] * e["height"]))


def _fit(x, d):
    """The line most ends agree on, not pulled away by odd ones. Returns the size it gives for each end."""
    guesses = [np.median(d) * np.eye(3)[0]]
    if len(d) >= MIN_ENDS_LINE:
        rng = np.random.default_rng(0)                  # fixed: the same photo always gives the same answer
        for _ in range(400):
            i = rng.choice(len(d), 3, replace=False)
            if abs(np.linalg.det(x[i])) > 1e-4:
                guesses.append(np.linalg.solve(x[i], d[i]))
    best, best_cost = None, np.inf
    for b in guesses:
        p = x @ b
        if p.min() <= 0.2 * np.median(d):
            continue
        cost = np.minimum(np.abs(d / p - 1) / CLOSE, 1).sum()
        if cost < best_cost:
            best, best_cost = b, cost
    if len(d) >= MIN_ENDS_LINE:
        for _ in range(5):
            ok = np.abs(d / (x @ best) - 1) < CLOSE
            if ok.sum() < 6:
                break
            b = np.linalg.lstsq(x[ok], d[ok], rcond=None)[0]
            if (x @ b).min() <= 0.2 * np.median(d):
                break
            best = b
    return x @ best


def _sure(e, small):
    enough = MIN_VISIBLE_ROUND if e["shape"] == "round" else MIN_VISIBLE
    return not e["cutByEdge"] and (e["visiblePercent"] or 0) >= enough and _measure(e) >= small


def check(ends, limit, target=None, photo_long=None):
    """Turns green ends red when their size is off by `limit` % or more (more in a noisy photo). Returns why nothing was checked, or None."""
    small = MIN_PIXELS * (photo_long or 1024) / 1024
    right = [e for e in ends if e["colour"] == "green"]
    sure = [e for e in right if _sure(e, small)]
    for e in right:
        if not _sure(e, small):
            e["reason"] += "; size not checked: " + ("cut by the photo edge" if e["cutByEdge"] else
                                                     "too small in the photo" if _measure(e) < small else "partly hidden")
    if len(sure) < MIN_ENDS:
        return "Size was not checked: too few whole pipes to compare."
    d = np.array([_measure(e) for e in sure])
    xy = np.array([[e["cx"], e["cy"]] for e in sure], float)
    x = np.c_[np.ones(len(d)), (xy - xy.mean(0)) / max(np.ptp(xy), 1.0)]
    off = 100 * (d / _fit(x, d) - 1)
    asked = limit
    limit = max(limit, SPREAD * 1.4826 * float(np.median(np.abs(off - np.median(off)))))
    if limit > max(MAX_LIMIT, asked) or (np.abs(off) < limit).mean() < MIN_SAME:
        for e in sure:
            e["reason"] += "; size not checked: many different sizes in this photo"
        return "Size was not checked: this photo has many different sizes."
    for e, o in zip(sure, off):
        e["sizePercent"] = int(round(o))
        if abs(o) >= limit and (o < 0 or e["visiblePercent"] >= MIN_VISIBLE):
            mm = f" (about {target * (1 + o / 100):.0f} mm if the others are {target:g} mm)" if target else ""
            e["colour"] = "red"
            e["reason"] = (f"looks {abs(o):.0f}% bigger than the others{mm}" if o > 0 else
                           f"looks {abs(o):.0f}% smaller than the others{mm}: a smaller pipe, or pushed inside")
        else:
            e["reason"] += ", same size as the others"
    return None
