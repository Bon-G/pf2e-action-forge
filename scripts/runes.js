/** 무기·방어구·방패에 장착된 속성 룬의 설명을 아이템 설명 하단에 접이식으로 추가 (액션화용, GM 옵션) */
import { MODULE_ID } from "./constants.js";
import { L, esc } from "./i18n.js";

const TYPES = ["weapon", "armor", "shield"];
const SECTION = /<section class="af-runes">[\s\S]*?<\/section>/;
const on = () => { try { return !!game.settings.get(MODULE_ID, "runeDescriptions"); } catch { return false; } };
const cache = new Map();
let indexes = null;

export const runeSlugsOf = (item) => (TYPES.includes(item?.type) ? (item.system?.runes?.property ?? []).filter(Boolean) : []);

const toks = (str) => String(str ?? "").replace(/[^\x00-\x7F]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9\u3131-\uD79D]+/g, " ").trim().split(/\s+/).filter((t) => t && t !== "rune").sort().join("|");
const plain = (str) => String(str ?? "").toLowerCase().replace(/[\s\-_()'’·]/g, "").replace(/룬$/, "");

async function loadIndexes() {
  if (indexes) return indexes;
  indexes = [];
  for (const pack of game.packs) {
    if (pack.documentName !== "Item") continue;
    try {
      const idx = await pack.getIndex({ fields: ["system.usage.value", "system.traits.value"] });
      const list = idx.filter((x) => /^etched-onto/.test(x.system?.usage?.value ?? "") || (x.system?.traits?.value ?? []).includes("rune"));
      if (list.length) indexes.push({ pack, list });
    } catch { /* 무시 */ }
  }
  return indexes;
}

/** 룬 슬러그 → 이름 후보 (영문 슬러그 토큰 + 시스템이 번역한 이름) */
function nameCandidates(slug) {
  const out = new Set();
  const R = CONFIG.PF2E?.runes ?? {};
  for (const kind of ["weapon", "armor", "shield"]) {
    const key = R[kind]?.property?.[slug]?.name;
    if (key) { const t = game.i18n.localize(key); if (t && t !== key) out.add(plain(t)); }
  }
  return out;
}

/** 룬 슬러그 → { name, html } : 아이템의 system.slug 대신 이름/토큰으로 찾는다 */
export async function runeInfo(slug) {
  if (cache.has(slug)) return cache.get(slug);
  let out = null;
  try {
    const want = toks(slug), names = nameCandidates(slug);
    const found = [];
    for (const { pack, list } of await loadIndexes()) {
      const stripEn = (n) => plain(String(n ?? "").replace(/\(?[A-Za-z][\s\S]*$/, ""));
      for (const e of list.filter((x) => toks(x.name) === want || toks(x.system?.slug) === want || names.has(plain(x.name)) || names.has(stripEn(x.name)))) {
        const doc = await pack.getDocument(e._id);
        found.push({ name: doc.name, html: doc.system?.description?.value ?? "" });
      }
    }
    // 한글 번역본이 있으면 그것을 우선 사용
    out = found.find((x) => /[가-힣]/.test(x.html)) ?? found.find((x) => /[가-힣]/.test(x.name)) ?? found[0] ?? null;
    if (!out) console.warn(MODULE_ID, `룬 '${slug}'의 설명을 찾지 못했습니다.`);
  } catch (err) { console.warn(MODULE_ID, "룬 검색 실패", err); }
  if (out) cache.set(slug, out);
  return out;
}

async function sectionFor(item) {
  const parts = [];
  for (const slug of runeSlugsOf(item)) {
    const r = await runeInfo(slug);
    if (r?.html) parts.push(`<details class="af-rune" data-af-rune="${esc(r.name)}"><summary>${esc(L("rune.title"))}: ${esc(r.name)}</summary>${r.html}</details>`);
  }
  return parts.length ? `<section class="af-runes"><hr>${parts.join("")}</section>` : "";
}

const busy = new Set();
export async function syncRuneDescription(item) {
  if (!TYPES.includes(item?.type) || busy.has(item.uuid)) return;
  busy.add(item.uuid);
  try {
    const cur = item.system?.description?.value ?? "";
    const base = cur.replace(SECTION, "");
    const next = on() ? base + (await sectionFor(item)) : base;
    if (next !== cur) await item.update({ "system.description.value": next });
  } catch (e) { console.warn(MODULE_ID, "룬 설명 동기화 실패", e); }
  finally { busy.delete(item.uuid); }
}

export async function syncAllRunes() {
  if (!game.users.activeGM?.isSelf) return;
  const items = [...game.items, ...game.actors.flatMap((a) => [...a.items])].filter((i) => TYPES.includes(i.type) && (runeSlugsOf(i).length || SECTION.test(i.system?.description?.value ?? "")));
  for (const i of items) await syncRuneDescription(i);
}

export function registerRuneHooks() {
  const gm = () => game.users.activeGM?.isSelf;
  Hooks.on("createItem", (item) => { if (gm() && on() && runeSlugsOf(item).length) syncRuneDescription(item); });
  Hooks.on("updateItem", (item, changes) => {
    if (!gm() || !TYPES.includes(item.type)) return;
    if (changes.system?.runes || (on() && changes.system?.description && !SECTION.test(item.system.description?.value ?? "") && runeSlugsOf(item).length)) syncRuneDescription(item);
  });
}
