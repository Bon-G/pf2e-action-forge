/** 소모품으로 장비에 부여한 액션: 장비 착용 시 액터에 액션 아이템을 만들고, 해제하면 제거 */
import { MODULE_ID } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { buildDescription } from "./describe.js";
import { buildActionItemData } from "./convert.js";
import { isEquipped, isPhysical, hostAllowed } from "./requirements.js";
import { uid, clone, normalize } from "./spec.js";
import { parseActivations, hashStr } from "./autoconv.js";
import { attachmentsOf, stripAttach } from "./attachments.js";

const autoOn = () => { try { return !!game.settings.get(MODULE_ID, "autoConvertItems"); } catch { return false; } };
const autoCache = new Map();
/** 이 모듈로 만들지 않은 아이템의 활성화 문단을 읽어 액션 사양으로 */
export function autoSpecsOf(it) {
  const html = stripAttach(it.system?.description?.value ?? "");
  const ver = hashStr(`${html}|v2`);
  const key = `${it.id}:${ver}`;
  if (autoCache.has(key)) return autoCache.get(key);
  let out = [];
  try { out = parseActivations(html, { name: it.name, img: it.img }).map((x, i) => ({ id: `auto-${ver}-${i}`, name: x.spec.name, spec: x.spec, cast: x.cast })); } catch (e) { console.warn(MODULE_ID, "활성화 분석 실패", e); }
  autoCache.set(key, out);
  return out;
}

/** 부착한 탈리스만·주문심장의 활성화 → 액션 사양 (자동 변환 옵션과 무관) */
export function attachSpecsOf(it) {
  const out = [];
  for (const a of attachmentsOf(it)) {
    try {
      parseActivations(a.html ?? "", { name: a.name, img: a.img }).forEach((x, i) => out.push({ id: `att-${a.id}-${i}`, name: x.spec.name, spec: x.spec, cast: x.cast }));
    } catch (e) { console.warn(MODULE_ID, "부착물 분석 실패", e); }
  }
  return out;
}

export const grantsOf = (item) => item?.getFlag?.(MODULE_ID, "grants") ?? [];

function grantHTML(g) {
  return `<section class="af-grant" data-af-grant="${esc(g.id)}"><h3>${esc(F("grant.title", { name: g.name }))}</h3>${buildDescription(normalize(g.spec))}</section>`;
}

/** 장비 설명에 액션을 추가하고 부여 정보를 기록 */
export async function addGrant(host, spec) {
  const g = { id: uid(), name: spec.name, img: spec.img, spec: clone(normalize({ ...spec, output: "action" })) };
  const grants = [...clone(grantsOf(host)), g];
  await host.update({
    "system.description.value": `${host.system.description?.value ?? ""}${grantHTML(g)}`,
    [`flags.${MODULE_ID}.grants`]: grants
  });
  return g;
}

export async function removeGrant(host, id) {
  const grants = clone(grantsOf(host)).filter((g) => g.id !== id);
  let desc = host.system.description?.value ?? "";
  desc = desc.replace(new RegExp(`<section class="af-grant" data-af-grant="${id}">[\\s\\S]*?</section>`), "");
  await host.update({ "system.description.value": desc, [`flags.${MODULE_ID}.grants`]: grants });
}

/** 주문 시전 활성화: 주문의 시전 시간으로 행동 수를 정한다 */
const castCache = new Map();
async function castActions(uuid) {
  if (castCache.has(uuid)) return castCache.get(uuid);
  let out = null;
  try {
    const sp = await fromUuid(uuid);
    const t = String(sp?.system?.time?.value ?? "").toLowerCase().trim();
    if (/^[123]$/.test(t)) out = t;
    else if (/reaction|반응/.test(t)) out = "reaction";
    else if (/free|자유/.test(t)) out = "free";
    else if (/^\d\s*(to|-|–|or)\s*\d/.test(t)) out = "var";
    else if (t) out = "skip";
  } catch { /* 무시 */ }
  if (out) castCache.set(uuid, out);
  return out;
}
async function resolveCast(g) {
  if (!g.cast || g.castDone) return;
  const a = await castActions(g.cast);
  if (a === "skip") { g.skip = true; return; }
  if (a) { g.spec = normalize({ ...g.spec, actions: a }); g.castDone = true; }
}

