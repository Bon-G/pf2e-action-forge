/** 연속 행동(콤보) 엔진: 공격·판정 굴림판, 이동, 표식, 장비 변경, 자기 중심 범위. 효과를 순서대로 실행한다 */
import { MODULE_ID, DURS } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { rangeFt } from "./spec.js";
import * as G from "./geometry.js";
import { openBoard, pickOne, pickPerTarget, waitDone } from "./board.js";
import { callGM, registerGMOp } from "./store.js";
import * as tracker from "./tracker.js";
import { degreeOf, effectItem, rollDamageFor } from "./resolve.js";
import { runGuard } from "./guard.js";

const ex = () => import("./exec.js");
const tokenOfDoc = (doc) => doc?.object ?? doc?.getActiveTokens?.()[0] ?? null;
const gridFt = () => canvas.scene?.grid?.distance || 5;
const toFt = (p) => ({ x: (p.x / canvas.grid.size) * gridFt(), y: (p.y / canvas.grid.size) * gridFt() });
const showDice = (roll) => { try { game.dice3d?.showForRoll?.(roll, game.user, true); } catch { /* DSN 없음 */ } };
const clickEvent = () => new MouseEvent("click", { shiftKey: !!game.user.settings?.showCheckDialogs });
const hpDown = (t) => { const a = t.actor; return a?.statuses?.has?.("dead") || (a?.hitPoints && a.hitPoints.value <= 0 && !a.hasPlayerOwner); };

/** 토큰이 차지한 칸 중심들 (피트 좌표) */
export function cellPointsFt(t) {
  const d = t.document, size = canvas.grid.size;
  const w = Math.max(1, Math.ceil(d.width)), h = Math.max(1, Math.ceil(d.height));
  const pts = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) pts.push(toFt({ x: d.x + (i + 0.5) * size, y: d.y + (j + 0.5) * size }));
  return pts;
}
export const centerFt = (t) => toFt(t.center);

/** 화면 한 지점을 클릭해 방향을 정한다 (Esc 취소) */
export function pickPoint(msg) {
  ui.notifications.info(msg);
  return new Promise((resolve) => {
    const view = canvas.app.canvas ?? canvas.app.view;
    const cleanup = () => { window.removeEventListener("pointerdown", down, true); window.removeEventListener("keydown", key, true); };
    const down = (ev) => {
      if (ev.button !== 0 || ev.target !== view) return;
      ev.stopPropagation(); ev.preventDefault();
      const p = canvas.canvasCoordinatesFromClient?.({ x: ev.clientX, y: ev.clientY }) ?? canvas.mousePosition;
      cleanup(); resolve(p);
    };
    const key = (ev) => { if (ev.key === "Escape") { cleanup(); resolve(null); } };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
  });
}

/** 보이기용 템플릿 생성 (persist 가 아니면 잠시 후 삭제) */
export async function makeTemplate({ type, o, dir, distFt, widthFt = 5, angle, persist = false, flags = {} }) {
  try {
    const ang = angle ?? CONFIG.MeasuredTemplate?.defaults?.angle ?? 90;
    const [doc] = await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [{
      t: type, user: game.user.id, x: o.x, y: o.y, direction: dir, distance: distFt, angle: ang, width: widthFt,
      fillColor: game.user.color?.toString?.() ?? "#ff0000", flags: { [MODULE_ID]: { temp: !persist, ...flags } }
    }]);
    if (!persist && doc) setTimeout(() => doc.delete().catch(() => {}), 7000);
    return doc ?? null;
  } catch (e) { console.warn(MODULE_ID, "템플릿 생성 실패", e); return null; }
}

/* ---------- 속도 / 범위 ---------- */
export function speeds(actor) {
  const sp = actor?.system?.attributes?.speed ?? {};
  const land = Number(sp.total ?? sp.value) || 25;
  const others = (sp.otherSpeeds ?? []).map((s) => Number(s.total ?? s.value) || 0);
  return { land, best: Math.max(land, ...others) };
}
function reachOf(e, weapon) {
  const r = e.attack.range;
  if (r !== "weapon") return r === "adjacent" ? 5 : Number(r);
  const it = weapon?.item;
  if (it?.isRanged) return Number(it.range?.max ?? 100) || 100;
  return Number(it?.reach ?? 5) || 5;
}
async function enemiesWithin(ctx, ft) {
  const { relationOf, distanceBetween } = await ex();
  return (canvas.tokens?.placeables ?? []).filter((t) => t.actor && t !== ctx.token && !hpDown(t) && !(t.document.hidden && !game.user.isGM)
    && relationOf(ctx.actor, t.actor) === "enemy" && distanceBetween(ctx.token, t) <= ft + 0.01);
}
const tinfo = (t) => ({ id: t.id, name: t.name, img: t.document.texture?.src ?? t.actor?.img ?? "", note: "" });

