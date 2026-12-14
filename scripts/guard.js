/** 수호: 평행한 원뿔 구역을 만들고, 한쪽 구역의 가해자가 다른 쪽 구역의 아군에게 피해를 줄 때 반응 없이 방패 막기를 대신한다 */
import { MODULE_ID } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import * as G from "./geometry.js";
import { pickMany } from "./board.js";
import { askUser, callGM, registerAskOp, registerGMOp } from "./store.js";
import { effectItem } from "./resolve.js";

const GUARD = "guard";
const gridFt = () => canvas.scene?.grid?.distance || 5;

/** 구역 설치 (사용 시 호출) */
export async function runGuard(e, ctx, util) {
  const zones = [], tplIds = [];
  const o = util.centerFt(ctx.token);
  for (let i = 0; i < e.guard.count; i++) {
    const pt = await util.pickPoint(F("board.guardDir", { n: i + 1, total: e.guard.count }));
    if (!pt) { for (const id of tplIds) canvas.scene.templates.get(id)?.delete().catch(() => {}); ctx.aborted = true; return; }
    const c = ctx.token.center;
    const dir = G.angleOf(pt.x - c.x, pt.y - c.y);
    const angle = CONFIG.MeasuredTemplate?.defaults?.angle ?? 90;
    zones.push({ type: "cone", o, dir, len: e.guard.len + gridFt() / 2, angle });
    const doc = await util.makeTemplate({ type: "cone", o: c, dir, distFt: e.guard.len, persist: true, flags: { guard: ctx.actor.uuid } });
    if (doc) tplIds.push(doc.id);
  }
  const old = ctx.actor.itemTypes.effect.filter((i) => i.getFlag(MODULE_ID, GUARD)).map((i) => i.id);
  if (old.length) await ctx.actor.deleteEmbeddedDocuments("Item", old);
  const data = effectItem(ctx.item.name, ctx.item.img, e.guard.dur, [], { [GUARD]: { zones, tplIds, tokenId: ctx.token.id, sceneId: canvas.scene.id } });
  await ctx.actor.createEmbeddedDocuments("Item", [data]);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: ctx.actor, token: ctx.token }),
    content: `<div class="af-card"><div class="af-cardhead"><img src="${esc(ctx.item.img)}" width="32" height="32"><strong>${esc(ctx.item.name)}</strong></div><p>${esc(F("card.guardSet", { n: zones.length }))}</p></div>`
  });
}

/* ---------- 효과 삭제 시 템플릿 정리 ---------- */
async function cleanup(item) {
  const g = item.flags?.[MODULE_ID]?.[GUARD];
  if (!g) return;
  const scene = game.scenes.get(g.sceneId) ?? canvas.scene;
  for (const id of g.tplIds ?? []) { try { await scene?.templates.get(id)?.delete(); } catch { /* 이미 삭제 */ } }
}

/* ---------- 피해 가로채기 ---------- */
const activeGuards = () => {
  const out = [];
  for (const t of canvas.tokens?.placeables ?? []) {
    const eff = t.actor?.itemTypes?.effect?.find((i) => i.flags?.[MODULE_ID]?.[GUARD]);
    if (eff) out.push({ tok: t, actor: t.actor, eff, g: eff.flags[MODULE_ID][GUARD] });
  }
  return out;
};
const batches = new Map();

registerAskOp("guardPick", async ({ title, intro, items }) => pickMany({ title, intro, items, okLabel: L("board.confirm") }));
registerGMOp("afShieldDmg", async ({ guardianUuid, amount }) => {
  const actor = (await fromUuid(guardianUuid))?.actor ?? (await fromUuid(guardianUuid));
  const shield = actor?.heldShield;
  const hp = shield?.system?.hp?.value;
  if (shield && Number.isFinite(hp) && amount > 0) await shield.update({ "system.hp.value": Math.max(0, hp - amount) });
  return true;
});

function guardianUser(actor) {
  const owners = game.users.filter((u) => u.active && !u.isGM && actor.testUserPermission?.(u, "OWNER"));
  return (owners[0] ?? game.users.activeGM)?.id ?? game.user.id;
}

