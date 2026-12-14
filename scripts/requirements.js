/** 요구 사항 판정 (아이템 유형·사용 방식 / 피트·액션 소유) */
import { MODULE_ID } from "./constants.js";
import { L, F } from "./i18n.js";

export function isPhysical(item) {
  try { return item?.isOfType ? item.isOfType("physical") : ["weapon", "armor", "shield", "equipment", "consumable", "backpack", "treasure"].includes(item?.type); } catch { return false; }
}
/** 착용/장비 상태인가 (손에 듦 / 착용 슬롯) */
export function isEquipped(item) {
  const e = item?.system?.equipped;
  if (!e) return false;
  if (e.carryType === "held") return (e.handsHeld ?? 0) > 0;
  if (e.carryType === "worn") return e.inSlot !== false && item.isInvested !== false;
  return false;
}
export function sourceOf(i) { return i?._stats?.compendiumSource ?? i?.flags?.core?.sourceId ?? null; }

/** 아이템이 requirement(kind: item) 한 줄에 맞는가 */
export function itemMatches(item, req) {
  if (!item || !isPhysical(item)) return false;
  const t = item.type;
  if (req.itemType !== "any") {
    if (req.itemType === "equipment") { if (!["equipment", "backpack"].includes(t)) return false; }
    else if (t !== req.itemType) return false;
  }
  if (req.itemType === "weapon" && req.weaponRange && req.weaponRange !== "any") {
    const ranged = typeof item.isRanged === "boolean" ? item.isRanged : !!item.system?.range;
    if (req.weaponRange === "ranged" && !ranged) return false;
    if (req.weaponRange === "melee" && ranged) return false;
  }
  if (req.usage && req.usage !== "any") {
    const u = String(item.system?.usage?.value ?? "");
    if (req.usage === "worn" && !u.startsWith("worn")) return false;
    if (req.usage === "held1" && u !== "held-in-one-hand") return false;
    if (req.usage === "held2" && u !== "held-in-two-hands") return false;
  }
  return true;
}

export function actorOwns(actor, req) {
  if (!actor) return false;
  return actor.items.some((i) => (req.slug && i.slug === req.slug) || (req.name && i.name === req.name) || (req.uuid && sourceOf(i) === req.uuid));
}

/** 소모품을 부여할 아이템이 모든 item 요구 사항을 만족하는가 */
export function hostAllowed(item, spec) {
  if (!isPhysical(item)) return false;
  const rows = (spec.requirements?.on ? spec.requirements.items : []).filter((r) => r.kind === "item");
  return rows.every((r) => itemMatches(item, r));
}

/**
 * 사용 시 요구 사항 검사.
 * - owns: 사용자가 해당 피트/액션을 가지고 있어야 함
 * - item: 부여 아이템(host)이 있으면 이미 만족한 것으로 보고, 없으면 장비 중인 아이템이 있어야 함
 */
export function checkRequirements(actor, spec, { host = null } = {}) {
  const failed = [];
  if (!spec.requirements?.on) return { ok: true, failed };
  for (const r of spec.requirements.items) {
    if (r.kind === "owns") {
      if (!actorOwns(actor, r)) failed.push(F("req.needOwn", { name: r.name || "?" }));
    } else if (r.kind === "item") {
      if (host) { if (!itemMatches(host, r)) failed.push(L("req.needItem")); continue; }
      const found = actor?.items.some((i) => isEquipped(i) && itemMatches(i, r));
      if (!found) failed.push(L("req.needItem"));
    }
  }
  return { ok: !failed.length, failed };
}