const busy = new Set();
/** 액터의 부여 액션을 장비 상태에 맞게 동기화 */
export async function syncActor(actor) {
  if (!actor || actor.type === "party" || busy.has(actor.id)) return;
  busy.add(actor.id);
  try {
    const want = new Map();
    for (const it of actor.items) {
      if (!isPhysical(it)) continue;
      if (!isEquipped(it)) continue;
      const gs = [...grantsOf(it), ...(autoOn() ? autoSpecsOf(it) : []), ...attachSpecsOf(it)];
      if (!gs.length) continue;
      for (const g of gs) want.set(`${it.id}:${g.id}`, { it, g });
    }
    const have = actor.items.filter((i) => i.type === "action" && i.getFlag(MODULE_ID, "grantedBy"));
    const haveKeys = new Set(have.map((i) => i.getFlag(MODULE_ID, "grantedBy").key));
    const del = have.filter((i) => !want.has(i.getFlag(MODULE_ID, "grantedBy").key)).map((i) => i.id);
    if (del.length) await actor.deleteEmbeddedDocuments("Item", del);
    const add = [];
    for (const [key, { it, g }] of want) {
      if (haveKeys.has(key)) continue;
      await resolveCast(g);
      if (g.skip) continue;
      add.push(buildActionItemData(g.spec, { grant: { key, hostId: it.id, hostName: it.name, grantId: g.id } }));
    }
    if (add.length) await actor.createEmbeddedDocuments("Item", add);
  } catch (e) { console.warn(MODULE_ID, "부여 액션 동기화 실패", e); }
  finally { busy.delete(actor.id); }
}

export function registerGrantHooks() {
  const touch = (item, userId) => {
    if (userId && userId !== game.user.id) return;
    const a = item?.actor ?? item?.parent;
    if (!a?.items || !(isPhysical(item) || item.getFlag?.(MODULE_ID, "grantedBy"))) return;
    if (!grantsOf(item).length && !item.getFlag?.(MODULE_ID, "grantedBy") && !(autoOn() && isPhysical(item)) && item.getFlag?.(MODULE_ID, "attachments") === undefined) return;
    syncActor(a);
  };
  Hooks.on("createItem", (item, _o, userId) => touch(item, userId));
  Hooks.on("updateItem", (item, _c, _o, userId) => touch(item, userId));
  Hooks.on("deleteItem", (item, _o, userId) => touch(item, userId));
}

/** 접속 시(GM) 모든 액터를 한 번 동기화 */
export async function syncAll() {
  if (!game.users.activeGM?.isSelf) return;
  for (const a of game.actors) if (a.isOwner && a.items.some((i) => grantsOf(i).length || i.getFlag(MODULE_ID, "grantedBy") || (autoOn() && isPhysical(i) && isEquipped(i)) || attachmentsOf(i).length)) await syncActor(a);
}

/* ------------------------------------------------------------------ */
/* 제작한 액션을 아이템에 직접 부여 / 부여 관리                              */
/* ------------------------------------------------------------------ */
const TE = () => foundry.applications.ux?.TextEditor?.implementation ?? TextEditor;
const dropItem = async (ev) => { const d = TE().getDragEventData(ev); const doc = d?.uuid ? await fromUuid(d.uuid) : null; return doc?.documentName === "Item" ? doc : null; };
/** 부여할 수 있는 장비인가 (착용·장비하는 물건; 소모품·보물 제외) */
const grantable = (it) => isPhysical(it) && !["consumable", "treasure", "ammo"].includes(it.type);
const row = (i, extra = "") => `<a class="af-wpn" data-id="${i.id}"><img src="${esc(i.img)}"><span>${esc(i.name)}</span>${extra}</a>`;

/** 액션 사양을 장비에 부여하고 액터와 동기화 */
export async function grantToItem(host, spec) {
  if (!host || !grantable(host)) return ui.notifications.warn(L("grantUI.notAllowed"));
  if (!host.isOwner) return ui.notifications.warn(L("warn.noPerm"));
  if (!hostAllowed(host, spec)) return ui.notifications.warn(L("enchant.notAllowed"));
  if (grantsOf(host).some((g) => g.name === spec.name)) return ui.notifications.warn(F("grantUI.dup", { host: host.name, name: spec.name }));
  await addGrant(host, spec);
  if (host.actor) await syncActor(host.actor);
  ui.notifications.info(F("enchant.done", { host: host.name, name: spec.name }));
  return true;
}

