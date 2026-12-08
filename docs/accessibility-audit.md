# CivicPulse Enterprise: Accessibility and Architecture Audit Worksheet

This worksheet records five issues that were **reverse-engineered** from the failure patterns a first-draft procurement dashboard typically ships with (a `div`-based layout, a hand-rolled modal, `innerHTML` rendering, a single remote API dependency, and translucent surfaces). Each issue is documented as it would be found in an audit of that draft, with the evidence an auditor would capture and the remediation that is implemented in this repository.

The Lighthouse and keyboard sections below are a **worksheet to complete on your own deployment**. Lighthouse scores vary by device, network and Chrome version, so this repository does not claim measured scores. The automated checks in `tests/accessibility.spec.js` cover the structural, contrast and security properties that can be verified without a browser.

## 1. Audit setup

| Item | Value |
| --- | --- |
| Application | CivicPulse Enterprise 1.0.0 |
| Standard | WCAG 2.2 Level AA |
| Tools | Chrome Lighthouse (Accessibility, Best Practices), keyboard only, screen reader of your choice |
| Viewports | 320 px, 768 px, 1024 px, 1440 px |
| Themes | Light, Dark (toggle and system preference) |
| Auditor / date | _record when you run the audit_ |

## 2. Lighthouse worksheet

Run Lighthouse in an incognito window on `http://localhost:3000` for both themes and for mobile and desktop.

| Category | Target | Mobile light | Mobile dark | Desktop light | Desktop dark |
| --- | --- | --- | --- | --- | --- |
| Accessibility | 100 | ☐ Pass ☐ Fail | ☐ Pass ☐ Fail | ☐ Pass ☐ Fail | ☐ Pass ☐ Fail |
| Best Practices | 100 | ☐ Pass ☐ Fail | ☐ Pass ☐ Fail | ☐ Pass ☐ Fail | ☐ Pass ☐ Fail |

Audits to confirm individually: `color-contrast`, `label`, `landmark-one-main`, `bypass`, `heading-order`, `aria-allowed-attr`, `aria-valid-attr-value`, `button-name`, `link-name`, `image-alt`, `tabindex`, `td-headers-attr`, `th-has-data-cells`, `meta-viewport`.

## 3. Keyboard-only worksheet

Unplug the mouse. Use only `Tab`, `Shift+Tab`, `Enter`, `Space`, arrow keys and `Esc`.

| # | Check | Expected result | Result |
| --- | --- | --- | --- |
| K1 | Press `Tab` once on page load | The "Skip to main content" link appears and is visible | ☐ Pass ☐ Fail |
| K2 | Activate the skip link | Focus moves to `<main>`; the next `Tab` lands on the first control inside it | ☐ Pass ☐ Fail |
| K3 | Tab through the header | Order is brand, three nav links, Sign in, Dark theme; focus ring is always visible | ☐ Pass ☐ Fail |
| K4 | Press `/` outside a field | Focus moves to the catalog search field | ☐ Pass ☐ Fail |
| K5 | Focus a category tab, press `ArrowRight`, `ArrowLeft`, `Home`, `End` | Selection and focus move together; only the selected tab is in the tab order | ☐ Pass ☐ Fail |
| K6 | Switch to Table view, focus a column header button, press `Enter` | Table re-sorts; `aria-sort` changes; a status message is announced | ☐ Pass ☐ Fail |
| K7 | Tab to the table scroll region at 320 px | Region is focusable and scrolls with arrow keys | ☐ Pass ☐ Fail |
| K8 | Press `Enter` on "Add custom item" while signed out | Sign-in dialog opens; focus is inside it; `Tab` cannot leave it | ☐ Pass ☐ Fail |
| K9 | Submit the sign-in form with a wrong password | Error is announced and focus moves to the password field | ☐ Pass ☐ Fail |
| K10 | Sign in, then add an item with an empty name | Native validation message appears next to the field | ☐ Pass ☐ Fail |
| K11 | Press `Esc` in any dialog | Dialog closes and focus returns to the control that opened it | ☐ Pass ☐ Fail |
| K12 | Delete an item from the table | Confirmation dialog opens; after confirming, focus lands on a sensible element | ☐ Pass ☐ Fail |
| K13 | Press `N` outside a field | New requisition dialog (or sign-in dialog) opens | ☐ Pass ☐ Fail |

## 4. Issue register

### Issue 1: No landmarks, no skip link, clickable `div` controls

| Field | Detail |
| --- | --- |
| Severity | **Serious** |
| Standards | WCAG 1.3.1 Info and Relationships, 2.1.1 Keyboard, 2.4.1 Bypass Blocks, 4.1.2 Name, Role, Value |
| Evidence | A `div`-only page fails Lighthouse `landmark-one-main` and `bypass`. Screen reader landmark navigation lists nothing. Pressing `Tab` reaches the nav links first on every page load, and `div` "buttons" with click handlers are skipped entirely by keyboard users. |
| Impact | Keyboard and screen reader users cannot jump to content or find regions, and cannot operate sort, filter or request controls. |
| Remediation | `client/index.html` uses `<header>`, `<nav aria-label>`, `<main id="main-content" tabindex="-1">`, `<section aria-labelledby>`, `<article>`, `<aside>` and `<footer>`. The first element in `<body>` is the skip link. All actions are real `<button>` elements. Table sort controls are buttons inside `<th scope="col">` with `aria-sort`. |
| Verification | `tests/accessibility.spec.js`: landmark, labelled-region and skip-link tests. Worksheet checks K1 to K3, K6. |

