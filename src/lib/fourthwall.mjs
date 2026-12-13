// Loads the WNYMesh shop's products from Fourthwall when the site is built.
//
// The shop itself (products, payments, sales tax, printing and shipping) stays on
// Fourthwall. This site shows the products and keeps a small cart in the visitor's
// browser; "Check out" sends the cart to Fourthwall's checkout on shop.wnymesh.org.
//
// Products come from the Fourthwall Storefront API when FOURTHWALL_STOREFRONT_TOKEN is
// set (Fourthwall dashboard > Settings > For developers > Storefront token). Without it,
// or if the API can't be reached, the build falls back to src/data/shop-fallback.json,
// whose products link straight to shop.wnymesh.org instead of having pages here.
// Prices and stock refresh on every deploy.

export const SHOP_DOMAIN = 'shop.wnymesh.org';
export const SHOP_URL = `https://${SHOP_DOMAIN}`;
const API = 'https://storefront-api.fourthwall.com/v1';

/**
 * @typedef {{ name: string, hex?: string }} Color
 * @typedef {{ id: string, color: string | null, size: string | null, price: number, compareAt: number | null, available: boolean, images: string[] }} Variant
 * @typedef {{
 *   slug: string, name: string, descriptionHtml: string, images: string[], priceFrom: number,
 *   priceTo: number, currency: string, colors: Color[], sizes: string[], variants: Variant[], available: boolean,
 *   shopUrl: string, hasPage: boolean,
 * }} Product
 */

const num = (v) => {
  const n = typeof v === 'object' && v !== null ? Number(v.value) : Number(v);
  return Number.isFinite(n) ? n : null;
};
const uniq = (arr) => [...new Set(arr.filter(Boolean))];
const imageUrl = (img) => (typeof img === 'string' ? img : img?.url ?? img?.transformedUrl ?? null);

/** Removes anything that could run code from Fourthwall's product description HTML. */
export function cleanHtml(html = '') {
  return String(html)
    .replace(/<(script|style|iframe|object|embed|form)[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|link|meta)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

function variantAvailable(v) {
  const stock = v.stock;
  if (v.available === false || v.state?.type === 'SOLD_OUT') return false;
  if (!stock) return true;
  if (stock.type === 'UNLIMITED') return true;
  if (stock.type === 'LIMITED') return Number(stock.inStock ?? stock.quantity ?? 0) > 0;
  return true;
}

/** Turns one Storefront API product into the shape the shop pages use. Returns null for anything that can't be sold here. */
export function normalizeProduct(p) {
  if (!p || !p.slug || !p.name) return null;
  if (p.type && p.type !== 'PRODUCT') return null; // bundles need a different cart flow; they stay on shop.wnymesh.org
  const variants = (p.variants ?? [])
    .map((v) => {
      const price = num(v.unitPrice ?? v.price);
      if (!v.id || price === null) return null;
      return {
        id: String(v.id),
        color: v.attributes?.color?.name ?? null,
        colorHex: v.attributes?.color?.swatch ?? null,
        size: v.attributes?.size?.name ?? null,
        price,
        compareAt: num(v.compareAtPrice),
        available: variantAvailable(v),
        images: uniq((v.images ?? []).map(imageUrl)),
      };
    })
    .filter(Boolean);
  if (!variants.length) return null;

  const colors = [];
  for (const v of variants) {
    if (v.color && !colors.some((c) => c.name === v.color)) {
      colors.push(v.colorHex ? { name: v.color, hex: v.colorHex } : { name: v.color });
    }
  }
  const productSoldOut = p.state?.type === 'SOLD_OUT' || p.state?.available === false;
  const forSale = variants.filter((v) => v.available);
  const priced = forSale.length ? forSale : variants;
  return {
    slug: String(p.slug),
    name: String(p.name),
    descriptionHtml: cleanHtml(p.description ?? ''),
    images: uniq([...(p.images ?? []).map(imageUrl), ...variants.flatMap((v) => v.images)]),
    priceFrom: Math.min(...priced.map((v) => v.price)),
    priceTo: Math.max(...priced.map((v) => v.price)),
    currency: (p.variants?.[0]?.unitPrice?.currency ?? 'USD').toUpperCase(),
    // A product with a single color doesn't need a color picker.
    colors: colors.length > 1 ? colors : [],
    sizes: uniq(variants.map((v) => v.size)),
    variants: variants.map(({ colorHex, ...v }) => ({ ...v, available: v.available && !productSoldOut })),
    available: !productSoldOut && forSale.length > 0,
    shopUrl: `${SHOP_URL}/products/${encodeURIComponent(p.slug)}`,
    hasPage: true,
  };
}

/** Turns one entry of src/data/shop-fallback.json into a product card that links to shop.wnymesh.org. */
export function fallbackProduct(p) {
  return {
    slug: p.slug,
    name: p.name,
    descriptionHtml: '',
    images: p.image ? [p.image] : [],
    priceFrom: p.priceFrom,
    priceTo: p.priceTo ?? p.priceFrom,
    currency: p.currency ?? 'USD',
    colors: p.colors ?? [],
    sizes: p.sizes ?? [],
    variants: [],
    available: true,
    shopUrl: `${SHOP_URL}/products/${encodeURIComponent(p.slug)}`,
    hasPage: false,
  };
}

/** Fetches every product in the shop's "all" collection, page by page. */
export async function fetchProducts(token, fetchImpl = fetch) {
  const products = [];
  for (let page = 0; page < 20; page++) {
    const url = `${API}/collections/all/products?storefront_token=${encodeURIComponent(token)}&page=${page}&size=50`;
    const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`Fourthwall Storefront API answered ${res.status}`);
    const body = await res.json();
    const results = Array.isArray(body) ? body : body.results ?? [];
    products.push(...results.map(normalizeProduct).filter(Boolean));
    if (!body.paging?.hasNextPage) break;
  }
  return products;
}

let cached;

/** The shop's products for this build: live from Fourthwall when possible, otherwise the fallback list. */
export async function getProducts({ token, fallback }) {
  if (cached) return cached;
  if (token) {
    try {
      const live = await fetchProducts(token);
      if (live.length) return (cached = { products: live, live: true });
      console.warn('[shop] Fourthwall returned no products; using the fallback list.');
    } catch (err) {
      console.warn(`[shop] Couldn't load products from Fourthwall (${err.message}); using the fallback list.`);
    }
  } else {
    console.warn('[shop] FOURTHWALL_STOREFRONT_TOKEN is not set; using the fallback product list.');
  }
  return (cached = { products: fallback.products.map(fallbackProduct), live: false });
}

/** Fourthwall checkout link for a cart of { variantId: quantity }. */
export function checkoutUrl(items) {
  const products = Object.entries(items)
    .filter(([id, qty]) => id && qty > 0)
    .map(([id, qty]) => `${id}:${Math.min(99, Math.floor(qty))}`)
    .join(',');
  return `${SHOP_URL}/cart/checkout?products=${products}`;
}

export const formatPrice = (value, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: value % 1 ? 2 : 0 }).format(value);