/** 기본 대상 결정: 사용자 지정 대상 → 앞 단계 대상 → 후보가 하나뿐 → 선택 창. 취소는 false, 없음은 null */
async function defaultTarget(ctx, cands, title) {
  const mine = [...game.user.targets].filter((t) => cands.includes(t));
  if (mine.length) return mine[0];
  const prev = (ctx.prev ?? []).find((t) => cands.includes(t));
  if (prev) return prev;
  if (cands.length === 1) return cands[0];
  if (!cands.length) return null;
  const id = await pickOne({ title, intro: L("board.pickTargetIntro"), items: cands.map(tinfo) });
  return id ? canvas.tokens.get(id) : false;
}

/* ---------- 무기 ---------- */
async function ensureWeapon(ctx) {
  if (ctx.weapon) return ctx.weapon;
  const { pickWeapon } = await ex();
  const strikes = (ctx.actor.system?.actions ?? []).filter((a) => a.type === "strike" && a.visible !== false && a.variants?.length);
  if (!strikes.length) { ui.notifications.warn(L("warn.noStrike")); return null; }
  const hostId = ctx.item.getFlag?.(MODULE_ID, "grantedBy")?.hostId;
  let pick = hostId ? strikes.find((s) => s.item?.id === hostId) : null;
  if (!pick && ctx.prefWeapon) pick = strikes.find((s) => s.item?.id === ctx.prefWeapon);
  if (!pick && strikes.length > 1) { const i = await pickWeapon(strikes, ctx.item.name); if (i == null) return null; pick = strikes[i]; }
  ctx.weapon = pick ?? strikes[0];
  return ctx.weapon;
}

/* ---------- 피해 ---------- */
async function extraDie(weapon, crit) {
  const dmg = weapon?.system?.damage;
  if (!dmg?.die) return null;
  const Cls = CONFIG.Dice?.rolls?.find?.((c) => c.name === "DamageRoll");
  if (!Cls) return { num: Math.floor(Math.random() * Number(String(dmg.die).replace(/\D/g, "")) + 1) * (crit ? 2 : 1) };
  let r = await new Cls(`{1${dmg.die}[${dmg.damageType ?? "untyped"}]}`).evaluate();
  if (crit && r.alter) r = r.alter(2, 0);
  showDice(r);
  return r;
}
const partTotal = (p) => (p.num != null ? p.num : p.total);
async function dealDamage(ctx, e, tok, crit, mult, cache, idx = 0) {
  const key = crit ? "c" : "n";
  if (!cache[key]) {
    const fn = crit ? ctx.weapon.critical : ctx.weapon.damage;
    const roll = await fn?.({ target: tok, options: [], createMessage: false, mapIncreases: idx });
    if (!roll) return null;
    showDice(roll);
    const parts = [roll];
    if (e.attack.bonusDie) { const b = await extraDie(ctx.weapon.item, crit); if (b) parts.push(b); }
    cache[key] = parts;
  }
  const parts = cache[key];
  const total = parts.reduce((a, p) => a + partTotal(p), 0);
  await callGM("afApplyDmg", {
    targetUuid: tok.document.uuid, mult, itemUuid: ctx.weapon.item?.uuid ?? null, outcome: crit ? "criticalSuccess" : "success",
    rolls: parts.map((p) => (p.num != null ? { num: p.num } : { json: p.toJSON() }))
  });
  return { total, applied: Math.floor(total * mult), formula: parts.map((p) => p.formula ?? String(p.num)).join(" + ") };
}
registerGMOp("afApplyDmg", async ({ targetUuid, rolls, mult = 1, itemUuid, outcome }) => {
  const tok = await fromUuid(targetUuid);
  const actor = tok?.actor;
  if (!actor) return false;
  const item = itemUuid ? await fromUuid(itemUuid) : null;
  for (const r of rolls ?? []) {
    try {
      if (r.num != null) { const n = Math.floor(r.num * mult); if (n > 0) await actor.applyDamage({ damage: n, token: tok, item }); continue; }
      let roll = Roll.fromData(r.json);
      if (mult !== 1 && roll.alter) roll = roll.alter(mult, 0);
      await actor.applyDamage({ damage: roll, token: tok, item, outcome });
    } catch (er) { console.warn(MODULE_ID, "피해 적용 실패", er); }
  }
  return true;
});
registerGMOp("afCondition", async ({ uuid, slug, value }) => {
  const doc = await fromUuid(uuid);
  const actor = doc?.actor ?? doc;
  if (actor) await actor.increaseCondition(slug, value ? { value } : undefined);
  return true;
});
registerGMOp("afRollSaves", async ({ uuids, save, dc }) => {
  const out = [];
  for (const uuid of uuids ?? []) {
    const doc = await fromUuid(uuid);
    const actor = doc?.actor ?? doc;
    const stat = actor?.saves?.[save];
    if (!stat) continue;
    try {
      const roll = stat.check?.roll ? await stat.check.roll({ dc: { value: dc }, skipDialog: true }) : await stat.roll({ dc: { value: dc }, skipDialog: true });
      if (roll) out.push({ uuid, degree: degreeOf(roll, dc), total: roll.total });
    } catch (er) { console.warn(MODULE_ID, er); }
  }
  return out;
});

