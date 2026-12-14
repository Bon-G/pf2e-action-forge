/** 액터 시트 주입: 액션 탭의 '사용 ◆' 칩·사용 빈도 위젯, 소모품 '부여' 버튼 */
import { MODULE_ID } from "./constants.js";
import { L, esc } from "./i18n.js";
import { specOf, freqRemaining, resetUses } from "./exec.js";
import { useAction, useEnchant } from "./hooks.js";
import { glyph, freqText } from "./describe.js";
import { openAttachDialog, openHostPicker, attachmentsOf, attachKind } from "./attachments.js";
import { grantsOf, openGrantManager } from "./grants.js";

const ROW = "[data-item-id]";

function chip(cls, html, title, fn) {
  const b = document.createElement("a");
  b.className = `af-chip ${cls}`;
  b.innerHTML = html;
  b.title = title ?? "";
  b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(ev); });
  return b;
}

function inject(app, root) {
  const actor = app.actor ?? app.document;
  if (!actor || actor.documentName !== "Actor" || !root) return;
  for (const row of root.querySelectorAll(ROW)) {
    if (row.querySelector(":scope .af-chips, .af-chips")) continue;
    const item = actor.items.get(row.dataset.itemId);
    if (!item) continue;
    const wrap = document.createElement("span");
    wrap.className = "af-chips";
    if (item.type === "consumable" && item.getFlag(MODULE_ID, "kind") === "enchant") {
      if (!actor.isOwner) continue;
      wrap.append(chip("af-use", `<i class="fa-solid fa-wand-sparkles"></i> ${esc(L("chat.enchant"))}`, L("chat.enchant"), () => useEnchant(item)));
    } else if (["action", "feat"].includes(item.type) && specOf(item)) {
      const spec = specOf(item);
      const nativeUse = row.querySelector('.use-action, [data-action="use-action"]');
      const grp = row.querySelector(".button-group");
      if (actor.isOwner && !nativeUse && grp) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "use-action af-native-use";
        b.dataset.action = "use-action";
        b.innerHTML = `<span>${esc(game.i18n.localize("PF2E.Action.Use"))}</span> ${glyph(spec.actions)}`;
        grp.append(b);
      } else if (actor.isOwner && !nativeUse) wrap.append(chip("af-use", `${esc(L("chat.use"))} ${glyph(spec.actions)}`, L("chat.use"), (ev) => useAction(item, ev)));
      if (spec.frequency.on && !row.querySelector(".frequency")) {
        const left = freqRemaining(item, spec);
        const f = chip("af-freq", `<strong>${left}</strong> / ${spec.frequency.max} <span>${esc(freqText(spec.frequency))}</span>`, game.user.isGM ? `${L("chat.resetUses")} (우클릭)` : L("chat.freqLabel"), () => {});
        f.addEventListener("contextmenu", async (ev) => { ev.preventDefault(); if (game.user.isGM) { await resetUses(item); app.render?.(); } });
        wrap.append(f);
      }
    }
    if (!wrap.children.length) continue;
    const host = row.querySelector(".item-name, .item-label, .name, h4, .action-name") ?? row;
    host.append(wrap);
  }
}

function hook(app, html) {
  try {
    const root = html instanceof HTMLElement ? html : html?.[0] ?? app.element;
    if (!root) return;
    inject(app, root);
    if (!root.dataset.afObs) {
      root.dataset.afObs = "1";
      let t = null;
      new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { try { inject(app, root); } catch { /* 무시 */ } }, 120); }).observe(root, { childList: true, subtree: true });
    }
  } catch (e) { console.warn(MODULE_ID, "시트 주입 실패", e); }
}

/** 착용 방식 메뉴(PF2e 기본)에 '부착' 항목을 끼워 넣는다: 탈리스만·주문심장 → 장비 고르기 / 부착물이 있는 장비 → 부착 관리 */
let menuItemId = null, menuActorId = null;
function injectMenu(menu) {
  if (!menu || menu.querySelector(".af-menu-attach")) return;
  const actor = game.actors.get(menuActorId) ?? canvas.tokens?.placeables?.find((t) => t.actor?.id === menuActorId)?.actor;
  const item = actor?.items.get(menuItemId);
  const ul = menu.querySelector("ul");
  if (!item || !ul || !actor.isOwner) return;
  const entries = [];
  if (attachKind(item)) entries.push({ icon: "fa-link", label: L("attach.btn"), fn: () => openHostPicker(item) });
  else if (["weapon", "armor", "shield"].includes(item.type) && attachmentsOf(item).length) entries.push({ icon: "fa-link-slash", label: `${L("attach.manage")} (${attachmentsOf(item).length})`, fn: () => openAttachDialog(item) });
  if (grantsOf(item).length) entries.push({ icon: "fa-wand-sparkles", label: `${L("ui.grantManage")} (${grantsOf(item).length})`, fn: () => openGrantManager(item) });
  for (const entry of entries.reverse()) {
    const li = document.createElement("li");
    li.className = "af-menu-attach";
    li.innerHTML = `<a><i class="fa-solid fa-fw ${entry.icon}"></i>${esc(entry.label)}</a>`;
    li.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      try { game.tooltip.dismissLockedTooltips?.(); } catch { /* 무시 */ }
      menu.remove();
      entry.fn();
    });
    ul.prepend(li);
  }
}
let menuHooked = false;
function hookMenu() {
  if (menuHooked) return;
  menuHooked = true;
  document.addEventListener("click", (ev) => {
    const a = ev.target?.closest?.('[data-action="open-carry-type-menu"]');
    if (!a) return;
    const row = a.closest("[data-item-id]");
    menuItemId = row?.dataset.itemId ?? null;
    const el = a.closest("[data-appid], .application, .app");
    const app = [...foundry.applications.instances.values()].find((x) => x.element === el || x.element?.contains?.(a)) ?? Object.values(ui.windows ?? {}).find((x) => x.element?.[0]?.contains?.(a) || x.element?.contains?.(a));
    menuActorId = (app?.actor ?? app?.document)?.id ?? null;
    setTimeout(() => injectMenu(document.body.querySelector("aside.locked-tooltip.carry-type-menu")), 30);
    setTimeout(() => injectMenu(document.body.querySelector("aside.locked-tooltip.carry-type-menu")), 150);
  }, true);
}

export function registerSheetHooks() {
  hookMenu();
  const refresh = (item) => { if (item.actor) for (const app of Object.values(item.actor.apps ?? {})) app.render?.(); };
  Hooks.on("renderActorSheet", hook);
  Hooks.on("renderActorSheetV2", hook);
  Hooks.on("renderApplicationV2", (app, el) => { if (app.document?.documentName === "Actor") hook(app, el); });
  Hooks.on("updateItem", (item) => { if (item.getFlag(MODULE_ID, "spec")) refresh(item); });
}
