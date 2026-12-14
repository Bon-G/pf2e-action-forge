export const L = (key) => game.i18n.localize(`AF.${key}`);
export const F = (key, data) => game.i18n.format(`AF.${key}`, data);
export const has = (key) => game.i18n.has(`AF.${key}`);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
