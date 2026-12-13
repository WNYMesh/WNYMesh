import fallback from '../data/shop-fallback.json';
import { getProducts } from './fourthwall.mjs';

export { SHOP_URL, checkoutUrl, formatPrice } from './fourthwall.mjs';

/** The shop's products for this build (see fourthwall.mjs for where they come from). */
export const loadShop = () =>
  getProducts({ token: import.meta.env.FOURTHWALL_STOREFRONT_TOKEN ?? process.env.FOURTHWALL_STOREFRONT_TOKEN, fallback });
