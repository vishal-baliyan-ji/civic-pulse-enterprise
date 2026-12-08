/**
 * CivicPulse Enterprise application controller.
 *
 * Every piece of dynamic content is built with createElement/textContent, never
 * with HTML strings, so catalog data and user input cannot inject markup.
 */

import { loadCatalog, safeHttpsUrl } from './api.js';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const KEYS = Object.freeze({
  custom: 'cpe.customItems',
  requisitions: 'cpe.requisitions',
  session: 'cpe.session',
  theme: 'cpe.theme'
});

const STATUS = Object.freeze({
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected'
});
const STATUS_VALUES = Object.values(STATUS);

const ROLE_LABELS = Object.freeze({ requester: 'Requester', approver: 'Approver' });

const DEMO_ACCOUNTS = Object.freeze([
  { email: 'requester@city.gov', password: 'procure123', name: 'Riley Chen', role: 'requester' },
  { email: 'approver@city.gov', password: 'approve123', name: 'Morgan Patel', role: 'approver' }
]);

const SORT_LABELS = Object.freeze({
  featured: 'featured order',
  title: 'name',
  price: 'price',
  category: 'category',
  rating: 'rating',
  created: 'reference',
  item: 'item',
  total: 'total',
  status: 'status'
});

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });
const dateTimeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/* ------------------------------------------------------------------ */
/* DOM references                                                      */
/* ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);

const els = {
  errorBanner: $('error-banner'),
  errorMessage: $('error-message'),
  retryButton: $('retry-button'),
  dismissError: $('dismiss-error'),
  userStatus: $('user-status'),
  authButton: $('auth-button'),
  themeToggle: $('theme-toggle'),
  filterForm: $('filter-form'),
  searchInput: $('search-input'),
  sortSelect: $('sort-select'),
  tabs: $('category-tabs'),
  viewGrid: $('view-grid'),
  viewTable: $('view-table'),
  resultCount: $('result-count'),
  srStatus: $('sr-status'),
  results: $('catalog-results'),
  grid: $('catalog-grid'),
  tableWrap: $('catalog-table-wrap'),
  tableBody: $('catalog-table-body'),
  catalogTable: $('catalog-table'),
  catalogEmpty: $('catalog-empty'),
  catalogEmptyText: $('catalog-empty-text'),
  clearFilters: $('clear-filters'),
  addItemButton: $('add-item-button'),
  newReqButton: $('new-req-button'),
  reqWrap: $('req-table-wrap'),
  reqTable: $('req-table'),
  reqBody: $('req-table-body'),
  reqEmpty: $('req-empty'),
  reqEmptyText: $('req-empty-text'),
  snapCatalog: $('snap-catalog'),
  snapCustom: $('snap-custom'),
  snapOpen: $('snap-open'),
  snapPending: $('snap-pending'),
  snapApproved: $('snap-approved'),
  dataSource: $('data-source'),
  toast: $('toast'),
  categoryOptions: $('category-options'),
  loginDialog: $('login-dialog'),
  loginForm: $('login-form'),
  loginEmail: $('login-email'),
  loginPassword: $('login-password'),
  loginError: $('login-error'),
  itemDialog: $('item-dialog'),
  itemForm: $('item-form'),
  itemDialogTitle: $('item-dialog-title'),
  itemTitle: $('item-title'),
  itemPrice: $('item-price'),
  itemCategory: $('item-category'),
  itemDescription: $('item-description'),
  itemImage: $('item-image'),
  itemSubmit: $('item-submit'),
  reqDialog: $('req-dialog'),
  reqForm: $('req-form'),
  reqDialogTitle: $('req-dialog-title'),
  reqItem: $('req-item'),
  reqQuantity: $('req-quantity'),
  reqDepartment: $('req-department'),
  reqNeededBy: $('req-needed-by'),
  reqJustification: $('req-justification'),
  reqSubmit: $('req-submit'),
  confirmDialog: $('confirm-dialog'),
  confirmTitle: $('confirm-title'),
  confirmMessage: $('confirm-message'),
  confirmAccept: $('confirm-accept')
};

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const state = {
  apiProducts: [],
  custom: [],
  requisitions: [],
  user: null,
  query: '',
  category: 'all',
  sortKey: 'featured',
  sortDir: 'asc',
  view: 'grid',
  reqSortKey: 'created',
  reqSortDir: 'desc',
  loading: true,
  source: null,
  savedAt: null
};

let pendingAction = null;
let lastTrigger = null;
let toastTimer = null;
let statusTimer = null;

/* ------------------------------------------------------------------ */
/* Utilities                                                           */
/* ------------------------------------------------------------------ */

/**
 * Build an element. Children are appended as text nodes unless they are Nodes,
 * event handlers must be functions, and URL attributes must be safe.
 */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) {
      continue;
    }
    if (key === 'class') {
      node.className = value;
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key.startsWith('on')) {
      if (typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      }
    } else if ((key === 'href' || key === 'src') && !(String(value).startsWith('#') || safeHttpsUrl(String(value)))) {
      continue;
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }

  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) {
      continue;
    }
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const slug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'all';

