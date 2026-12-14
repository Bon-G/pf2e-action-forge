/** 액션 사용: 요구 사항/빈도 검사 → 효과 채팅 카드 생성 → 액션·주문 사용, 액션 획득, 이펙트 */
import { MODULE_ID, SPELL_FORGE_ID, RANGE_FT } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { normalize, rangeFt, costOf, nativeFreq, hasStrike } from "./spec.js";
import { effectText, glyph } from "./describe.js";
import { checkRequirements, sourceOf } from "./requirements.js";
import { allowFree, addPending } from "./bus.js";
import { planVfx, playVfx } from "./vfx.js";
import { toVfxSpec } from "./vfxspec.js";
import * as tracker from "./tracker.js";

const LOG = (...a) => console.log(`%c${MODULE_ID}`, "color:#7a4bd1;font-weight:bold", ...a);
export const specOf = (item) => { const s = item?.getFlag?.(MODULE_ID, "spec"); return s ? normalize(s) : null; };
const setting = (k) => { try { return game.settings.get(MODULE_ID, k); } catch { return true; } };
export const actorOf = (doc) => doc?.actor ?? doc ?? null;

/* ---------- DC ---------- */
export function resolveDC(actor, dc) {
  if (dc?.mode === "fixed") return Number(dc.value) || 15;
  const spell = () => { try { const l = (actor?.spellcasting?.contents ?? []).map((e) => e.statistic?.dc?.value).filter(Boolean); return l.length ? Math.max(...l) : null; } catch { return null; } };
  const cls = () => { try { return actor?.classDC?.dc?.value ?? actor?.system?.attributes?.classDC?.dc ?? actor?.system?.attributes?.classDC?.value ?? actor?.getStatistic?.("class")?.dc?.value ?? null; } catch { return null; } };
  const key = () => {
    try {
      const attr = actor?.keyAttribute ?? actor?.system?.details?.keyability?.value;
      const mod = attr ? actor.system.abilities?.[attr]?.mod : null;
      if (mod == null) return null;
      const rank = actor.classDC?.rank ?? 1;
      return 10 + mod + (rank > 0 ? (actor.level ?? 1) + 2 * rank : 0);
    } catch { return null; }
  };
  const mode = dc?.mode ?? "auto";
  const [s, c, k] = [spell(), cls(), key()];
  const v = mode === "class" ? (c ?? k ?? s) : mode === "key" ? (k ?? c ?? s) : mode === "spell" ? (s ?? c) : mode === "higher" ? (s != null || c != null ? Math.max(s ?? 0, c ?? 0) : null) : (s ?? c);
  return v ?? 14 + (actor?.level ?? 1);
}

/* ---------- 사용 빈도 ---------- */
const WINDOW = { turn: 6, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 };
function usesWithin(item, f) {
  const uses = item.getFlag(MODULE_ID, "uses") ?? [];
  const wt = game.time.worldTime;
  const c = game.combat;
  return uses.filter((u) => {
    if (f.unit === "turn" && c?.started && u.cid === c.id) return c.round - u.round < f.span;
    return wt - u.wt < WINDOW[f.unit] * f.span;
  });
}
const hasNative = (item) => !!item?.system?.frequency?.max;
export const isNativeFreq = hasNative;
export function freqRemaining(item, spec) {
  if (!spec.frequency.on) return Infinity;
  if (hasNative(item)) return Math.max(0, Number(item.system.frequency.value ?? item.system.frequency.max));
  return Math.max(0, spec.frequency.max - usesWithin(item, spec.frequency).length);
}
export async function recordUse(item, spec) {
  if (!spec.frequency.on) return;
  if (hasNative(item)) {
    const v = Number(item.system.frequency.value ?? item.system.frequency.max);
    if (v > 0) await item.update({ "system.frequency.value": v - 1 });
    return;
  }
  const c = game.combat;
  const list = usesWithin(item, spec.frequency);
  list.push({ wt: game.time.worldTime, cid: c?.started ? c.id : null, round: c?.round ?? 0 });
  await item.setFlag(MODULE_ID, "uses", list);
}
export async function resetUses(item) {
  if (hasNative(item)) return item.update({ "system.frequency.value": item.system.frequency.max });
  return item.unsetFlag(MODULE_ID, "uses");
}
/** 이미 만든 액션 아이템에 PF2e 기본 빈도 필드를 채움 (GM) */
export async function syncNativeFreq(item) {
  try {
    const spec = specOf(item);
    if (!spec || item.type !== "action") return;
    const nf = nativeFreq(spec.frequency);
    const cur = item.system.frequency;
    if (nf && (!cur || cur.max !== nf.max || cur.per !== nf.per)) await item.update({ "system.frequency": nf });
    else if (!nf && cur?.max) await item.update({ "system.-=frequency": null });
  } catch (e) { console.warn(MODULE_ID, "빈도 동기화 실패", e); }
}

