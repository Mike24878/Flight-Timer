# iOS integration research for Flight Timer (home-screen PWA)

Researched 2026-12-13. Each claim gives its source, and each feature gives the iOS or Safari version where it arrived, as the source states it. Primary sources are Apple developer documentation, Apple Support, WebKit blog posts, WebKit Bugzilla and the Foqos source code. Anything labelled **user report** comes from a bug-tracker or forum comment by a non-Apple person. Anything labelled **untested** has no source and must be checked on a device.

Current app state (from `site/app.js`, `site/sw.js` and `site/manifest.webmanifest` on `claude/nifty-keller-hq26xd`):
- `display: "standalone"` and `id: "/"` are set in the manifest.
- Local notifications only: `Notification.requestPermission()` runs when landing chimes are first turned on, and `sw.js` handles `notificationclick`. There is no Push subscription yet; that is workstream 13.
- Screen Wake Lock: `navigator.wakeLock.request('screen')` runs behind the `xWake` button.
- Noise: an `AudioContext` graph is routed through `MediaStreamDestination` into an `<audio>` element, so the Media Session "Now Playing" countdown appears on the lock screen.
- Foqos: profile links `https://foqos.app/profile/<uuid>` are opened with a synthetic `<a target="_blank">` click. When a session ends, an "Unblock apps" link bar shows (`fqBar`).

---

## 1. Version summary

| Feature | Home-screen web app on iPhone | Arrived in | Source |
|---|---|---|---|
| Web Push (Push API + Notifications API) | Yes, home-screen web apps only | iOS/iPadOS 16.4 | WebKit blog 13878; Apple "Sending web push notifications" |
| Badging API (`setAppBadge`) | Yes | iOS/iPadOS 16.4 | WebKit blog 13966; Apple doc |
| Manifest `id` member | Yes | iOS/iPadOS 16.4 | WebKit blog 13966 |
| Declarative Web Push | Yes, home-screen web apps | iOS/iPadOS 18.4 | WebKit blog 16574 (Safari 18.4), 16535 |
| Screen Wake Lock in Safari tabs | Yes | Safari 16.4 / iOS 16.4 | WebKit blog 13878 |
| Screen Wake Lock in home-screen web apps | Broken until 18.4 | iOS/iPadOS 18.4 | WebKit blog 16574; bug 254545 |
| Media Session API | Yes, with bugs in standalone mode | Safari 15 (iOS 15) | Safari 15 release notes; bug 261858 |
| `<audio>` keeps playing when a standalone app is backgrounded | Yes, with regressions | iOS 15.4 | bug 198277 |
| Storage quota and eviction policy (persist() heuristic) | Same quota as Safari | Safari 17 / iOS 17 | WebKit blog 14403 |
| Any site added to the Home Screen opens as a web app | Yes, zero installability requirements | iOS/iPadOS 26 | WebKit blog 17333 |
| Periodic Background Sync | No. WebKit: "We oppose this feature and will not implement it." | — | bug 204117 (WONTFIX, 2019) |
| Live Activities (ActivityKit) | No, native only | iOS 16.1 for native apps | Apple ActivityKit docs |
| Screen Time APIs (FamilyControls, ManagedSettings, DeviceActivity) | No, native only, need an entitlement | iOS 15; individual authorization iOS 16 | Apple docs |

---

## 2. Web Push on iOS/iPadOS 16.4+

### Requirements
- **Home-screen web app only.** "Add web push to Home Screen web apps in iOS 16.4 or later and Webpages in Safari 16 for macOS 13 or later." ([Apple: Sending web push notifications in web apps and browsers][apple-webpush])
- **Manifest display.** When iOS 16.4 shipped, the manifest's `display` had to be `standalone` or `fullscreen`; otherwise the site was saved as a bookmark ([WebKit 13878][wk-13878], 2023-02-16). From iOS 26, "By default, every website added to the Home Screen opens as a web app" and "there are now zero requirements for 'installability'". Users can still turn off "Open as Web App" ([WebKit 17333][wk-17333], 2025-09-15). Flight Timer already sets `display: standalone`.
- **User gesture.** Permission can be requested only "in response to direct user interaction" ([WebKit 13878][wk-13878]). Apple's doc is more specific: "When the user completes the gesture, call the push subscription method immediately from the gesture's event handler code." ([Apple][apple-webpush]). "Requesting a push subscription requires an explicit user gesture." ([Meet Web Push, WebKit 12945][wk-12945], 2022-06-07)
  - Action for the app: call `registration.pushManager.subscribe({userVisibleOnly:true, applicationServerKey})` synchronously inside the tap handler of an "Alerts" button. Do not call it after an `await` on another network call, and not on page load. The current `Notification.requestPermission()` call should also sit directly in a tap handler. **Untested:** whether today's call site counts as a gesture; check on a device.
