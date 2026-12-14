/** 효과 카드 처리: 내성/Strike 결과 → 피해·치유·상태·보너스 적용(GM), 채팅 버튼, 이펙트 */
import { MODULE_ID, SELECTORS, DURS, CONDITIONS } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { formula, whenMatches, basicMultiplier, normalize } from "./spec.js";
import { resultText } from "./describe.js";
import { registerGMOp, emitGM } from "./store.js";
import { planVfx, playVfx, endVfx } from "./vfx.js";
import { toVfxSpec } from "./vfxspec.js";
import { takePending, degreeFromOutcome, actorFrom } from "./bus.js";
import * as tracker from "./tracker.js";
import { pushVector } from "./geometry.js";

export { resultText };
const LOG = (...a) => console.log(`%c${MODULE_ID}`, "color:#7a4bd1;font-weight:bold", ...a);
const setting = (k) => { try { return game.settings.get(MODULE_ID, k); } catch { return true; } };
const tokenOf = (doc) => doc?.object ?? doc?.getActiveTokens?.()[0] ?? null;

function planFor(uuid) {
  try {
    const item = fromUuidSync(uuid);
    const spec = item?.getFlag(MODULE_ID, "spec");
    if (!spec) return null;
    const s = normalize(spec);
    if (!s.vfx.auto) return null;
    return planVfx(toVfxSpec(s));
  } catch { return null; }
}

/* ---------- 카드 생성 직후 (작성자 클라이언트) ---------- */
const pendingArea = [];
const isHostile = async (casterActor, uuid) => {
  const { relationOf } = await import("./exec.js");
  const doc = await fromUuid(uuid);
  const a = doc?.actor ?? doc;
  return !!a && relationOf(casterActor, a) === "enemy" && !a.hasPlayerOwner;
};
export async function onCardCreated(msg, { spec, actor, token, item }) {
  const card = msg.flags[MODULE_ID].card;
  const plan = spec.vfx.auto ? planVfx(toVfxSpec(spec)) : null;
  if (plan?.roles?.cast && token) playVfx(plan, ["cast"], { caster: token, targets: [] }).catch(() => {});
  for (const b of card.blocks) {
    const tokens = b.targets.map((t) => tokenOf(fromUuidSync(t.uuid))).filter(Boolean);
    if (b.kind === "area") pendingArea.push({ msgId: msg.id, blockId: b.id, shape: b.area.shape, size: b.area.size, exp: Date.now() + 10 * 60000, caster: token, plan: plan?.roles?.main ? plan : null });
    if (b.check.kind === "strike") {
      // 대상을 지정했다면 바로 무기 선택 + 명중 굴림
      const { doStrike } = await import("./exec.js");
      doStrike(actor, { messageId: msg.id, blockId: b.id, count: b.check.count, itemName: item.name });
    } else if (b.check.kind === "save" && b.kind !== "area") {
      const auto = [];
      for (const t of b.targets) if (await isHostile(actor, t.uuid)) auto.push(t.uuid);
      if (auto.length) emitGM("rollSave", { messageId: msg.id, blockId: b.id, targetUuids: auto, mode: "apply" });
    } else if (b.check.kind === "none" && b.kind !== "area" && (tokens.length || b.who === "self") && b.results.length) {
      emitGM("apply", { messageId: msg.id, blockId: b.id, targetUuids: b.who === "self" ? [actor.uuid] : b.targets.map((t) => t.uuid), degree: null });
    }
  }
}

/* ---------- 효과 아이템 ---------- */
export function effectItem(name, img, dur, rules, flags) {
  const d = DURS[dur] ?? DURS.r1;
  const perm = d.unit === "unlimited";
  return {
    name, type: "effect", img,
    system: {
      description: { value: "" },
      duration: { value: perm ? -1 : d.value, unit: d.unit, sustained: false, expiry: d.expiry ?? (d.unit === "rounds" ? "turn-end" : null) },
      level: { value: 1 }, tokenIcon: { show: true }, unidentified: false,
      start: { value: game.time.worldTime, initiative: null }, rules, badge: null, traits: { value: [], rarity: "common" }
    },
    flags: { [MODULE_ID]: { managed: true, ...flags } }
  };
}