/* ---------- 대상 ---------- */
const casterTokenOf = (actor) => canvas.tokens?.controlled.find((t) => t.actor === actor) ?? actor?.getActiveTokens?.()[0] ?? canvas.tokens?.controlled[0] ?? null;
function relation(a, b) {
  if (!a || !b) return "enemy";
  if (a === b) return "self";
  try { if (a.isAllyOf?.(b)) return "ally"; if (a.isEnemyOf?.(b)) return "enemy"; } catch { /* 폴백 */ }
  return a.token?.disposition === b.token?.disposition ? "ally" : "enemy";
}
export const relationOf = relation;
export function distanceBetween(a, b) {
  try { if (a.distanceTo) return a.distanceTo(b); } catch { /* 폴백 */ }
  const g = canvas.grid;
  const d = g.measurePath([a.center, b.center]).distance;
  return Math.max(0, d - (a.document.width + b.document.width) * g.distance / 2 + g.distance);
}
/** 사용자가 지정한 대상 중 조건에 맞는 것만 */
export function pickTargets(effect, casterToken, casterActor, forced = null) {
  const warn = [];
  if (effect.who === "self") return { tokens: casterToken ? [casterToken] : [], warn };
  if (effect.who === "prev") return { tokens: [...(forced ?? [])], warn };
  const sel = forced ?? [...game.user.targets];
  const ok = [];
  const max = effect.kind === "area" ? Infinity : rangeFt(effect.range);
  for (const t of sel) {
    const rel = relation(casterActor, t.actor);
    if (effect.who === "enemy" && rel !== "enemy") { warn.push(F("warn.notEnemy", { name: t.name })); continue; }
    if (effect.who === "ally" && rel === "enemy") { warn.push(F("warn.notAlly", { name: t.name })); continue; }
    if (casterToken && t !== casterToken && max !== Infinity && distanceBetween(casterToken, t) > max + 0.01) { warn.push(F("warn.outOfRange", { name: t.name })); continue; }
    ok.push(t);
  }
  return { tokens: ok, warn };
}