async function processBatch(key) {
  const b = batches.get(key);
  batches.delete(key);
  if (!b) return;
  const { guardian, hardness, items } = b;
  let chosen = [];
  try {
    const pick = await askUser(guardianUser(guardian.actor), "guardPick", {
      title: F("guard.title", { name: guardian.actor.name }),
      intro: F("guard.intro", { n: hardness }),
      items: items.map((x) => ({ id: x.victimTok.id, name: x.victimTok.name, img: x.victimTok.document.texture?.src ?? "", checked: true, note: "" }))
    }, 180000);
    chosen = pick ?? [];
  } catch (er) { console.warn(MODULE_ID, er); }
  const lines = [];
  for (const x of items) {
    let args = x.args;
    if (chosen.includes(x.victimTok.id)) {
      const dmg = args.damage;
      const total = typeof dmg === "number" ? dmg : dmg.total;
      const red = Math.min(hardness, Math.max(0, total));
      let nd = dmg;
      try { nd = typeof dmg === "number" ? dmg - red : (dmg.alter ? dmg.alter(1, -red) : Math.max(0, total - red)); } catch { nd = dmg; }
      args = { ...args, damage: nd };
      lines.push(F("guard.line", { victim: x.victimTok.name, from: total, to: Math.max(0, total - red) }));
      await callGM("afShieldDmg", { guardianUuid: guardian.tok.document.uuid, amount: Math.max(0, total - red) });
    }
    x.resolve(x.orig.call(x.victim, args));
  }
  if (lines.length) await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: guardian.actor, token: guardian.tok }), content: `<div class="af-card"><p><strong>${esc(F("guard.chat", { name: guardian.actor.name }))}</strong></p><ul class="af-rlist">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>` });
}

async function intercept(victim, args, orig) {
  if (!canvas?.ready || !args?.damage) return null;
  const total = typeof args.damage === "number" ? args.damage : args.damage.total;
  if (!(total > 0)) return null;
  const guards = activeGuards();
  if (!guards.length) return null;
  const originActor = args.item?.actor;
  const originTok = originActor?.getActiveTokens?.()[0];
  const victimTok = args.token?.object ?? victim.getActiveTokens?.()[0];
  if (!originTok || !victimTok || originActor === victim) return null;
  const { relationOf } = await import("./exec.js");
  const { cellPointsFt } = await import("./combo.js");
  for (const gd of guards) {
    if (gd.actor === victim || gd.actor === originActor) continue;
    if (relationOf(gd.actor, victim) === "enemy") continue;
    const zones = gd.g.zones ?? [];
    const oPts = cellPointsFt(originTok), vPts = cellPointsFt(victimTok);
    const oi = zones.findIndex((z) => G.anyInZone(z, oPts, 0));
    if (oi < 0) continue;
    const vi = zones.findIndex((z, i) => i !== oi && G.anyInZone(z, vPts, 0));
    if (vi < 0) continue;
    const key = `${gd.eff.id}:${originTok.id}:${args.item?.id ?? ""}`;
    return new Promise((resolve) => {
      let b = batches.get(key);
      if (!b) {
        b = { guardian: gd, hardness: Number(gd.actor.heldShield?.hardness ?? 0) || 0, items: [] };
        batches.set(key, b);
        setTimeout(() => processBatch(key), 200);
      }
      b.items.push({ victim, victimTok, args, orig, resolve });
    });
  }
  return null;
}

export function registerGuardHooks() {
  Hooks.on("deleteItem", (item) => { if (game.users.activeGM?.isSelf) cleanup(item); });
  const proto = CONFIG.Actor.documentClass?.prototype;
  if (!proto || proto.applyDamage?.__afGuard) return;
  const orig = proto.applyDamage;
  const wrapped = async function (args) {
    try { const r = await intercept(this, args, orig); if (r) return r; } catch (er) { console.warn(MODULE_ID, "수호 처리 실패", er); }
    return orig.call(this, args);
  };
  wrapped.__afGuard = true;
  proto.applyDamage = wrapped;
}
