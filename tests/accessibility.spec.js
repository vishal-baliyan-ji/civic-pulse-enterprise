'use strict';

/**
 * CivicPulse Enterprise test suite.
 * Run with: node tests/accessibility.spec.js
 *
 * Static checks inspect the client source for accessibility structure, design tokens,
 * responsive breakpoints and safe rendering. Integration checks start the real server
 * on an ephemeral port and probe the health endpoint and path-traversal protection.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');

const html = read('client/index.html');
const css = read('client/css/style.css');
const apiJs = read('client/js/api.js');
const appJs = read('client/js/app.js');
const serverJs = read('server/server.js');
const pkg = JSON.parse(read('package.json'));

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

/* ---------- Helpers ---------- */

function parseTokens(block) {
  const tokens = {};
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

function extractBlock(source, pattern) {
  const match = source.match(pattern);
  assert.ok(match, `Expected to find CSS block matching ${pattern}`);
  return match[1];
}

function channel(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `Token value ${hex} must be a 6-digit hex colour`);
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function request(port, requestPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: requestPath, method }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

/* ---------- Semantic HTML ---------- */

test('document declares language, charset and a responsive viewport', () => {
  assert.match(html, /<html[^>]*\slang="en"/);
  assert.match(html, /<meta charset="utf-8">/i);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /<title>[^<]+<\/title>/);
});

test('page uses every required semantic landmark', () => {
  for (const tag of ['header', 'nav', 'main', 'section', 'article', 'aside', 'footer']) {
    assert.match(html, new RegExp(`<${tag}[\\s>]`), `Missing <${tag}> element`);
  }
  assert.equal((html.match(/<main[\s>]/g) || []).length, 1, 'Exactly one <main> expected');
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, 'Exactly one <h1> expected');
  assert.match(html, /<nav[^>]*aria-label="[^"]+"/, 'Navigation needs an accessible name');
});

test('every section, aside and article is named by a heading', () => {
  const regions = html.match(/<(section|aside|article)\b[^>]*>/g) || [];
  assert.ok(regions.length >= 4);
  for (const tag of regions) {
    assert.match(tag, /aria-labelledby="([^"]+)"/, `${tag} needs aria-labelledby`);
    const id = tag.match(/aria-labelledby="([^"]+)"/)[1];
    assert.match(html, new RegExp(`id="${id}"`), `Label target #${id} is missing`);
  }
});

test('skip-to-content link is the first focusable element and targets <main>', () => {
  const afterBody = html.slice(html.indexOf('<body'));
  const firstElement = afterBody.replace(/^<body[^>]*>\s*/, '');
  assert.match(firstElement, /^<a class="skip-link" href="#main-content">/);
  assert.match(html, /<main id="main-content"[^>]*tabindex="-1"/);
});

test('modals use the native <dialog> element with accessible names', () => {
  const dialogs = html.match(/<dialog\b[^>]*>/g) || [];
  assert.ok(dialogs.length >= 4, 'Expected login, item, requisition and confirm dialogs');
  for (const tag of dialogs) {
    assert.match(tag, /aria-labelledby="[^"]+"/, `${tag} needs aria-labelledby`);
  }
  assert.doesNotMatch(html, /role="dialog"/, 'Do not fake dialogs with role="dialog"');
  assert.match(appJs, /\.showModal\(\)/, 'app.js must open dialogs with showModal()');
});

test('every form control has an associated <label>', () => {
  const controls = [...html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)];
  assert.ok(controls.length >= 15);
  for (const [, , attrs] of controls) {
    if (/type="hidden"/.test(attrs)) continue;
    const id = (attrs.match(/\sid="([^"]+)"/) || [])[1];
    assert.ok(id, `Form control without id: ${attrs}`);
    assert.match(html, new RegExp(`<label[^>]*for="${id}"`), `No <label for="${id}">`);
  }
});

