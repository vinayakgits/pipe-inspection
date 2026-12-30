# Pipe Inspection App — Plan

Status (2026-12-30): **shape and size are checked, and the Expo phone app works** in the Android emulator.
Not tested yet: the whole flow on a real phone, an iPhone, and a real pipe that is pushed inside.
This is a **separate app**. Everything it needs lives in this one folder and
it does **not depend on** any other folder: the model files and code are
copied here, not pointed to. Nothing is added to the `xeplr-lm-models`
folder. The existing `app/` and `vision_service/` are not changed.

---

## 1. What sir asked for (his words)

1. Mobile App
2. We create an incidence/case report
3. Enter some information using a form like what size we are targetting etc, a normal routine check, we click next
4. It opens camera screen
5. We click a photograph
6. The program circles/squares green all similar, and anamolies as red. The anamolies could be different shape, different size, or same size pushed a little inside so it looks smaller to camera
7. We can click green or red shapes
8. We can mark selection as wrong or correct
9. Once we mark as correct, the case is closed or, it keeps as pending

Sir also said: **no training.**

---

## 2. Folder layout

```
pipe_inspection/
├─ PLAN.md            this file
├─ app/               the xeplr app, made with @xeplr/cli
│  ├─ api/            server, screens, functions, migrations
│  ├─ ui/             web app
│  └─ mobile/         the Expo phone app (README.md inside)
├─ model/             the photo program, in xeplr model format
│  ├─ model.json      what the model is, its inputs and outputs, its steps
│  ├─ model.py        run as: python model.py <step> <job folder>
│  ├─ requirements.txt
│  ├─ lib/            our code, split by job (see section 4)
│  └─ weights/        the model files (copied, see section 5)
├─ test_photos/       a few photos to test with
└─ start_all.ps1      starts the app, tested on this PC (add -Phone to also start the phone app)
```

---

## 3. The model — xeplr format

Same pattern as the xeplr models: one folder, `model.json` + `model.py` +
`requirements.txt`, run as `python model.py <step> <job folder>`, with a
`job.json` in the job folder that names the files.

Steps:

- **predict** — the main step.
  In: `job.json`, the photo.
  Out: `marks.json` (the list of marks; JSON, not xeplr's Parquet, because our own app reads it) + `marked.jpg`,
  and, if asked, one close picture per pipe.
- **draw** — draws the marked photo again after a colour changes. It does not run the AI models.
- **check** — tests that the packages and weight files load. Out: nothing.
- **train** — not used (sir said no training). It stops with the message "training is not used".
- **import** — not needed for now (the weights are already in `weights/`).

Facts to remember:

- In xeplr, `train` and `predict` always exist, so `train` stays as a step that says "not used".
- xeplr model inputs have no photo kind (only column, columns, dataset, choice, number, text).
  So the xeplr app cannot run this model through its own model system.
  The app's server function runs `python model.py predict <job folder>` itself.

---

## 4. How `predict` works (steps inside)

1. **Find each pipe end** — RF-DETR (`shapes_rfdetr.onnx`): a box and a shape
   (round / square / rect) for each end. *Works today in vision_service.*
2. **Outline** — MobileSAM: the exact outline inside each box. *Works today.*
3. **Measure** — OpenCV: outline, shape, visible %. **Built.**
   One clearly 4-cornered whole outline among round pipes counts as a tube (4-corner match 0.80 or more),
   even when the model says round.
4. **Rules** — decide green or red, with a reason. **Built: shape and size.**
   - Expected shape chosen in the form: every pipe that is not that shape → red (added 2026-12-30).
   - No expected shape: not the main (most common) shape of the photo → red.
   - Square against rectangle: seen from the side they look alike, so it is red only when its width/height
     differs 1.4 times or more from the 3 nearest tubes of the main shape. Partly hidden or cut by the
     photo edge: not judged, green, and the reason says so.
     With an expected shape, a tube that is not sure is judged like the tubes of the main shape.
   - No expected shape and no most common shape (a tie): nothing is judged, all green, and the reason says so.
   - Shape is not judged for an end under 20 px (photo made 1024 px long) that differs from the main shape.
   - **Size** (`lib/size.py`): the photo's own size trend is taken out first (near pipes look bigger), then each end
     is compared with the others. Off by the limit or more → red "looks N% smaller / bigger than the others".
     The limit is chosen in the form: 10% (default, our choice), 15%, 20% or off. In a photo where sizes vary a lot
     by themselves, the limit goes up on its own.
   - Pushed inside: looks smaller → red. From one photo it cannot be told apart from a truly smaller pipe, so the
     reason says both.
   - Size is not judged for a partly hidden end. With too few whole pipes, or many different sizes, it is not
     checked at all, and the result says so.
   - Target size (mm) is only used to say a size in mm in the reason. It does not decide the colour: one photo has no scale.
   - Everything else → green.
5. **Draw** — circle for round, square for tubes, green or red, a number on
   each. **Built.**

Code in `model/lib/`:

- `detect.py` — RF-DETR + MobileSAM (adapted from `vision_service/detectors/trained_rfdetr.py` and `sam_onnx.py`)
- `measure.py` — outline, size, visible % (adapted from `vision_service/core/visibility.py`, `shape.py`, `cleanup.py`)
- `protocol.py` — xeplr's log / success / fail lines (copied from `xeplr-lm-models`)
- `rules.py` — green / red rules (new)
- `size.py` — the size check (new)
- `draw.py` — green / red drawing (new)

Not taken: `server.py`, `pretrained_sam.py`, `counter.py`, `categories.py`,
`blur.py` — they are for counting, not for this app.
`shape.py`'s `neighbour_vote` is **not** used: it changes an odd shape to its
neighbours' shape, which would hide the anomaly sir wants found.
`visibility.py`'s `cap_by_neighbours` is also not used: it calls a tube with odd proportions "partly hidden".

---

## 5. Files copied from `vision_counter/`

Weights — **copied 2026-12-30** (checked: the copy of `shapes_rfdetr.onnx` is byte-identical to the original).

- `vision_service/models/trained/shapes_rfdetr.onnx` + `.json` → `model/weights/`
- `vision_service/models/pretrained/mobile_sam_image_encoder.onnx` → `model/weights/`
- `vision_service/models/pretrained/sam_mask_decoder_multi.onnx` → `model/weights/`
- Code parts listed in section 4 (adapted, not copied whole).
- The 3 `.onnx` files are **not in git** (one is 103 MB, GitHub allows 100). On a new PC, copy them by hand into `model/weights/`.

---

## 6. The app

Made with `@xeplr/cli` 0.15.0. Own databases (`pipe_inspection_...`) in the Docker Postgres on port 5433.
Own ports: website 19150, sign-in 19151, API 19152. The website uses only ready xeplr parts. The phone app has its own pages (user's go-ahead,
2026-12-30), because xeplr has no photo with marks that can be tapped. Both use the same server, records and rules.

**Tables**

- **pipe_cases** — case name, location, expected shape, target size, notes, photo, marked photo, status, who, when.
- **pipe_marks** — case, pipe number, shape, colour, the program's first colour, reason, answer (Correct / Wrong), who, when.

**Phone app** (`app/mobile/`)

1. List: Pending / Closed / All, **+ New inspection**.
2. Form → **Next** → the camera opens → Take photo (or Gallery) → Use this photo → the program checks it.
3. Result: the photo with green and red marks. **Tap a mark** → the reason, **Wrong** / **Correct**. Pinch, drag, + and −.
   "Check the red pipes one by one" goes to each red by itself.
4. **Keep pending**, or **Correct, close case**: it asks first, and saves the reds not answered yet as correct.

**Website screens**

1. List of cases → new case.
2. Form (step 1, Details) → **Next** → photo (step 2; the field asks the phone for its back camera) → **Save**.
3. Result: marked photo, and the list of pipes under it (user chose "List under photo", 2026-12-30).
4. Tap a pipe in the list → large picture of it, the reason, **Correct** / **Wrong**.

**Rules built (user said yes 2026-12-30; sir has not confirmed yet)**

- **Expected shape is checked**: other shapes are red. When most pipes in the photo are another shape, a warning
  shows at the top. Changing the expected shape checks the photo again and clears the answers.
- Every red pipe must be answered. The button **All reds are correct** answers all the open reds together. Greens are only looked over; the wrong ones are opened and marked Wrong.
- **Wrong** flips the colour. The program's first colour is kept.
- The case stays Pending until the person presses "I checked all, close case". A closed case cannot be changed or deleted.
- Changing the expected shape or the size limit checks the photo again and clears the answers.
- Target size does not decide the colour (section 4).

**Where the code is**: `app/api/functions/pipeModel.js` (runs the model, one photo at a time),
`app/api/screens/pipe_case/`, `app/api/screens/pipe_mark/`.

---

## 7. Not confirmed yet

- **Real phone**: opened on the user's Android phone; camera, checking and closing are not confirmed there yet. iPhone: not tested at all.
- **A real pushed-inside or slightly smaller pipe**: no such photo. **5 to 10 real photos are needed**, with the odd pipes known.
- **Other users**: only the Super Admin was tested, not people with fewer rights.
- **An installable APK**: not made. The server needs a fixed address first.

---

## 8. Questions for sir

1. Are the rules in section 6 right (answer all reds, look over greens, then close; Wrong flips the colour)?
2. If the program misses a pipe, can the person add it by hand? (Not built.)
3. Is it right that every pipe that is not the "expected shape" is red? (Built 2026-12-30, user's go-ahead.)
4. Are the form fields right: case name, location, expected shape, target size, notes?
5. Size: is 10% the right limit? (Our choice, he can change it in the form.) Must the target size in mm decide the colour?
   That needs something of known size in the photo.

---

## 9. Order of work

1. This plan — **done**
2. `model/` — **done**: shape (section 10) and size (section 13)
3. `app/` — **done**: website and phone app (section 6)
4. Connect app → model — **done**, tested in a browser and the Android emulator. **Test on a real phone — not done**
5. Sir's answers (section 8), and real photos with odd sizes

---

## 10. Test results of `model/` (2026-12-30, shape only)

How to run: `.venv\Scripts\python.exe model\model.py predict <job folder>`
(Python 3.14 venv in this folder, packages from `model/requirements.txt`).
Marked pictures: `test_photos/results/`.

**Real photos with odd shapes (2)**

- Mixed stack: 3 round pipes among square tubes → all 3 red, no false red.
- Blue PVC with square tubes at the left edge: 2 square tubes red, no false red. **The other square tubes there
  were not found at all** (small, dark, some cut by the photo edge).

**Real photos where every end has the same shape (6)**

- Blue steel 56 found (hand count 56), silver steel 27 found (**hand count 29, so 2 missed**), banner 114,
  mixed-size round 33, square stack 32: 0 red.
- Rectangle stack: 137 found, 1 false red. (Before the side-view rule: 48 false reds here, 5 in the square stack.)

**24 random photos from our dataset, one shape per photo**

- 12 round photos, 654 ends: 1 red. 12 tube photos, 719 ends: 5 reds, in 4 photos.
- These photos are from the same dataset the model was trained and checked with (4 are from a source it was
  not trained on), so new photos can do worse.

**Pasted photos (made by us, not real):** a square put among round pipes and a rectangle put among
squares → both red.

**Known limits**

- A pipe end the model does not find gets no mark, so an odd one can be missed.
- The limits 0.80 and 1.4 were chosen while looking at the 8 photos above; they are not proven on many odd shapes.
  We have only 2 real photos with odd shapes. **More are needed.**
- A rectangle less than 1.4 times off from the squares next to it stays green.
- Different size and pushed inside were not checked in these tests. See section 13.

---

## 11. Test results of `app/` (2026-12-30)

Tested with Chrome at phone size (390 x 844) and computer size, signed in as Super Admin.

- Whole flow works: form → photo → result → Correct / Wrong → close. From Save to the result took about 21 s (one photo).
- Wrong flips the colour both ways, and the marked photo is drawn again.
- Close does not work while a red pipe has no answer.
- No photo, a broken file, and a photo with no pipes each give a clear message. Changing the photo then works.
- The server refuses: changing or deleting a closed case, closing twice, editing a pipe other than with Correct / Wrong.
- The website builds. The xeplr pages check gives only its 6 standard "web only" warnings.

**Expected shape (added later on 2026-12-30)**

- Found by the user: square expected with round pipes in the photo (and the other way round) was all green.
- The user's 3 pending cases, checked again: 91 of 91, 55 of 55 and 33 of 33 red.
- With no expected shape, the colours on 12 saved results are the same as before.
- Rectangle stack with square expected: 136 of 137 red. Square stack with rectangle expected: 32 of 32 red.
- Tested in the browser: warning, All reds are correct (an earlier Wrong answer stays), changing the shape checks again,
  a closed case refuses the button.
- Limit: square tubes seen from the side can look like rectangles. If most look so, a right stack can become red.

---

## 12. Test on 10 internet photos (2026-12-30)

Free-licence photos (`test_photos/internet/`, not in git; who made them: `sources.json`). All show round pipes, and
"round" was the expected shape, so every end should be green. No square-tube photo was found.

- 1202 ends marked: 1194 green, **8 false red**. All 8 are in one photo taken far from the side (`black_stack`).
- Missed ends: many of the smallest pipes in `two_sizes` (over 700 small ends in one photo), some in `black_stack`,
  one big pipe in `yard_floor`, and some cut at the photo edge. Not counted by hand.
- Time: 4 to 26 s a photo, 88 s for the one with 747 marks (two photos were run at the same time).

**Can size be checked? (the first trial; the built check works in another way, see section 13)** Each whole end was compared with its nearest ends.

- Front photos: pipes made smaller by us in 2 photos: 5% measured 3-4%, 10% measured 9-10%, 15% measured 12-15%,
  20% measured 18%, 30% measured 30% (8 pipes, pasted, not real).
- False alarms where the pipes look the same size, limit 10%: 0 of 43, 0 of 16, 4 of 47, 2 of 23, 9 of 177.
  Limit 15%: 0 in all five.
- Strong side view or very mixed sizes (`concrete`, `black_white_pvc`): many alarms, size cannot be judged this way.
- The same pasted test on 2 side-view photos was not valid (the program outlined the pasted black ring).
- Not tested: a real pushed-inside pipe.

---

## 13. Test of the size check (2026-12-30, limit 10%)

**Real photos**

- `banner` (114 ends): 11 red, and by eye they really are other sizes. Blue PVC: 1 really bigger pipe red.
- Rectangle stack: 4 red of 137, at least 2 of them false. `black_stack` (far side view): 5 red, probably all false.
- No size red in 7 other photos where the pipes look the same.
- Size not checked, and the result says so: `mix`, `yard_floor`, `plugged`, `black_white_pvc`, `two_sizes` (many different
  sizes), `set_back` (too few whole pipes).

**Stacks drawn by us in 3D (not real)**

- Camera 1 m away: pipes pushed in 10, 20, 30, 40 cm → red. 5 cm → green. 60 cm → not found at all.
- Camera 2 m away: 20, 30, 40, 60 cm → red. 10 cm → green.
- From the side: only 10 cm was caught, deeper ones are hidden.
- Pipes 15 to 30% smaller → red. 5 to 10% smaller → green.

So: stand close and straight in front. A small push seen from far away cannot be caught this way.

---

## 14. Test of the phone app (2026-12-30)

- **Android emulator** (Expo Go 58): sign in, form, camera permission, camera, gallery, upload, a photo with no pipes, a photo
  with 114 pipes, tapping red and green, Correct / Wrong, going to the next red, drag, + and −, closing, the closed case. All work.
- Found and fixed there: the photo upload failed on Android (it worked in the browser).
- **The user's own Android phone**: the app opens and signs in. The form was squeezed when the keyboard opened (that phone shrinks
  the page by itself, and the app did it a second time). Fixed in `src/parts/AboveKeyboard.jsx`, tested in the emulator both ways.
- **Chrome at phone size**: the same, and two-finger pinch.
- **Over Wi-Fi**: `start_all.ps1 -Phone` starts all four parts, and the user's phone opened the app this way.
- **Website after the size change**: the whole flow works, it builds, and the pages check has no new warnings.
  In one run right after a fresh start the typed case name was lost. It did not happen again in 5 more tries; the cause is not proven.