const titleCase = (value) =>
  String(value)
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');

function uid(prefix) {
  const random =
    globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

const roundMoney = (value) => Math.round(value * 100) / 100;

function localIsoDate(date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

const store = {
  read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (error) {
      return fallback;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      showError('Your browser could not save this change. Check that storage is enabled and has free space.');
      return false;
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch (error) {
      // Nothing to remove when storage is unavailable.
    }
  }
};

function sanitizeCustomItems(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        Number.isFinite(item.price)
    )
    .map((item) => ({
      id: item.id,
      title: item.title.slice(0, 120),
      price: roundMoney(item.price),
      category: String(item.category || 'custom').slice(0, 40).toLowerCase(),
      description: String(item.description || '').slice(0, 500),
      image: safeHttpsUrl(item.image),
      rating: { rate: 0, count: 0 },
      source: 'custom'
    }));
}

function sanitizeRequisitions(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter(
      (r) =>
        r &&
        typeof r === 'object' &&
        typeof r.id === 'string' &&
        typeof r.itemTitle === 'string' &&
        Number.isFinite(r.unitPrice) &&
        Number.isInteger(r.quantity) &&
        STATUS_VALUES.includes(r.status) &&
        typeof r.requesterEmail === 'string'
    )
    .map((r) => ({
      id: r.id,
      itemId: String(r.itemId || ''),
      itemTitle: r.itemTitle.slice(0, 160),
      unitPrice: roundMoney(r.unitPrice),
      quantity: r.quantity,
      department: String(r.department || ''),
      neededBy: String(r.neededBy || ''),
      justification: String(r.justification || '').slice(0, 500),
      priority: r.priority === 'Urgent' ? 'Urgent' : 'Standard',
      status: r.status,
      requesterEmail: r.requesterEmail,
      requesterName: String(r.requesterName || r.requesterEmail),
      created: String(r.created || new Date().toISOString()),
      updated: String(r.updated || r.created || new Date().toISOString())
    }));
}

function loadSession() {
  const saved = store.read(KEYS.session, null);
  if (!saved || typeof saved.email !== 'string') {
    return null;
  }
  const account = DEMO_ACCOUNTS.find((a) => a.email === saved.email);
  return account ? { email: account.email, name: account.name, role: account.role } : null;
}

/* ------------------------------------------------------------------ */
/* Feedback: toast, live status, error banner                          */
/* ------------------------------------------------------------------ */

function announce(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 4500);
}

function announceStatus(message) {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    els.srStatus.textContent = message;
  }, 450);
}

function showError(message, retryable = false) {
  els.errorMessage.textContent = message;
  els.retryButton.hidden = !retryable;
  els.errorBanner.hidden = false;
}

function hideError() {
  els.errorBanner.hidden = true;
  els.errorMessage.textContent = '';
}

/* ------------------------------------------------------------------ */
/* Derived data                                                        */
/* ------------------------------------------------------------------ */

const allItems = () => [...state.custom, ...state.apiProducts];

function findItem(id) {
  return allItems().find((item) => item.id === id) || null;
}

function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
}

function visibleItems() {
  const query = state.query.trim().toLowerCase();
  const items = allItems().filter((item) => {
    const inCategory = state.category === 'all' || item.category === state.category;
    const matches =
      !query || `${item.title} ${item.category} ${item.description}`.toLowerCase().includes(query);
    return inCategory && matches;
  });

  if (state.sortKey === 'featured') {
    return items;
  }

  const direction = state.sortDir === 'asc' ? 1 : -1;
  const getters = {
    title: (item) => item.title,
    price: (item) => item.price,
    category: (item) => item.category,
    rating: (item) => item.rating.rate
  };
  const get = getters[state.sortKey];
  return [...items].sort(
    (a, b) => compareValues(get(a), get(b)) * direction || compareValues(a.title, b.title)
  );
}

function categoryList() {
  return [...new Set(allItems().map((item) => item.category))].sort(compareValues);
}

const requisitionTotal = (r) => roundMoney(r.unitPrice * r.quantity);

function visibleRequisitions() {
  if (!state.user) {
    return [];
  }
  const list =
    state.user.role === 'approver'
      ? state.requisitions
      : state.requisitions.filter((r) => r.requesterEmail === state.user.email);

  const getters = {
    created: (r) => r.created,
    item: (r) => r.itemTitle,
    total: (r) => requisitionTotal(r),
    status: (r) => r.status
  };
  const get = getters[state.reqSortKey];
  const direction = state.reqSortDir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => compareValues(get(a), get(b)) * direction || compareValues(a.id, b.id));
}

/* ------------------------------------------------------------------ */
/* Permissions                                                         */
/* ------------------------------------------------------------------ */

const isOwner = (r) => Boolean(state.user) && r.requesterEmail === state.user.email;
const isApprover = () => Boolean(state.user) && state.user.role === 'approver';

