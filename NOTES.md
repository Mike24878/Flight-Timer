# Branch notes

## feat/push-alerts — Web Push for planned flights

### What changed
- **Push alerts switch** under Planned flights in the Saved view (`site/push.js`, loaded only when Saved opens or push alerts are on). When on, the phone gets a takeoff and a landing notification for each planned flight even when Flight Timer is closed. The notification permission is asked only when you tap the switch.
- The switch explains itself when push can't work: unsupported browser; iPhone/iPad Safari outside the Home Screen (Web Push needs a Home Screen web app on iOS 16.4+); notifications blocked; server without push (501), where alerts only work while the page is open.
- **Worker** (`cloudflare/push.ts`, wired into `cloudflare/worker.ts`):
  - `GET /api/push/key` returns the VAPID public key.
  - `POST /api/push/sub {sub, flights}` stores the subscription and planned flights in KV.
  - `DELETE /api/push/sub {endpoint}` forgets the device.
  - Every endpoint answers **501** when the `PUSH` KV binding or the VAPID secrets are missing. The cron then does nothing.
- **Cron Trigger every 3 minutes** checks each planned flight that is in its window (local midnight on its date to 06:00 the next day, as in `planActive`). It uses the same rules as `planCheck` and the same live feeds as `/api/traffic`:
  - A feed failure keeps the previous state.
  - Landing needs a ground report, or more than 20 minutes unseen within 20 minutes of the ETA.
  - It sends one takeoff and one landing notification per flight, and no takeoff alert when the open page already gave one.
  - It deletes subscriptions that answer 404/410, and removes flights two days after their window.
- Encryption is RFC 8291 (aes128gcm) and VAPID is RFC 8292 (ES256), both with WebCrypto only, with no npm dependency. Pushes go only to the real push services (FCM, Mozilla, Apple, Windows).
- `site/sw.js`:
  - Has a `push` handler. The text is composed on the phone, so it uses the phone's own time zone.
  - Records the alerts it shows, so the open app doesn't announce the same takeoff again.
  - Cache bumped to `ft-v42`, and `push.js` is precached.
- New setting `ft2.push` (in KEEP and SETTING_OK). `ft2.pushSync` is an internal cache.

### How to test
- Worker logic, no browser: `node tests/push-worker.test.mjs` (Node 22). It covers:
  - the RFC 8291 Appendix A vector, round trips and VAPID JWT verification;
  - the handlers and the flight check (wait, takeoff, feed gap, silence near ETA, ground report, regional callsigns);
  - the cron (windows, 410 pruning, past flights, no KV write on a feed gap).
- Browser: `tests/push-alerts.test.mjs` (CI). Screenshots are `push-off-*`, `push-on-*`, `push-ios-phone-light`, `push-noserver-desktop-dark`, `push-denied-phone-dark` and `push-none-desktop-light`.

### What the owner must set before deploying
**Merging the `wrangler.toml` change before the KV namespace id is filled in breaks the next deploy.** The id is the placeholder `REPLACE_WITH_PUSH_KV_NAMESPACE_ID`. Either do the steps below first, or delete the `[[kv_namespaces]]` block before merging. The worker degrades cleanly without the binding: the push endpoints answer 501, the cron does nothing, and the switch says alerts only work while the page is open.

1. Generate VAPID keys (keep the private key secret). Use either option:
   - `npx web-push generate-vapid-keys` (prints a base64url public and private key in the right format), or
   - with Node 22 and no packages:
     ```
     node -e "const c=globalThis.crypto.subtle;c.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(async k=>{const p=Buffer.from(await c.exportKey('raw',k.publicKey)).toString('base64url'),j=await c.exportKey('jwk',k.privateKey);console.log('VAPID_PUBLIC_KEY='+p+'\nVAPID_PRIVATE_KEY='+j.d)})"
     ```
2. `npx wrangler kv namespace create PUSH`, then paste the printed id into `wrangler.toml` in place of `REPLACE_WITH_PUSH_KV_NAMESPACE_ID`.
3. Set the secrets:
   - `npx wrangler secret put VAPID_PUBLIC_KEY`
   - `npx wrangler secret put VAPID_PRIVATE_KEY`
   - `npx wrangler secret put VAPID_SUBJECT`, with a contact address such as `mailto:you@example.com` (a placeholder until you choose one; push services may contact it).
4. Deploy. The Cron Trigger (`*/3 * * * *`) comes from `wrangler.toml`.
5. On the iPhone, open the app from the Home Screen, then Saved, then turn on Push alerts.

Changing the VAPID keys later invalidates existing subscriptions. Each device then has to turn the switch off and on again.

### Known limits
- KV free plan: 1,000 writes per day. The cron writes state only when it changes, which is about once per run while a flight is airborne (around 20 writes per flight-hour). That is plenty for one person, but not for many users.
- At most 8 flights are checked per cron run (free plan: 50 outgoing requests per run). Longer lists are covered across runs.
- The worker's route check is a short form of the page's (the plane must lie between the two airports and head toward the destination). Without a fitting route there is no ETA, so landing then needs a ground report.
- Netlify has no push endpoints (`/api/push/key` returns 404 there, and the switch says push isn't set up).
- `pushsubscriptionchange` is not handled. A renewed subscription is picked up the next time the app is opened, and the old one is removed then.
- Other branches' tests that open Saved will hit `/api/push/key`. Unmocked, the harness answers `{}`, which the switch treats as "not set up". This raises no error.