const rowToRule = (r, name) => {
  const sel = SELECTORS[r.selector] ?? r.selector;
  if (r.type === "bonus" || r.type === "penalty") return { key: "FlatModifier", selector: sel, type: r.btype, value: Math.abs(Number(r.value) || 0) * (r.type === "penalty" ? -1 : 1), label: name };
  if (r.type === "fortune") return { key: "RollTwice", selector: r.selector, keep: "higher" };
  if (r.type === "misfortune") return { key: "RollTwice", selector: r.selector, keep: "lower" };
  if (r.type === "tempHP") return { key: "TempHP", value: Number(r.value) || 0 };
  return null;
};

async function applyEffects(actor, rows, name, img) {
  const out = [];
  const groups = new Map();
  for (const r of rows) { if (!groups.has(r.dur)) groups.set(r.dur, []); groups.get(r.dur).push(r); }
  for (const [dur, list] of groups) {
    const rules = [], conds = [];
    for (const r of list) {
      if (r.type === "condition") conds.push({ slug: r.slug, value: CONDITIONS[r.slug] ? Number(r.value) || 1 : null, text: `${L(`cond.${r.slug}`)}${Number(r.value) > 1 ? ` ${r.value}` : ""}` });
      else { const ru = rowToRule(r, name); if (ru) rules.push(ru); out.push(resultText(r)); }
    }
    const applied = [];
    for (const c of conds) {
      try { await actor.increaseCondition(c.slug, c.value ? { value: c.value } : undefined); applied.push(c.slug); out.push(F("desc.rCondition", { cond: c.text, dur: L(`dur.${dur}`) })); } catch (e) { console.warn(MODULE_ID, e); }
    }
    const perm = (DURS[dur] ?? DURS.r1).unit === "unlimited";
    if (rules.length || (applied.length && !perm)) await actor.createEmbeddedDocuments("Item", [effectItem(name, img, dur, rules, { applied })]);
  }
  return out;
}

/** 가해자에게서 멀어지는 방향으로 토큰을 밀어낸다 (벽에 막히면 그 앞에서 멈춤) */
async function pushToken(tokDoc, fromTok, ft) {
  const size = canvas.grid.size, gd = canvas.scene.grid.distance || 5;
  const v = pushVector(fromTok.center, tokDoc.object.center);
  const RayCls = foundry.canvas?.geometry?.Ray ?? globalThis.Ray;
  let last = { x: tokDoc.x, y: tokDoc.y };
  const steps = Math.max(1, Math.round(ft / gd));
  for (let i = 1; i <= steps; i++) {
    const nx = tokDoc.x + v.x * size * i, ny = tokDoc.y + v.y * size * i;
    try {
      const a = { x: last.x + (tokDoc.width * size) / 2, y: last.y + (tokDoc.height * size) / 2 };
      const b = { x: nx + (tokDoc.width * size) / 2, y: ny + (tokDoc.height * size) / 2 };
      if (RayCls && canvas.walls?.checkCollision?.(new RayCls(a, b), { type: "move", mode: "any" })) break;
    } catch { /* 충돌 검사 불가 → 그대로 이동 */ }
    last = { x: nx, y: ny };
  }
  let dest = last;
  try { dest = canvas.grid.getSnappedPoint(last, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX }); } catch { dest = { x: Math.round(last.x / size) * size, y: Math.round(last.y / size) * size }; }
  await tokDoc.update({ x: dest.x, y: dest.y }, { [`${MODULE_ID}Skip`]: true, animate: true });
}