/* ---------- 방어 DC ---------- */
function vsDC(tok, vs) {
  const a = tok?.actor;
  if (!a) return null;
  if (vs === "ac") return a.armorClass?.value ?? a.system?.attributes?.ac?.value ?? null;
  if (vs === "perception") return a.perception?.dc?.value ?? null;
  return a.saves?.[vs]?.dc?.value ?? null;
}

/* ---------- 공격 / 판정 굴림판 ---------- */
export async function runAttackGroup(group, ctx) {
  const atk = group.find((e) => e.kind === "attack");
  if (atk && !(await ensureWeapon(ctx))) { ctx.aborted = true; return; }
  const mapMode = ctx.spec.mapMode;
  const rows = [];
  const meta = new Map(); // rowId → {e, kind}
  let order = 0, skillRowId = null, mode = atk?.attack.mode ?? "single", sweepList = [];
  for (const e of group) {
    if (e.kind === "skill") {
      const cands = await enemiesWithin(ctx, rangeFt(e.skill.range));
      const t = await defaultTarget(ctx, cands, ctx.item.name);
      if (t === false) { ctx.aborted = true; return; }
      if (t) ctx.prev = [t];
      const idx = e.skill.map ? G.mapIndex(mapMode, ctx.attackStart, order++) : 0;
      const id = `${e.id}-0`;
      rows.push({ id, kind: "skill", eid: e.id, label: F("board.skillLabel", { name: L(`skill.${e.skill.stat}`), vs: L(`vs.${e.skill.vs}`) }), idx, targets: t ? [tinfo(t)] : [], targetId: t?.id ?? null });
      meta.set(id, { e, kind: "skill" });
      skillRowId = id;
    } else {
      const reach = reachOf(e, ctx.weapon);
      const cands = await enemiesWithin(ctx, reach);
      const n = mode === "multi" || mode === "best" ? e.attack.count : 1;
      if (mode === "sweep") {
        sweepList = cands.filter((t) => true);
        if (!sweepList.length) ui.notifications.warn(L("board.noAdjacent"));
      }
      let main = null;
      if (mode === "single" || mode === "best" || mode === "pierce") {
        main = await defaultTarget(ctx, cands, ctx.item.name);
        if (main === false) { ctx.aborted = true; return; }
        if (!main) ui.notifications.warn(L("board.noEnemyInRange"));
      }
      const used = new Set();
      for (let k = 0; k < (mode === "sweep" ? 1 : n); k++) {
        const id = `${e.id}-${k}`;
        const idx = G.mapIndex(mapMode, ctx.attackStart, order++);
        let targets, targetId = null;
        if (mode === "multi") {
          targets = cands.map(tinfo);
          const pref = [...game.user.targets, ...cands].find((t) => cands.includes(t) && !used.has(t.id));
          if (pref) { used.add(pref.id); targetId = pref.id; }
        } else if (mode === "sweep") { targets = []; } else { targets = main ? [tinfo(main)] : []; targetId = main?.id ?? null; }
        rows.push({ id, kind: "attack", eid: e.id, label: n > 1 ? F("board.atkN", { n: k + 1 }) : L("board.atk"), idx, targets, targetId, needs: e.req === "hit" ? skillRowId : null });
        meta.set(id, { e, kind: "attack" });
      }
    }
  }
  const atkRowsCount = rows.length;

  const plan = {
    title: ctx.item.name, img: ctx.item.img, mode, rows,
    roll: async (row, targetId) => {
      const m = meta.get(row.id);
      const tok = targetId ? canvas.tokens.get(targetId) : null;
      if (m.kind === "skill") {
        const stat = ctx.actor.skills?.[m.e.skill.stat] ?? ctx.actor.getStatistic?.(m.e.skill.stat);
        if (!stat) { ui.notifications.warn(L("warn.noSkill")); return null; }
        const dc = vsDC(tok, m.e.skill.vs);
        const mods = [];
        if (row.idx > 0) mods.push(new game.pf2e.Modifier({ slug: "af-map", label: L("board.map"), modifier: -5 * row.idx, type: "untyped" }));
        if (m.e.skill.mod) mods.push(new game.pf2e.Modifier({ slug: "af-mod", label: ctx.item.name, modifier: m.e.skill.mod, type: "circumstance" }));
        const params = { modifiers: mods, createMessage: false, skipDialog: true, event: clickEvent() };
        if (dc != null) params.dc = { value: dc };
        if (tok?.actor) params.target = tok.actor;
        const roll = await (stat.check?.roll ?? stat.roll).call(stat.check ?? stat, params);
        if (!roll) return null;
        showDice(roll);
        const d20 = roll.dice?.[0]?.total;
        const degree = dc != null ? (roll.degreeOfSuccess ?? roll.options?.degreeOfSuccess ?? degreeOf(roll, dc)) : null;
        return { total: roll.total, d20, degree, dc, ok: degree == null ? true : degree >= 2 };
      }
      const strike = ctx.weapon;
      const v = strike.variants[Math.min(row.idx, strike.variants.length - 1)];
      const mods = [];
      if (m.e.attack.mod) mods.push(new game.pf2e.Modifier({ slug: "af-mod", label: ctx.item.name, modifier: m.e.attack.mod, type: "circumstance" }));
      const aim = mode === "sweep" ? (sweepList[0] ?? null) : tok;
      const roll = await v.roll({ target: aim ?? undefined, modifiers: mods, createMessage: false, skipDialog: true, event: clickEvent() });
      if (!roll) return null;
      showDice(roll);
      const d20 = roll.dice?.[0]?.total;
      if (mode === "sweep") {
        const per = sweepList.map((t) => { const ac = vsDC(t, "ac"); return { id: t.id, name: t.name, ac, degree: ac == null ? null : G.degreeFor(roll.total, d20, ac) }; });
        return { total: roll.total, d20, degree: null, ok: per.some((p) => (p.degree ?? 0) >= 2), per };
      }
      const dc = roll.options?.dc?.value ?? (tok ? vsDC(tok, "ac") : null);
      const degree = tok ? (roll.options?.degreeOfSuccess ?? (dc != null ? G.degreeFor(roll.total, d20, dc) : null)) : null;
      return { total: roll.total, d20, degree, dc, ok: degree == null ? true : degree >= 2 };
    },
    lineTargets: async (row) => {
      const m = meta.get(row.id);
      const tok = canvas.tokens.get(row.targetId);
      const zone = pierceZone(ctx, tok, m.e);
      if (!zone) return [];
      makeTemplate({ type: "ray", o: ctx.token.center, dir: zone.dir, distFt: zone.len, widthFt: 5 });
      const { relationOf } = await ex();
      return (canvas.tokens?.placeables ?? []).filter((t) => t.actor && t !== ctx.token && !hpDown(t) && G.anyInZone(zone, cellPointsFt(t), gridFt() / 2)).map((t) => {
        const ac = vsDC(t, "ac");
        return { id: t.id, name: t.name, ac, hit: ac != null && ac < row.roll.total, enemy: relationOf(ctx.actor, t.actor) === "enemy" };
      });
    }
  };
  const res = await openBoard(plan);
  if (!res) { ctx.aborted = true; return; }

  /* ----- 확정 후 처리 ----- */
  const lines = [];
  const byId = new Map(res.rows.map((r) => [r.id, r]));
  let made = 0;
  for (const e of group) {
    if (e.kind === "skill") {
      const r = byId.get(`${e.id}-0`);
      if (!r?.roll) { ctx.last = false; continue; }
      made += e.skill.map ? 1 : 0;
      const tok = r.targetId ? canvas.tokens.get(r.targetId) : null;
      const d = r.roll.degree;
      lines.push(F("card.skillLine", { name: L(`skill.${e.skill.stat}`), total: r.roll.total, target: tok?.name ?? "—", degree: d == null ? "" : L(`degree.${d}`) }));
      ctx.last = r.roll.ok;
      if (tok) ctx.prev = [tok];
      if (r.roll.ok && e.skill.result === "prone" && tok) { await callGM("afCondition", { uuid: tok.document.uuid, slug: "prone" }); lines.push(F("card.gotCond", { name: tok.name, cond: L("cond.prone") })); }
      continue;
    }
    const my = res.rows.filter((r) => r.id.startsWith(`${e.id}-`));
    const live = my.filter((r) => r.roll && !r.skipped);
    if (!live.length) { ctx.last = false; continue; }
    made += live.length;
    const am = e.attack.mode;
    const wname = ctx.weapon.label ?? ctx.weapon.item?.name ?? "";
    const rowIdx = (r) => rows.find((x) => x.id === r.id)?.idx ?? 0;
    let anyHit = false;
    const hitToks = [];
    if (am === "single" || am === "multi" || am === "best") {
      const use = am === "best" ? live.filter((r) => r.id === res.chosen) : live;
      if (am === "best") lines.push(F("card.bestLine", { n: live.length, totals: live.map((r) => r.roll.total).join(", ") }));
      for (const r of use) {
        const tok = r.targetId ? canvas.tokens.get(r.targetId) : null;
        const d = r.roll.degree;
        lines.push(F("card.atkLine", { weapon: wname, total: r.roll.total, target: tok?.name ?? "—", degree: d == null ? "" : L(`degree.${d}`) }));
        if (tok) hitToks.push(tok);
        if (tok && d != null && d >= 2) {
          anyHit = true;
          const out = await dealDamage(ctx, e, tok, d === 3, 1, {}, rowIdx(r));
          if (out) lines.push(F("card.dmgLine", { name: tok.name, n: out.applied }));
        }
      }
    } else if (am === "sweep") {
      const r = live[0];
      const hits = (r.roll.per ?? []).filter((p) => (p.degree ?? 0) >= 2);
      lines.push(F("card.sweepLine", { weapon: wname, total: r.roll.total, n: (r.roll.per ?? []).length, hits: hits.length }));
      for (const p of r.roll.per ?? []) { lines.push(F("card.sweepRow", { name: p.name, ac: p.ac ?? "?", degree: p.degree == null ? "" : L(`degree.${p.degree}`) })); const t = canvas.tokens.get(p.id); if (t) hitToks.push(t); }
      anyHit = hits.length > 0;
      const cache = {};
      for (const p of hits) {
        const tok = canvas.tokens.get(p.id);
        if (!tok) continue;
        const out = await dealDamage(ctx, e, tok, p.degree === 3, 1 / hits.length, cache, rowIdx(r));
        if (out) lines.push(F("card.dmgLine", { name: tok.name, n: out.applied }));
      }
    } else if (am === "pierce") {
      const r = live[0];
      const tok = r.targetId ? canvas.tokens.get(r.targetId) : null;
      lines.push(F("card.pierceLine", { weapon: wname, total: r.roll.total, target: tok?.name ?? "—" }));
      if (tok) hitToks.push(tok);
      const cache = {};
      for (const id of res.line ?? []) {
        const t = canvas.tokens.get(id);
        if (!t) continue;
        const ac = vsDC(t, "ac");
        const d = ac == null ? 2 : G.degreeFor(r.roll.total, r.roll.d20, ac);
        anyHit = true;
        const out = await dealDamage(ctx, e, t, d === 3, 1, cache, rowIdx(r));
        if (out) lines.push(F("card.dmgLine", { name: t.name, n: out.applied }));
      }
    }
    ctx.last = anyHit;
    if (hitToks.length) ctx.prev = hitToks;
  }
  ctx.made += made;
  ctx.attackStart += ctx.spec.mapMode === "none" ? 0 : made;
  if (made) await tracker.addAttacks(ctx.actor, made);
  await postLines(ctx, lines);
}
function pierceZone(ctx, tok, e) {
  if (!tok) return null;
  const o = centerFt(ctx.token), t = centerFt(tok);
  return { type: "line", o, dir: G.angleOf(t.x - o.x, t.y - o.y), len: e.attack.lineLen + gridFt() / 2, width: 5 };
}

