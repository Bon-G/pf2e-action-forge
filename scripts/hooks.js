/** 채팅 메시지 처리: 액션 아이템 사용 → 효과 실행, 소모품(장비 부여) 사용 팝업 */
import { MODULE_ID } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { runAction, specOf, resetUses, freqRemaining } from "./exec.js";
import { bindCard } from "./resolve.js";
import { hostAllowed } from "./requirements.js";
import { addGrant, syncActor } from "./grants.js";
import { glyph } from "./describe.js";

const setting = (k) => { try { return game.settings.get(MODULE_ID, k); } catch { return true; } };
const TE = () => foundry.applications.ux?.TextEditor?.implementation ?? TextEditor;
const originItem = (msg) => { const o = msg.flags?.pf2e?.origin; if (!o?.uuid) return null; try { return fromUuidSync(o.uuid); } catch { return null; } };

/* ---------- 소모품 사용 취소 시 복구 (시스템이 먼저 소모하므로) ---------- */
const lastState = new Map();
const lastDeleted = new Map();
async function restoreConsumable(item) {
  try {
    const del = lastDeleted.get(item.id);
    if (del && Date.now() - del.ts < 60000 && !item.actor?.items.get(item.id)) { await del.actor.createEmbeddedDocuments("Item", [del.data], { keepId: true }); return; }
    const st = lastState.get(item.id);
    const cur = item.actor?.items.get(item.id);
    if (cur && st) await cur.update({ "system.quantity": st.quantity, "system.uses.value": st.uses });
  } catch (e) { console.warn(MODULE_ID, "소모품 복구 실패", e); }
}

export async function openEnchantDialog(item, spec, { consumed = true } = {}) {
  const actor = item.actor;
  let chosen = null;
  const html = `<p>${esc(L("enchant.intro"))}</p><div class="af-drop af-enchant-drop"><span class="af-muted">${esc(L("enchant.drop"))}</span></div><p class="af-enchant-info af-muted"></p>`;
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: F("enchant.title", { name: item.name }) }, position: { width: 420 }, content: html, rejectClose: false,
    buttons: [
      { action: "ok", label: L("enchant.confirm"), default: true, callback: () => "ok" },
      { action: "cancel", label: L("enchant.cancel"), callback: () => "cancel" }
    ],
    render: (_e, dlg) => {
      const el = dlg.element ?? dlg;
      const zone = el.querySelector(".af-enchant-drop"), info = el.querySelector(".af-enchant-info");
      const okBtn = el.querySelector('button[data-action="ok"]');
      if (okBtn) okBtn.disabled = true;
      zone.addEventListener("dragover", (ev) => ev.preventDefault());
      zone.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        const data = TE().getDragEventData(ev);
        const doc = data?.uuid ? await fromUuid(data.uuid) : null;
        if (!doc || doc.documentName !== "Item") return;
        if (!hostAllowed(doc, spec)) { info.textContent = L("enchant.notAllowed"); return; }
        if (actor && doc.actor !== actor) { info.textContent = L("enchant.notOwned"); return; }
        chosen = doc;
        zone.innerHTML = `<img src="${esc(doc.img)}" width="32" height="32"> <strong>${esc(doc.name)}</strong>`;
        info.textContent = "";
        if (okBtn) okBtn.disabled = false;
      });
    }
  });
  if (result === "ok" && chosen) {
    await addGrant(chosen, spec);
    if (chosen.actor) await syncActor(chosen.actor);
    ui.notifications.info(F("enchant.done", { host: chosen.name, name: spec.name }));
  } else if (consumed) await restoreConsumable(item);
  return result === "ok" && !!chosen;
}

/* ---------- 중복 처리 방지 ---------- */
const handled = new Map();
const claim = (id, ms = 5000) => { const t = handled.get(id); if (t && Date.now() - t < ms) return false; handled.set(id, Date.now()); return true; };
const selfRun = new Map();

/** 시트 버튼: 소모품 사용 → 팝업 → 확인 시 수량 소모 */
export async function useEnchant(item) {
  const spec = specOf(item);
  if (!spec || !item.actor) return;
  if (!claim(item.id, 8000)) return;
  const ok = await openEnchantDialog(item, spec, { consumed: false });
  if (!ok) return;
  try {
    const q = item.system.quantity ?? 1;
    if (q > 1) await item.update({ "system.quantity": q - 1 });
    else await item.delete();
  } catch (e) { console.warn(MODULE_ID, e); }
}