function requisitionActions(r) {
  const editable = isOwner(r) && (r.status === STATUS.DRAFT || r.status === STATUS.REJECTED);
  const actions = [];
  if (editable) {
    actions.push('edit', 'submit');
  }
  if (isApprover() && r.status === STATUS.SUBMITTED && !isOwner(r)) {
    actions.push('approve', 'reject');
  }
  if (editable || isApprover()) {
    actions.push('delete');
  }
  return actions;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderAuth() {
  const user = state.user;
  els.userStatus.textContent = user ? `${user.name} (${ROLE_LABELS[user.role]})` : 'Signed out';
  els.authButton.textContent = user ? 'Sign out' : 'Sign in';
}

function renderTabs() {
  const categories = ['all', ...categoryList()];
  if (!categories.includes(state.category)) {
    state.category = 'all';
  }

  const counts = new Map();
  for (const item of allItems()) {
    counts.set(item.category, (counts.get(item.category) || 0) + 1);
  }

  els.tabs.replaceChildren(
    ...categories.map((category) => {
      const selected = category === state.category;
      const count = category === 'all' ? allItems().length : counts.get(category) || 0;
      return h(
        'button',
        {
          type: 'button',
          role: 'tab',
          id: `tab-${slug(category)}`,
          class: 'tab',
          'aria-selected': String(selected),
          'aria-controls': 'catalog-results',
          tabindex: selected ? '0' : '-1',
          dataset: { category }
        },
        category === 'all' ? 'All items' : titleCase(category),
        h('span', { class: 'tab-count' }, count)
      );
    })
  );
  els.results.setAttribute('aria-labelledby', `tab-${slug(state.category)}`);

  els.categoryOptions.replaceChildren(...categoryList().map((category) => h('option', { value: category })));
}

function monogram(title) {
  const letters = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase());
  return letters.join('') || '?';
}

function ratingText(item) {
  if (item.source === 'custom' || !item.rating.count) {
    return 'Not rated';
  }
  return `${item.rating.rate.toFixed(1)} of 5 (${item.rating.count} reviews)`;
}

function itemActionButtons(item, compact) {
  const size = compact ? 'btn btn-compact' : 'btn';
  const buttons = [
    h(
      'button',
      {
        type: 'button',
        class: `${size} btn-primary`,
        'aria-label': `Request ${item.title}`,
        dataset: { action: 'request', id: item.id }
      },
      'Request'
    )
  ];

  if (item.source === 'custom' && state.user) {
    buttons.push(
      h(
        'button',
        {
          type: 'button',
          class: size,
          'aria-label': `Edit ${item.title}`,
          dataset: { action: 'edit-item', id: item.id }
        },
        'Edit'
      ),
      h(
        'button',
        {
          type: 'button',
          class: `${size} btn-danger`,
          'aria-label': `Delete ${item.title}`,
          dataset: { action: 'delete-item', id: item.id }
        },
        'Delete'
      )
    );
  }
  return buttons;
}

function itemCard(item) {
  const titleId = `item-title-${slug(item.id)}`;
  const media = item.image
    ? h('img', { src: item.image, alt: '', loading: 'lazy', width: '240', height: '180', referrerpolicy: 'no-referrer' })
    : h('span', { class: 'thumb-fallback', 'aria-hidden': 'true' }, monogram(item.title));

  return h(
    'li',
    {},
    h(
      'article',
      { class: 'card', 'aria-labelledby': titleId },
      h('div', { class: 'card-media' }, media),
      h(
        'div',
        { class: 'card-body' },
        h('h3', { class: 'card-title', id: titleId }, item.title),
        h(
          'p',
          { class: 'card-meta' },
          h('span', { class: 'tag' }, titleCase(item.category)),
          h('span', { class: 'tag' }, item.source === 'custom' ? 'Custom item' : 'Catalog')
        ),
        h('p', { class: 'price' }, currency.format(item.price)),
        h('p', { class: 'muted' }, ratingText(item)),
        item.description ? h('p', { class: 'card-description' }, item.description) : null,
        h('div', { class: 'card-actions' }, itemActionButtons(item, false))
      )
    )
  );
}

function itemRow(item) {
  return h(
    'tr',
    {},
    h('th', { scope: 'row' }, item.title),
    h('td', {}, titleCase(item.category)),
    h('td', {}, item.source === 'custom' ? 'Custom item' : 'Catalog'),
    h('td', { class: 'num' }, currency.format(item.price)),
    h('td', {}, ratingText(item)),
    h('td', {}, h('div', { class: 'row-actions' }, itemActionButtons(item, true)))
  );
}

function skeletonCard() {
  return h(
    'li',
    { 'aria-hidden': 'true' },
    h(
      'div',
      { class: 'skeleton-card' },
      h('div', { class: 'skeleton skeleton-media' }),
      h('div', { class: 'skeleton skeleton-line' }),
      h('div', { class: 'skeleton skeleton-line short' }),
      h('div', { class: 'skeleton skeleton-button' })
    )
  );
}