/* ---------- 최종 채팅 카드 ---------- */
export async function postLines(ctx, lines) {
  if (!lines.length) return;
  const head = `<div class="af-cardhead"><img src="${esc(ctx.item.img)}" width="32" height="32"><strong>${esc(ctx.item.name)}</strong></div>`;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: ctx.actor, token: ctx.token }),
    content: `<div class="af-card">${head}<ul class="af-rlist">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>`
  });
}

/* ---------- 이동 ---------- */
async function runMove(e, ctx) {
  const sp = speeds(ctx.actor);
  const maxFt = e.move.leap ? G.leapFt(sp.land) : e.move.frac === "half" ? G.halfSpeed(sp.best) : sp.best;
  const note = e.move.leap ? L("board.leap") : e.move.frac === "half" ? L("board.halfMove") : L("board.fullMove");
  await tracker.addReminder(ctx.actor, { type: "stride", maxFt, count: 1, total: 1, source: ctx.item.name, img: ctx.item.img, note });
  if (!e.move.wait) return;
  const ok = await waitDone({ title: ctx.item.name, text: F("board.moveText", { ft: maxFt, note }) });
  if (!ok) ctx.aborted = true;
}

/* ---------- 표식 ---------- */
async function runMark(e, ctx) {
  const { relationOf, distanceBetween } = await ex();
  const ft = rangeFt(e.mark.range);
  const cands = (canvas.tokens?.placeables ?? []).filter((t) => t.actor && t !== ctx.token && !hpDown(t) && relationOf(ctx.actor, t.actor) === "enemy" && distanceBetween(ctx.token, t) <= ft + 0.01);
  const tok = await defaultTarget(ctx, cands, ctx.item.name);
  if (!tok) { if (tok === null) ui.notifications.warn(L("board.noEnemyInRange")); ctx.aborted = true; return; }
  const old = ctx.actor.itemTypes.effect.filter((i) => i.getFlag(MODULE_ID, "mark")).map((i) => i.id);
  if (old.length) await ctx.actor.deleteEmbeddedDocuments("Item", old);
  const data = effectItem(`${ctx.item.name}: ${tok.name}`, ctx.item.img, e.mark.dur, [
    { key: "TokenMark", slug: "af-mark", uuid: tok.document.uuid },
    { key: "DamageDice", selector: "strike-damage", diceNumber: e.mark.dice, dieSize: `d${e.mark.die}`, label: ctx.item.name, predicate: ["target:mark:af-mark"] }
  ], { mark: true });
  await ctx.actor.createEmbeddedDocuments("Item", [data]);
  ctx.prev = [tok];
  await postLines(ctx, [F("card.marked", { name: tok.name, dice: `${e.mark.dice}d${e.mark.die}` })]);
}