/** 시트 버튼: 액션 사용 → 채팅 카드 + 효과 실행 (중복 실행 방지) */
export async function useAction(item, ev = null) {
  const actor = item.actor;
  if (!actor) return;
  selfRun.set(item.uuid, Date.now());
  try { await item.toMessage?.(ev ?? new MouseEvent("click"), { create: true }); } catch (e) { console.warn(MODULE_ID, e); }
  const token = actor.getActiveTokens?.()[0] ?? null;
  await runAction({ item, actor, token, viaNative: !!item.system?.frequency?.max });
}

const recentMsgs = [];
function consumedCheck(item, userId) {
  if (userId !== game.user.id || !claim(item.id)) return;
  const spec = specOf(item);
  if (spec) openEnchantDialog(item, spec);
}

/* ---------- 훅 ---------- */
export function registerHooks() {
  Hooks.on("preUpdateItem", (item, changes) => {
    if (item.getFlag(MODULE_ID, "kind") === "enchant" && (changes.system?.quantity !== undefined || changes.system?.uses)) lastState.set(item.id, { quantity: item.system.quantity, uses: item.system.uses?.value ?? 1 });
  });
  Hooks.on("updateItem", (item, changes, _o, userId) => {
    try {
      if (item.getFlag(MODULE_ID, "kind") !== "enchant" || userId !== game.user.id) return;
      const st = lastState.get(item.id);
      if (!st) return;
      const q = changes.system?.quantity, u = changes.system?.uses?.value;
      if ((q !== undefined && q < st.quantity) || (u !== undefined && u < st.uses)) consumedCheck(item, userId);
    } catch (e) { console.warn(MODULE_ID, e); }
  });
  Hooks.on("deleteItem", (item, _o, userId) => {
    try {
      if (item.getFlag(MODULE_ID, "kind") !== "enchant" || userId !== game.user.id || !item.actor) return;
      const t0 = Date.now();
      setTimeout(() => {
        const hit = recentMsgs.some((m) => m.ts > t0 - 6000 && m.text.includes(item.name));
        if (hit) consumedCheck(item, userId);
      }, 700);
    } catch (e) { console.warn(MODULE_ID, e); }
  });
  Hooks.on("preDeleteItem", (item) => { if (item.getFlag(MODULE_ID, "kind") === "enchant") lastDeleted.set(item.id, { data: item.toObject(), actor: item.actor, ts: Date.now() }); });

  Hooks.on("createChatMessage", (msg) => {
    try {
      if (msg.author?.id !== game.user.id || msg.flags?.pf2e?.context || msg.flags?.[MODULE_ID]?.card) return;
      recentMsgs.push({ ts: Date.now(), text: String(msg.content ?? "") });
      if (recentMsgs.length > 30) recentMsgs.shift();
      const item = originItem(msg);
      if (!item) return;
      if (item.type === "consumable" && item.getFlag(MODULE_ID, "kind") === "enchant") { const spec = specOf(item); if (spec && claim(item.id)) openEnchantDialog(item, spec); return; }
      if (Date.now() - (selfRun.get(item.uuid) ?? 0) < 5000) return;
      const spec = specOf(item);
      if (!spec || !["action", "feat"].includes(msg.flags.pf2e.origin.type) || !setting("autoRun")) return;
      const actor = item.actor ?? msg.actor;
      if (actor) runAction({ item, actor, token: msg.speaker?.token ? canvas.tokens?.get(msg.speaker.token) : null, viaNative: !!item.system?.frequency?.max });
    } catch (e) { console.warn(MODULE_ID, e); }
  });

  Hooks.on("renderChatMessageHTML", (msg, html) => {
    try {
      bindCard(msg, html);
      const el = html instanceof HTMLElement ? html : html?.[0];
      if (!el || msg.flags?.[MODULE_ID]?.card || msg.flags?.pf2e?.context || el.querySelector(".af-toolbar")) return;

    } catch (e) { console.warn(MODULE_ID, e); }
  });
}