/* ---------- 카드 ---------- */
const tmpl = { burst: "burst", cone: "cone", line: "line", emanation: "emanation" };
function blockHTML(b, ctx) {
  const parts = [];
  const head = b.kind === "area"
    ? F("desc.area", { shape: L(`shape.${b.area.shape}`), size: b.area.size, range: b.area.shape === "emanation" ? "" : L(`range.${b.range}`), who: L(`who.${b.who}`) })
    : b.who === "self" ? L("desc.self") : F("desc.target", { who: L(`who.${b.who}`), range: L(`range.${b.range}`) });
  parts.push(`<p class="af-bhead"><strong>${esc(head)}</strong></p>`);
  if (b.kind === "area") {
    const w = b.area.shape === "line" ? `|width:${b.area.width || 5}` : "";
    parts.push(`<p>@Template[type:${tmpl[b.area.shape]}|distance:${b.area.size}${w}]{${esc(F("card.place", { shape: L(`shape.${b.area.shape}`), size: b.area.size }))}}</p>`);
  }
  const lines = [];
  for (const r of b.results) lines.push(`<li>${r.when === "auto" ? "" : `<em>${esc(L(`when.${r.when}`))}</em> `}${esc(ctx.resultText(r))}</li>`);
  if (lines.length) parts.push(`<ul class="af-rlist">${lines.join("")}</ul>`);
  const k = b.check.kind;
  if (k === "strike") parts.push(`<div class="af-toolbar"><button type="button" data-af-strike data-block="${b.id}"><i class="fa-solid fa-gavel"></i> ${esc(F("card.strike", { n: b.check.count }))}</button></div>`);
  else if (k === "save") {
    const btn = (uuid, name) => `<button type="button" data-af-save data-block="${b.id}" data-target="${esc(uuid)}"><i class="fa-solid fa-dice-d20"></i> ${esc(name)}</button>`;
    const label = `${b.check.basic ? L("desc.basic") : ""}${L(`save.${b.check.save}`)} DC ${b.check.dc.value}`;
    const rows = b.kind === "area" ? [] : (b.targets ?? []).map((t) => btn(t.uuid, `${t.name}: ${label}`));
    if (b.kind !== "area") rows.push(btn("", `${L("card.selected")}: ${label}`));
    parts.push(`<div class="af-toolbar af-col">${rows.join("")}</div>`);
  } else if (b.kind !== "area" && !(b.targets ?? []).length && b.who !== "self" && b.results.length) {
    parts.push(`<div class="af-toolbar"><button type="button" data-af-apply data-block="${b.id}"><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(L("card.apply"))}</button></div>`);
  }
  return `<div class="af-block" data-block="${b.id}">${parts.join("")}</div>`;
}

import { resultText } from "./resolve.js";

/* ---------- 액션/주문 사용 ---------- */
export async function useBasicOrItemAction(actor, def) {
  const doc = def.uuid ? await fromUuid(def.uuid) : null;
  const slug = def.slug || doc?.slug;
  allowFree(actor.id, "action");
  try {
    const reg = game.pf2e?.actions;
    const fn = slug && reg ? (reg.get?.(slug) ?? reg[slug.replace(/-(\w)/g, (_, c) => c.toUpperCase())]) : null;
    if (fn?.use) return await fn.use({ actors: [actor] });
    if (typeof fn === "function") return await fn({ actors: [actor] });
  } catch (e) { console.warn(MODULE_ID, "기본 액션 사용 실패 → 아이템 카드로 대체", e); }
  const own = actor.items.find((i) => (sourceOf(i) === def.uuid) || (slug && i.slug === slug));
  const target = own ?? doc;
  if (target?.toMessage) return target.toMessage(null, { create: true });
  ui.notifications.warn(L("warn.noAction"));
}

async function tempSpellCopy(actor, doc) {
  const old = actor.items.find((i) => i.type === "spell" && i.getFlag(MODULE_ID, "temp") === doc.uuid);
  if (old) return old;
  const data = doc.toObject();
  delete data._id;
  data.flags = { ...(data.flags ?? {}), [MODULE_ID]: { temp: doc.uuid, ts: Date.now() } };
  const [c] = await actor.createEmbeddedDocuments("Item", [data]);
  return c;
}

