/** 명중 굴림 카드(대상 변경·보너스·페널티)와 피해 굴림 카드(절반·일반·두배·치유·되돌리기) 버튼 */
import { MODULE_ID } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { callGM, registerGMOp } from "./store.js";
import { pickOne } from "./board.js";
import { degreeFor } from "./geometry.js";

const canEdit = (msg) => game.user.isGM || msg.author?.id === game.user.id;
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const tokOf = (uuid) => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };

async function askNumber(title) {
  const v = await foundry.applications.api.DialogV2.prompt({
    window: { title }, classes: ["af-glow-dialog"], position: { width: 320 }, rejectClose: false,
    content: `<h3 class="af-dlg-title">${esc(title)}</h3><input type="number" name="n" value="1" min="1" step="1" style="width:100%" autofocus>`,
    ok: { label: L("board.confirm"), callback: (_e, btn) => Number(btn.form.elements.n.value) }
  });
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
}
function mount(el, html) {
  const box = document.createElement("div");
  box.className = "af-cardtools";
  box.innerHTML = html;
  (el.querySelector(".message-content") ?? el).append(box);
  return box;
}

/* ---------- 명중 굴림 ---------- */
function attackTools(msg, el) {
  const roll = msg.rolls?.[0];
  if (!roll) return;
  const ctx = msg.flags.pf2e.context;
  const adj = msg.flags?.[MODULE_ID]?.adj ?? {};
  const d20 = roll.dice?.find((d) => d.faces === 20)?.total ?? roll.dice?.[0]?.total;
  const bonus = Number(adj.bonus) || 0;
  const total = roll.total + bonus;
  let line = "";
  if (adj.target || bonus) {
    const origUuid = ctx.target?.token ?? ctx.target?.actor ?? null;
    const tgtDoc = tokOf(adj.target ?? origUuid);
    const actor = tgtDoc?.actor ?? tgtDoc;
    const ac = adj.target ? actor?.armorClass?.value : (ctx.dc?.value ?? actor?.armorClass?.value);
    const degree = ac != null && d20 != null ? degreeFor(total, d20, ac) : null;
    line = `<p class="af-muted af-adjline">${esc(F("cardtools.line", {
      name: tgtDoc?.name ?? L("cardtools.origTarget"), total, bonus: bonus ? ` (${signed(bonus)})` : "",
      ac: game.user.isGM && ac != null ? ` · AC ${ac}` : "", degree: degree == null ? "" : `→ ${L(`degree.${degree}`)}`
    }))}</p>`;
  }
  const box = mount(el, `${line}<div class="af-toolbar"><button type="button" data-act="target"><i class="fa-solid fa-crosshairs"></i> ${esc(L("cardtools.target"))}</button><button type="button" data-act="bonus"><i class="fa-solid fa-plus"></i> ${esc(L("cardtools.bonus"))}</button><button type="button" data-act="penalty"><i class="fa-solid fa-minus"></i> ${esc(L("cardtools.penalty"))}</button>${adj.target || bonus ? `<button type="button" data-act="reset"><i class="fa-solid fa-rotate-left"></i> ${esc(L("cardtools.reset"))}</button>` : ""}</div>`);
  box.addEventListener("click", async (ev) => {
    const act = ev.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    const next = { target: adj.target ?? null, bonus };
    if (act === "target") {
      const me = msg.speaker?.token ? canvas.tokens?.get(msg.speaker.token) : null;
      const list = (canvas.tokens?.placeables ?? []).filter((t) => t.actor && t !== me && (game.user.isGM || !t.document.hidden));
      if (!list.length) return ui.notifications.warn(L("warn.noTarget"));
      const targeted = new Set([...game.user.targets].map((t) => t.id));
      list.sort((a, b) => (targeted.has(b.id) ? 1 : 0) - (targeted.has(a.id) ? 1 : 0));
      const id = await pickOne({ title: L("cardtools.pickTarget"), items: list.map((t) => ({ id: t.id, name: t.name, img: t.document.texture?.src ?? t.actor.img, note: targeted.has(t.id) ? L("cardtools.targeted") : "" })) });
      if (!id) return;
      next.target = canvas.tokens.get(id)?.document.uuid ?? null;
    } else if (act === "bonus" || act === "penalty") {
      const n = await askNumber(L(act === "bonus" ? "cardtools.bonusPrompt" : "cardtools.penaltyPrompt"));
      if (!n) return;
      next.bonus = bonus + (act === "bonus" ? n : -n);
    } else if (act === "reset") { next.target = null; next.bonus = 0; }
    await msg.setFlag(MODULE_ID, "adj", next);
  });
}

