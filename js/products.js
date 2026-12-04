// What he sells and for how much. The list is typed by the owner in the settings and kept in this
// device's settings; no price or term lives in this code. A quote keeps a copy of the product it
// was made with, so the case still shows it on a device without the list or after the list changes.
import { state } from './store.js';

export const VAT_RATE = 0.18;

export const products = () => (Array.isArray(state.cfg.products) ? state.cfg.products : []);
export const productById = (id) => (id ? products().find((p) => p.id === id) || null : null);

// The product a case uses: from the list, or the copy saved on the case.
export function productOf(c, id) {
  if (!id) return null;
  return productById(id) || (c && c.product && c.product.id === id ? c.product : null);
}

// The choices for a case: the list, plus the case's own product if the list here lacks it.
export function productOptions(c) {
  const list = products().map((p) => [p.id, p.name]);
  if (c && c.product && !list.some(([id]) => id === c.product.id)) list.push([c.product.id, c.product.name]);
  return list;
}

// The one product set for this problem, if exactly one is.
export function productFor(problem) {
  if (!problem) return null;
  const m = products().filter((p) => p.problem === problem);
  return m.length === 1 ? m[0] : null;
}

const addVat = (n) => Math.round((+n || 0) * (1 + VAT_RATE));

// What the client pays for this product: the total and the first payment (the advance, or all of it).
export function amounts(p, withVat) {
  const v = !!(p && p.vat && withVat);
  const total = v ? addVat(p.price) : Math.round(+p.price || 0);
  let first = total;
  if (p.plan === 'split' && +p.advance > 0) first = Math.min(total, v ? addVat(p.advance) : Math.round(+p.advance));
  return { total, first };
}

// The first payment on a deal of this amount (a lower agreed price caps the advance).
export function firstPay(p, withVat, amount) {
  if (!p || !(amount > 0)) return amount || 0;
  return p.plan === 'split' ? Math.min(amounts(p, withVat).first, amount) : amount;
}

// A copy kept on the case.
export const snapshot = (p) => ({ ...p });