/* ---------- 무기 변경 ---------- */
async function runEquip(_e, ctx) {
  const actor = ctx.actor;
  const weapons = actor.itemTypes.weapon;
  const hostId = ctx.item.getFlag?.(MODULE_ID, "grantedBy")?.hostId;
  let host = hostId ? actor.items.get(hostId) : null;
  if (!host || host.type !== "weapon") {
    if (!weapons.length) return ui.notifications.warn(L("warn.noStrike"));
    const id = await pickOne({ title: ctx.item.name, intro: L("board.pickWeapon"), items: weapons.map((w) => ({ id: w.id, name: w.name, img: w.img, note: w.isHeld ? L("board.held") : "" })) });
    if (!id) { ctx.aborted = true; return; }
    host = actor.items.get(id);
  }
  const isHeld = (w) => w.isHeld ?? w.system?.equipped?.carryType === "held";
  const stowed = [];
  for (const w of weapons) if (w !== host && isHeld(w)) { await actor.changeCarryType(w, { carryType: "worn" }); stowed.push(w.name); }
  const two = /two/.test(String(host.system?.usage?.value ?? ""));
  if (!isHeld(host)) await actor.changeCarryType(host, { carryType: "held", handsHeld: two ? 2 : 1 });
  ctx.prefWeapon = host.id;
  await postLines(ctx, [F("card.equip", { from: stowed.join(", ") || "—", to: host.name })]);
}