test('forms group related controls with <fieldset> and <legend>', () => {
  const fieldsets = (html.match(/<fieldset\b/g) || []).length;
  const legends = (html.match(/<legend\b/g) || []).length;
  assert.ok(fieldsets >= 6, 'Expected fieldsets across filter and dialog forms');
  assert.equal(fieldsets, legends, 'Every fieldset needs exactly one legend');
});

test('data tables have captions and scoped header cells', () => {
  const tables = html.match(/<table\b[^>]*>\s*<caption\b/g) || [];
  assert.equal(tables.length, (html.match(/<table\b/g) || []).length, 'Every table needs a <caption>');
  assert.ok(tables.length >= 2);
  const headers = html.match(/<th\b[^>]*>/g) || [];
  assert.ok(headers.length >= 10);
  for (const th of headers) {
    assert.match(th, /\sscope="(col|row)"/, `${th} needs a scope attribute`);
  }
  assert.match(html, /aria-sort="none"/, 'Sortable columns should expose aria-sort');
  assert.match(appJs, /th\.setAttribute\('aria-sort'/, 'app.js must keep aria-sort current');
});

test('scrollable table regions are keyboard reachable and labelled', () => {
  const regions = html.match(/<div[^>]*class="table-wrap"[^>]*>/g) || [];
  assert.ok(regions.length >= 2);
  for (const tag of regions) {
    assert.match(tag, /role="region"/);
    assert.match(tag, /aria-labelledby="[^"]+"/);
    assert.match(tag, /tabindex="0"/);
  }
});

test('errors and status messages use live regions', () => {
  assert.match(html, /id="error-banner"[^>]*role="alert"/);
  assert.match(html, /id="toast"[^>]*role="status"/);
  assert.match(html, /id="sr-status"[^>]*role="status"/);
});

test('markup contains no inline styles or inline event handlers', () => {
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'Inline scripts are not allowed');
});

/* ---------- CSS: tokens, themes, contrast, responsiveness ---------- */

test('stylesheet defines design tokens on :root', () => {
  const light = parseTokens(extractBlock(css, /^:root\s*\{([^}]*)\}/m));
  const required = [
    '--bg', '--surface-solid', '--glass', '--text', '--text-muted', '--accent', '--accent-contrast',
    '--danger', '--success', '--focus', '--space-1', '--space-4', '--space-6', '--radius-sm',
    '--radius-md', '--radius-lg', '--font-body', '--font-display', '--step-0', '--step-3', '--shadow'
  ];
  for (const token of required) {
    assert.ok(token in light, `Missing :root token ${token}`);
  }
});

test('light and dark themes both exist and stay in sync', () => {
  const media = parseTokens(extractBlock(css, /:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/));
  const explicit = parseTokens(extractBlock(css, /:root\[data-theme="dark"\]\s*\{([^}]*)\}/));
  assert.match(css, /@media \(prefers-color-scheme: dark\)/);
  const mediaTokens = Object.keys(media).filter((key) => key.startsWith('--')).sort();
  assert.deepEqual(mediaTokens, Object.keys(explicit).sort(), 'Dark token sets must match');
  for (const token of mediaTokens) {
    assert.equal(media[token], explicit[token], `Dark token ${token} differs between blocks`);
  }
});

