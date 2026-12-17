// FOOD-1 (Cam 2026-12-17): where a pro-shop catalog item is sold — the pro shop, or the snack bar (food and drink).
// Pure and browser-safe. One catalog, one register and one sale and Stripe flow; the section only sorts the register.
export const SHOP_SECTIONS = { pro_shop: 'Pro shop', snack_bar: 'Snack bar' } as const;
export type ShopSection = keyof typeof SHOP_SECTIONS;
export const isShopSection = (v: unknown): v is ShopSection => v === 'pro_shop' || v === 'snack_bar';
/** The tax types that are food or drink: a new item with one of these starts in the snack bar. */
export const FOOD_TAX = new Set(['snack', 'candy', 'soda', 'water', 'food']);
export const sectionOf = (i: { section?: string }): ShopSection => (isShopSection(i.section) ? i.section : 'pro_shop');
