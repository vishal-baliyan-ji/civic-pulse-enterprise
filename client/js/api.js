/**
 * CivicPulse Enterprise REST client.
 *
 * Talks to https://fakestoreapi.com, normalises the payloads, and keeps a
 * localStorage copy of every successful response so the dashboard keeps working
 * when the network or the service is unavailable.
 */

const BASE_URL = 'https://fakestoreapi.com';
const CACHE_PREFIX = 'cpe.cache.';
const REQUEST_TIMEOUT_MS = 8000;

export class ApiError extends Error {
  constructor(message, { status = null, cause = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.cause = cause;
  }
}

/** Return a normalised https URL string, or '' when the value is not a safe https address. */
export function safeHttpsUrl(value) {
  if (typeof value !== 'string') {
    return '';
  }
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? url.href : '';
  } catch (error) {
    return '';
  }
}

function readCache(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.savedAt !== 'number' || !('data' in parsed)) {
      return null;
    }
    return parsed;
  } catch (error) {
    return null;
  }
}

function writeCache(key, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch (error) {
    // Storage may be full or disabled. The live response is still returned to the caller.
  }
}

/** Remove every cached API response. */
export function clearCache() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(CACHE_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch (error) {
    // Nothing to clear when storage is unavailable.
  }
}

async function request(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new ApiError(`The catalog service responded with status ${response.status}.`, {
        status: response.status
      });
    }
    return await response.json();
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error && error.name === 'AbortError') {
      throw new ApiError('The catalog service took too long to respond.', { cause: error });
    }
    throw new ApiError('The catalog service could not be reached.', { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Network first, cache second.
 * Resolves with { data, source: 'network' | 'cache', savedAt, error }.
 * Rejects only when the network fails and no usable cached copy exists.
 */
async function cachedRequest(cacheKey, path, isValid) {
  const cached = readCache(cacheKey);

  try {
    const data = await request(path);
    if (!isValid(data)) {
      throw new ApiError('The catalog service returned data in an unexpected format.');
    }
    writeCache(cacheKey, data);
    return { data, source: 'network', savedAt: Date.now(), error: null };
  } catch (error) {
    if (cached && isValid(cached.data)) {
      return { data: cached.data, source: 'cache', savedAt: cached.savedAt, error };
    }
    throw error;
  }
}

const isProductList = (data) =>
  Array.isArray(data) &&
  data.every(
    (item) =>
      item &&
      typeof item === 'object' &&
      (typeof item.id === 'number' || typeof item.id === 'string') &&
      typeof item.title === 'string' &&
      Number.isFinite(Number(item.price))
  );

const isCategoryList = (data) =>
  Array.isArray(data) && data.every((item) => typeof item === 'string');

/** Convert an API product into the shape used by the dashboard. */
export function normalizeProduct(raw) {
  const rate = Number(raw.rating && raw.rating.rate);
  const count = Number(raw.rating && raw.rating.count);
  return {
    id: `api-${raw.id}`,
    title: String(raw.title).trim().slice(0, 160),
    price: Math.round(Number(raw.price) * 100) / 100,
    category: String(raw.category || 'uncategorized').trim().toLowerCase(),
    description: String(raw.description || '').trim(),
    image: safeHttpsUrl(raw.image),
    rating: {
      rate: Number.isFinite(rate) ? rate : 0,
      count: Number.isFinite(count) ? count : 0
    },
    source: 'api'
  };
}

/** GET /products */
export function fetchProducts() {
  return cachedRequest('products', '/products', isProductList);
}

/** GET /products/categories */
export function fetchCategories() {
  return cachedRequest('categories', '/products/categories', isCategoryList);
}

/**
 * Load products and categories together.
 * A categories failure is tolerated: categories are derived from the products instead.
 */
export async function loadCatalog() {
  const [productsResult, categoriesResult] = await Promise.allSettled([
    fetchProducts(),
    fetchCategories()
  ]);

  if (productsResult.status === 'rejected') {
    throw productsResult.reason;
  }

  const products = productsResult.value.data.map(normalizeProduct);
  const categories =
    categoriesResult.status === 'fulfilled'
      ? categoriesResult.value.data.map((name) => name.trim().toLowerCase())
      : [...new Set(products.map((product) => product.category))];

  return {
    products,
    categories,
    source: productsResult.value.source,
    savedAt: productsResult.value.savedAt,
    error: productsResult.value.error
  };
}
