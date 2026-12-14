/** 컴펜디엄/월드 아이템 검색 (액션·피트·주문) */
import { MODULE_ID, SPELL_FORGE_ID } from "./constants.js";

let cache = null;
async function load() {
  if (cache) return cache;
  const out = [];
  for (const pack of game.packs) {
    if (pack.documentName !== "Item") continue;
    try {
      const idx = await pack.getIndex();
      for (const e of idx) if (["action", "feat", "spell"].includes(e.type)) out.push({ uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name, type: e.type, img: e.img, pack: pack.title });
    } catch { /* 접근 불가 팩 무시 */ }
  }
  cache = out;
  return out;
}

/** types: ["action","feat"] 등. 월드 아이템과 컴펜디엄 모두 검색, 최대 30개 */
export async function searchItems(query, types) {
  const q = String(query ?? "").trim().toLowerCase();
  if (q.length < 1) return [];
  const world = game.items.filter((i) => types.includes(i.type)).map((i) => ({ uuid: i.uuid, name: i.name, type: i.type, img: i.img, pack: game.i18n.localize("AF.search.world"), forge: !!i.getFlag(SPELL_FORGE_ID, "spec") || !!i.getFlag(MODULE_ID, "spec") }));
  const all = [...world, ...(await load()).filter((e) => types.includes(e.type))];
  return all.filter((e) => e.name.toLowerCase().includes(q)).slice(0, 30);
}
/** 주문 제작기로 만든 월드 주문 (모듈이 켜져 있을 때) */
export function forgeSpells() {
  if (!game.modules.get(SPELL_FORGE_ID)?.active) return [];
  return game.items.filter((i) => i.type === "spell" && i.getFlag(SPELL_FORGE_ID, "spec")).map((i) => ({ uuid: i.uuid, name: i.name, type: "spell", img: i.img, pack: "주문 제작기" }));
}
export function clearSearchCache() { cache = null; }
