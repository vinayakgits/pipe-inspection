# Pipe Inspection: the phone app (Expo)

New inspection → form → camera → the photo is checked → green and red marks.
Tap a mark, say **Correct** or **Wrong**, then close the case or keep it pending.
It uses the same server, records and rules as the website.

## Use it on a phone (Expo Go)

1. Install **Expo Go** on the phone (Play Store / App Store).
2. Phone and PC on the same Wi-Fi. Docker Desktop is running.
3. In the `pipe_inspection` folder:
   `powershell -ExecutionPolicy Bypass -File .\start_all.ps1 -Phone`
4. Scan the QR code in the "phone app" window (Android: from Expo Go; iPhone: with the camera).
5. Sign in. The server address is filled in already.

If the phone cannot connect, allow Node.js in Windows Firewall (ports 8081 and 19150).

`npm run web` opens the same app in a browser.

## An installable app (APK): not made yet

The app needs the server's address, so the server needs a fixed one first.
Set it as `EXPO_PUBLIC_SERVER_URL` in `eas.json`, put your own id in `app.json` in place of
`com.example.pipeinspection`, then run `build:apk` (Expo's build servers, needs an Expo account).

## Files

- `src/app/index.jsx`: the list (Pending, Closed, All)
- `src/app/new.jsx`: the form, the camera and the wait; also changes a pending case
- `src/app/case/[id].jsx`: the result, the answers, closing
- `src/parts/MarkedPhoto.jsx`: the photo with marks: tap, pinch, drag, + and −
- `src/parts/TakePhoto.jsx`: the camera and the gallery
- `src/lib/app.js`: the app's name, the server, the calls