function syncSortControls() {
  const value = `${state.sortKey}-${state.sortDir}`;
  els.sortSelect.value = state.sortKey === 'featured' ? 'featured' : value;

  for (const th of els.catalogTable.querySelectorAll('th[data-sort-key]')) {
    const active = th.dataset.sortKey === state.sortKey;
    th.setAttribute('aria-sort', active ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.querySelector('.sort-icon').textContent = active ? (state.sortDir === 'asc' ? '▲' : '▼') : '';
  }
}

function isFiltered() {
  return state.query.trim() !== '' || state.category !== 'all';
}

function renderCatalog() {
  els.results.setAttribute('aria-busy', String(state.loading));
  syncSortControls();

  if (state.loading) {
    els.grid.hidden = false;
    els.tableWrap.hidden = true;
    els.catalogEmpty.hidden = true;
    els.grid.replaceChildren(...Array.from({ length: 8 }, skeletonCard));
    els.resultCount.textContent = 'Loading catalog.';
    return;
  }

  const items = visibleItems();
  const total = allItems().length;
  els.resultCount.textContent = `Showing ${items.length} of ${total} items`;
  announceStatus(`${items.length} of ${total} items shown.`);

  els.viewGrid.setAttribute('aria-pressed', String(state.view === 'grid'));
  els.viewTable.setAttribute('aria-pressed', String(state.view === 'table'));

  if (items.length === 0) {
    els.grid.hidden = true;
    els.tableWrap.hidden = true;
    els.grid.replaceChildren();
    els.tableBody.replaceChildren();
    els.catalogEmpty.hidden = false;
    els.clearFilters.hidden = !isFiltered();
    els.catalogEmptyText.textContent = isFiltered()
      ? 'No items match your search and category. Clear them to see the full catalog.'
      : 'The catalog is empty. Add a custom item, or use Retry loading to fetch the catalog again.';
    return;
  }

  els.catalogEmpty.hidden = true;
  els.grid.hidden = state.view !== 'grid';
  els.tableWrap.hidden = state.view !== 'table';

  if (state.view === 'grid') {
    els.grid.replaceChildren(...items.map(itemCard));
    els.tableBody.replaceChildren();
  } else {
    els.tableBody.replaceChildren(...items.map(itemRow));
    els.grid.replaceChildren();
  }
}

function statusBadge(status) {
  return h('span', { class: `badge badge-${status.toLowerCase()}` }, status);
}

const ACTION_LABELS = Object.freeze({
  edit: 'Edit',
  submit: 'Submit',
  approve: 'Approve',
  reject: 'Reject',
  delete: 'Delete'
});

function requisitionRow(r) {
  const buttons = requisitionActions(r).map((action) => {
    const label = action === 'submit' && r.status === STATUS.REJECTED ? 'Resubmit' : ACTION_LABELS[action];
    return h(
      'button',
      {
        type: 'button',
        class: `btn btn-compact${action === 'delete' || action === 'reject' ? ' btn-danger' : ''}`,
        'aria-label': `${label} ${r.id}`,
        dataset: { action: `req-${action}`, id: r.id }
      },
      label
    );
  });

  return h(
    'tr',
    {},
    h('th', { scope: 'row' }, r.id, h('br'), h('span', { class: 'muted' }, dateFormat.format(new Date(r.created)))),
    h('td', {}, r.itemTitle, r.priority === 'Urgent' ? h('span', { class: 'tag' }, 'Urgent') : null),
    h('td', { class: 'num' }, r.quantity),
    h('td', { class: 'num' }, currency.format(requisitionTotal(r))),
    h('td', {}, r.department),
    h('td', {}, statusBadge(r.status)),
    h('td', {}, r.requesterName),
    h('td', {}, h('div', { class: 'row-actions' }, buttons))
  );
}

function renderRequisitions() {
  for (const th of els.reqTable.querySelectorAll('th[data-sort-key]')) {
    const active = th.dataset.sortKey === state.reqSortKey;
    th.setAttribute('aria-sort', active ? (state.reqSortDir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.querySelector('.sort-icon').textContent = active ? (state.reqSortDir === 'asc' ? '▲' : '▼') : '';
  }

  const list = visibleRequisitions();

  if (!state.user) {
    els.reqEmptyText.textContent = 'Sign in to see and create purchase requisitions.';
  } else if (list.length === 0) {
    els.reqEmptyText.textContent = 'No requisitions yet. Choose Request on a catalog item, or use New requisition.';
  }

  els.reqEmpty.hidden = list.length > 0;
  els.reqWrap.hidden = list.length === 0;
  els.reqBody.replaceChildren(...list.map(requisitionRow));
}

function renderSnapshot() {
  const list = visibleRequisitions();
  const sum = (status) =>
    roundMoney(list.filter((r) => r.status === status).reduce((total, r) => total + requisitionTotal(r), 0));

  els.snapCatalog.textContent = String(state.apiProducts.length);
  els.snapCustom.textContent = String(state.custom.length);
  els.snapOpen.textContent = String(
    list.filter((r) => r.status === STATUS.DRAFT || r.status === STATUS.SUBMITTED).length
  );
  els.snapPending.textContent = currency.format(sum(STATUS.SUBMITTED));
  els.snapApproved.textContent = currency.format(sum(STATUS.APPROVED));
}

function renderSource() {
  if (state.loading) {
    els.dataSource.textContent = 'Loading catalog data.';
  } else if (state.source === 'network') {
    els.dataSource.textContent = `Live data from fakestoreapi.com, refreshed ${dateTimeFormat.format(new Date(state.savedAt))}.`;
  } else if (state.source === 'cache') {
    els.dataSource.textContent = `Offline copy saved ${dateTimeFormat.format(new Date(state.savedAt))}. The live service could not be reached.`;
  } else {
    els.dataSource.textContent = 'Catalog service unavailable. Only custom items are shown.';
  }
}

function renderAll() {
  renderAuth();
  renderTabs();
  renderCatalog();
  renderRequisitions();
  renderSnapshot();
  renderSource();
}

/* ------------------------------------------------------------------ */
/* Dialog helpers                                                      */
/* ------------------------------------------------------------------ */

function openDialog(dialog, trigger) {
  lastTrigger = trigger || document.activeElement;
  dialog.showModal();
}

function closeDialog(dialog, returnValue = '') {
  if (dialog.open) {
    dialog.close(returnValue);
  }
}

function setupDialogs() {
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) {
        closeDialog(dialog, 'dismiss');
      }
    });
    dialog.addEventListener('close', () => {
      const target = lastTrigger && document.contains(lastTrigger) ? lastTrigger : $('main-content');
      target.focus();
    });
    for (const button of dialog.querySelectorAll('[data-close-dialog]')) {
      button.addEventListener('click', () => closeDialog(dialog, 'cancel'));
    }
  }
}