/* ---------- GM: 결과 적용 ---------- */
export async function applyOp({ messageId, blockId, targetUuids, degree, rolls: given = null, skipDamage = false, pick = null }) {
  const msg = game.messages.get(messageId);
  const card = msg?.flags?.[MODULE_ID]?.card;
  const block = card?.blocks.find((b) => b.id === blockId);
  if (!block) return;
  const item = await fromUuid(card.itemUuid);
  const casterTok = tokenOf(await fromUuid(card.casterUuid));
  const plan = planFor(card.itemUuid);
  const rolls = { ...foundry.utils.deepClone(card.rolls ?? {}), ...(given ?? {}) };
  let rollsDirty = !!given;
  const kind = block.check.kind;
  for (const uuid of targetUuids ?? []) {
    const doc = await fromUuid(uuid);
    const actor = doc?.actor ?? doc;
    if (!actor) continue;
    const token = tokenOf(doc) ?? actor.getActiveTokens?.()[0];
    const deg = degree ?? 2;
    const sel = block.results.filter((r) => whenMatches(r.when, deg, kind, block.check.basic) && !(skipDamage && (r.type === "damage" || r.type === "healing")) && !(r.choice && pick && !pick.includes(r.id)));
    const lines = [];
    const effectRows = [];
    let dmgDone = false, buff = false, debuff = false;
    for (const r of sel) {
      if (r.type === "damage" || r.type === "healing") {
        let roll = rolls[r.id];
        if (!roll) {
          const ro = await new Roll(formula(r)).evaluate();
          await ro.toMessage({ speaker: { alias: card.itemName }, flavor: `${r.type === "healing" ? L("card.healRoll") : `${L("card.dmgRoll")} (${L(`dmg.${r.dtype}`)})`}` });
          roll = { total: ro.total };
          rolls[r.id] = roll; rollsDirty = true;
        }
        const mult = r.when === "basic" && degree != null ? basicMultiplier(degree) : 1;
        const amount = Math.floor(roll.total * mult);
        const label = r.type === "healing" ? F("card.healed", { n: amount }) : F("card.damaged", { n: amount, type: L(`dmg.${r.dtype}`), mult: mult !== 1 ? ` ×${mult}` : "" });
        if (amount > 0 && setting("autoApply") && !(r.type === "damage" && r.persistent)) {
          try { await actor.applyDamage({ damage: r.type === "healing" ? -amount : amount, token }); lines.push(label); }
          catch (e) { console.warn(MODULE_ID, e); lines.push(`${label} ${L("card.manual")}`); }
        } else lines.push(r.persistent ? `${label} (${L("desc.persistent")}) ${L("card.manual")}` : `${label}${amount > 0 ? ` ${L("card.manual")}` : ""}`);
        dmgDone = true;
      } else if (r.type === "push") {
        try {
          if (token && casterTok && token !== casterTok) { await pushToken(token.document, casterTok, Number(r.dist) || 5); lines.push(F("card.pushed", { n: r.dist })); }
          else lines.push(L("card.nothing"));
        } catch (e) { console.warn(MODULE_ID, "밀치기 실패", e); lines.push(`${F("card.pushed", { n: r.dist })} ${L("card.manual")}`); }
      } else {
        effectRows.push(r);
        if (["bonus", "fortune", "tempHP"].includes(r.type) || (r.type === "condition" && ["invisible", "quickened", "concealed"].includes(r.slug))) buff = true; else debuff = true;
      }
    }
    if (effectRows.length) lines.push(...(await applyEffects(actor, effectRows, card.itemName, item?.img ?? "icons/svg/aura.svg")));
    if (!lines.length) lines.push(L("card.nothing"));
    const head = kind === "save" ? F("card.saveResult", { name: actor.name, save: L(`save.${block.check.save}`), dc: block.check.dc.value, degree: L(`degree.${deg}`) })
      : kind === "strike" ? F("card.strikeResult", { name: actor.name, degree: L(`degree.${deg}`) }) : F("card.appliedTo", { name: actor.name });
    await ChatMessage.create({ speaker: { alias: card.itemName }, content: `<div class="af-card"><p><strong>${esc(head)}</strong></p><ul class="af-rlist">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>` });
    try {
      if (plan && token) {
        const roles = [];
        if (dmgDone && plan.roles.main?.mode === "single") roles.push("main");
        if (buff && plan.roles.buff) roles.push("buff");
        if (debuff && plan.roles.debuff) roles.push("debuff");
        if (roles.length) await playVfx(plan, roles, { caster: casterTok ?? token, targets: [token] });
      }
    } catch (e) { console.warn(MODULE_ID, "이펙트", e); }
  }
  if (rollsDirty) await msg.update({ [`flags.${MODULE_ID}.card.rolls`]: rolls });
}
registerGMOp("apply", applyOp);