export async function castSpellEffect(actor, token, def) {
  const doc = def.uuid ? await fromUuid(def.uuid) : null;
  if (!doc) return ui.notifications.warn(L("warn.noSpell"));
  const rank = Number(def.rank) || doc.rank || doc.system?.level?.value || 1;
  allowFree(actor.id, "action");
  const forge = game.modules.get(SPELL_FORGE_ID)?.active && doc.getFlag(SPELL_FORGE_ID, "spec");
  if (forge) {
    const temp = await tempSpellCopy(actor, doc);
    return temp.toMessage(null, { create: true, data: { castRank: rank } });
  }
  const sp = doc.loadVariant?.({ castRank: rank }) ?? doc;
  const dc = resolveDC(actor, { mode: "spell" });
  const lines = [];
  const traits = (sp.system?.traits?.value ?? []).join(", ");
  lines.push(`<p><strong>@UUID[${doc.uuid}]{${esc(doc.name)}}</strong> (${esc(F("desc.rank", { n: rank }))}${traits ? `, ${esc(traits)}` : ""})</p>`);
  const area = sp.system?.area;
  if (area?.type) lines.push(`<p>@Template[type:${area.type}|distance:${area.value}]{${esc(F("card.place", { shape: area.type, size: area.value }))}}</p>`);
  const save = sp.system?.defense?.save;
  if (save?.statistic) lines.push(`<p>@Check[type:${save.statistic}|dc:${dc}${save.basic ? "|basic:true" : ""}]</p>`);
  for (const d of Object.values(sp.system?.damage ?? {})) {
    const heal = (d.kinds ?? []).includes("healing");
    const t = heal ? "healing" : d.category === "persistent" ? `persistent,${d.type}` : d.type;
    if (d.formula) lines.push(`<p>@Damage[(${d.formula})[${t}]]</p>`);
  }
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor, token }), content: lines.join("") });
}

/* ---------- 메인 ---------- */
/** 대상/범위 효과 하나 → 카드 블록 */
export function makeBlock(e, actor, token, forced, warns = []) {
  const { tokens, warn } = pickTargets(e, token, actor, forced);
  warns.push(...warn);
  return {
    id: e.id, kind: e.kind, who: e.who, range: e.range, area: e.area, results: e.results,
    check: { ...e.check, dc: { ...e.check.dc, value: e.check.kind === "save" ? resolveDC(actor, e.check.dc) : e.check.dc.value } },
    targets: tokens.map((t) => ({ uuid: t.document.uuid, name: t.name }))
  };
}
/** 블록들을 채팅 카드 한 장으로 게시하고 자동 처리를 시작 */
export async function postBlocks({ item, spec, actor, token, blocks, extraLines = [] }) {
  if (!blocks.length && !extraLines.length) return;
  const ctx = { resultText };
  const head = `<div class="af-cardhead"><img src="${esc(item.img)}" width="32" height="32"><strong>${esc(item.name)}</strong> ${glyph(spec.actions)}</div>`;
  const body = blocks.map((b) => blockHTML(b, ctx)).join("") + extraLines.map((l) => `<p class="af-muted">${esc(l)}</p>`).join("");
  const msg = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token }),
    content: `<div class="af-card">${head}${body}</div>`,
    flags: { [MODULE_ID]: { card: { itemUuid: item.uuid, casterUuid: actor.uuid, itemName: item.name, blocks, rolls: {}, done: {} } } }
  });
  const { onCardCreated } = await import("./resolve.js");
  await onCardCreated(msg, { spec, actor, token, item });
}
function afterUse(item, actor) {
  try {
    const gb = item.getFlag(MODULE_ID, "grantedBy");
    const m = /^att-([^-]+)-/.exec(gb?.grantId ?? "");
    const hostItem = m && actor.items.get(gb.hostId);
    if (hostItem) setTimeout(() => import("./attachments.js").then((x) => x.consumeAttachment(hostItem, m[1])).catch((er) => console.warn(MODULE_ID, er)), 1500);
  } catch (er) { console.warn(MODULE_ID, er); }
}