function confirmAction({ title, message, confirmLabel }, trigger) {
  return new Promise((resolve) => {
    els.confirmTitle.textContent = title;
    els.confirmMessage.textContent = message;
    els.confirmAccept.textContent = confirmLabel;
    els.confirmDialog.returnValue = '';

    const onClose = () => {
      els.confirmDialog.removeEventListener('close', onClose);
      resolve(els.confirmDialog.returnValue === 'confirm');
    };
    els.confirmDialog.addEventListener('close', onClose);
    openDialog(els.confirmDialog, trigger);
  });
}

/* ------------------------------------------------------------------ */
/* Authentication (simulated)                                          */
/* ------------------------------------------------------------------ */

function requireAuth(action, trigger) {
  if (state.user) {
    action(trigger);
    return;
  }
  pendingAction = () => action(trigger);
  els.loginError.hidden = true;
  els.loginPassword.value = '';
  openDialog(els.loginDialog, trigger);
}

function signIn(email, password) {
  const account = DEMO_ACCOUNTS.find(
    (candidate) => candidate.email === email.trim().toLowerCase() && candidate.password === password
  );
  if (!account) {
    return null;
  }
  const session = { email: account.email, name: account.name, role: account.role };
  store.write(KEYS.session, session);
  return session;
}

function signOut() {
  state.user = null;
  store.remove(KEYS.session);
  renderAll();
  announce('You have signed out.');
}

/* ------------------------------------------------------------------ */
/* Custom item CRUD                                                    */
/* ------------------------------------------------------------------ */

function openItemDialog(item, trigger) {
  els.itemForm.reset();
  els.itemImage.setCustomValidity('');
  els.itemForm.dataset.editingId = item ? item.id : '';
  els.itemDialogTitle.textContent = item ? 'Edit custom item' : 'Add custom item';
  els.itemSubmit.textContent = item ? 'Save changes' : 'Add item';

  if (item) {
    els.itemTitle.value = item.title;
    els.itemDescription.value = item.description;
    els.itemPrice.value = item.price.toFixed(2);
    els.itemCategory.value = item.category;
    els.itemImage.value = item.image;
  }
  openDialog(els.itemDialog, trigger);
}

function saveItemFromForm() {
  const image = els.itemImage.value.trim();
  if (image && !safeHttpsUrl(image)) {
    els.itemImage.setCustomValidity('Enter an image address that starts with https://');
    els.itemImage.reportValidity();
    return;
  }

  const price = roundMoney(Number.parseFloat(els.itemPrice.value));
  if (!Number.isFinite(price) || price <= 0) {
    els.itemPrice.setCustomValidity('Enter a price greater than zero.');
    els.itemPrice.reportValidity();
    return;
  }

  const editingId = els.itemForm.dataset.editingId;
  const record = {
    id: editingId || uid('custom'),
    title: els.itemTitle.value.trim().slice(0, 120),
    price,
    category: els.itemCategory.value.trim().toLowerCase().slice(0, 40),
    description: els.itemDescription.value.trim().slice(0, 500),
    image: safeHttpsUrl(image),
    rating: { rate: 0, count: 0 },
    source: 'custom'
  };

  if (editingId) {
    state.custom = state.custom.map((item) => (item.id === editingId ? record : item));
  } else {
    state.custom = [record, ...state.custom];
  }
  store.write(KEYS.custom, state.custom);

  closeDialog(els.itemDialog, 'saved');
  renderAll();
  announce(editingId ? `Saved changes to ${record.title}.` : `Added ${record.title} to the catalog.`);
}