/* ---------- GM: 대상의 내성 굴림 대행 ---------- */
async function rollSaveFor(actor, save, dc) {
  const stat = actor.saves?.[save];
  const opts = { dc: { value: dc }, skipDialog: true };
  const roll = stat?.check?.roll ? await stat.check.roll(opts) : await stat?.roll?.(opts);
  return roll ? degreeOf(roll, dc) : null;
}
registerGMOp("rollSave", async ({ messageId, blockId, targetUuids, mode }) => {
  const msg = game.messages.get(messageId);
  const card = msg?.flags?.[MODULE_ID]?.card;
  const block = card?.blocks.find((b) => b.id === blockId);
  if (!block) return;
  const dc = block.check.dc.value;
  const got = [];
  for (const uuid of targetUuids ?? []) {
    const doc = await fromUuid(uuid);
    const actor = doc?.actor ?? doc;
    if (!actor) continue;
    try { const d = await rollSaveFor(actor, block.check.save, dc); if (d != null) got.push({ uuid, degree: d }); } catch (e) { console.warn(MODULE_ID, e); }
  }
  if (mode === "apply") { for (const g of got) await applyOp({ messageId, blockId, targetUuids: [g.uuid], degree: g.degree }); return; }
  await recordSaves(messageId, blockId, got);
});
async function recordSaves(messageId, blockId, got) {
  const msg = game.messages.get(messageId);
  const saves = foundry.utils.deepClone(msg?.flags?.[MODULE_ID]?.card?.saves ?? {});
  saves[blockId] ??= {};
  for (const g of got) saves[blockId][g.uuid] = g.degree;
  await msg.update({ [`flags.${MODULE_ID}.card.saves`]: saves });
}
registerGMOp("recordSave", async ({ messageId, blockId, uuid, degree }) => recordSaves(messageId, blockId, [{ uuid, degree }]));

/* ---------- 피해 굴림 (시전자 클라이언트) ---------- */
export async function rollDamageFor(card, results) {
  const rolls = {};
  for (const r of results) {
    const ro = await new Roll(formula(r)).evaluate();
    await ro.toMessage({ speaker: { alias: card.itemName }, flavor: r.type === "healing" ? L("card.healRoll") : `${L("card.dmgRoll")} (${L(`dmg.${r.dtype}`)})` });
    rolls[r.id] = { total: ro.total };
  }
  return rolls;
}
const dmgResults = (block, degrees) => block.results.filter((r) => (r.type === "damage" || r.type === "healing") && degrees.some((d) => whenMatches(r.when, d, block.check.kind, block.check.basic)));
function promptDamage(card, head, results) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const lines = results.map((r) => `<li>${esc(resultText(r))}</li>`).join("");
    foundry.applications.api.DialogV2.wait({
      window: { title: card.itemName }, classes: ["af-glow-dialog"], position: { width: 380 }, rejectClose: false,
      content: `<h3 class="af-dlg-title">${esc(card.itemName)}</h3><p style="text-align:center">${esc(head)}</p><ul class="af-rlist">${lines}</ul>`,
      buttons: [{ action: "roll", label: L("card.rollDamage"), default: true, callback: () => true }, { action: "skip", label: L("ui.cancel"), callback: () => false }]
    }).then((v) => fin(v === true), () => fin(false));
  });
}

/* ---------- Strike 결과 (공격한 사용자 클라이언트) ---------- */
async function strikeResolve(p, uuid, degree, actor) {
  const msg = game.messages.get(p.messageId);
  const card = msg?.flags?.[MODULE_ID]?.card;
  const block = card?.blocks.find((b) => b.id === p.blockId);
  if (!block) return;
  const doc = await fromUuid(uuid);
  const target = doc?.actor ?? doc;
  if (!target) return;
  const { relationOf } = await import("./exec.js");
  if ((relationOf(actor, target) !== "enemy" || target.hasPlayerOwner) && target !== actor) {
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: card.itemName }, content: `<p>${esc(F("card.confirmFriendly", { name: target.name }))}</p>`, rejectClose: false });
    if (!ok) return;
  }
  const dr = dmgResults(block, [degree]);
  let rolls = null, skipDamage = false;
  if (dr.length) {
    const ok = await promptDamage(card, F("card.strikeResult", { name: target.name, degree: L(`degree.${degree}`) }), dr);
    if (ok) rolls = await rollDamageFor(card, dr); else skipDamage = true;
  }
  emitGM("apply", { messageId: p.messageId, blockId: p.blockId, targetUuids: [uuid], degree, rolls, skipDamage });
}

