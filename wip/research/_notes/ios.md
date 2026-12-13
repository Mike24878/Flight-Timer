# _notes/ios.md (helper: ios, 2026-12-13)

## Produced
- `ios_integration.md`: one research document with nine topic sections, a version table, recommendations (good options and harder options), a 6-item on-device test checklist, and a source list. It is not a dataset, so it has no rows.

## Sources and terms
- Apple developer documentation and Apple Support (Shortcuts user guide). Read page by page through WebFetch (`.md` renderings of developer.apple.com). Apple Terms of Use; quoted briefly for citation.
- WebKit blog (webkit.org) and WebKit Bugzilla. Read through WebFetch only. Direct curl to bugs.webkit.org was refused by the sandbox proxy (403), so I did not retry by other routes.
- Foqos source: `git clone --depth 1 https://github.com/awaseem/foqos` into /home/claude/scratch/ios/foqos (MIT licence), commit c31de2d (2026-12-05). I only read it with grep and sed; I built and ran nothing.
- App Store pages (Foqos, Scriptable) and foqos.app: single page reads. Curl to foqos.app was refused by the proxy (403), but WebFetch worked.
- Secondary: Glide community forum thread (user reports about `webapp://`). It is marked as a user report in the doc.

## Conflicts
- Foqos in-app purchases: the App Store lists tip IAPs ($1.99/$4.99/$9.99), but foqos.app says "no in-app purchases". I reported both; the tips are optional donations.
- Foqos App Store seller field read "AI Tools Apps SRL" while the copyright line says "Ambition Software Inc." and the README says © Ali Waseem. I left the seller out of the doc; I named the README author and the licence.
- ITP inactivity window: the 2020 WebKit post says 7 days of use (home-screen apps have their own counter); the 2023 storage post says only "some time". I quoted both and named no current number.
- Audio background fix: bug 198277 thread says iOS 15.4 in its final comment, with 15.4.1 reported earlier. I used 15.4, the thread's own correction.

## Key findings
- Web Push: iOS 16.4+, home-screen apps only. Permission needs a user gesture. No silent push; if a push shows no notification, the subscription is revoked. Payload 4 KB. TTL up to 30 days.
- Declarative Web Push confirmed for iOS/iPadOS 18.4 (WebKit "Safari 18.4" post). It survives ITP deleting the service worker.
- Wake Lock in home-screen apps works only from iOS 18.4 (bug 254545).
- Live Activities and Screen Time APIs are native only (ActivityKit; FamilyControls entitlement).
- Periodic Background Sync: WebKit WONTFIX ("oppose").
- Foqos: open source. The profile link is a universal link that toggles a manual session; no custom URL scheme is registered. It has full App Intents, including "Start Foqos Profile" with an optional 15–1440 minute duration, which is the best hook for Flight Timer.

## Gaps (need on-device testing; no primary source found)
- Whether `shortcuts://` and other custom schemes open from a standalone PWA.
- Where `x-success` callbacks land.
- Whether the Foqos universal link opens Foqos directly from the PWA's in-app web view.
- Whether MediaStream `srcObject` audio survives screen lock.
- Whether a notification `tag` replaces an earlier notification on iOS.
- No official per-app Web Push budget numbers were found.
