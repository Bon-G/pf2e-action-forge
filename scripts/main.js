import { MODULE_ID } from "./constants.js";
import { L } from "./i18n.js";
import { BuilderApp, ListApp } from "./apps.js";
import { registerSocket } from "./store.js";
import { registerHooks } from "./hooks.js";
import { registerResolveHooks } from "./resolve.js";
import { registerTriggerHooks } from "./triggers.js";
import { registerGrantHooks, syncAll } from "./grants.js";
import { registerTrackerHooks, refreshTracker } from "./tracker.js";
import { runAction, syncNativeFreq } from "./exec.js";
import { registerSheetHooks } from "./sheet.js";
import { registerRuneHooks, syncAllRunes } from "./runes.js";
import { buildItemData } from "./convert.js";
import { registerGuardHooks } from "./guard.js";
import { registerCardTools } from "./cardtools.js";
import { createSamples } from "./samples.js";

Hooks.once("init", () => {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { config: true, ...data });
  const world = (key, def, extra = {}) => reg(key, { name: `AF.settings.${key}.name`, hint: `AF.settings.${key}.hint`, scope: "world", type: Boolean, default: def, ...extra });
  const client = (key, type, def, extra = {}) => reg(key, { name: `AF.settings.${key}.name`, hint: `AF.settings.${key}.hint`, scope: "client", type, default: def, onChange: () => refreshTracker(), ...extra });
  game.settings.register(MODULE_ID, "entries", { scope: "world", config: false, type: Object, default: { items: [] }, onChange: () => foundry.applications.instances.get("af-list")?.render() });
  world("trackerWorldEnabled", true, { onChange: () => refreshTracker() });
  world("showOthersToPlayers", true, { onChange: () => refreshTracker() });
  world("autoRun", true);
  world("autoConvertItems", false, { onChange: () => syncAll() });
  world("runeDescriptions", false, { onChange: () => syncAllRunes().then(() => syncAll()) });
  world("autoApply", true);
  world("enforceRequirements", true);
  world("enforceFrequency", true);
  world("triggersEnabled", true);
  world("vfxPlay", true);
  client("trackerMode", String, "bottom", { choices: { bottom: "AF.settings.mode.bottom", left: "AF.settings.mode.left", right: "AF.settings.mode.right", off: "AF.settings.mode.off" } });
  client("trackerHidden", Boolean, false, { config: false });
  client("trackerPos", Object, {}, { config: false });
  client("trackerScale", Number, 1, { range: { min: 0.6, max: 1.6, step: 0.1 } });
  client("remindersEnabled", Boolean, true);
  client("iconRoot", String, "icons");
});

Hooks.once("ready", () => {
  if (game.system.id !== "pf2e") return ui.notifications.error("PF2e Action Forge: Pathfinder 2e 시스템이 필요합니다.");
  for (const fn of [registerSocket, registerHooks, registerResolveHooks, registerTriggerHooks, registerGrantHooks, registerTrackerHooks, registerSheetHooks, registerGuardHooks, registerCardTools, registerRuneHooks, syncAllRunes, syncAll]) {
    try { fn(); } catch (e) { console.error(`${MODULE_ID} | ${fn.name} 실패`, e); }
  }
  game.modules.get(MODULE_ID).api = { openBuilder: () => new BuilderApp().render(true), openList: () => new ListApp().render(true), runAction, buildItemData, createSamples };
  if (game.user.isGM) {
    for (const a of game.actors) for (const i of a.items) if (i.type === "action" && i.getFlag(MODULE_ID, "spec")) syncNativeFreq(i);
    for (const i of game.items) if (i.type === "action" && i.getFlag(MODULE_ID, "spec")) syncNativeFreq(i);
  }
  // 오래된 임시 주문 복사본 정리 (주문 제작기 연동용)
  if (game.users.activeGM?.isSelf) {
    for (const a of game.actors) {
      const old = a.items.filter((i) => i.type === "spell" && i.getFlag(MODULE_ID, "temp") && Date.now() - (i.getFlag(MODULE_ID, "ts") ?? 0) > 3600e3).map((i) => i.id);
      if (old.length) a.deleteEmbeddedDocuments("Item", old).catch(() => {});
    }
  }
});

Hooks.on("renderItemDirectory", (app, html) => {
  if (game.system.id !== "pf2e") return;
  const el = html instanceof HTMLElement ? html : html[0];
  if (!el || el.querySelector(".af-dir-buttons")) return;
  const wrap = document.createElement("div");
  wrap.className = "af-dir-buttons";
  wrap.innerHTML = `<button type="button" data-af="open"><i class="fa-solid fa-hammer"></i> ${L("ui.open")}</button><button type="button" data-af="list"><i class="fa-solid fa-scroll"></i> ${L("ui.openList")}</button>`;
  wrap.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-af]")?.dataset.af;
    if (t === "open") new BuilderApp().render(true);
    if (t === "list") new ListApp().render(true);
  });
  const anchor = el.querySelector(".directory-header .header-actions") ?? el.querySelector(".directory-header") ?? el.querySelector("header");
  (anchor?.parentElement ?? el).insertBefore(wrap, anchor?.nextSibling ?? null);
});