/* ---------- 피해 굴림 ---------- */
const MODES = [["half", "fa-divide", "cardtools.half"], ["full", "fa-equals", "cardtools.full"], ["double", "fa-xmark", "cardtools.double"], ["heal", "fa-heart", "cardtools.heal"], ["revert", "fa-rotate-left", "cardtools.revert"]];
function damageTargets(msg) {
  const sel = canvas.tokens?.controlled ?? [];
  if (sel.length) return sel;
  const t = tokOf(msg.flags.pf2e.context?.target?.token)?.object;
  if (t) return [t];
  return [...game.user.targets];
}
function damageTools(msg, el) {
  if (!msg.rolls?.[0]) return;
  const hist = msg.flags?.[MODULE_ID]?.dmgHist ?? [];
  const last = hist.at(-1);
  const box = mount(el, `<div class="af-toolbar">${MODES.map(([m, ic, k]) => `<button type="button" data-mode="${m}" ${m === "revert" && !hist.length ? "disabled" : ""}><i class="fa-solid ${ic}"></i> ${esc(L(k))}</button>`).join("")}</div>${last ? `<p class="af-muted af-adjline">${esc(last.text)}</p>` : ""}`);
  box.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-mode]");
    if (!b || b.disabled) return;
    const mode = b.dataset.mode;
    const toks = mode === "revert" ? [] : damageTargets(msg);
    if (mode !== "revert" && !toks.length) return ui.notifications.warn(L("warn.noTarget"));
    b.disabled = true;
    const res = await callGM("afMsgDamage", { messageId: msg.id, targetUuids: toks.map((t) => t.document.uuid), mode });
    if (res?.none) ui.notifications.info(L("cardtools.nothing"));
    b.disabled = false;
  });
}

registerGMOp("afMsgDamage", async ({ messageId, targetUuids, mode }) => {
  const msg = game.messages.get(messageId);
  if (!msg) return null;
  const hist = [...(msg.flags?.[MODULE_ID]?.dmgHist ?? [])];
  const hpOf = (a) => ({ hp: a.system.attributes.hp.value, temp: a.system.attributes.hp.temp ?? 0 });
  if (mode === "revert") {
    const last = hist.pop();
    if (!last) return { none: true };
    for (const s of last.snaps) {
      const doc = await fromUuid(s.uuid);
      const actor = doc?.actor ?? doc;
      if (actor) await actor.update({ "system.attributes.hp.value": s.hp, "system.attributes.hp.temp": s.temp });
    }
    await msg.setFlag(MODULE_ID, "dmgHist", hist);
    return { reverted: last.snaps.length };
  }
  const roll = msg.rolls[0];
  const ctx = msg.flags.pf2e.context ?? {};
  const mult = mode === "half" ? 0.5 : mode === "double" ? 2 : 1;
  const snaps = [], texts = [];
  for (const uuid of targetUuids ?? []) {
    const doc = await fromUuid(uuid);
    const actor = doc?.actor;
    if (!actor?.hitPoints) continue;
    const before = hpOf(actor);
    snaps.push({ uuid, name: doc.name, ...before });
    try {
      if (mode === "heal") await actor.applyDamage({ damage: -Math.abs(Math.trunc(roll.total)), token: doc });
      else {
        let r = Roll.fromData(roll.toJSON());
        if (mult !== 1 && r.alter) r = r.alter(mult, 0);
        await actor.applyDamage({ damage: r, token: doc, item: msg.item ?? null, rollOptions: new Set(ctx.options ?? []), outcome: ctx.outcome ?? null });
      }
    } catch (e) { console.warn(MODULE_ID, "피해 적용 실패", e); }
    texts.push(`${doc.name} ${before.hp}→${hpOf(actor).hp}`);
  }
  if (!snaps.length) return null;
  hist.push({ snaps, mode, text: `${L(`cardtools.${mode}`)}: ${texts.join(", ")}` });
  await msg.setFlag(MODULE_ID, "dmgHist", hist.slice(-10));
  return { applied: snaps.length };
});

export function registerCardTools() {
  Hooks.on("renderChatMessageHTML", (msg, html) => {
    try {
      const el = html instanceof HTMLElement ? html : html?.[0];
      if (!el || el.querySelector(".af-cardtools")) return;
      const type = msg.flags?.pf2e?.context?.type;
      if (type === "attack-roll" && canEdit(msg)) attackTools(msg, el);
      else if (type === "damage-roll" && canEdit(msg)) damageTools(msg, el);
    } catch (e) { console.warn(MODULE_ID, e); }
  });
}
