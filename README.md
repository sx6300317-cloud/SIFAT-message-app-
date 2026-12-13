# Sifat XR

Floating windows over your real room, for a phone inside a VR headset.

## Android app
Download: https://github.com/sx6300317-cloud/SIFAT-message-app-/releases/latest/download/SifatXR.apk
GitHub builds a new one after every change. Uninstall the old app before installing a newer one.

## Put it online (one time)
The camera only works on an `https` address, so use GitHub Pages:

1. On GitHub open this repository → **Settings** → **Pages**.
2. Under **Build and deployment** choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
3. Wait a minute or two, then open https://sx6300317-cloud.github.io/SIFAT-message-app-/ in Chrome on your phone.

## Use it
1. Open the app and allow the camera. It starts in **Full screen** (one view).
2. Tap **VR mode** at the top for the two-lens view, then put the phone in the headset.
   **✕** returns to full screen and **⚙** opens Settings. The headset must not cover the back camera.
3. Hold your hand in front of the camera.

| Action | Hands | Controller |
|---|---|---|
| Click | pinch thumb and finger | look at it, press |
| Move a window | pinch it and drag | press its title bar, turn head, press again |
| Resize | pinch it with both hands and stretch | **+** / **−** |
| Nearer / farther | pinch and move your hand toward you or away | |
| Type | flick one finger down over a key, or pinch it | look at the key, press |
| Close | pinch **✕** | back button |

**World:** open **3D** and press **🌍 World** to swap your room for a 360° photo. Press again for the next
one, and after the last one your room returns. **👁 Peek** shows the room at any time. It does not map
your room, so do not walk while you are in it. Photos from [Poly Haven](https://polyhaven.com) (CC0).

**Full screen** is one view you can touch. Use it to set things up.

## Controller
Pair the mini VR controller in your phone's Bluetooth settings. These controllers have several modes
(game, mouse, music); try **game** mode first. Press a button and its number or name appears at the
bottom of the view. A real Bluetooth keyboard types straight into the selected box.
Music/volume mode does not work: web pages cannot read those buttons.

## YouTube and the web
* Paste a video link and press **Go**. To search by words, add a free
  [YouTube Data API key](https://console.cloud.google.com/apis/library/youtube.googleapis.com) in Settings.
  The key is stored only on your phone. Never put it in this repository.
* **Search** reads Wikipedia and works fully with hands and controller.
* **Web** shows Google or a site inside a window. Many sites refuse this. In VR you can scroll the page
  but not click links inside it; use **Open in Chrome** or full-screen mode for that.

## 3D models
Open **3D**, tap **📁 Model** on the phone screen and choose a `.glb` file (without Draco compression).

## Code
Plain HTML and JavaScript, no build step. Hand tracking is Google MediaPipe and 3D is three.js,
both downloaded when the app runs. Tests: `node --test tests/`
