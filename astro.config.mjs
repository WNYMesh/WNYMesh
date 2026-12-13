import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import shop from './src/data/shop.json' with { type: 'json' };

const shopOpen = shop.open && Boolean(shop.storeUrl);

export default defineConfig({
  site: 'https://wnymesh.org',
  // Leave the shop out of the sitemap until it opens.
  integrations: [sitemap({ filter: (page) => shopOpen || !page.includes('/shop/') })],
});