/** 제작한 액션을 부여할 장비 고르기: 선택한 토큰/내 캐릭터의 장비 목록 + 장비 드래그 */
export async function openGrantDialog(specIn) {
  const spec = normalize({ ...specIn, output: "action" });
  const actor = canvas?.tokens?.controlled?.[0]?.actor ?? game.user.character ?? null;
  const items = actor ? actor.items.filter((i) => grantable(i) && hostAllowed(i, spec)) : [];
  const list = items.length
    ? `<p class="af-muted">${esc(F("grantUI.pickFrom", { name: actor.name }))}</p><div class="af-wpn-grid">${items.map((i) => row(i, grantsOf(i).length ? `<em>${esc(F("grantUI.has", { n: grantsOf(i).length }))}</em>` : "")).join("")}</div>`
    : `<p class="af-muted">${esc(L(actor ? "grantUI.noItems" : "grantUI.noActor"))}</p>`;
  const content = `<h3 class="af-dlg-title">${esc(F("grantUI.title", { name: spec.name }))}</h3><p>${esc(L("grantUI.intro"))}</p>
    <div class="af-drop af-grant-drop"><span class="af-muted">${esc(L("enchant.drop"))}</span></div>${list}<p class="af-muted">${esc(L("grantUI.snapshot"))}</p>`;
  await foundry.applications.api.DialogV2.wait({
    window: { title: L("ui.grant") }, classes: ["af-glow-dialog"], position: { width: 460 }, rejectClose: false,
    content, buttons: [{ action: "close", label: L("ui.cancel"), callback: () => null }],
    render: (_e, dlg) => {
      const el = dlg.element ?? dlg;
      const zone = el.querySelector(".af-grant-drop");
      zone.addEventListener("dragover", (ev) => ev.preventDefault());
      zone.addEventListener("drop", async (ev) => { ev.preventDefault(); const doc = await dropItem(ev); if (!doc) return; dlg.close?.(); await grantToItem(doc, spec); });
      el.addEventListener("click", async (ev) => {
        const a = ev.target.closest(".af-wpn"); if (!a) return;
        const host = actor?.items.get(a.dataset.id); dlg.close?.();
        if (host) await grantToItem(host, spec);
      });
    }
  }).catch(() => null);
}

/** 장비에 부여된 액션 관리(제거) */
export async function openGrantManager(host) {
  if (!host) return;
  const gs = grantsOf(host);
  const have = gs.map((g) => `<a class="af-wpn af-detach" data-g="${esc(g.id)}" title="${esc(L("grantUI.remove"))}"><img src="${esc(g.img)}"><span>${esc(g.name)}</span><em>${esc(L("grantUI.remove"))}</em></a>`).join("");
  const content = `<h3 class="af-dlg-title">${esc(F("grantUI.manageTitle", { host: host.name }))}</h3>${have ? `<div class="af-wpn-grid">${have}</div>` : `<p>${esc(L("grantUI.none"))}</p>`}`;
  await foundry.applications.api.DialogV2.wait({
    window: { title: L("ui.grantManage") }, classes: ["af-glow-dialog"], rejectClose: false,
    content, buttons: [{ action: "close", label: L("ui.cancel"), callback: () => null }],
    render: (_e, dlg) => {
      const el = dlg.element ?? dlg;
      el.addEventListener("click", async (ev) => {
        const a = ev.target.closest("[data-g]"); if (!a) return;
        dlg.close?.();
        if (!host.isOwner) return ui.notifications.warn(L("warn.noPerm"));
        await removeGrant(host, a.dataset.g);
        if (host.actor) await syncActor(host.actor);
        ui.notifications.info(L("grantUI.removed"));
      });
    }
  }).catch(() => null);
}

/** 장비를 끌어다 놓아 부여 관리 열기 */
export async function openGrantManagerPicker() {
  let picked = null;
  await foundry.applications.api.DialogV2.wait({
    window: { title: L("ui.grantManage") }, classes: ["af-glow-dialog"], position: { width: 420 }, rejectClose: false,
    content: `<p>${esc(L("grantUI.manageIntro"))}</p><div class="af-drop af-grant-drop"><span class="af-muted">${esc(L("enchant.drop"))}</span></div>`,
    buttons: [{ action: "close", label: L("ui.cancel"), callback: () => null }],
    render: (_e, dlg) => {
      const zone = (dlg.element ?? dlg).querySelector(".af-grant-drop");
      zone.addEventListener("dragover", (ev) => ev.preventDefault());
      zone.addEventListener("drop", async (ev) => { ev.preventDefault(); const doc = await dropItem(ev); if (!doc) return; picked = doc; dlg.close?.(); });
    }
  }).catch(() => null);
  if (picked) await openGrantManager(picked);
}
