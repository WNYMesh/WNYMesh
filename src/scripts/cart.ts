// The shop cart lives in the visitor's browser (localStorage). Checkout sends it to
// Fourthwall on shop.wnymesh.org, which handles payment, sales tax and shipping.
import { checkoutUrl } from '../lib/fourthwall.mjs';

export interface CartLine {
  variantId: string;
  slug: string;
  name: string;
  options: string;
  price: number;
  currency: string;
  image?: string;
  qty: number;
}

const KEY = 'wnymesh-shop-cart';
const MAX_QTY = 20;

export function readCart(): CartLine[] {
  try {
    const lines = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(lines) ? lines.filter((l) => l && l.variantId && l.qty > 0) : [];
  } catch {
    return [];
  }
}

function save(lines: CartLine[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    /* storage full or blocked: the cart just won't persist */
  }
  document.dispatchEvent(new CustomEvent('cart:change'));
}

export function addToCart(line: Omit<CartLine, 'qty'>, qty = 1) {
  const lines = readCart();
  const found = lines.find((l) => l.variantId === line.variantId);
  if (found) found.qty = Math.min(MAX_QTY, found.qty + qty);
  else lines.push({ ...line, qty: Math.min(MAX_QTY, qty) });
  save(lines);
}

export function setQty(variantId: string, qty: number) {
  const lines = readCart()
    .map((l) => (l.variantId === variantId ? { ...l, qty: Math.max(0, Math.min(MAX_QTY, qty)) } : l))
    .filter((l) => l.qty > 0);
  save(lines);
}

export const clearCart = () => save([]);
export const cartCount = () => readCart().reduce((n, l) => n + l.qty, 0);
export const cartCheckoutUrl = () => checkoutUrl(Object.fromEntries(readCart().map((l) => [l.variantId, l.qty])));

/** Keeps every [data-cart-count] element showing the number of items in the cart. */
export function bindCartCount() {
  const update = () => {
    const n = cartCount();
    document.querySelectorAll<HTMLElement>('[data-cart-count]').forEach((el) => {
      el.textContent = String(n);
      el.closest<HTMLElement>('[data-cart-link]')?.toggleAttribute('data-empty', n === 0);
    });
  };
  update();
  document.addEventListener('cart:change', update);
  window.addEventListener('storage', (e) => e.key === KEY && update());
}