- **No Apple Developer account needed.** You need a VAPID key pair; the push endpoints are under `https://*.push.apple.com` ([Apple][apple-webpush]).
- **Server limits (Apple doc):** payload at most 4 KB (`PayloadTooLarge`). The `TTL` header is required (`BadTtl`); the service stores messages "for 30 days or fewer", and "the number of notifications the push services stores while the device is offline is limited". `Urgency: high` asks for immediate delivery. `Topic` (at most 32 base64url characters) coalesces notifications. Don't refresh the VAPID JWT more than once an hour, and its expiry must be at most one day ahead. 410 means the subscription has expired; delete it. 429 means too many requests to one device ([Apple][apple-webpush]).

### Silent push: not allowed
- "Safari doesn't support invisible push notifications. Present push notifications to the user immediately after your service worker receives them. If you don't, Safari revokes the push notification permission for your site." ([Apple][apple-webpush])
- "The Web Push API is not an invitation for silent background runtime." "Violations of the `userVisibleOnly` promise will result in a push subscription being revoked." ([WebKit 12945][wk-12945])
- So you cannot push silent position updates to refresh state or a badge. Every push must show a notification. For Flight Timer, push only meaningful events: takeoff, 30 minutes to go, landed.

### When the app isn't opened for a while
- ITP deletes the website data, including service worker registrations, of sites you haven't used in a while. "ITP deletes all website data for websites you haven't visited in a while. This includes service worker registrations." "ITP removing a service worker registration would render the push subscription useless." ([Meet Declarative Web Push, WebKit 16535][wk-16535], 2025-03-27)
- Home-screen web apps have their own usage clock: "Web applications added to the home screen are not part of Safari and thus have their own counter of days of use." ([WebKit 10218][wk-10218], 2020-03-24, iOS 13.4). That post set the cap at seven days of use without interaction. The 2023 storage post says only "has not been interacted with by the user for some time" ([WebKit 14403][wk-14403]). No current official number was found.
- Practical effect: classic (service-worker) push can stop silently if the owner doesn't open the PWA for a long stretch. Declarative Web Push is built to survive this (below). The server should treat HTTP 410 as "subscription gone" and prompt a re-subscribe on the next open.

### Reliability and Focus
- Notifications from home-screen web apps "work exactly like notifications from other apps" ([WebKit 13966][wk-13966]). They appear on the Lock Screen, in Notification Center and on a paired Apple Watch, and they respect Focus ([WebKit 13878][wk-13878]). If the owner studies in a Focus mode, a landing alert can be silenced unless Flight Timer is allowed in that Focus.
- No published per-app push budget was found. Apple documents only the per-device 429 throttle and offline storage limits.

### Declarative Web Push (iOS/iPadOS 18.4)
- Confirmed: "Declarative Web Push is now available on iOS and iPadOS 18.4 for web apps added to the Home Screen." ([WebKit Features in Safari 18.4][wk-16574], 2025-03-31). The announcement says it can be tested "on iOS 18.4, iPadOS 18.4, and on the macOS 15.5 beta" ([WebKit 16535][wk-16535]).
- Payload: JSON with `"web_push": 8030` (the opt-in value). It contains a `notification` dictionary with a required non-empty `title`, optional `body`, `lang`, `dir`, `silent` and other `NotificationOptions`, a required `navigate` URL opened on tap, and optional `app_badge` ([WebKit 16535][wk-16535]).
- It needs no service worker: `window.pushManager.subscribe()` is exposed, and removing a service worker "will not affect the associated push subscription" ([WebKit 16535][wk-16535]).
- If a service worker exists, its `push` event can replace the "proposed notification". If it fails to show one in time, the declarative one is shown as a fallback. Because a notification is always shown, "browsers don't have to apply their 'silent push penalties'" ([WebKit 16535][wk-16535]).
- For Flight Timer: send declarative payloads to iOS 18.4+ subscribers (feature-detect `'pushManager' in window`) and classic payloads to others. This removes the two main iOS failure modes: revocation after a missed `showNotification`, and ITP deleting the service worker.

