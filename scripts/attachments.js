/** 탈리스만·주문심장 부착: 무기/방어구에 붙이면 설명에 접이식으로 추가하고 활성화를 액션으로 만든다. 소모품은 사용 후 사라진다 */
import { MODULE_ID } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { clone } from "./spec.js";

const HOSTS = ["weapon", "armor", "shield"];
const SECTION = /<section class="af-attach">[\s\S]*?<\/section>/;
export const stripAttach = (html) => String(html ?? "").replace(SECTION, "");
export const attachmentsOf = (host) => host?.getFlag?.(MODULE_ID, "attachments") ?? [];

/** 붙일 수 있는 아이템인가 (탈리스만 / 주문심장) */
export function attachKind(it) {
  if (!it?.isOfType?.("physical")) return null;
  const tr = it.system?.traits?.value ?? [];
  const usage = it.system?.usage?.value ?? "";
  if (it.type === "consumable" && it.system?.category === "talisman") return "talisman";
  if (tr.includes("spellheart")) return "spellheart";
  if (/^affixed-to/.test(usage)) return usage.includes("talisman") ? "talisman" : "talisman";
  return null;
}
const slotsOf = (it) => {
  const u = it.system?.usage?.value ?? "";
  if (!/^affixed-to/.test(u)) return ["armor", "weapon"];
  const out = [];
  if (/armor/.test(u)) out.push("armor");
  if (/weapon/.test(u)) out.push("weapon");
  return out.length ? out : ["armor", "weapon"];
};
export const canAttach = (host, it) => {
  if (!HOSTS.includes(host?.type) || !attachKind(it) || it.id === host.id) return false;
  const slots = slotsOf(it);
  return slots.includes(host.type === "shield" ? "armor" : host.type);
};

const sectionHTML = (list) => list.length
  ? `<section class="af-attach"><hr>${list.map((a) => `<details class="af-attached" data-af-attach="${esc(a.id)}"><summary>${esc(L(a.kind === "spellheart" ? "attach.spellheart" : "attach.talisman"))}: ${esc(a.name)}</summary>${a.html}</details>`).join("")}</section>`
  : "";

async function write(host, list) {
  const desc = stripAttach(host.system.description?.value ?? "") + sectionHTML(list);
  await host.update({ "system.description.value": desc, [`flags.${MODULE_ID}.attachments`]: list });
}

/** 보관함의 탈리스만/주문심장을 장비에 부착 */
export async function attachItem(host, it) {
  if (!canAttach(host, it)) return ui.notifications.warn(L("attach.cannot"));
  const list = clone(attachmentsOf(host));
  const kind = attachKind(it);
  if (kind === "talisman" && list.some((a) => a.kind === "talisman")) return ui.notifications.warn(L("attach.onlyOne"));
  const consumable = it.type === "consumable";
  const rec = { id: foundry.utils.randomID(), kind, name: it.name, img: it.img, html: it.system.description?.value ?? "", consumable, source: it.toObject() };
  rec.source.system.quantity = 1;
  list.push(rec);
  const q = it.system.quantity ?? 1;
  if (q > 1) await it.update({ "system.quantity": q - 1 }); else await it.delete();
  await write(host, list);
  ui.notifications.info(F("attach.done", { name: rec.name, host: host.name }));
}

/** 떼어서 보관함으로 되돌림 */
export async function detachItem(host, id, { giveBack = true } = {}) {
  const list = clone(attachmentsOf(host));
  const rec = list.find((a) => a.id === id);
  if (!rec) return;
  await write(host, list.filter((a) => a.id !== id));
  if (giveBack && host.actor && rec.source) {
    const src = clone(rec.source); delete src._id;
    await host.actor.createEmbeddedDocuments("Item", [src]);
  }
}

/** 소모품 탈리스만을 쓴 뒤 사라지게 */
export async function consumeAttachment(host, id) {
  const rec = attachmentsOf(host).find((a) => a.id === id);
  if (!rec?.consumable) return;
  await detachItem(host, id, { giveBack: false });
  ui.notifications.info(F("attach.consumed", { name: rec.name }));
}

/** 탈리스만·주문심장을 붙일 장비 고르기 */
export async function openHostPicker(it) {
  const actor = it.actor;
  if (!actor) return;
  const hosts = actor.items.filter((h) => canAttach(h, it));
  const row = (h) => `<a class="af-wpn" data-id="${h.id}"><img src="${esc(h.img)}"><span>${esc(h.name)}</span></a>`;
  const content = `<h3 class="af-dlg-title">${esc(F("attach.titleItem", { name: it.name }))}</h3>` + (hosts.length ? `<div class="af-wpn-grid">${hosts.map(row).join("")}</div>` : `<p>${esc(L("attach.noHost"))}</p>`);
  await foundry.applications.api.DialogV2.wait({
    window: { title: L("attach.btn") }, classes: ["af-glow-dialog"], rejectClose: false,
    content, buttons: [{ action: "close", label: L("ui.cancel"), callback: () => null }],
    render: (_e, dlg) => {
      const el = dlg.element ?? dlg;
      el.addEventListener("click", async (ev) => {
        const a = ev.target.closest(".af-wpn");
        if (!a) return;
        const host = actor.items.get(a.dataset.id);
        dlg.close?.();
        if (host) await attachItem(host, it);
      });
    }
  }).catch(() => null);
}

/** 부착 관리 창 (떼기) */
export async function openAttachDialog(host) {
  const actor = host.actor;
  if (!actor) return;
  const cands = actor.items.filter((i) => canAttach(host, i));
  const cur = attachmentsOf(host);
  const row = (i) => `<a class="af-wpn" data-id="${i.id}"><img src="${esc(i.img)}"><span>${esc(i.name)}</span><em>${esc(L(attachKind(i) === "spellheart" ? "attach.spellheart" : "attach.talisman"))}</em></a>`;
  const have = cur.map((a) => `<a class="af-wpn af-detach" data-det="${a.id}" title="${esc(L("attach.detach"))}"><img src="${esc(a.img)}"><span>${esc(a.name)}</span><em>${esc(L("attach.detach"))}</em></a>`).join("");
  const content = `<h3 class="af-dlg-title">${esc(F("attach.title", { host: host.name }))}</h3>`
    + (have ? `<p class="af-muted">${esc(L("attach.attached"))}</p><div class="af-wpn-grid">${have}</div><hr class="af-dlg-sep">` : "")
    + `<p class="af-muted">${esc(L("attach.pick"))}</p>` + (cands.length ? `<div class="af-wpn-grid">${cands.map(row).join("")}</div>` : `<p>${esc(L("attach.none"))}</p>`);
  await foundry.applications.api.DialogV2.wait({
    window: { title: L("attach.btn") }, classes: ["af-glow-dialog"], rejectClose: false,
    content, buttons: [{ action: "close", label: L("ui.cancel"), callback: () => null }],
    render: (_e, dlg) => {
      const el = dlg.element ?? dlg;
      el.addEventListener("click", async (ev) => {
        const a = ev.target.closest(".af-wpn");
        if (!a) return;
        if (a.dataset.det) await detachItem(host, a.dataset.det);
        else { const it = actor.items.get(a.dataset.id); if (it) await attachItem(host, it); }
        dlg.close?.();
      });
    }
  }).catch(() => null);
}