test('both themes meet WCAG AA contrast (>= 4.5:1) for text pairs', () => {
  const light = parseTokens(extractBlock(css, /^:root\s*\{([^}]*)\}/m));
  const dark = { ...light, ...parseTokens(extractBlock(css, /:root\[data-theme="dark"\]\s*\{([^}]*)\}/)) };

  const pairs = [
    ['--text', '--bg'], ['--text', '--surface-solid'], ['--text', '--surface-sunken'],
    ['--text-muted', '--bg'], ['--text-muted', '--surface-solid'], ['--text-muted', '--surface-sunken'],
    ['--accent', '--bg'], ['--accent', '--surface-solid'], ['--accent-contrast', '--accent'],
    ['--accent-contrast', '--accent-hover'], ['--danger', '--surface-solid'], ['--success', '--surface-solid'],
    ['--warning', '--surface-solid'],
    ['--badge-draft-fg', '--badge-draft-bg'], ['--badge-submitted-fg', '--badge-submitted-bg'],
    ['--badge-approved-fg', '--badge-approved-bg'], ['--badge-rejected-fg', '--badge-rejected-bg']
  ];

  for (const [name, theme] of [['light', light], ['dark', dark]]) {
    for (const [fg, bg] of pairs) {
      const ratio = contrast(theme[fg], theme[bg]);
      assert.ok(ratio >= 4.5, `${name}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1 (needs 4.5:1)`);
    }
    for (const [border, bg] of [['--field-border', '--surface-solid'], ['--focus', '--bg']]) {
      const ratio = contrast(theme[border], theme[bg]);
      assert.ok(ratio >= 3, `${name}: ${border} on ${bg} is ${ratio.toFixed(2)}:1 (needs 3:1)`);
    }
  }
});

