# CivicPulse Enterprise

**Live Demo:** [https://civic-pulse-enterprise.vercel.app/](https://civic-pulse-enterprise.vercel.app/)

An accessible public procurement and resource management dashboard. Browse a product catalog, add custom items, raise purchase requisitions, and follow each one from draft to approval. Built with semantic HTML5, modern CSS and vanilla ES modules, with **zero runtime dependencies**.

- WCAG 2.2 AA oriented: landmarks, skip link, native `<dialog>` modals, labelled forms, captioned tables, visible focus, reduced-motion support.
- Light and dark themes with token-level contrast verified by an automated test.
- Works offline once the catalog has loaded: the REST client falls back to a `localStorage` copy.
- XSS-safe rendering (no HTML string sinks) plus a strict Content-Security-Policy.


## Architecture

```
                         Browser
 ┌────────────────────────────────────────────────────────────┐
 │  client/index.html     semantic markup, dialogs, tables    │
 │  client/css/style.css  tokens, themes, responsive layout   │
 │                                                            │
 │  client/js/app.js ─────────────┐                           │
 │   state, rendering, auth,      │ imports                   │
 │   search/filter/sort, CRUD     ▼                           │
 │                         client/js/api.js                   │
 │                          fetch + timeout + validation      │
 │                                │          ▲                │
 │   localStorage                 │          │ cache fallback │
 │   ├─ cpe.customItems           │          │                │
 │   ├─ cpe.requisitions          │          │                │
 │   ├─ cpe.session / cpe.theme   │          │                │
 │   └─ cpe.cache.*  ◄────────────┼──────────┘                │
 └────────────────────────────────┼───────────────────────────┘
                                  │ HTTPS GET
                                  ▼
                    https://fakestoreapi.com
                    /products  /products/categories

 Static delivery (local)                  Static delivery (hosted)
 ┌──────────────────────────┐             ┌──────────────────────┐
 │ server/server.js         │             │ Vercel or Netlify    │
 │  serves ./client         │             │  publishes ./client  │
 │  GET /api/health         │             │  (headers in config) │
 │  path-traversal guard    │             └──────────────────────┘
 │  security headers + CSP  │
 └──────────────────────────┘
```

## Repository layout

```
civic-pulse-enterprise/
├── README.md
├── package.json                  start and test scripts, no dependencies
├── .gitignore
├── vercel.json                   Vercel static deployment and headers
├── netlify.toml                  Netlify static deployment and headers
├── .github/workflows/ci.yml      runs npm test on Node 18, 20 and 22
├── docs/
│   └── accessibility-audit.md    Lighthouse and keyboard worksheet, 5 issues
├── client/
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── api.js
│       └── app.js
├── server/
│   └── server.js
└── tests/
    └── accessibility.spec.js
```

## Module breakdown

| Module | Responsibility |
| --- | --- |
| `client/index.html` | Landmarks (`header`, `nav`, `main`, `section`, `article`, `aside`, `footer`), skip link, search and filter form built from `fieldset`/`legend`/`label`, category tablist, grid and table views, two captioned sortable tables, and four native `<dialog>` modals (sign in, item, requisition, confirm). |
| `client/css/style.css` | `:root` design tokens for colour, spacing, radius, type and shadow; light, system-dark and explicit-dark themes; subtle glassmorphism with a solid fallback; CSS Grid and Flexbox layout; mobile-first breakpoints at 320, 768, 1024 and 1440 px; skeleton shimmer; reduced-motion and forced-colours support. Tables scroll inside their own region, so the page never overflows horizontally. |
| `client/js/api.js` | Async REST client for `/products` and `/products/categories`. Timeout via `AbortController`, response validation, normalisation, network-first strategy, `localStorage` cache fallback, and a typed `ApiError`. |
| `client/js/app.js` | Application controller. Real-time search, ARIA tabs for categories (arrow keys, Home, End), nine sort orders plus sortable column headers, grid and table toggle, simulated sign-in with two roles, create/read/update/delete for custom items and requisitions, error banner, toast and screen-reader status messages, theme toggle, and keyboard shortcuts. All DOM output uses `createElement` and `textContent`. |
| `server/server.js` | Node `http` static server for `./client`. Rejects `..` segments, dot-files, null bytes and malformed encodings; only allows `GET` and `HEAD`; sends security headers and a CSP; exposes `GET /api/health`. |
| `tests/accessibility.spec.js` | Node `assert` suite: landmarks, labelled regions, skip link, native dialogs, labels, fieldsets, table captions and scopes, `:root` tokens, theme parity, WCAG contrast ratios, breakpoints, overflow protection, XSS sinks, API client features, and live server checks for health and path traversal. |

## Requisition workflow

| Role | Can do |
| --- | --- |
| Requester | Create requisitions, edit and delete their own drafts or rejected requests, submit or resubmit them. Sees only their own requisitions. |
| Approver | Sees every requisition. Approves or rejects submitted requisitions from other people (self-approval is blocked). Can delete any requisition. |

Both roles can add, edit and delete custom catalog items.

Status flow: `Draft` → `Submitted` → `Approved` or `Rejected`. Editing a rejected requisition returns it to `Draft`.

### Demo accounts

Sign-in is **simulated in the browser** to demonstrate role-based UI. It is not a security boundary: there is no server session, and credentials are visible in the source.

| Role | Email | Password |
| --- | --- | --- |
| Requester | `requester@city.gov` | `procure123` |
| Approver | `approver@city.gov` | `approve123` |

## Local setup

Requirements: Node.js 18 or newer. There is nothing to install.

```bash
git clone <your-repository-url> civic-pulse-enterprise
cd civic-pulse-enterprise

npm start          # serves http://127.0.0.1:3000
npm test           # runs tests/accessibility.spec.js
```

Configuration through environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Listening port |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` inside containers |

Health check: `curl http://127.0.0.1:3000/api/health`

```json
{"status":"ok","service":"civic-pulse-enterprise","version":"1.0.0","uptimeSeconds":12,"timestamp":"2026-01-01T00:00:00.000Z"}
```

Keyboard shortcuts: `/` focuses search, `N` starts a new requisition, `Esc` closes a dialog.

### Data and offline behaviour

- The catalog loads from `https://fakestoreapi.com` on every visit. Each success is cached under `cpe.cache.*`.
- If the service is unreachable, the cached copy is shown with a warning banner and a Retry button. With no cache, only custom items are shown.
- Custom items, requisitions, the simulated session and the theme choice are stored in this browser only. Clearing site data removes them.

## Deployment

The client is fully static, so any static host works. `/api/health` is provided by the Node server only; static hosts do not serve it, and the footer link will return 404 there. Both configs below publish `client/` with no build step and apply the same security headers as the Node server.

### Vercel

1. Push the repository to GitHub, GitLab or Bitbucket.
2. In Vercel choose **Add New → Project** and import the repository.
3. Leave the framework preset as **Other**. `vercel.json` already sets the output directory to `client` and disables the build command.
4. Click **Deploy**.

CLI alternative:

```bash
npm install --global vercel
vercel          # preview deployment
vercel --prod   # production deployment
```

### Netlify

1. Push the repository to your Git host.
2. In Netlify choose **Add new site → Import an existing project** and select the repository.
3. `netlify.toml` sets **Publish directory** to `client` with an empty build command. Click **Deploy site**.

CLI alternative:

```bash
npm install --global netlify-cli
netlify deploy --dir=client          # draft deployment
netlify deploy --dir=client --prod   # production deployment
```

### Running the Node server in production

```bash
HOST=0.0.0.0 PORT=8080 npm start
```

Put it behind a TLS-terminating reverse proxy or load balancer, and point health probes at `/api/health`.

### Content-Security-Policy note

The CSP allows scripts and styles from `'self'` only, images from `'self'`, `https:` and `data:`, and API calls to `https://fakestoreapi.com`. If you change the API host in `client/js/api.js`, update `connect-src` in `server/server.js`, `vercel.json` and `netlify.toml`.

## Accessibility

See [`docs/accessibility-audit.md`](docs/accessibility-audit.md) for the Lighthouse and keyboard-only worksheet and the five documented issues with severity, evidence and remediation. The automated suite checks structure, contrast and safe rendering; it does not replace a manual audit with real assistive technology.

## Continuous integration

`.github/workflows/ci.yml` runs `npm test` on Node 18, 20 and 22 for every push and pull request.

## License

MIT
