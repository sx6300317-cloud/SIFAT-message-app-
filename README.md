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

## Apps
The launcher shows **YouTube, TikTok, Facebook, Google**, Games, 3D, Search and Settings. In the browser window use
**⏮ Prev / ⏭ Next** to move between Shorts and Reels. TikTok and Facebook may ask you to sign in or open their app;
the app cannot open other apps, so use their website.

## Drawing in the air
Open **Draw** in the app list, pick a colour and pinch in empty space to draw. Lines stay where you drew them in the room; move your hand nearer or farther to draw in depth. Undo and Clear are in the Draw window.

## Phone apps and Theater
The **📱 My apps** tile (and the 📱 button in the bottom bar) lists apps from your phone; add them to your home with ＋. Opening one leaves the VR view, because Android cannot show another app inside this one.
The **🎭 Theater** button on a video window turns the room dark and makes that video one big screen. Only a small Home bar is left; look down to show the dot, hold still for 3 seconds and the dot goes away.

## Your view
Windows sit about 1.5 m away and are not huge, like in a headset. Open a second window and it appears beside the first;
turn your head to look at it.

Windows are see-through, so your real hand and the room show behind them. **⚙ Window solidness** changes
how much. If the room looks too close, lower **Camera zoom**.

**Look to click:** keep the centre dot on a button and a ring fills; when it is full, it clicks. Move your
head before the next click. Turn it off in **⚙** if it clicks when you do not want it to.

## Controller
Pair the mini VR controller in your phone's Bluetooth settings. These controllers have several modes
(game, mouse, music); try **game** mode first. Press a button and its number or name appears at the
bottom of the view. A real Bluetooth keyboard types straight into the selected box.
Music/volume mode does not work: web pages cannot read those buttons.

## YouTube and Google
In the Android app, **▶ YouTube** and **🌐 Google** open a real browser window, so videos play and links
work. Pinch to click, pinch and drag to scroll, **⌨ Type** to type into the page. Move or resize it by its
title bar. (The website version cannot do this; there you paste a video link instead.)

## Games
**🎮 Games**: noughts and crosses, memory pairs, and bubbles you pop with your fingers.

## Animations
Open **◈ 3D**, then **✨ Animation**. The hand moves work only while that window is open.
 one finger makes a blue orb, two fingers a red orb; push your hand forward to throw it.
Punch forward with a fist to smash the wall. Hold two open hands together to charge a beam, then push.
The wall is imaginary; the app does not map your room. Stay clear of furniture and real walls.

## 3D models
Open **3D**, tap **📁 Model** on the phone screen and choose a `.glb` file (without Draco compression). Animations inside the file play automatically.

## Code
Plain HTML and JavaScript, no build step. Hand tracking is Google MediaPipe and 3D is three.js,
both downloaded when the app runs. Tests: `node --test tests/`