/* ---------- 채팅 버튼 ---------- */
export function degreeOf(roll, dc) {
  let d = roll.degreeOfSuccess ?? roll.options?.degreeOfSuccess;
  if (typeof d !== "number") {
    const t = roll.total, d20 = roll.dice?.[0]?.total ?? 10;
    d = t >= dc + 10 ? 3 : t >= dc ? 2 : t <= dc - 10 ? 0 : 1;
    if (d20 === 20) d = Math.min(3, d + 1); else if (d20 === 1) d = Math.max(0, d - 1);
  }
  return d;
}

export function bindCard(message, html) {
  const card = message.flags?.[MODULE_ID]?.card;
  const el = html instanceof HTMLElement ? html : html?.[0];
  if (el && bindAreaCard(message, el)) return;
  if (!card || !el) return;
  for (const b of el.querySelectorAll("[data-af-save]")) {
    b.addEventListener("click", async () => {
      const block = card.blocks.find((x) => x.id === b.dataset.block);
      const t = b.dataset.target;
      const tokens = t ? [tokenOf(fromUuidSync(t))].filter(Boolean) : [...(canvas.tokens?.controlled ?? [])];
      if (!tokens.length) return ui.notifications.warn(L("warn.selectToken"));
      for (const tok of tokens) {
        const actor = tok.actor;
        if (!actor || (!game.user.isGM && !actor.isOwner)) { ui.notifications.warn(L("warn.noPerm")); continue; }
        try {
          const stat = actor.saves?.[block.check.save];
          const dcv = { dc: { value: block.check.dc.value } };
          const roll = stat?.check?.roll ? await stat.check.roll(dcv) : await stat?.roll?.(dcv);
          if (!roll) continue;
          emitGM("apply", { messageId: message.id, blockId: block.id, targetUuids: [tok.document.uuid], degree: degreeOf(roll, block.check.dc.value) });
        } catch (e) { console.error(MODULE_ID, e); }
      }
    });
  }
  for (const b of el.querySelectorAll("[data-af-apply]")) {
    b.addEventListener("click", () => {
      const block = card.blocks.find((x) => x.id === b.dataset.block);
      const toks = [...game.user.targets];
      if (!toks.length) return ui.notifications.warn(L("warn.noTarget"));
      b.disabled = true;
      emitGM("apply", { messageId: message.id, blockId: block.id, targetUuids: toks.map((t) => t.document.uuid), degree: null });
    });
  }
  for (const b of el.querySelectorAll("[data-af-strike]")) {
    b.addEventListener("click", async () => {
      const actor = await actorFrom(card.casterUuid);
      if (!actor || (!game.user.isGM && !actor.isOwner)) return ui.notifications.warn(L("warn.noPerm"));
      const block = card.blocks.find((x) => x.id === b.dataset.block);
      const { doStrike } = await import("./exec.js");
      doStrike(actor, { messageId: message.id, blockId: block.id, count: block.check.count, itemName: card.itemName });
    });
  }
}

/* ---------- Strike 결과 → 효과 적용 (공격한 사용자 클라이언트) ---------- */
export function onAttackMessage(msg) {
  const ctx = msg.flags?.pf2e?.context;
  if (msg.author?.id !== game.user.id || ctx?.type !== "attack-roll") return;
  const actor = msg.actor;
  if (!actor) return;
  const p = takePending(actor.id);
  if (!p) return;
  const degree = degreeFromOutcome(ctx.outcome) ?? msg.rolls?.[0]?.options?.degreeOfSuccess ?? null;
  if (degree == null) return;
  let uuid = ctx.target?.token ?? ctx.target?.actor;
  if (!uuid) uuid = [...game.user.targets][0]?.document.uuid;
  if (!uuid) return ui.notifications.warn(L("warn.noTarget"));
  strikeResolve(p, uuid, degree, actor).catch((e) => console.error(MODULE_ID, e));
}