async function deleteItem(id, trigger) {
  const item = state.custom.find((candidate) => candidate.id === id);
  if (!item) {
    return;
  }
  const used = state.requisitions.some((r) => r.itemId === id);
  const confirmed = await confirmAction(
    {
      title: 'Delete custom item',
      message: used
        ? `Delete ${item.title}? Existing requisitions keep their own copy of the item name and price.`
        : `Delete ${item.title}? This cannot be undone.`,
      confirmLabel: 'Delete item'
    },
    trigger
  );
  if (!confirmed) {
    return;
  }
  state.custom = state.custom.filter((candidate) => candidate.id !== id);
  store.write(KEYS.custom, state.custom);
  renderAll();
  announce(`Deleted ${item.title}.`);
}

/* ------------------------------------------------------------------ */
/* Requisition CRUD                                                    */
/* ------------------------------------------------------------------ */

function nextRequisitionId() {
  const highest = state.requisitions.reduce((max, r) => {
    const match = /^REQ-(\d+)$/.exec(r.id);
    return match ? Math.max(max, Number.parseInt(match[1], 10)) : max;
  }, 0);
  return `REQ-${String(highest + 1).padStart(4, '0')}`;
}

function openRequisitionDialog({ requisition = null, itemId = '' } = {}, trigger) {
  const items = allItems();
  if (items.length === 0 && !requisition) {
    announce('Add a custom item or load the catalog before creating a requisition.');
    return;
  }

  els.reqForm.reset();
  els.reqForm.dataset.editingId = requisition ? requisition.id : '';
  els.reqDialogTitle.textContent = requisition ? `Edit ${requisition.id}` : 'New requisition';
  els.reqSubmit.textContent = requisition ? 'Save changes' : 'Save draft';

  const options = [h('option', { value: '' }, 'Select an item')];
  const known = new Set(items.map((item) => item.id));
  if (requisition && !known.has(requisition.itemId)) {
    options.push(
      h('option', { value: requisition.itemId }, `${requisition.itemTitle} (${currency.format(requisition.unitPrice)})`)
    );
  }
  for (const item of items) {
    options.push(h('option', { value: item.id }, `${item.title} (${currency.format(item.price)})`));
  }
  els.reqItem.replaceChildren(...options);

  els.reqNeededBy.min = requisition ? '' : localIsoDate(new Date());

  if (requisition) {
    els.reqItem.value = requisition.itemId;
    els.reqQuantity.value = String(requisition.quantity);
    els.reqDepartment.value = requisition.department;
    els.reqNeededBy.value = requisition.neededBy;
    els.reqJustification.value = requisition.justification;
    els.reqForm.elements.priority.value = requisition.priority;
  } else {
    els.reqItem.value = itemId;
  }
  openDialog(els.reqDialog, trigger);
}

function saveRequisitionFromForm() {
  const editingId = els.reqForm.dataset.editingId;
  const existing = editingId ? state.requisitions.find((r) => r.id === editingId) : null;

  const itemId = els.reqItem.value;
  let item = findItem(itemId);
  if (!item && existing && existing.itemId === itemId) {
    item = { id: existing.itemId, title: existing.itemTitle, price: existing.unitPrice };
  }
  if (!item) {
    els.reqItem.setCustomValidity('Choose an item from the list.');
    els.reqItem.reportValidity();
    return;
  }

  const quantity = Number.parseInt(els.reqQuantity.value, 10);
  const justification = els.reqJustification.value.trim();
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
    els.reqQuantity.setCustomValidity('Enter a whole number from 1 to 10,000.');
    els.reqQuantity.reportValidity();
    return;
  }
  if (justification.length < 10) {
    els.reqJustification.setCustomValidity('Explain the need in at least 10 characters.');
    els.reqJustification.reportValidity();
    return;
  }

  const now = new Date().toISOString();
  const fields = {
    itemId: item.id,
    itemTitle: item.title,
    unitPrice: roundMoney(item.price),
    quantity,
    department: els.reqDepartment.value,
    neededBy: els.reqNeededBy.value,
    justification,
    priority: els.reqForm.elements.priority.value === 'Urgent' ? 'Urgent' : 'Standard',
    updated: now
  };

  if (existing) {
    state.requisitions = state.requisitions.map((r) =>
      r.id === existing.id
        ? { ...r, ...fields, status: r.status === STATUS.REJECTED ? STATUS.DRAFT : r.status }
        : r
    );
  } else {
    state.requisitions = [
      ...state.requisitions,
      {
        id: nextRequisitionId(),
        ...fields,
        status: STATUS.DRAFT,
        requesterEmail: state.user.email,
        requesterName: state.user.name,
        created: now
      }
    ];
  }
  store.write(KEYS.requisitions, state.requisitions);

  closeDialog(els.reqDialog, 'saved');
  renderRequisitions();
  renderSnapshot();
  announce(existing ? `Saved changes to ${existing.id}.` : 'Requisition saved as a draft. Choose Submit to send it for approval.');
}

