# Pipe Inspection

A mobile + web app that marks the pipe ends in a photo: **green** when they are all
similar, **red** for the ends that are the wrong **shape** or look a different **size**.
Built for a routine stock check of stacked pipes and tubes, photographed straight at the ends.

It is already trained — it learns nothing from your photos (**no training**).

![Example result: 134 ends found, 131 green, 3 red](docs/example-result.jpg)

*Example: 134 ends found — 131 green, 3 red. The two square tubes on the left and the
one oversized pipe at the top are marked red; everything else is green.*

---

## ⚠️ First: get the model weights (not in git)

The three model files are too big for GitHub, so they live in the **Release**, not the repo.
After cloning, download them and copy them into `model/weights/`:

1. Open the [latest Release](../../releases/latest).
2. Download all three `.onnx` files:
   - `shapes_rfdetr.onnx`
   - `mobile_sam_image_encoder.onnx`
   - `sam_mask_decoder_multi.onnx`
3. Put them in **`model/weights/`**.

Without these the model cannot run. (See also `PLAN.md` section 5.)

---

## What it checks

- **Shape** — round, square or rectangle. An end that is not the expected shape (or, if
  none is set, not the most common shape in the photo) turns red.
- **Size** — each end is compared with the others in the same photo. Off by the limit
  (10% by default) or more turns red. A pipe **pushed inside** looks smaller, so it shows
  as red too — from one photo it cannot be told apart from a genuinely smaller pipe.
- Every mark is **numbered and tappable**: tap it to see the reason and mark it
  **Correct** or **Wrong**.

## How it works

1. **RF-DETR** finds each pipe end and its shape.
2. **MobileSAM** outlines the exact rim inside each box.
3. **OpenCV** measures the outline, shape and visible %.
4. **Rules** decide green or red, with a reason.
5. The photo is drawn again with a circle (round) or square (tube) per end.

Full detail: `PLAN.md` section 4.

## Repo layout

```
pipe_inspection/
├─ app/            the xeplr app
│  ├─ api/         server, screens, functions, migrations
│  ├─ ui/          web app
│  └─ mobile/      the Expo phone app
├─ model/          the photo program (xeplr model format)
│  ├─ model.py     run as: python model.py <step> <job folder>
│  ├─ lib/         detect, measure, rules, size, draw
│  └─ weights/     the .onnx files (download from the Release)
├─ test_photos/    a few photos to test with
├─ PLAN.md         the full plan, tests and limits
└─ start_all.ps1   starts the app on Windows (-Phone also starts the phone app)
```

## Setup

- **Python 3.12–3.14** — make a venv and install `model/requirements.txt`.
- **Node.js** — for the app (`app/api`, `app/ui`, `app/mobile`).
- **PostgreSQL** on port **5433** (a Docker container is used in development).
- **Redis** — for sign-in sessions.
- Copy **`app/api/development.env.example`** → `app/api/development.env` and fill it in
  (database login, secrets, the super-admin account). The real `development.env` is never
  committed.

## Run the app

```powershell
.\start_all.ps1          # web app + api + sign-in
.\start_all.ps1 -Phone   # also starts the Expo phone app
```

Ports: web **19150**, sign-in **19151**, API **19152**.

## Run the model on its own

Make a job folder with a photo and a `job.json`:

```json
{ "files": { "photo": "photo.jpg", "output": "marks.json", "marked": "marked.jpg" },
  "settings": { "threshold": 0.6, "expected": "round", "sizeLimit": 10 } }
```

Then:

```powershell
.\.venv\Scripts\python.exe model\model.py predict <job folder>
```

It writes `marks.json` (every end, its shape, colour and reason) and `marked.jpg`.
`expected` is `round`, `square` or `rect` (leave it out to use the most common shape);
`sizeLimit` is the % that counts as red (leave it out to skip the size check).

## Limitations

- An end the model does not find gets **no mark**, so an odd one can be missed.
- The size check needs a **close, straight-on** photo. A small push seen from far away or
  from the side is missed.
- **Pushed inside vs. genuinely smaller** cannot be told apart from a single photo.
- Size is not judged for ends cut by the photo edge, partly hidden, or very small.

More test results and limits: `PLAN.md` sections 10–14.

## Status

Works in the browser and the Android emulator. Not yet confirmed end-to-end on a real
phone, and not tested on iPhone. See `PLAN.md` section 7.