/* ---------- 템플릿 배치: 이펙트 + 범위 안 대상 처리 ---------- */
function tokensInTemplate(tpl) {
  const out = [];
  const obj = tpl.object;
  const size = canvas.grid.size, gd = canvas.scene.grid.distance;
  const inside = (x, y) => {
    try { const sh = obj?.shape; if (!sh) throw new Error("no shape"); return sh.contains(x - tpl.x, y - tpl.y); }
    catch { return (Math.hypot(x - tpl.x, y - tpl.y) / size) * gd <= (tpl.distance ?? 0) + gd / 2; }
  };
  for (const t of canvas.tokens?.placeables ?? []) {
    if (!t.actor) continue;
    const d = t.document;
    const pts = [t.center];
    // 큰 토큰: 차지한 칸 중 하나라도 범위 안이면 포함
    const w = Math.max(1, Math.ceil(d.width)), h = Math.max(1, Math.ceil(d.height));
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) pts.push({ x: d.x + (i + 0.5) * size, y: d.y + (j + 0.5) * size });
    if (pts.some((p) => inside(p.x, p.y))) out.push(t);
  }
  return out;
}
export function onTemplateCreate(tpl, userId) {
  if (userId !== game.user.id) return;
  const now = Date.now();
  const i = pendingArea.findIndex((p) => p.exp > now && Math.abs((tpl.distance ?? 0) - p.size) < 0.6);
  if (i < 0) return;
  const p = pendingArea.splice(i, 1)[0];
  if (p.plan && p.plan.roles.main.mode !== "single") playVfx(p.plan, ["main"], { caster: p.caster, targets: [], areaFt: p.size, template: { x: tpl.x, y: tpl.y, direction: tpl.direction, distance: tpl.distance, width: tpl.width } }).catch(() => {});
  setTimeout(() => areaResolve(p, tpl).catch((e) => console.error(MODULE_ID, e)), 300);
}

/** 범위 안 대상 수집 → 적대 대상 자동 내성 → 안내 카드(내성 버튼 + 적용 버튼) */
async function areaResolve(p, tpl) {
  const msg = game.messages.get(p.msgId);
  const card = msg?.flags?.[MODULE_ID]?.card;
  const block = card?.blocks.find((b) => b.id === p.blockId);
  if (!block) return;
  const caster = await fromUuid(card.casterUuid);
  const casterActor = caster?.actor ?? caster;
  const { relationOf } = await import("./exec.js");
  const list = [];
  for (const t of tokensInTemplate(tpl)) {
    const rel = relationOf(casterActor, t.actor);
    if (block.who === "enemy" && rel !== "enemy") continue;
    if (block.who === "ally" && rel === "enemy") continue;
    list.push({ uuid: t.document.uuid, name: t.name, hostile: rel === "enemy" && !t.actor.hasPlayerOwner });
  }
  if (!list.length) return ui.notifications.info(L("card.nobody"));
  const kind = block.check.kind;
  const hostile = list.filter((x) => x.hostile), manual = list.filter((x) => !x.hostile);
  const label = `${block.check.basic ? L("desc.basic") : ""}${L(`save.${block.check.save}`)} DC ${block.check.dc.value}`;
  const rows = [];
  if (kind === "save") {
    if (hostile.length) rows.push(`<p class="af-muted">${esc(F("card.hostileAuto", { n: hostile.length }))} (${esc(hostile.map((x) => x.name).join(", "))})</p>`);
    if (manual.length) {
      rows.push(`<p class="af-muted">${esc(L("card.pcManual"))}</p>`);
      rows.push(`<div class="af-toolbar af-col">${manual.map((x) => `<button type="button" data-af-areasave data-uuid="${esc(x.uuid)}"><i class="fa-solid fa-dice-d20"></i> ${esc(F("card.rollSave", { name: x.name }))} (${esc(label)})</button>`).join("")}</div>`);
    }
  } else rows.push(`<p class="af-muted">${esc(list.map((x) => x.name).join(", "))}</p>`);
  rows.push(`<div class="af-toolbar"><button type="button" data-af-areaapply><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(L("card.areaApply"))}</button></div>`);
  await ChatMessage.create({
    speaker: { alias: card.itemName },
    content: `<div class="af-card"><p class="af-bhead"><strong>${esc(L("card.areaHead"))}: ${list.length}</strong></p>${rows.join("")}</div>`,
    flags: { [MODULE_ID]: { areaRef: { messageId: p.msgId, blockId: p.blockId, targets: list } } }
  });
  if (kind === "save" && hostile.length) emitGM("rollSave", { messageId: p.msgId, blockId: p.blockId, targetUuids: hostile.map((x) => x.uuid), mode: "record" });
}

