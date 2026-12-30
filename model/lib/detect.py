"""Find every pipe end in a photo: RF-DETR gives a box and a shape, MobileSAM gives the outline.

Adapted from vision_service/detectors/trained_rfdetr.py and sam_onnx.py. Left out on purpose:
neighbour_vote - it changes an odd shape to its neighbours' shape, and odd shapes are what we look for.
"""
import json
import os

import cv2
import numpy as np
import onnxruntime as ort

from . import measure

WEIGHTS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "weights")
FILES = ["shapes_rfdetr.onnx", "shapes_rfdetr.json", "mobile_sam_image_encoder.onnx", "sam_mask_decoder_multi.onnx"]
SAM_LONG = 1024            # SAM works at 1024 px on the long side
ENLARGE_BELOW = 1000       # smaller photos are enlarged (at most 2x), so small ends are found
NMS_IOU = 0.5


def _session(name, threads):
    so = ort.SessionOptions()
    so.intra_op_num_threads = threads or os.cpu_count() or 4
    return ort.InferenceSession(os.path.join(WEIGHTS, name), so, providers=["CPUExecutionProvider"])


class RfDetr:
    def __init__(self, threads=None):
        with open(os.path.join(WEIGHTS, "shapes_rfdetr.json"), encoding="utf-8") as f:
            self.meta = json.load(f)
        self.sess = _session("shapes_rfdetr.onnx", threads)
        self.inp = self.sess.get_inputs()[0].name
        self.res = int(self.meta["resolution"])
        self.mean = np.array(self.meta["mean"], np.float32).reshape(3, 1, 1)
        self.std = np.array(self.meta["std"], np.float32).reshape(3, 1, 1)
        self.threshold = float(self.meta["threshold"])
        self.n_classes = len(self.meta["classes"])      # same order as measure.SHAPES

    def _run(self, img):
        h, w = img.shape[:2]
        interp = cv2.INTER_AREA if max(h, w) > self.res else cv2.INTER_LINEAR
        x = cv2.cvtColor(cv2.resize(img, (self.res, self.res), interpolation=interp), cv2.COLOR_BGR2RGB)
        x = (x.astype(np.float32).transpose(2, 0, 1) / 255.0 - self.mean) / self.std
        dets, logits = self.sess.run(None, {self.inp: x[None]})
        prob = (1.0 / (1.0 + np.exp(-logits[0])))[:, :self.n_classes]
        cx, cy, bw, bh = dets[0].T
        boxes = np.stack([(cx - bw / 2) * w, (cy - bh / 2) * h, (cx + bw / 2) * w, (cy + bh / 2) * h], 1)
        return boxes, prob.max(-1), prob.argmax(-1)

    def find(self, img, threshold=None):
        """Whole photo + 4 overlapping parts (for small ends). Returns boxes, scores, class numbers."""
        h, w = img.shape[:2]
        found = [self._run(img)]
        tw, th = int(w * 0.6), int(h * 0.6)
        m = 0.01 * max(tw, th)
        for x0 in (0, w - tw):
            for y0 in (0, h - th):
                b, s, l = self._run(img[y0:y0 + th, x0:x0 + tw])
                b = b + np.array([x0, y0, x0, y0], np.float32)
                ok = np.ones(len(b), bool)              # a box cut by a part's inner edge is dropped
                if x0 > 0: ok &= b[:, 0] > x0 + m
                if x0 + tw < w: ok &= b[:, 2] < x0 + tw - m
                if y0 > 0: ok &= b[:, 1] > y0 + m
                if y0 + th < h: ok &= b[:, 3] < y0 + th - m
                found.append((b[ok], s[ok], l[ok]))
        boxes, scores, labels = (np.concatenate(v) for v in zip(*found))
        sel = scores >= (self.threshold if threshold is None else threshold)
        boxes, scores, labels = boxes[sel], scores[sel], labels[sel]
        boxes[:, [0, 2]] = boxes[:, [0, 2]].clip(0, w - 1)
        boxes[:, [1, 3]] = boxes[:, [1, 3]].clip(0, h - 1)
        keep = _nms(boxes, scores)
        return boxes[keep], scores[keep], labels[keep]


def _nms(boxes, scores):
    keep = []
    for i in np.argsort(-scores):
        if all(measure.box_iou(boxes[i], boxes[k]) < NMS_IOU for k in keep):
            keep.append(int(i))
    return np.array(keep, int)


class Sam:
    def __init__(self, threads=None):
        self.enc = _session("mobile_sam_image_encoder.onnx", threads)
        self.dec = _session("sam_mask_decoder_multi.onnx", threads)

    def encode(self, img):
        """Returns (embedding, scale, (height, width) SAM works at)."""
        h, w = img.shape[:2]
        sc = SAM_LONG / max(h, w)
        hh, ww = round(h * sc), round(w * sc)
        interp = cv2.INTER_AREA if sc < 1 else cv2.INTER_CUBIC
        rgb = cv2.cvtColor(cv2.resize(img, (ww, hh), interpolation=interp), cv2.COLOR_BGR2RGB)
        return self.enc.run(None, {"input_image": rgb.astype(np.float32)})[0], sc, (hh, ww)

    def outlines(self, emb, hw, box):
        """The 4 masks SAM offers for one box, and SAM's own score for each."""
        pts = np.array([[[box[0], box[1]], [box[2], box[3]]]], np.float32)
        m, iou, _ = self.dec.run(None, {
            "image_embeddings": emb, "point_coords": pts,
            "point_labels": np.array([[2.0, 3.0]], np.float32),          # 2 and 3 = the two box corners
            "mask_input": np.zeros((1, 1, 256, 256), np.float32), "has_mask_input": np.zeros(1, np.float32),
            "orig_im_size": np.array(hw, np.float32)})
        return m[0] > 0, iou[0]


def find_ends(img, threshold=None, threads=None, on_found=None):
    """Photo -> list of pipe ends (dicts, see measure.build_ends), in pixels of the photo as given.
    on_found(n) is called once the boxes are known and returns tick(done)."""
    h, w = img.shape[:2]
    up = 1.0
    work = img
    if max(h, w) < ENLARGE_BELOW:
        up = min(2.0, ENLARGE_BELOW / max(h, w) * 1.3)
        work = cv2.resize(img, (round(w * up), round(h * up)), interpolation=cv2.INTER_CUBIC)
    boxes, scores, labels = RfDetr(threads).find(work, threshold)
    if not len(boxes):
        return []
    tick = on_found(len(boxes)) if on_found else (lambda done: None)
    sam = Sam(threads)
    emb, sc, hw = sam.encode(work)
    raw = []
    for i, (b, s, lab) in enumerate(zip(boxes * sc, scores, labels)):
        masks, ious = sam.outlines(emb, hw, b)
        raw.append(dict(box=b, score=float(s), model_shape=measure.SHAPES[int(lab)],
                        outline=measure.best_outline(masks, ious, b), ellipse=measure.best_ellipse(masks, b)))
        tick(i + 1)
    return measure.build_ends(raw, hw, sc * up)
