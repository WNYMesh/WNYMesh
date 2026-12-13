import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProduct, fetchProducts, checkoutUrl, cleanHtml, fallbackProduct, formatPrice } from './fourthwall.mjs';

const variant = (id, color, swatch, size, price, stock = { type: 'UNLIMITED' }) => ({
  id, name: 'Tee', sku: id, unitPrice: { value: price, currency: 'USD' },
  attributes: { description: `${color}, ${size}`, color: { name: color, swatch }, size: { name: size } },
  stock, images: [{ id: `img-${color}`, url: `https://cdn.example/${color}.webp` }],
});

const tee = {
  id: 'p1', type: 'PRODUCT', name: 'WNY MESH Tee', slug: 'wny-mesh-tee',
  description: '<p onclick="x()">Soft tee.</p><script>alert(1)</script>',
  images: [{ id: 'a', url: 'https://cdn.example/main.webp', width: 800, height: 800 }],
  state: { type: 'AVAILABLE' },
  variants: [
    variant('v1', 'Black', '#000000', 'M', 25),
    variant('v2', 'Black', '#000000', '2XL', 27),
    variant('v3', 'Navy', '#161324', 'M', 25, { type: 'LIMITED', inStock: 0 }),
  ],
};

test('normalizes a Storefront API product', () => {
  const p = normalizeProduct(tee);
  assert.equal(p.slug, 'wny-mesh-tee');
  assert.equal(p.priceFrom, 25);
  assert.equal(p.priceTo, 27);
  assert.deepEqual(p.colors, [{ name: 'Black', hex: '#000000' }, { name: 'Navy', hex: '#161324' }]);
  assert.deepEqual(p.sizes, ['M', '2XL']);
  assert.equal(p.variants.find((v) => v.id === 'v3').available, false);
  assert.equal(p.available, true);
  assert.equal(p.images[0], 'https://cdn.example/main.webp');
  assert.ok(p.images.includes('https://cdn.example/Navy.webp'));
  assert.equal(p.descriptionHtml, '<p>Soft tee.</p>');
  assert.equal(p.shopUrl, 'https://shop.wnymesh.org/products/wny-mesh-tee');
  assert.equal(p.hasPage, true);
});

test('drops a single color picker, bundles and products with no variants', () => {
  const one = normalizeProduct({ ...tee, variants: [variant('v1', 'White', '#fff', '11oz', 16)] });
  assert.deepEqual(one.colors, []);
  assert.equal(normalizeProduct({ ...tee, type: 'BUNDLE' }), null);
  assert.equal(normalizeProduct({ ...tee, variants: [] }), null);
});

test('marks a sold-out product unavailable', () => {
  const p = normalizeProduct({ ...tee, state: { type: 'SOLD_OUT' } });
  assert.equal(p.available, false);
  assert.ok(p.variants.every((v) => !v.available));
});

test('fetches every page of products', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    const page = Number(new URL(url).searchParams.get('page'));
    return { ok: true, json: async () => ({ results: [{ ...tee, slug: `tee-${page}` }], paging: { hasNextPage: page === 0 } }) };
  };
  const products = await fetchProducts('tok', fake);
  assert.deepEqual(products.map((p) => p.slug), ['tee-0', 'tee-1']);
  assert.match(calls[0], /\/v1\/collections\/all\/products\?storefront_token=tok&page=0/);
});

test('fails loudly on an API error so the build can fall back', async () => {
  await assert.rejects(fetchProducts('bad', async () => ({ ok: false, status: 401 })), /401/);
});

test('builds the Fourthwall checkout link', () => {
  assert.equal(checkoutUrl({ v1: 2, v2: 1, v3: 0 }), 'https://shop.wnymesh.org/cart/checkout?products=v1:2,v2:1');
});

test('strips scripts and handlers from description HTML', () => {
  assert.equal(cleanHtml('<a href="javascript:evil()">x</a><iframe src="y"></iframe>'), '<a href="#">x</a>');
});

test('fallback products link to shop.wnymesh.org', () => {
  const p = fallbackProduct({ slug: 'mug', name: 'Mug', priceFrom: 16, image: 'i.webp', colors: [], sizes: ['11oz'] });
  assert.equal(p.hasPage, false);
  assert.equal(p.shopUrl, 'https://shop.wnymesh.org/products/mug');
});

test('formats prices', () => {
  assert.equal(formatPrice(25), '$25');
  assert.equal(formatPrice(25.5), '$25.50');
});