/* ---------- 자기 중심 범위 (원뿔/직선) + 대상별 선택 ---------- */
async function runSelfArea(e, ctx) {
  const pt = await pickPoint(L("board.clickDir"));
  if (!pt) { ctx.aborted = true; return; }
  const { relationOf, resolveDC } = await ex();
  const oPx = ctx.token.center;
  const o = toFt(oPx);
  const dir = G.angleOf(pt.x - oPx.x, pt.y - oPx.y);
  const line = e.area.shape === "line";
  const zone = { type: line ? "line" : "cone", o, dir, len: e.area.size + gridFt() / 2, angle: CONFIG.MeasuredTemplate?.defaults?.angle ?? 90, width: e.area.width ?? 5 };
  makeTemplate({ type: line ? "ray" : "cone", o: oPx, dir, distFt: e.area.size, widthFt: e.area.width ?? 5 });
  const list = (canvas.tokens?.placeables ?? []).filter((t) => {
    if (!t.actor || t === ctx.token || hpDown(t)) return false;
    const rel = relationOf(ctx.actor, t.actor);
    if (e.who === "enemy" && rel !== "enemy") return false;
    if (e.who === "ally" && rel === "enemy") return false;
    return G.anyInZone(zone, cellPointsFt(t), 0);
  });
  if (!list.length) { ui.notifications.info(L("card.nobody")); ctx.last = false; return; }
  ctx.prev = list;
  const lines = [F("board.areaHit", { n: list.length, names: list.map((t) => t.name).join(", ") })];
  const dcv = e.check.kind === "save" ? resolveDC(ctx.actor, e.check.dc) : null;
  const degs = new Map();
  if (e.check.kind === "save") {
    const got = (await callGM("afRollSaves", { uuids: list.map((t) => t.document.uuid), save: e.check.save, dc: dcv })) ?? [];
    for (const g of got) degs.set(g.uuid, g);
    for (const t of list) { const g = degs.get(t.document.uuid); lines.push(F("card.saveLine", { name: t.name, save: L(`save.${e.check.save}`), dc: dcv, total: g?.total ?? "?", degree: g ? L(`degree.${g.degree}`) : "—" })); }
  }
  const { whenMatches, basicMultiplier } = await import("./spec.js");
  const kind = e.check.kind;
  const matching = (t) => { const g = degs.get(t.document.uuid); const d = g ? g.degree : 2; return e.results.filter((r) => whenMatches(r.when, d, kind, e.check.basic)); };
  // 선택지가 있는 결과: 대상마다 팝업에서 고른다
  const picks = new Map();
  const choosers = list.filter((t) => matching(t).some((r) => r.choice));
  if (choosers.length) {
    const rowsUI = choosers.map((t) => ({ id: t.document.uuid, name: t.name, img: tinfo(t).img, note: degs.get(t.document.uuid) ? L(`degree.${degs.get(t.document.uuid).degree}`) : "", options: matching(t).filter((r) => r.choice).map((r) => ({ id: r.id, label: choiceLabel(r) })) }));
    const chosen = await pickPerTarget({ title: ctx.item.name, intro: F("board.chooseIntro", { n: e.choose }), rows: rowsUI, max: e.choose });
    if (!chosen) { ctx.aborted = true; return; }
    for (const [k, v] of Object.entries(chosen)) picks.set(k, v);
  }
  const rollsFor = {};
  const dmgRows = e.results.filter((r) => r.type === "damage" || r.type === "healing");
  const card = { itemName: ctx.item.name };
  const neededDmg = dmgRows.filter((r) => list.some((t) => matching(t).includes(r) && (!r.choice || (picks.get(t.document.uuid) ?? []).includes(r.id))));
  if (neededDmg.length) Object.assign(rollsFor, await rollDamageFor(card, neededDmg));
  // 효과 적용용 카드 메시지 (GM 이 같은 적용 로직을 쓰도록)
  const block = { id: e.id, kind: "area", who: e.who, range: e.range, area: e.area, results: e.results, check: { ...e.check, dc: { ...e.check.dc, value: dcv ?? e.check.dc.value } }, targets: list.map((t) => ({ uuid: t.document.uuid, name: t.name })) };
  const msg = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: ctx.actor, token: ctx.token }),
    content: `<div class="af-card"><div class="af-cardhead"><img src="${esc(ctx.item.img)}" width="32" height="32"><strong>${esc(ctx.item.name)}</strong></div><ul class="af-rlist">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>`,
    flags: { [MODULE_ID]: { card: { itemUuid: ctx.item.uuid, casterUuid: ctx.actor.uuid, itemName: ctx.item.name, blocks: [block], rolls: {}, done: {} } } }
  });
  for (const t of list) {
    const g = degs.get(t.document.uuid);
    await callGM("apply", { messageId: msg.id, blockId: e.id, targetUuids: [t.document.uuid], degree: g ? g.degree : null, rolls: rollsFor, pick: picks.get(t.document.uuid) ?? [] });
  }
  ctx.last = true;
}
function choiceLabel(r) {
  if (r.type === "push") return F("desc.rPush", { dist: r.dist });
  return `${r.type === "condition" ? "" : ""}${resultTextSafe(r)}`;
}
import { resultText as resultTextSafe } from "./describe.js";