export async function runAction({ item, actor = null, token = null, forcedTargets = null, record = false, viaNative = false }) {
  const spec = specOf(item);
  actor ??= item.actor;
  if (!spec || !actor) return;
  const host = null;
  if (setting("enforceRequirements")) {
    const r = checkRequirements(actor, spec, { host });
    if (!r.ok) return ui.notifications.warn(`${item.name}: ${r.failed.join(" / ")}`);
  }
  if (!viaNative && setting("enforceFrequency") && freqRemaining(item, spec) <= 0) return ui.notifications.warn(F("warn.noUses", { name: item.name }));
  token ??= casterTokenOf(actor);
  const { isCombo, runCombo } = await import("./combo.js");
  if (isCombo(spec)) {
    if (record) await tracker.recordEntry(actor, { kind: "action", name: item.name, img: item.img, uuid: item.uuid, hasStrike: hasStrike(spec), ...costOf(spec.actions) });
    const c = await runCombo({ spec, item, actor, token, forced: forcedTargets, helpers: { makeBlock, postBlocks, useAction: useBasicOrItemAction, castSpell: castSpellEffect } });
    if (!c.aborted) { if (!viaNative) await recordUse(item, spec); afterUse(item, actor); }
    return;
  }
  const blocks = [];
  const extraLines = [];
  const warns = [];
  for (const e of spec.effects) {
    if (e.kind === "gain") {
      await tracker.addExtra(actor, e.gain.n, { restrict: e.gain.restrict || null });
      extraLines.push(F(e.gain.restrict === "strike" ? "card.gainStrike" : "card.gain", { n: e.gain.n }));
    } else if (e.kind === "action") {
      if (e.action.uuid || e.action.slug) await useBasicOrItemAction(actor, e.action);
    } else if (e.kind === "spell") {
      await castSpellEffect(actor, token, e.spell);
    } else blocks.push(makeBlock(e, actor, token, forcedTargets, warns));
  }
  if (!viaNative) await recordUse(item, spec);
  afterUse(item, actor);
  if (record) await tracker.recordEntry(actor, { kind: "action", name: item.name, img: item.img, uuid: item.uuid, hasStrike: hasStrike(spec), ...costOf(spec.actions) });
  for (const w of warns) ui.notifications.warn(w);
  await postBlocks({ item, spec, actor, token, blocks, extraLines });
}

/** 무기 선택 창: 동그란 무기 아이콘 + 아래 이름 */
export function pickWeapon(strikes, title) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const items = strikes.map((s, i) => {
      const name = s.label ?? s.item?.name ?? "?";
      const img = s.item?.img ?? s.imageUrl ?? "icons/svg/sword.svg";
      const m = s.totalModifier ?? s.variants?.[0]?.modifier;
      const bonus = Number.isFinite(Number(m)) ? (Number(m) >= 0 ? `+${m}` : `${m}`) : (s.variants?.[0]?.label ?? "");
      return `<a class="af-wpn" data-i="${i}"><img src="${esc(img)}"><span>${esc(name)}</span><em>${esc(bonus)}</em></a>`;
    }).join("");
    foundry.applications.api.DialogV2.wait({
      window: { title: title || L("ui.strikePick") }, classes: ["af-glow-dialog"], position: { width: Math.min(560, 120 + strikes.length * 110) }, rejectClose: false,
      content: `<h3 class="af-dlg-title">${esc(title || L("ui.strikePick"))}</h3><div class="af-wpn-grid">${items}</div>`,
      buttons: [{ action: "cancel", label: L("ui.cancel"), callback: () => null }],
      render: (_e, dlg) => {
        const el = dlg.element ?? dlg;
        el.querySelector(".af-wpn-grid")?.addEventListener("click", (ev) => {
          const a = ev.target.closest(".af-wpn");
          if (!a) return;
          fin(Number(a.dataset.i));
          dlg.close?.();
        });
      }
    }).then(() => fin(null), () => fin(null));
  });
}

/** Strike 선택 창 → 공격 굴림 */
export async function doStrike(actor, { messageId = null, blockId = null, count = 1, itemName = "", reminderId = null } = {}) {
  const strikes = (actor.system?.actions ?? []).filter((a) => a.type === "strike" && a.visible !== false);
  if (!strikes.length) return ui.notifications.warn(L("warn.noStrike"));
  let pick = strikes[0];
  if (strikes.length > 1) {
    const i = await pickWeapon(strikes, itemName);
    if (i == null) return;
    pick = strikes[i];
  }
  if (messageId) addPending({ actorId: actor.id, messageId, blockId, left: count });
  allowFree(actor.id, "strike", 120000, { reminderId });
  const v0 = pick.variants?.[0];
  if (v0?.roll) await v0.roll({ event: new MouseEvent("click") });
  else if (pick.roll) await pick.roll({ event: new MouseEvent("click") });
}
