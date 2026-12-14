/** 반응/자유행동 트리거 감지: 조건이 맞으면 해당 액션 소유자에게 사용 여부를 묻는다 */
import { MODULE_ID, RANGE_FT } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { runAction, specOf, relationOf, distanceBetween, freqRemaining } from "./exec.js";
import { triggerText } from "./describe.js";
import { costOf } from "./spec.js";
import { degreeFromOutcome } from "./bus.js";
import * as tracker from "./tracker.js";

const setting = (k) => { try { return game.settings.get(MODULE_ID, k); } catch { return true; } };

/** 이 액터의 트리거 질문을 처리할 책임 클라이언트 (접속 중인 플레이어 소유자 우선, 없으면 활성 GM) */
function responsible(actor) {
  const owners = game.users.filter((u) => u.active && !u.isGM && actor.testUserPermission?.(u, "OWNER")).sort((a, b) => a.id.localeCompare(b.id));
  return (owners[0] ?? game.users.activeGM)?.isSelf ?? false;
}
const tokenFor = (uuid) => { try { const d = fromUuidSync(uuid); return d?.object ?? d?.getActiveTokens?.()[0] ?? null; } catch { return null; } };

/** 메시지/이동 → 이벤트 목록 */
function eventsFromMessage(msg) {
  const ctx = msg.flags?.pf2e?.context;
  const origin = msg.flags?.pf2e?.origin;
  const out = [];
  const actor = msg.actor;
  const srcTok = msg.speaker?.token ? canvas.tokens?.get(msg.speaker.token) : actor?.getActiveTokens?.()[0];
  if (ctx?.type === "attack-roll") {
    const tgtTok = tokenFor(ctx.target?.token ?? ctx.target?.actor);
    const deg = degreeFromOutcome(ctx.outcome);
    if (tgtTok) {
      out.push({ kind: "attacked", subject: tgtTok, source: srcTok });
      if (deg >= 2) out.push({ kind: "hit", subject: tgtTok, source: srcTok, crit: deg === 3 });
    }
    if (srcTok) out.push({ kind: "act", subject: srcTok, source: srcTok, traits: ["attack"] });
  } else if (ctx?.type === "saving-throw" && srcTok) {
    const save = ["fortitude", "reflex", "will"].find((s) => (ctx.domains ?? []).includes(s) || (ctx.domains ?? []).includes(`${s}-save`));
    out.push({ kind: "save", subject: srcTok, source: srcTok, save, degree: degreeFromOutcome(ctx.outcome) });
  } else if (origin?.uuid && srcTok && !ctx) {
    let item = null; try { item = fromUuidSync(origin.uuid); } catch { /* */ }
    const traits = item?.system?.traits?.value ?? [];
    out.push({ kind: "act", subject: srcTok, source: srcTok, traits });
    if (origin.type === "spell") out.push({ kind: "cast", subject: srcTok, source: srcTok });
  }
  return out;
}

function matches(spec, ev, reactTok) {
  const t = spec.trigger;
  if (t.kind !== ev.kind) return false;
  const rel = relationOf(reactTok.actor, ev.subject.actor);
  if (rel !== t.subject) return false;
  if (reactTok !== ev.subject && Number.isFinite(RANGE_FT[t.range]) && distanceBetween(reactTok, ev.subject) > RANGE_FT[t.range] + 0.01) return false;
  if (t.kind === "hit" && t.hitResult === "crit" && !ev.crit) return false;
  if (t.kind === "act" && !(ev.traits ?? []).includes(t.trait)) return false;
  if (t.kind === "save") {
    if (t.save !== "any" && ev.save !== t.save) return false;
    if (t.result !== "any") { const want = { critsuccess: 3, success: 2, failure: 1, critfailure: 0 }[t.result]; if (ev.degree !== want) return false; }
  }
  return true;
}

const asking = new Set();
async function handle(ev) {
  if (!canvas?.tokens?.placeables) return;
  for (const tok of canvas.tokens.placeables) {
    const actor = tok.actor;
    if (!actor || tok === ev.subject && ev.kind === "act" && false) continue;
    for (const item of actor.items) {
      if (item.type !== "action") continue;
      const spec = specOf(item);
      if (!spec?.trigger.on || !["reaction", "free"].includes(spec.actions)) continue;
      if (!matches(spec, ev, tok)) continue;
      if (!responsible(actor)) continue;
      if (spec.actions === "reaction" && !tracker.reactionAvailable(actor)) continue;
      if (spec.frequency.on && freqRemaining(item, spec) <= 0) continue;
      const key = `${item.uuid}:${ev.kind}:${Math.floor(Date.now() / 1500)}`;
      if (asking.has(key)) continue;
      asking.add(key); setTimeout(() => asking.delete(key), 5000);
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: F("trig.title", { name: item.name }) },
        content: `<p><strong>${esc(actor.name)}</strong>: ${esc(triggerText(spec.trigger))}</p><p>${esc(F("trig.ask", { name: item.name }))}</p>`,
        yes: { label: L("trig.use") }, no: { label: L("trig.skip") }, rejectClose: false
      });
      if (!ok) continue;
      const target = ["hit", "attacked"].includes(ev.kind) ? ev.source : ev.subject;
      await runAction({ item, actor, token: tok, forcedTargets: target ? [target] : null, record: true });
    }
  }
}

export function registerTriggerHooks() {
  Hooks.on("createChatMessage", (msg) => {
    if (!setting("triggersEnabled")) return;
    try { for (const ev of eventsFromMessage(msg)) handle(ev).catch((e) => console.warn(MODULE_ID, e)); } catch (e) { console.warn(MODULE_ID, e); }
  });
  // 트래커의 이동 감지에서 호출
  Hooks.on(`${MODULE_ID}.move`, ({ token }) => {
    if (!setting("triggersEnabled") || !token) return;
    handle({ kind: "act", subject: token, source: token, traits: ["move"] }).catch((e) => console.warn(MODULE_ID, e));
  });
}