/** 범위 카드: 내성 굴림 버튼 / 피해·효과 적용 버튼 */
function bindAreaCard(message, el) {
  const ref = message.flags?.[MODULE_ID]?.areaRef;
  if (!ref) return false;
  const origMsg = () => game.messages.get(ref.messageId);
  for (const b of el.querySelectorAll("[data-af-areasave]")) {
    b.addEventListener("click", async () => {
      const card = origMsg()?.flags?.[MODULE_ID]?.card;
      const block = card?.blocks.find((x) => x.id === ref.blockId);
      const doc = await fromUuid(b.dataset.uuid);
      const actor = doc?.actor ?? doc;
      if (!block || !actor || (!game.user.isGM && !actor.isOwner)) return ui.notifications.warn(L("warn.noPerm"));
      b.disabled = true;
      try {
        const stat = actor.saves?.[block.check.save];
        const dcv = { dc: { value: block.check.dc.value } };
        const roll = stat?.check?.roll ? await stat.check.roll(dcv) : await stat?.roll?.(dcv);
        if (roll) emitGM("recordSave", { messageId: ref.messageId, blockId: ref.blockId, uuid: b.dataset.uuid, degree: degreeOf(roll, block.check.dc.value) });
        else b.disabled = false;
      } catch (e) { console.error(MODULE_ID, e); b.disabled = false; }
    });
  }
  for (const b of el.querySelectorAll("[data-af-areaapply]")) {
    b.addEventListener("click", async () => {
      const m = origMsg();
      const card = m?.flags?.[MODULE_ID]?.card;
      const block = card?.blocks.find((x) => x.id === ref.blockId);
      const actor = await actorFrom(card?.casterUuid);
      if (!block || !actor || (!game.user.isGM && !actor.isOwner)) return ui.notifications.warn(L("warn.noPerm"));
      const saves = card.saves?.[ref.blockId] ?? {};
      const groups = new Map();
      const missing = [];
      for (const t of ref.targets) {
        if (block.check.kind === "save") { const d = saves[t.uuid]; if (d == null) { missing.push(t.name); continue; } (groups.get(d) ?? groups.set(d, []).get(d)).push(t.uuid); }
        else (groups.get(null) ?? groups.set(null, []).get(null)).push(t.uuid);
      }
      if (missing.length) ui.notifications.warn(F("card.noSaves", { names: missing.join(", ") }));
      if (!groups.size) return;
      b.disabled = true;
      const degrees = [...groups.keys()].map((d) => d ?? 2);
      const dr = dmgResults(block, degrees);
      const rolls = dr.length ? await rollDamageFor(card, dr) : null;
      for (const [deg, uuids] of groups) emitGM("apply", { messageId: ref.messageId, blockId: ref.blockId, targetUuids: uuids, degree: deg, rolls });
    });
  }
  return true;
}

/* ---------- 효과 삭제 시 상태 정리 (GM) ---------- */
export function registerResolveHooks() {
  const gm = () => game.users.activeGM?.isSelf;
  Hooks.on("deleteItem", async (item) => {
    if (!gm() || item.type !== "effect") return;
    const f = item.flags?.[MODULE_ID];
    if (!f?.managed) return;
    for (const slug of f.applied ?? []) { try { await item.actor?.decreaseCondition(slug, { forceRemove: true }); } catch (e) { console.warn(MODULE_ID, e); } }
  });
  Hooks.on("createChatMessage", (msg) => { try { onAttackMessage(msg); } catch (e) { console.warn(MODULE_ID, e); } });
  Hooks.on("createMeasuredTemplate", (tpl, _o, userId) => { try { onTemplateCreate(tpl, userId); } catch (e) { console.warn(MODULE_ID, e); } });
}
