# OSaka

![The OSaka home screen on a TV: a 4K fireplace film as the wallpaper, the clock with the date and the weather top left, the Inputs, Bookmarks, Wallpaper and Settings buttons top right, and the app row along the bottom with Netflix in focus](docs/media/home-screen.jpg)

OSaka is a home screen for smart TVs. One web UI runs as the launcher on a Google TV and as an app on an LG webOS TV that a background service keeps in front. It puts a row of your own apps, a clock with the weather and a moving wallpaper where the stock home screen was: flowing light drawn by a shader, a star field, your own photos and videos, or 4K films of fireplaces, aquariums, snow and rain. A Python installer finds the TVs on the Wi-Fi, builds both packages and installs them, asking before every change. An Android phone app can do the same with no computer, and then works as the remote. It was built for a Xiaomi Google TV and an LG C5.

## Features

- **One home screen, two TVs.** The same `ui/` folder is the home screen on Google TV, where an Android launcher shows it in a WebView, and on LG webOS, where it is packaged as a web app. Opened in a desktop browser, it runs against sample apps and can be tried with the keyboard.
- **Your apps and nothing else.** The row holds the apps you pin, in your order or by how often you open them. Down opens All apps, sorted by name or by use. Holding OK on an app opens its options: move it, take it off the row, hide it, lock it with a code and, on Google TV, open its app info or uninstall it. HDMI ports and live TV sit under Inputs, never among the apps. A tile uses the TV's own artwork for the app, else a brand mark from Simple Icons, else the app's name on its own colour.
- **Wallpapers.** Four palettes of flowing light drawn by a WebGL fragment shader at 480×270 or less and scaled up, at 24 frames a second, dropping resolution if the TV can't keep up. A drifting star field. 17 filmed scenes in 4K, in four groups: Fireplaces, Aquariums, Christmas and Rain. Your own pictures and videos, slowly panning. On Google TV, the system wallpaper too. A film shows its poster frame at once, and where the TV can run two video players, they cross-fade at the end of the clip so the loop has no visible cut.
- **Clock, weather and a rest screen.** The clock carries the date, the current weather, a three-day forecast and the next sunrise or sunset. When the remote is left alone (30 seconds by default), the apps fade and the clock grows and drifts slowly around the screen. After 20 minutes the screen dims, and the whole layout shifts a fraction every 90 seconds, so nothing stays in one place on an OLED panel. The clock's style, size, colour and position on the rest screen can be changed.
- **Shelves above the row.** With Stremio in focus, a "Continue watching" shelf shows where you left off, once you have signed in with a code on your phone. Netflix, Prime Video, Disney+, Apple TV+ and HBO Max get a "Popular on" shelf from a public catalogue. On LG, the browser's bookmarks get a shelf and a button of their own.
- **Settings.** A sleep timer, night dimming, a daily wallpaper change, wallpaper brightness, a 12 or 24-hour clock, interface sounds, and a code of four arrow presses that locks chosen apps.
- **Remote buttons on Google TV.** An accessibility service sees remote presses whatever app is in front. The Settings button opens OSaka's settings at home and a quick panel over a playing film anywhere else, and other buttons can be taught to open any app. Arrows, OK, Back, Home, volume and power are never taken over.
- **Phone remote.** Both TVs serve a remote page on the home network. Scan the QR code in Settings and the phone gets arrows or a trackpad, typing, volume, power and app shortcuts, plus a TV tab that changes the wallpaper and settings on the TV.
- **Stays the home screen on LG.** webOS can't swap its home screen, so a service running on the TV puts OSaka back whenever LG's home appears or the TV wakes, and renews the Developer Mode session that sideloaded apps depend on. OSaka also keeps LG's screensaver away. Pressing Home twice quickly still reaches LG's home.
- **Installs from a Mac or a phone.** `./install` finds TVs on the local network, builds and installs OSaka, makes it the Home button's target on Google TV and offers to switch off a list of preinstalled apps. `./install undo` puts everything back. The Android phone app carries both packages and installs them over the TV's developer connection, with no computer.

<p>
  <img src="docs/media/wallpaper-picker.jpg" width="49%" alt="The wallpaper picker: the Rain group, with Rainy window in focus and playing across the whole screen behind the row of scenes">
  <img src="docs/media/settings.jpg" width="49%" alt="The settings page over a falling-snow film: sleep timer, wallpaper, night dimming, clock, home screen, lock screen, sounds and app lock">
</p>
<p align="center">
  <img src="docs/media/phone-remote.png" width="240" alt="The phone remote: shortcuts to apps on the row, an arrow ring with OK, and buttons for Back, Home, Settings, volume, play and pause, and typing">
</p>

## Stack

- **Home screen:** plain JavaScript, HTML and CSS, with no framework and no build step. WebGL draws the flowing-light wallpapers and Canvas 2D the stars. Interface sounds are worked out in code with the Web Audio API. The typeface is Bricolage Grotesque.
- **Google TV launcher:** Java against the Android SDK (min SDK 26, target 34). A WebView with a JavaScript bridge, an AccessibilityService for the remote buttons and the quick panel, MediaPlayer on a SurfaceView for the 4K films, SoundPool for the sounds, and a small HTTP server for the phone remote.
- **LG app:** the same UI as a webOS web app, plus a Node.js service that talks to the TV over Luna and over the TV's local WebSocket API, using `ws`.
- **Phone app:** Java with a WebView UI. JSch for the LG's SSH developer connection, adblib for ADB on Google TV.
- **Installer:** Python 3 with only the standard library, the Android SDK build tools, and LG's `@webos-tools/cli`.
- **Online services:** Open-Meteo for the weather, GeoJS to find the town from the connection, Pexels for the films, and the Stremio API for the shelves.