test('stylesheet is mobile-first with 320, 768, 1024 and 1440 breakpoints', () => {
  for (const width of [320, 768, 1024, 1440]) {
    assert.match(css, new RegExp(`@media \\(min-width: ${width}px\\)`), `Missing ${width}px breakpoint`);
  }
  assert.doesNotMatch(css, /@media[^{]*max-width/, 'Use min-width queries only (mobile-first)');
});

test('layout uses CSS Grid and Flexbox and prevents horizontal overflow', () => {
  assert.match(css, /display:\s*grid/);
  assert.match(css, /display:\s*flex/);
  assert.match(css, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /\.table-wrap\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(css, /\.table-wrap\s*\{[^}]*max-width:\s*100%/);
  assert.match(css, /fieldset\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\*,\s*\*::before,\s*\*::after\s*\{[^}]*box-sizing:\s*border-box/);
  assert.match(css, /img\s*\{[^}]*max-width:\s*100%/);
});

test('stylesheet includes glassmorphism, skeletons, focus and reduced-motion support', () => {
  assert.match(css, /backdrop-filter:\s*blur\(/);
  assert.match(css, /@keyframes shimmer/);
  assert.match(css, /\.skeleton\b/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /\.visually-hidden/);
  assert.match(css, /\.skip-link:focus/);
  assert.match(css, /min-height:\s*2\.75rem/, 'Touch targets should be at least 44px');
});

/* ---------- JavaScript: API client and app safety ---------- */

test('API client queries the required endpoints with async/await, cache fallback and errors', () => {
  assert.match(apiJs, /https:\/\/fakestoreapi\.com/);
  assert.match(apiJs, /'\/products'/);
  assert.match(apiJs, /'\/products\/categories'/);
  assert.match(apiJs, /async function/);
  assert.match(apiJs, /await fetch\(/);
  assert.match(apiJs, /localStorage\.getItem/);
  assert.match(apiJs, /localStorage\.setItem/);
  assert.match(apiJs, /class ApiError extends Error/);
  assert.match(apiJs, /AbortController/);
  assert.match(apiJs, /export (async )?function (fetchProducts|loadCatalog)/);
});

test('app implements search, tabs, sorting, view toggle, auth, CRUD and persistence', () => {
  for (const pattern of [
    /addEventListener\('input'/,
    /role: 'tab'/,
    /function visibleItems/,
    /function applySelectSort/,
    /state\.view/,
    /function signIn/,
    /function saveItemFromForm/,
    /function deleteItem/,
    /function saveRequisitionFromForm/,
    /function handleRequisitionAction/,
    /localStorage\.setItem/,
    /localStorage\.getItem/
  ]) {
    assert.match(appJs, pattern, `app.js is missing ${pattern}`);
  }
});

test('DOM rendering is XSS-safe (no HTML string sinks)', () => {
  const sinks = [/\.innerHTML\s*[+]?=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /document\.write\(/, /\beval\(/, /new Function\(/];
  for (const [name, source] of [['app.js', appJs], ['api.js', apiJs]]) {
    for (const sink of sinks) {
      assert.doesNotMatch(source, sink, `${name} uses unsafe sink ${sink}`);
    }
  }
  assert.match(appJs, /document\.createElement/);
  assert.match(appJs, /createTextNode/);
  assert.match(appJs, /safeHttpsUrl/);
});

test('source files contain no unfinished-work markers', () => {
  const markers = new RegExp(['TO' + 'DO', 'FIX' + 'ME', 'XX' + 'X', 'lorem ipsum'].join('|'), 'i');
  for (const [name, source] of [['index.html', html], ['style.css', css], ['api.js', apiJs], ['app.js', appJs], ['server.js', serverJs]]) {
    assert.doesNotMatch(source, markers, `${name} contains an unfinished-work marker`);
  }
});

test('package.json exposes the required scripts', () => {
  assert.equal(pkg.scripts.start, 'node server/server.js');
  assert.equal(pkg.scripts.test, 'node tests/accessibility.spec.js');
  assert.equal(pkg.dependencies, undefined, 'The project must have zero runtime dependencies');
});

/* ---------- Server integration ---------- */

test('server: /api/health reports status ok and static files carry security headers', async () => {
  const { createAppServer } = require('../server/server.js');
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const health = await request(port, '/api/health');
    assert.equal(health.status, 200);
    assert.match(health.headers['content-type'], /application\/json/);
    const payload = JSON.parse(health.body);
    assert.equal(payload.status, 'ok');
    assert.equal(payload.service, 'civic-pulse-enterprise');

    const index = await request(port, '/');
    assert.equal(index.status, 200);
    assert.match(index.headers['content-type'], /text\/html/);
    assert.equal(index.headers['x-content-type-options'], 'nosniff');
    assert.match(index.headers['content-security-policy'], /default-src 'self'/);
    assert.match(index.body, /<main id="main-content"/);

    const stylesheet = await request(port, '/css/style.css');
    assert.equal(stylesheet.status, 200);
    assert.match(stylesheet.headers['content-type'], /text\/css/);

    const script = await request(port, '/js/app.js?v=1');
    assert.equal(script.status, 200);
    assert.match(script.headers['content-type'], /text\/javascript/);

    const head = await request(port, '/', 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body, '');

    const post = await request(port, '/api/health', 'POST');
    assert.equal(post.status, 405);

    const missing = await request(port, '/does-not-exist.html');
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('server: path traversal attempts never expose files outside client/', async () => {
  const { createAppServer, resolveSafePath, ROOT: clientRoot } = require('../server/server.js');
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const attempts = [
      ['/../package.json', 403],
      ['/..%2fpackage.json', 403],
      ['/%2e%2e/package.json', 403],
      ['/css/../../package.json', 403],
      ['/..%5cpackage.json', 403],
      ['/%00', 400],
      ['/%E0%A4%A', 400],
      ['/.git/config', 403]
    ];
    for (const [attempt, expected] of attempts) {
      const response = await request(port, attempt);
      assert.equal(response.status, expected, `${attempt} should return ${expected}, got ${response.status}`);
      assert.doesNotMatch(response.body, /civic-pulse-enterprise/, `${attempt} leaked package.json`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const inside = resolveSafePath('/css/style.css');
  assert.ok(inside.filePath.startsWith(clientRoot + path.sep));
});

/* ---------- Runner ---------- */

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`  \u2713 ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`  \u2717 ${name}`);
      console.error(`    ${error.message.split('\n').join('\n    ')}`);
    }
  }
  console.log(`\n${tests.length - failed} passed, ${failed} failed, ${tests.length} total`);
  process.exit(failed === 0 ? 0 : 1);
})();