### Issue 2: Hand-rolled modal with no focus trap, no `Esc`, no focus return

| Field | Detail |
| --- | --- |
| Severity | **Critical** |
| Standards | WCAG 2.1.2 No Keyboard Trap, 2.4.3 Focus Order, 2.4.11 Focus Not Obscured, 4.1.2 Name, Role, Value |
| Evidence | A `div` overlay lets `Tab` travel into the page behind it, ignores `Esc`, is not announced as a dialog, and drops focus to `<body>` when closed. Manual keyboard pass fails K8 and K11. |
| Impact | Keyboard users lose their place; screen reader users can read and activate content that is visually covered. |
| Remediation | All four modals (sign in, item, requisition, confirm) are native `<dialog>` elements opened with `showModal()`, which provides the top layer, inert background, focus containment and `Esc` handling. Each has `aria-labelledby`. `client/js/app.js` records the trigger and restores focus on `close`, and closes on backdrop click. |
| Verification | `tests/accessibility.spec.js`: native dialog test. Worksheet checks K8, K11, K12. |

### Issue 3: Low-contrast muted text, placeholders and focus ring on translucent surfaces

| Field | Detail |
| --- | --- |
| Severity | **Serious** |
| Standards | WCAG 1.4.3 Contrast (Minimum), 1.4.11 Non-text Contrast, 2.4.7 Focus Visible |
| Evidence | Glassmorphism panels with a light-grey caption colour (about `#8a94a3` on white) measure roughly 3:1. The dark theme reuses light-theme greys, and the default browser focus ring disappears on the accent background. Lighthouse flags `color-contrast`. |
| Impact | Low-vision users cannot read prices, captions, counts or status labels. |
| Remediation | `client/css/style.css` defines every colour as a `:root` token with a separate dark set. Translucent `--glass` surfaces sit on a known `--bg`, and text is only ever drawn using tokens that were measured against both `--bg` and `--surface-solid`. Muted text is `#44546a` (light) and `#a9b7c9` (dark). Field borders are at least 3:1. The focus ring is a 3 px outline in a dedicated `--focus` token (`#0b5cad` light, `#ffd166` dark). Status badges are never colour-only: each shows its status word. |
| Verification | `tests/accessibility.spec.js` computes WCAG contrast ratios for 17 text pairs and 2 non-text pairs in both themes and fails below 4.5:1 and 3:1 respectively. |

### Issue 4: Cross-site scripting through `innerHTML` rendering of API and user data

| Field | Detail |
| --- | --- |
| Severity | **Critical** (architecture and security) |
| Standards | OWASP Top 10 A03 Injection; WCAG 4.1.1 robust parsing intent |
| Evidence | Building cards with template strings and `innerHTML` renders a custom item named `<img src=x onerror=alert(1)>` as live markup, and an image URL such as `javascript:` or `http:` is accepted verbatim. Because items and requisitions are persisted in `localStorage`, the payload re-executes on every visit. |
| Impact | Script execution in the application origin; theft or tampering of stored requisitions and the simulated session. |
| Remediation | `client/js/app.js` builds every node with `createElement` and `textContent` through the `h()` helper, which refuses `on*` string attributes and unsafe `href`/`src` values. Image URLs go through `safeHttpsUrl()` on input, on API normalisation and when reading `localStorage`. Stored data is re-validated by `sanitizeCustomItems()` and `sanitizeRequisitions()`. `server/server.js` and the Vercel/Netlify configs send a strict Content-Security-Policy (`script-src 'self'`, no inline script or style) so a missed sink still cannot run injected script. |
| Verification | `tests/accessibility.spec.js` fails on any use of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`, and checks the CSP header. |

### Issue 5: Single point of failure on a remote API, silent errors, and layout shift

| Field | Detail |
| --- | --- |
| Severity | **Moderate** (resilience and status messages) |
| Standards | WCAG 4.1.3 Status Messages, 3.3.1 Error Identification, 1.4.10 Reflow; Lighthouse `cumulative-layout-shift` |
| Evidence | With the network blocked, a draft that calls `fetch` without error handling leaves an empty page and an unhandled promise rejection. Content appears only after the response arrives, pushing the page down and causing layout shift. No message is announced to assistive technology. At 320 px, wide tables push the page sideways. |
| Impact | Users in low-connectivity environments, including field staff and public-sector sites with restricted networks, get a blank, silent page. |
| Remediation | `client/js/api.js` uses a timeout through `AbortController`, validates response shapes, writes every success to `localStorage` and falls back to the cached copy on failure. `client/js/app.js` shows a `role="alert"` banner with a Retry button, labels the data source (live or saved copy), keeps custom items and requisitions working offline, and renders skeleton cards that reserve the grid's space while loading. Tables scroll inside labelled, focusable `.table-wrap` regions, so the page itself never scrolls horizontally. |
| Verification | Disable the network in browser dev tools and reload: the banner appears, the saved copy (if any) renders, and the sr-status region announces counts. Worksheet check K7 at 320 px. |

## 5. Sign-off

| Question | Answer |
| --- | --- |
| All Critical issues remediated and verified | ☐ Yes ☐ No |
| All Serious issues remediated and verified | ☐ Yes ☐ No |
| Lighthouse Accessibility target met in both themes | ☐ Yes ☐ No |
| Keyboard worksheet K1 to K13 all passed | ☐ Yes ☐ No |
| Reviewer | _name and date_ |