---

## 3. Live Activities and lock-screen options

### Can a PWA create a Live Activity? No.
- ActivityKit is a native framework (availability iOS 16.1+, iPadOS 16.1+). "In your app, use ActivityKit to configure, start, update, and end the Live Activity, and create the user interface of your Live Activities with a widget extension, WidgetKit, and SwiftUI." Remote updates use "ActivityKit push notifications" from your server ([Apple ActivityKit][apple-activitykit]).
- A widget extension and ActivityKit exist only inside an app bundle. No WebKit API exposes them, and no WebKit post lists Live Activities for web apps. A PWA cannot start one. Web Push notifications are ordinary notifications, not Live Activities.

### Realistic alternatives, best first
1. **What the app already does: Media Session "Now Playing".** While the noise track plays, the lock screen and Control Center show the flight countdown (`mediaState()` in `app.js`). Media Session is available from Safari 15 ([Safari 15 release notes][apple-sf15]). Limits: it only shows while audio plays, and standalone-mode bugs exist (section 6).
2. **Web Push milestones** (section 2): takeoff, "30 min to landing", "landed — session complete". Use the `Topic` header so a newer ETA replaces a stale one waiting in the push service queue ([Apple][apple-webpush]). **Untested:** whether a notification `tag` replaces an earlier notification on the iOS lock screen.
3. **Badge as a countdown:** `navigator.setAppBadge(minutesLeft)` "while the app is in the foreground or handling push events in the background" ([WebKit 13878][wk-13878]). Permission is "automatically granted" for home-screen apps ([WebKit 13966][wk-13966]). The badge cannot tick on its own in the background, because that would need silent push. It is useful only as "N minutes left at last push".
4. **A tiny native wrapper app (sideloaded with Xcode on the owner's own iPhone, or TestFlight).** This is the only way to get a real Live Activity or Dynamic Island countdown. The wrapper starts an `Activity` from the PWA's state and receives ActivityKit pushes from the existing server (Apple doc above). Widget timelines can count down without reloading ("Displaying dynamic dates") ([Apple WidgetKit: Keeping a widget up to date][apple-widget]). Cost: Swift work plus Apple code-signing and distribution for a personal build (not researched here).
5. **App Clip: not a fit.** App Clips can include a widget extension to offer Live Activities. But an App Clip needs a full App Store app with the same functionality ("the full app must include the same functionality as the App Clip"), cannot do background activity, and has size limits (15 MB for iOS 16 and earlier, up to 100 MB under conditions) ([Apple: Choosing the right functionality for your App Clip][apple-appclip]).
6. **Scriptable home-screen widget (no native code to ship).** Scriptable (free, iOS 17+, by Simon B. Støvring) lets you "Build interactive Home Screen widgets with buttons and switches to run actions" in JavaScript ([App Store][scriptable]). A widget script could fetch a small JSON endpoint from the Flight Timer server, such as `/api/session/<id>` with ETA and phase. Refresh is limited by WidgetKit's budget: "typically includes from 40 to 70 refreshes … roughly … every 15 to 60 minutes" ([Apple WidgetKit][apple-widget]), so it is coarse. **Untested:** whether Scriptable widgets can show a self-updating countdown (WidgetKit dynamic dates).
7. **Shortcuts (untested idea, no source):** a Shortcut could fetch the server's session JSON and show or speak the ETA. It is pull-only, so it is low value compared with 1–3.

---

## 4. Opening Shortcuts and app URLs from the PWA

### Shortcuts URL scheme (Apple Support)
- `shortcuts://run-shortcut?name=[name]&input=[input]&text=[text]`. `input` is text or `clipboard`; `text` is used only when `input=text`. The examples encode spaces as `%20`, for example `shortcuts://run-shortcut?name=Lookup%20Goetta&input=text&text=goetta%20is%20great` ([Apple Support: Run a shortcut from a URL][apple-sc-url]).
- x-callback-url: `shortcuts://x-callback-url/run-shortcut?name=…&input=text&text=…&x-success=…&x-cancel=…&x-error=…`. On success, a `result` parameter with the shortcut's text output is appended to `x-success`; `x-error` gets `errorMessage`; `x-cancel` gets no output ([Apple Support: Use x-callback-url][apple-xcb]).

### Can a standalone PWA open custom schemes?
- **No primary source found.** Neither Apple nor WebKit documents whether `shortcuts://` (or any custom scheme) opens from a home-screen web app. **Untested:** verify on the owner's iPhone with a plain `<a href="shortcuts://run-shortcut?name=Test">` tapped by the user (not via `location.href` in a timer).
- Known behaviour differences between standalone mode and Safari:
  - External (out-of-scope) links from home-screen web apps open in an in-app web view with an "open in Safari" button ([bug 247270][wk-b247270], RESOLVED MOVED, iOS 16; tracked in Apple's internal system).
  - Returning to the home-screen web app from an external URL (OAuth-style redirects, so also `x-success`) historically went to Safari instead. The bug was closed in 2022 with "should now be fixed in shipping software", but no version is named ([bug 187198][wk-b187198]). **Untested:** where an `x-success=https://flight-timer…/` callback lands. Expect Safari or the in-app view, not the PWA.
  - There is no documented way to open an installed PWA from a URL or Shortcut. An Apple Developer Forums question went unanswered as of Nov 2024 ([forum 762073][apple-forum-762073]). A `webapp://` scheme was reported to work in the iOS 26 beta and to fail with "address is invalid" by April 2026 (**user report**, [Glide community][glide]). Do not rely on it.
- Universal links (such as Foqos's `https://foqos.app/profile/…`): Apple's TN3155 says a tapped universal link "opens directly within the app when the app is installed". Typed URLs never open the app, and links on the same domain as the current page stay in the browser ([TN3155][apple-tn3155]). It does not cover web views or home-screen web apps. Since out-of-scope links from a PWA open in an in-app web view (bug 247270, whose reporter says "the same happens with universal links"), **the Foqos hand-off from the PWA must be verified on a device**.

---

## 5. Foqos

### What it is
- "Free, open-source iPhone app blocker with NFC and QR code unlocking." It uses "Apple's Screen Time API to block distracting apps and websites" ([GitHub awaseem/foqos README][foqos-gh], MIT licence, © 2024 Ali Waseem; read at commit `c31de2d`, 2026-12-05).
- App Store: "Foqos - Tap to Block", subtitle "Physical App Blocker", Productivity, free, requires iOS 17.6+, iPhone only, version 2.5.2 (Nov 16) ([App Store id6736793117][foqos-as]). The listing shows tip in-app purchases ($1.99/$4.99/$9.99). The website says "no subscription and no in-app purchases" ([foqos.app][foqos-web]). The two conflict; the tips are optional donations.
- Features from the README: profiles, NFC (NTAG213 tags), QR codes and barcodes, timers, breaks, pause, "strict unlocks", Live Activities, widgets and App Intents, local-only data.

### Profile links
- Format: `https://foqos.app/profile/<PROFILE_UUID>` ([README][foqos-gh]; built in `Foqos/Models/BlockedProfiles+App.swift`). The app claims the universal link through the `applinks:foqos.app` entitlement (`Foqos/foqos.entitlements`).
- **Behaviour is a toggle** (`NavigationManager.handleLink`, then `HomeView.toggleSessionFromDeeplink`, then `StrategyManager.toggleSessionFromDeeplink`):
  - No active session: starts the profile with the **manual** strategy (`forceStart: true`). The link does not use the profile's own timer strategy.
  - The same profile is active: stops it, unless hard mode (`canStopDuringHardMode`) or `disableBackgroundStops` blocks the stop.
  - A different profile is active: stops it and starts the linked one.
  - Consequence for Flight Timer: opening the link when the owner has already started Foqos by hand **turns blocking off**. The app cannot read Foqos state before opening the link.
- A second path, `https://foqos.app/navigate/<uuid>`, opens the profile picker without toggling (`NavigationManager`).
- No custom URL scheme is registered: no `CFBundleURLTypes` in any `Info.plist` or in the project file. The widget uses `foqos://` only as a fallback URL string. Universal links are the only URL entry point.

### NFC and QR triggers
- Twelve strategies (README table), including NFC or QR start and stop, and "NFC/QR + timer" (the timer ends the session, or a scan ends it early). Strict unlocks: "When a profile has an approved NFC tag, QR code, or barcode configured, other tags and codes cannot stop that profile." Tags hold the profile link. "Scanning a QR code with that link can toggle the profile." ([README][foqos-gh])

### Shortcuts / App Intents: yes
From `Foqos/Intents/*.swift` and `FoqosShortcutsProvider.swift`:

| Shortcuts action (title) | Parameters | Notes |
|---|---|---|
| Start Foqos Profile | Profile; Duration minutes (optional, 15–1440) | With a duration it saves timer data onto the profile and starts the `ShortcutTimerBlockingStrategy`. It does nothing if a session is already active. |
| Stop Foqos Profile | Profile | Fails if the profile has background stops disabled |
| Stop Active Foqos Session | — | Returns Bool |
| Pause Active Foqos Session | — | Pause Timer strategies only |
| Start Foqos Break / End Foqos Break | — | Breaks must be enabled |
| Check if Foqos Session is Active | — | Returns Bool, runs without opening the app |
| Foqos Profile Status | Profile | Returns Bool |
| Get Active Session Info | — | |

Siri phrases are registered automatically (for example, "Start Work in Foqos"). The README documents an NFC personal automation that toggles a profile by combining "Check if Foqos Session is Active" with Start and Stop.

**Best integration for Flight Timer:** a user-made Shortcut "Flight Timer Focus" that receives the minutes to landing as text input and runs `Start Foqos Profile` with that duration (rounded up, clamped to 15–1440). A second Shortcut, "Flight Timer End", runs `Stop Foqos Profile`. The PWA would open `shortcuts://run-shortcut?name=Flight%20Timer%20Focus&input=text&text=<minutes>`. Unlike the profile link, this cannot accidentally toggle blocking off, and Foqos then ends blocking on its own timer even if the PWA is killed. It depends on custom schemes opening from standalone mode, which is **untested** (section 4).

---

## 6. Screen Time APIs: native only
- **FamilyControls:** "You must add the Family Controls capability … Before submitting your app to the App Store, you must request permission to use the entitlement" (`com.apple.developer.family-controls`). Individual (self) authorization: `requestAuthorization(for: .individual)`, iOS/iPadOS 16.0+, approved with Face ID or Touch ID ([Apple FamilyControls][apple-fc]; [requestAuthorization(for:)][apple-fc-auth]).
- **ManagedSettings** (iOS 15.0+): `ManagedSettingsStore` applies restrictions (shields); it works together with FamilyControls and DeviceActivity ([Apple][apple-ms]).
- **DeviceActivity:** schedule-based monitoring through an app extension (`DeviceActivityMonitor`) ([Apple][apple-da]).
- **A PWA can do none of this.** It cannot see or block other apps, read Screen Time usage, or detect whether a Foqos session is active. All it can do is hand off to a native app that holds the entitlement, which is Foqos, by universal link or Shortcut.

---

## 7. Background audio for live ATC streams
- **Backgrounding:** the bug "Audio stops playing when standalone web app is no longer in foreground" (filed against iOS 12) was confirmed fixed by WebKit ("this is indeed fixed") and closed as a duplicate of bug 232909 in May 2022. The thread's final comment puts the change in **iOS 15.4** ([bug 198277][wk-b198277]).
- **Web Audio is different:** in that thread WebKit stated that Web Audio (`AudioContext`) is treated as ambient audio and blocked in the background, which they consider expected ([bug 198277][wk-b198277]). Play ATC through an `<audio>` element (an HLS or MP3 stream URL), not through an `AudioContext`. Flight Timer's noise works around this by routing through `MediaStreamDestination` into `<audio>`. **Untested:** whether a `srcObject` MediaStream keeps playing when the screen is locked, as a URL stream does.
- **Media Session:** shipped in Safari 15 ([release notes][apple-sf15]). Known standalone bug: when a track ends in a backgrounded home-screen app, the next track doesn't start, and the lock-screen prev/play/next controls don't respond even with handlers registered (iOS 16.x–17; [bug 261858][wk-b261858], open, InRadar). Live ATC has no "next track", but play/pause from the lock screen may be unreliable.
- **iOS 26 regressions:**
  - [bug 295518][wk-b295518] (open, P2/Critical, Safari 26): an `<audio>` element plays on first launch, but after the home-screen app is closed and reopened, `play()` resolves with no sound. Still present in iOS 26.1 beta 2. Workaround seen by another developer (**user report**): set `.src` again right before each `play()`.
  - [bug 291892][wk-b291892] (open): `AudioContext` goes silent after the PWA returns from the background (iOS 18 and 26). A user reported it "appears to have been fixed" in iOS 26.2 beta 3 (**user report**).
- **Picture-in-Picture** doesn't work in home-screen web apps ([bug 303885][wk-b303885], open, iOS 26.6 reproduced). This is not relevant for audio-only streams.
- Licensing for ATC streams is covered by the airport-live workstream (LiveATC restricts embedding).

## 8. Screen Wake Lock
- API introduced with iOS/iPadOS 16.4 ([WebKit 13878][wk-13878]).
- **It did not work in home-screen web apps until iOS/iPadOS 18.4.** "The Screen Wake Lock API now also works in Home Screen Web Apps on iOS and iPadOS 18.4." ([WebKit 18.4][wk-16574]; [bug 254545][wk-b254545], reports on 16.4–18.3.1, fixed in 18.4). A December 2025 regression report on iOS 26.1 was withdrawn by its author.
- Re-acquiring the lock in `visibilitychange` failed with `NotAllowedError`, because WebKit required transient user activation. Fixed in WebKit trunk on 2023-04-25; the shipping version is not stated ([bug 255363][wk-b255363]).
- Action: request on a tap. On `visibilitychange` to visible, try to re-request. If that throws, re-request on the next tap and show the `xWake` button as off. On iOS below 18.4 in standalone mode, tell the user the screen may sleep (the existing toast covers this).

## 9. Badging, storage and background sync
- **Badging:** iOS 16.4+. `setAppBadge` and `clearAppBadge` work in the foreground or while handling a push. Permission is automatic, and users control it in Notifications settings ([WebKit 13878][wk-13878], [13966][wk-13966]; [Apple][apple-webpush]).
- **Storage (Safari 17 / iOS 17+):** a home-screen web app "has the same origin quota and overall quota as when it is opened in a browser app". For Safari that is up to 60% of disk per origin. Eviction is LRU under storage pressure or after "some time" without interaction. `navigator.storage.persist()` is granted "based on heuristics like whether the website is opened as a Home Screen Web App" ([WebKit 14403][wk-14403]). Home-screen apps keep their own ITP day counter ([WebKit 10218][wk-10218]).
  - Action: call `navigator.storage.persist()` once (for example after the first completed session) and keep the existing backup/export (`backupData`), because the logbook lives in `localStorage`.
- **Periodic Background Sync and Background Sync:** not supported. WebKit: "We oppose this feature and will not implement it." ([bug 204117][wk-b204117], WONTFIX, 2019). No background polling is possible in a PWA. Server-side cron plus Web Push is the only way to react while the app is closed.

---

## 10. Recommendations for Flight Timer

Good options:
1. **Ship Web Push for saved-flight alerts (workstream 13) with dual payloads.** Send Declarative Web Push (`web_push: 8030`, `navigate` to the flight URL, optional `app_badge` = minutes left) to iOS 18.4+ subscribers, and classic encrypted payloads to others. Every push must show a notification. Set `TTL` to about the time to the event, `Urgency: high` for "landed", and one `Topic` per flight. On 410, drop the subscription.
2. **Subscribe from a tap.** Call `pushManager.subscribe` (or `window.pushManager.subscribe` for declarative) directly in an "Alerts" button handler. Show a "Add to Home Screen first" hint when `navigator.standalone` is false on iOS.
3. **Keep the Media Session lock-screen countdown** as the "Live Activity substitute". Keep `<audio>` as the output and set `.src`/`srcObject` again before each `play()` to dodge the iOS 26 reopen bug (bug 295518).
4. **ATC audio through `<audio>` only** (a stream URL), never Web Audio, so it continues when the screen locks (iOS 15.4+).
5. **Wake Lock:** keep the button and add re-acquire on `visibilitychange` with tap fallback. Note it works in standalone mode only on iOS 18.4+.
6. **Foqos:** warn in the UI that the profile link *toggles*. Opening it while a manual Foqos session is running turns blocking off. Keep the "Unblock apps" bar for the end of a session.
7. **Storage:** call `navigator.storage.persist()` and nudge an occasional export.

Harder options (about 25% more effort, more payoff):
1. **Foqos through Shortcuts instead of the profile link.** Ship two Shortcuts the user installs: "Flight Timer Focus", which runs `Start Foqos Profile` with Duration = minutes to landing from `text` input, and "Flight Timer End", which runs `Stop Foqos Profile`. Open them with `shortcuts://run-shortcut?name=…&input=text&text=<min>`. Blocking then ends on Foqos's own timer even if the PWA dies, and there is no toggle risk. First test on a device that custom schemes open from standalone mode.
2. **Badge countdown via push:** include `app_badge` in milestone pushes (T-60, T-30, T-10, landed) so the icon shows minutes left without opening the app.
3. **Scriptable widget:** publish a read-only `/api/session/<id>.json` from the Worker and a 30-line Scriptable script, giving a home-screen widget with ETA and phase. Refreshes are coarse (about 15–60 minutes, per the WidgetKit budget).
4. **Native shell (only if a true Live Activity matters):** a minimal SwiftUI wrapper with a widget extension and ActivityKit push tokens, sideloaded on the owner's phone. The Worker already knows each flight's phase, so it can send ActivityKit pushes. This is the only path to Dynamic Island or lock-screen live progress.

Do not plan on: Live Activities from the PWA, silent push, periodic background sync, reading Screen Time or Foqos state, opening the PWA from a Shortcut or URL, or Picture-in-Picture in standalone mode.

### On-device test checklist (untested items)
1. `<a href="shortcuts://run-shortcut?name=Test">` tapped in the standalone PWA: does Shortcuts open?
2. Where does an `x-success=https://…` callback land: the PWA, Safari, or the in-app view?
3. Does the `https://foqos.app/profile/<uuid>` tap from the standalone PWA open Foqos directly, or an in-app web view?
4. Does the noise (MediaStream `srcObject` into `<audio>`) keep playing with the screen locked? After the app is reopened on iOS 26?
5. Is the current `Notification.requestPermission()` call accepted as a user gesture?
6. Does a notification `tag` replace the earlier notification on the lock screen?

---

## Sources
[apple-webpush]: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
[apple-activitykit]: https://developer.apple.com/documentation/activitykit
[apple-widget]: https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date
[apple-appclip]: https://developer.apple.com/documentation/appclip/choosing-the-right-functionality-for-your-app-clip
[apple-fc]: https://developer.apple.com/documentation/familycontrols
[apple-fc-auth]: https://developer.apple.com/documentation/familycontrols/authorizationcenter/requestauthorization(for:)
[apple-ms]: https://developer.apple.com/documentation/managedsettings
[apple-da]: https://developer.apple.com/documentation/deviceactivity
[apple-sf15]: https://developer.apple.com/documentation/safari-release-notes/safari-15-release-notes
[apple-sc-url]: https://support.apple.com/guide/shortcuts/apd624386f42/ios
[apple-xcb]: https://support.apple.com/guide/shortcuts/apdcd7f20a6f/
[apple-tn3155]: https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links
[apple-forum-762073]: https://developer.apple.com/forums/thread/762073
[wk-10218]: https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
[wk-12945]: https://webkit.org/blog/12945/meet-web-push/
[wk-13878]: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
[wk-13966]: https://webkit.org/blog/13966/webkit-features-in-safari-16-4/
[wk-14403]: https://webkit.org/blog/14403/updates-to-storage-policy/
[wk-16535]: https://webkit.org/blog/16535/meet-declarative-web-push/
[wk-16574]: https://webkit.org/blog/16574/webkit-features-in-safari-18-4/
[wk-17333]: https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
[wk-b187198]: https://bugs.webkit.org/show_bug.cgi?id=187198
[wk-b198277]: https://bugs.webkit.org/show_bug.cgi?id=198277
[wk-b204117]: https://bugs.webkit.org/show_bug.cgi?id=204117
[wk-b247270]: https://bugs.webkit.org/show_bug.cgi?id=247270
[wk-b254545]: https://bugs.webkit.org/show_bug.cgi?id=254545
[wk-b255363]: https://bugs.webkit.org/show_bug.cgi?id=255363
[wk-b261858]: https://bugs.webkit.org/show_bug.cgi?id=261858
[wk-b291892]: https://bugs.webkit.org/show_bug.cgi?id=291892
[wk-b295518]: https://bugs.webkit.org/show_bug.cgi?id=295518
[wk-b303885]: https://bugs.webkit.org/show_bug.cgi?id=303885
[foqos-gh]: https://github.com/awaseem/foqos
[foqos-as]: https://apps.apple.com/us/app/foqos/id6736793117
[foqos-web]: https://www.foqos.app/
[scriptable]: https://apps.apple.com/us/app/-/id1405459188
[glide]: https://community.glideapps.com/t/ios-26-beta-opening-an-installed-web-app-with-an-open-url-action/82464

- Apple, Sending web push notifications in web apps and browsers: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- Apple, ActivityKit: https://developer.apple.com/documentation/activitykit
- Apple, WidgetKit "Keeping a widget up to date": https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date
- Apple, App Clip "Choosing the right functionality": https://developer.apple.com/documentation/appclip/choosing-the-right-functionality-for-your-app-clip
- Apple, FamilyControls / requestAuthorization(for:) / ManagedSettings / DeviceActivity: https://developer.apple.com/documentation/familycontrols , https://developer.apple.com/documentation/familycontrols/authorizationcenter/requestauthorization(for:) , https://developer.apple.com/documentation/managedsettings , https://developer.apple.com/documentation/deviceactivity
- Apple, Safari 15 release notes: https://developer.apple.com/documentation/safari-release-notes/safari-15-release-notes
- Apple Support, Run a shortcut from a URL: https://support.apple.com/guide/shortcuts/apd624386f42/ios ; Use x-callback-url: https://support.apple.com/guide/shortcuts/apdcd7f20a6f/
- Apple TN3155 Debugging universal links (read via https://ma-kobol-public-prod.apple.com/tutorials/data/documentation/technotes/tn3155-debugging-universal-links.md; canonical path /documentation/technotes/tn3155-debugging-universal-links)
- Apple Developer Forums thread 762073: https://developer.apple.com/forums/thread/762073
- WebKit blog posts 10218, 12945, 13878, 13966, 14403, 16535, 16574, 17333 (URLs above)
- WebKit Bugzilla 187198, 198277, 204117, 247270, 254545, 255363, 261858, 291892, 295518, 303885 (URLs above)
- Foqos source (MIT): https://github.com/awaseem/foqos at commit c31de2d614809a8abb1888497ef3612df3496c6b (2026-12-05); App Store: https://apps.apple.com/us/app/foqos/id6736793117 ; website: https://www.foqos.app/
- Scriptable, App Store: https://apps.apple.com/us/app/-/id1405459188
- Glide community thread (user reports, secondary): https://community.glideapps.com/t/ios-26-beta-opening-an-installed-web-app-with-an-open-url-action/82464