function setRequisitionStatus(id, status, message) {
  const target = state.requisitions.find((r) => r.id === id);
  if (!target) {
    return;
  }
  state.requisitions = state.requisitions.map((r) =>
    r.id === id ? { ...r, status, updated: new Date().toISOString() } : r
  );
  store.write(KEYS.requisitions, state.requisitions);
  renderRequisitions();
  renderSnapshot();
  announce(message);
}

async function handleRequisitionAction(action, id, trigger) {
  const target = state.requisitions.find((r) => r.id === id);
  if (!target || !state.user || !requisitionActions(target).includes(action)) {
    return;
  }

  if (action === 'edit') {
    openRequisitionDialog({ requisition: target }, trigger);
  } else if (action === 'submit') {
    setRequisitionStatus(id, STATUS.SUBMITTED, `${id} submitted for approval.`);
  } else if (action === 'approve') {
    setRequisitionStatus(id, STATUS.APPROVED, `${id} approved.`);
  } else if (action === 'reject') {
    const confirmed = await confirmAction(
      { title: 'Reject requisition', message: `Reject ${id}? The requester can edit it and submit it again.`, confirmLabel: 'Reject requisition' },
      trigger
    );
    if (confirmed) {
      setRequisitionStatus(id, STATUS.REJECTED, `${id} rejected.`);
    }
  } else if (action === 'delete') {
    const confirmed = await confirmAction(
      { title: 'Delete requisition', message: `Delete ${id}? This cannot be undone.`, confirmLabel: 'Delete requisition' },
      trigger
    );
    if (confirmed) {
      state.requisitions = state.requisitions.filter((r) => r.id !== id);
      store.write(KEYS.requisitions, state.requisitions);
      renderRequisitions();
      renderSnapshot();
      announce(`Deleted ${id}.`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Sorting, view and theme                                             */
/* ------------------------------------------------------------------ */

function applySelectSort() {
  const value = els.sortSelect.value;
  if (value === 'featured') {
    state.sortKey = 'featured';
    state.sortDir = 'asc';
  } else {
    const index = value.lastIndexOf('-');
    state.sortKey = value.slice(0, index);
    state.sortDir = value.slice(index + 1);
  }
  renderCatalog();
  announceStatus(`Sorted by ${SORT_LABELS[state.sortKey]}${state.sortKey === 'featured' ? '' : `, ${state.sortDir === 'asc' ? 'ascending' : 'descending'}`}.`);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  els.themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
}

function initialTheme() {
  const saved = store.read(KEYS.theme, null);
  if (saved === 'dark' || saved === 'light') {
    return saved;
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function focusTab(category) {
  const tab = $(`tab-${slug(category)}`);
  if (tab) {
    tab.focus();
  }
}

function selectCategory(category, moveFocus) {
  state.category = category;
  renderTabs();
  renderCatalog();
  if (moveFocus) {
    focusTab(category);
  }
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */

async function loadData() {
  state.loading = true;
  hideError();
  renderCatalog();
  renderSource();

  try {
    const result = await loadCatalog();
    state.apiProducts = result.products;
    state.source = result.source;
    state.savedAt = result.savedAt;
    if (result.error) {
      showError(
        `${result.error.message} Showing the copy saved on ${dateTimeFormat.format(new Date(result.savedAt))}.`,
        true
      );
    }
  } catch (error) {
    state.apiProducts = [];
    state.source = 'none';
    state.savedAt = null;
    showError(`${error.message} No saved copy is available yet, so only your custom items are shown.`, true);
  } finally {
    state.loading = false;
    renderAll();
  }
}

/* ------------------------------------------------------------------ */
/* Event wiring                                                        */
/* ------------------------------------------------------------------ */

function wireEvents() {
  els.filterForm.addEventListener('submit', (event) => event.preventDefault());

  els.searchInput.addEventListener('input', () => {
    state.query = els.searchInput.value;
    renderCatalog();
  });

  els.sortSelect.addEventListener('change', applySelectSort);

  els.clearFilters.addEventListener('click', () => {
    state.query = '';
    state.category = 'all';
    els.searchInput.value = '';
    renderTabs();
    renderCatalog();
    els.searchInput.focus();
  });

  for (const [button, view] of [[els.viewGrid, 'grid'], [els.viewTable, 'table']]) {
    button.addEventListener('click', () => {
      state.view = view;
      renderCatalog();
      announceStatus(`${view === 'grid' ? 'Grid' : 'Table'} view.`);
    });
  }

  els.tabs.addEventListener('click', (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) {
      selectCategory(tab.dataset.category, false);
    }
  });

  els.tabs.addEventListener('keydown', (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (!tab) {
      return;
    }
    const tabs = [...els.tabs.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(tab);
    let next = null;
    if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
    else if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    if (next) {
      event.preventDefault();
      selectCategory(next.dataset.category, true);
    }
  });

  els.catalogTable.querySelector('thead').addEventListener('click', (event) => {
    const th = event.target.closest('th[data-sort-key]');
    if (!th) {
      return;
    }
    const key = th.dataset.sortKey;
    state.sortDir = state.sortKey === key && state.sortDir === 'asc' ? 'desc' : 'asc';
    state.sortKey = key;
    renderCatalog();
    announceStatus(`Sorted by ${SORT_LABELS[key]}, ${state.sortDir === 'asc' ? 'ascending' : 'descending'}.`);
  });

  els.reqTable.querySelector('thead').addEventListener('click', (event) => {
    const th = event.target.closest('th[data-sort-key]');
    if (!th) {
      return;
    }
    const key = th.dataset.sortKey;
    state.reqSortDir = state.reqSortKey === key && state.reqSortDir === 'asc' ? 'desc' : 'asc';
    state.reqSortKey = key;
    renderRequisitions();
    announceStatus(`Requisitions sorted by ${SORT_LABELS[key]}, ${state.reqSortDir === 'asc' ? 'ascending' : 'descending'}.`);
  });

  const onItemAction = (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) {
      return;
    }
    const { action, id } = button.dataset;
    if (action === 'request') {
      requireAuth((trigger) => openRequisitionDialog({ itemId: id }, trigger), button);
    } else if (action === 'edit-item') {
      const item = state.custom.find((candidate) => candidate.id === id);
      if (item) openItemDialog(item, button);
    } else if (action === 'delete-item') {
      deleteItem(id, button);
    }
  };
  els.grid.addEventListener('click', onItemAction);
  els.tableBody.addEventListener('click', onItemAction);

  els.reqBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (button && button.dataset.action.startsWith('req-')) {
      handleRequisitionAction(button.dataset.action.slice(4), button.dataset.id, button);
    }
  });

  els.addItemButton.addEventListener('click', () => requireAuth((trigger) => openItemDialog(null, trigger), els.addItemButton));
  els.newReqButton.addEventListener('click', () => requireAuth((trigger) => openRequisitionDialog({}, trigger), els.newReqButton));

  els.authButton.addEventListener('click', () => {
    if (state.user) {
      signOut();
    } else {
      requireAuth(() => {}, els.authButton);
    }
  });

  els.loginForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const session = signIn(els.loginEmail.value, els.loginPassword.value);
    if (!session) {
      els.loginError.textContent = 'That email and password do not match a demo account. Check the details listed under Demo accounts and try again.';
      els.loginError.hidden = false;
      els.loginPassword.focus();
      return;
    }
    state.user = session;
    closeDialog(els.loginDialog, 'signed-in');
    renderAll();
    announce(`Signed in as ${session.name}, ${ROLE_LABELS[session.role]}.`);
  });

  els.loginDialog.addEventListener('close', () => {
    const action = pendingAction;
    pendingAction = null;
    if (action && state.user) {
      setTimeout(action, 0);
    }
  });

  els.itemForm.addEventListener('submit', (event) => {
    event.preventDefault();
    saveItemFromForm();
  });
  els.itemImage.addEventListener('input', () => els.itemImage.setCustomValidity(''));
  els.itemPrice.addEventListener('input', () => els.itemPrice.setCustomValidity(''));

  els.reqForm.addEventListener('submit', (event) => {
    event.preventDefault();
    saveRequisitionFromForm();
  });
  for (const field of [els.reqItem, els.reqQuantity, els.reqJustification]) {
    field.addEventListener('input', () => field.setCustomValidity(''));
  }

  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    store.write(KEYS.theme, next);
  });

  els.retryButton.addEventListener('click', loadData);
  els.dismissError.addEventListener('click', hideError);

  window.addEventListener('online', () => {
    announce('Back online. Refreshing the catalog.');
    loadData();
  });
  window.addEventListener('offline', () => {
    showError('You appear to be offline. Saved catalog data, custom items and requisitions are still available.');
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (document.querySelector('dialog[open]')) {
      return;
    }
    const target = event.target;
    const typing =
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    if (typing) {
      return;
    }
    if (event.key === '/') {
      event.preventDefault();
      els.searchInput.focus();
    } else if (event.key.toLowerCase() === 'n') {
      event.preventDefault();
      requireAuth((trigger) => openRequisitionDialog({}, trigger), document.activeElement);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

function init() {
  state.custom = sanitizeCustomItems(store.read(KEYS.custom, []));
  state.requisitions = sanitizeRequisitions(store.read(KEYS.requisitions, []));
  state.user = loadSession();

  applyTheme(initialTheme());
  setupDialogs();
  wireEvents();
  renderAll();
  loadData();
}

init();
