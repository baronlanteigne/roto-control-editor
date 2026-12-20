// The matched colours the page draws with, kept in this browser.

import { Looks, parseLooks } from '../src/looks.js';
import { DEFAULT_LOOKS } from '../src/looks-default.js';

const KEY = 'roto-colours';

function saved() {
  try {
    const text = localStorage.getItem(KEY);
    return text ? parseLooks(text) : null;
  } catch {
    return null;   // storage off, or not ours: the table shipped
  }
}

const own = saved();
export const looks = new Looks(own ?? DEFAULT_LOOKS);
let shipped = !own;

/** Nothing matched or imported in this browser: the colours are those the editor comes with. */
export const isShipped = () => shipped;

/** False if the browser keeps nothing: export the table then. */
export function saveLooks() {
  shipped = false;
  try {
    localStorage.setItem(KEY, JSON.stringify(looks));
    return true;
  } catch {
    return false;
  }
}

/** Back to the table shipped. */
export function resetLooks() {
  looks.load(DEFAULT_LOOKS);
  shipped = true;
  try {
    localStorage.removeItem(KEY);
  } catch { /* nothing kept anyway */ }
}
