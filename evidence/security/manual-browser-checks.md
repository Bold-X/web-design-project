# Manual security checks in a real browser

Run on 2026-12-16 against `npm start` (local data), signed in as `admin@carcare.local`.
Browser: Chromium 156, Windows 11. Script run in the page's DevTools console.

| Check | What was done | Observed | Result |
|-------|---------------|----------|--------|
| Session cookie hidden from scripts (S2) | `document.cookie` | `""` (empty) | PASS |
| CSP blocks injected inline script (S10) | appended `<script>window.__inline = 1</script>` to the body | `window.__inline` stayed `0`; console: *"Executing inline script violates the following Content Security Policy directive 'script-src 'self''… The action has been blocked."* | PASS |
| Stored XSS is rendered as text (S9) | `POST /api/bookings` with description `<img src=x onerror="window.__xss=1"> brakes squeal badly` → 201 `CC-1006`; opened `#/booking/CC-1006` | 0 `<img>` elements inside `<main>`, `window.__xss` stayed `0`, the description paragraph shows the literal `<img src=x …>` text | PASS |
| Open redirect after sign-in | visited `#/login?next=//evil.example` while signed in | ended at `http://localhost:3000/#/admin` | PASS |

Raw result object returned by the console script:

```json
{
  "afterLoginNextRedirect": "http://localhost:3000/#/admin",
  "bookingStatus": 201,
  "cookieVisibleToScript": "",
  "descriptionShownAsText": true,
  "imgElementsInMain": 0,
  "inlineScriptRan": false,
  "ref": "CC-1006",
  "xssExecuted": false
}
```

The test booking CC-1006 was cancelled afterwards (`PATCH /api/bookings/CC-1006/status` → 200).
The same XSS and header checks are automated as S9 and S10 in `tests/security.test.js`.