## How it's built

```
ui/        The shared home screen. app.js runs focus, pages and settings; host.js is the only
           file that knows which TV it is on; wallpapers, shelves, weather and sounds each
           have their own file
android/   Google TV launcher: the WebView shell, the remote-button service, the quick panel,
           the phone-remote server and the sound player
webos/     LG app manifest, and the service that runs beside OSaka on the TV
phone/     Android phone app that installs OSaka and works as the remote
tools/     LG's command line tools and the brand-mark builder (npm), and the page that
           ./install phone serves
install    Finds TVs, builds every package and installs them
```

- **One host interface.** `app.js` never calls a platform API. When the page loads, `host.js` picks a host: the Android bridge that `MainActivity` injects, the webOS service bridge, or a stand-in with sample apps for a desktop browser. Each answers the same calls (`apps()`, `launch(id)`, `inputs()`, `settings()` and the rest). Where a host lacks a feature, such as remote buttons on LG, its setting is left out.
- **Android: the page in front, the film behind.** `MainActivity` serves the UI from the APK's assets at `https://osaka.local/` through `shouldInterceptRequest`, along with app artwork that it draws once and keeps on disk. A chosen film is downloaded once, only from the two allowed video libraries, and kept in a cache trimmed at 600 MB. The TV's own video decoder plays it on a SurfaceView behind the transparent WebView, so 4K video never passes through the browser.
- **LG: a watcher service.** The service learns which app is in front from Luna's `getForegroundAppInfo` where the TV allows it, and otherwise from the TV's own remote-control WebSocket on 127.0.0.1, which the TV asks the owner to approve once. The same connection carries the phone remote's key presses. A jump in the service's clock between two ticks means the TV has just woken from standby, and OSaka is put back in front.
- **One remote protocol.** `Remote.java` on Google TV and `service.js` on LG answer the same addresses on port 8686, so one remote page and one phone app drive both TVs. Every command carries a per-TV code, which the QR link includes. A phone on the same Wi-Fi can also ask for the code, and the TV then says on screen that a phone has connected. A command without the code gets a 403.
- **Quick on slow TVs.** The app list is kept from the last run, so the row is drawn before the TV has answered, and it is redrawn only if the fresh list differs. The wallpaper starts a frame later, and anything that needs the network starts 1.5 seconds after that. On Android, once OSaka has been out of sight for a while, the page's timers stop altogether.
- **No Gradle.** `./install build` calls aapt2, javac, d8, zipalign and apksigner directly, packages the LG app with `ares-package`, and stamps one build ID into every package, which is how the phone app knows a TV is behind. The signing key is made on the first build and stays out of the repository. App icons are written as PNG bytes in Python, so no image library is needed.

## Run locally

To try the home screen in a browser, with no TV:

```bash
python3 -m http.server 8765 --directory ui
```

Open http://localhost:8765. The arrow keys move, Enter opens (hold it for an app's options) and Backspace or Escape goes back. The mouse works too. A browser window is rarely 16:9, so the page shows itself inside a 16:9 frame.

To build the packages, you need Python 3, a JDK (11 or later), the Android SDK with its build tools and a platform (from `ANDROID_HOME`, or `~/Library/Android/sdk` by default), and Node.js with npm.

```bash
./install build   # dist/osaka.apk, the LG .ipk, dist/OSaka-LG.zip and dist/osaka-phone.apk
./install         # find the TVs on this Wi-Fi and install on each, asking first
./install undo    # put a TV back the way it was
```

Before the first install:

- **Google TV:** Settings > System > About, press OK on "Android TV OS build" seven times. Then turn on Settings > System > Developer options > USB debugging, and accept the prompt on the TV when the installer connects.
- **LG:** open the Developer Mode app, check that Dev Mode Status is on and turn Key Server on. The installer asks for the passphrase it shows.

`./install xiaomi IP` and `./install lg IP` install on one TV by address. `./install phone` serves a setup page that a phone on the same Wi-Fi can drive. `./install app FILE` puts any `.apk` on the Google TV or `.ipk` on the LG. `dist/OSaka-LG.zip` holds the LG package with plain instructions for installing it from a Windows PC. Pictures and videos dropped into `ui/wallpapers/` appear as "My wallpapers" after the next install, and a town set in `osaka.json` (for example `"city": "Tirana"`) overrides the weather's guess.

## Credits

- **Films:** the filmed wallpapers stream from [Pexels](https://www.pexels.com) under the Pexels License, and the Google TV app's download list also allows [Mixkit](https://mixkit.co) videos, under the Mixkit License. The posters in `ui/posters/` are frames from those videos, used inside the app.
- **Typeface:** Bricolage Grotesque by The Bricolage Grotesque Project Authors, under the SIL Open Font License 1.1.
- **JSch** 2.28.8 (the mwiede fork): Revised BSD licence, with the licences of its JZlib (Revised BSD) and jBCrypt (ISC) parts bundled in the jar under `META-INF/`.
- **adblib** (`com.tananaev.adblib`), copyright Cameron Gutman: BSD 3-Clause licence. The jar carries no licence file, so the upstream text is in `phone/libs/adblib-LICENSE.txt`.
- **QR Code Generator for JavaScript** by Kazuhiko Arase (`ui/js/qr.js`): MIT licence.
- **Brand marks** from Simple Icons, under CC0. The brands belong to their owners.
- **Weather data** from Open-Meteo.

## Licence

Copyright © 2026 Redjon Mezani. All rights reserved. The source is published so it can be read and evaluated. See [LICENSE](LICENSE). The third-party parts listed under Credits keep their own licences.