/* ---------- 전체 실행 ---------- */
export const isCombo = (spec) => (spec.effects ?? []).some((e) => ["attack", "skill", "move", "mark", "equip", "guard"].includes(e.kind) || (e.kind === "area" && e.area?.origin === "self") || ((e.kind === "target" || e.kind === "area") && (e.who === "prev" || e.req === "hit")));

/** 효과를 순서대로 실행. helpers 는 exec.js 의 카드/액션 함수들 */
export async function runCombo({ spec, item, actor, token, forced, helpers }) {
  const ctx = { spec, item, actor, token, forced, weapon: null, prefWeapon: null, prev: forced ?? [], last: null, made: 0, attackStart: tracker.attackCount(actor), aborted: false };
  const pending = [], extra = [], warns = [];
  const flush = async () => { if (pending.length || extra.length) { await helpers.postBlocks({ item, spec, actor, token, blocks: pending.splice(0), extraLines: extra.splice(0) }); } };
  const effs = spec.effects;
  for (let i = 0; i < effs.length && !ctx.aborted; i++) {
    const e = effs[i];
    if (e.req === "hit" && ctx.last === false && ["target", "area", "attack", "skill"].includes(e.kind)) continue;
    switch (e.kind) {
      case "gain":
        await tracker.addExtra(actor, e.gain.n, { restrict: e.gain.restrict || null });
        extra.push(F(e.gain.restrict === "strike" ? "card.gainStrike" : "card.gain", { n: e.gain.n }));
        break;
      case "action": if (e.action.uuid || e.action.slug) await helpers.useAction(actor, e.action); break;
      case "spell": await helpers.castSpell(actor, token, e.spell); break;
      case "target": case "area":
        if (e.kind === "area" && e.area.origin === "self") { await flush(); await runSelfArea(e, ctx); break; }
        pending.push(helpers.makeBlock(e, actor, token, e.who === "prev" ? ctx.prev : forced, warns));
        break;
      case "attack": case "skill": {
        await flush();
        const group = [e];
        if (e.kind === "skill" && effs[i + 1]?.kind === "attack") group.push(effs[++i]);
        await runAttackGroup(group, ctx);
        break;
      }
      case "move": await flush(); await runMove(e, ctx); break;
      case "mark": await flush(); await runMark(e, ctx); break;
      case "equip": await flush(); await runEquip(e, ctx); break;
      case "guard": await flush(); await runGuard(e, ctx, { pickPoint, makeTemplate, centerFt, cellPointsFt }); break;
      default: break;
    }
  }
  for (const w of warns) ui.notifications.warn(w);
  await flush();
  return ctx;
}
