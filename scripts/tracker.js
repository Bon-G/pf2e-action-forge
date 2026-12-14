/** 액션 트래커 (전투 중 현재 차례 캐릭터의 행동 칸) + 액션 리마인더 아이콘 */
import { MODULE_ID, BASIC_ACTION_COST } from "./constants.js";
import { L, F, esc } from "./i18n.js";
import { uid, hasStrike } from "./spec.js";
import { computeBase, pack, parseReminders, applyMove, MOVE_KINDS } from "./tracklogic.js";
import { registerGMOp, emitGM } from "./store.js";
import { takeFree } from "./bus.js";

const FLAG = "track";
const SKIP = `${MODULE_ID}Skip`;
const FROM = `${MODULE_ID}From`;
const setting = (k) => { try { return game.settings.get(MODULE_ID, k); } catch { return null; } };
const INCAP = ["paralyzed", "petrified", "unconscious", "dying", "dead"];
const KIND_ICON = { stride: "fa-person-running", step: "fa-shoe-prints", crawl: "fa-person-walking", stand: "fa-arrow-up", strike: "fa-gavel", spell: "fa-wand-sparkles", action: "fa-bolt", skill: "fa-bolt", other: "fa-circle-dot" };

/* ---------- 상태 ---------- */
const hasCond = (a, s) => !!a?.itemTypes?.condition?.some((c) => c.slug === s);
const condVal = (a, s) => { const c = a?.itemTypes?.condition?.find((x) => x.slug === s); return c ? (c.value ?? 1) : 0; };
export const combatantOf = (actor) => { const c = game.combat; return c?.started && actor ? c.combatants.find((x) => x.actor === actor || x.actor?.uuid === actor.uuid) ?? null : null; };
const isCurrent = (cb) => !!cb && game.combat?.combatant?.id === cb.id;
export const getState = (cb) => { const s = cb?.getFlag(MODULE_ID, FLAG); return s ? foundry.utils.deepClone(s) : null; };

function snapshot(actor) {
  const incap = INCAP.some((s) => hasCond(actor, s));
  return { ...computeBase({ quickened: hasCond(actor, "quickened"), slowed: condVal(actor, "slowed"), stunned: condVal(actor, "stunned"), incapacitated: incap }), quick0: hasCond(actor, "quickened") };
}
function blankState(cb, snap = null) {
  const c = game.combat;
  const tok = cb?.token;
  const sn = snap ?? snapshot(cb?.actor);
  return { round: c?.round ?? 0, turn: c?.turn ?? 0, base: sn.base, lost: sn.lost, blocked: sn.blocked, quick0: sn.quick0, extra: 0, extraStrike: 0, attacks: 0, entries: [], free: [], reminders: [], chain: [], startPos: tok ? { x: tok.x, y: tok.y } : null, reactionUsed: false };
}

const queues = new Map();
async function save(cb, state) {
  if (cb.isOwner || game.user.isGM) return cb.update({ [`flags.${MODULE_ID}.${FLAG}`]: state });
  return emitGM("trackSet", { combatId: cb.parent.id, cbId: cb.id, state });
}
registerGMOp("trackSet", async ({ combatId, cbId, state }) => { await game.combats.get(combatId)?.combatants.get(cbId)?.update({ [`flags.${MODULE_ID}.${FLAG}`]: state }); });

/** 상태를 읽어 수정 후 저장 (같은 전투원에 대한 변경은 순서대로) */
function mutate(cb, fn) {
  const prev = queues.get(cb.id) ?? Promise.resolve();
  const next = prev.then(async () => {
    const st = getState(cb) ?? blankState(cb);
    const res = await fn(st);
    if (res === false) return;
    await save(cb, st);
  }).catch((e) => console.warn(MODULE_ID, "트래커 저장 실패", e));
  queues.set(cb.id, next);
  return next;
}
const maxOf = (st, actor) => st.base + (st.extra ?? 0) + (hasCond(actor, "quickened") && !st.quick0 && !st.blocked ? 1 : 0);

/* ---------- 외부 API ---------- */
export async function addExtra(actor, n, { restrict = null } = {}) {
  const cb = combatantOf(actor);
  if (!cb || !isCurrent(cb) || !setting("trackerWorldEnabled")) return;
  await mutate(cb, (st) => { if (restrict === "strike") st.extraStrike = (st.extraStrike ?? 0) + n; else st.extra = (st.extra ?? 0) + n; });
}
/** 이번 턴에 한 공격 횟수 (다중 공격 페널티 계산용) */
export function attackCount(actor) {
  const cb = combatantOf(actor);
  // 다중 공격 페널티는 자신의 턴에만 쌓인다 (턴 밖 반응 공격은 0부터)
  return cb && isCurrent(cb) ? (getState(cb)?.attacks ?? 0) : 0;
}
export async function addAttacks(actor, n) {
  const cb = combatantOf(actor);
  if (!cb || !setting("trackerWorldEnabled") || !(n > 0)) return;
  await mutate(cb, (st) => { st.attacks = (st.attacks ?? 0) + n; });
}
export async function addReminder(actor, r) {
  const cb = combatantOf(actor);
  if (!cb || !setting("remindersEnabled")) return;
  await mutate(cb, (st) => { st.reminders.push({ id: uid(), count: 1, ...r }); });
}
export function reactionAvailable(actor) {
  const cb = combatantOf(actor);
  return !cb || !getState(cb)?.reactionUsed;
}
/** 행동 기록. entry: {kind, name, img?, icon?, type: action|free|reaction, cost, variable?} */
export async function recordEntry(actor, entry) {
  const cb = combatantOf(actor);
  if (!cb || !setting("trackerWorldEnabled")) return;
  const cur = isCurrent(cb);
  if (entry.type === "action" && !cur) return;
  await mutate(cb, (st) => {
    if (entry.type !== "action") {
      st.free.push({ id: uid(), cost: 0, ...entry });
      if (entry.type === "reaction") st.reactionUsed = true;
      return;
    }
    if (st.blocked) warn(L("tracker.blocked"), cb);
    // 행동 폭증: Strike 전용 추가 행동은 Strike 를 하는 첫 행동의 비용 1을 대신 낸다
    if ((st.extraStrike ?? 0) > 0 && (entry.kind === "strike" || entry.hasStrike)) {
      st.extraStrike -= 1;
      if ((entry.cost ?? 1) <= 1) { st.free.push({ id: uid(), ...entry, type: "free", cost: 0, name: `${entry.name ?? ""} (${L("tracker.extraStrike")})` }); return; }
      entry = { ...entry, cost: entry.cost - 1 };
    }
    st.entries.push({ id: uid(), ...entry });
    const p = pack(st.entries.filter((e) => !MOVE_KINDS.includes(e.kind) || true), maxOf(st, actor));
    if (p.over.includes(st.entries[st.entries.length - 1])) warn(L("tracker.over"), cb);
  });
}

/* ---------- 메시지 → 행동 인식 ---------- */
const stripHtml = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
function spellCost(v) {
  const s = String(v ?? "").toLowerCase();
  if (s === "free") return { type: "free", cost: 0 };
  if (s === "reaction") return { type: "reaction", cost: 0 };
  const m = s.match(/^(\d)(?:\s*(?:to|or|-)\s*\d)?$/);
  if (m) return { type: "action", cost: Number(m[1]), variable: /to|or|-/.test(s) };
  return { type: "action", cost: 3 };
}
function itemCost(item) {
  const at = item.system?.actionType?.value;
  if (at === "reaction") return { type: "reaction", cost: 0 };
  if (at === "free") return { type: "free", cost: 0 };
  if (at === "passive") return null;
  return { type: "action", cost: item.system?.actions?.value ?? 1 };
}

async function afterAction(cb, actor, item) {
  if (!setting("remindersEnabled") || !item || item.getFlag?.(MODULE_ID, "spec")) return;
  const found = parseReminders(item.system?.description?.value ?? "");
  if (!found.length) return;
  await mutate(cb, (st) => { for (const f of found) st.reminders.push({ id: uid(), type: f.type, count: f.count, total: f.count, source: item.name, img: item.img }); });
}

function onMessage(msg) {
  if (msg.author?.id !== game.user.id || !setting("trackerWorldEnabled")) return;
  const ctx = msg.flags?.pf2e?.context;
  const origin = msg.flags?.pf2e?.origin;
  const actor = msg.actor;
  const cb = combatantOf(actor);
  if (!cb) return;
  let item = null;
  try { item = msg.item ?? (origin?.uuid ? fromUuidSync(origin.uuid) : null); } catch { /* */ }

  if (ctx?.type === "attack-roll") {
    mutate(cb, (st) => { st.attacks = (st.attacks ?? 0) + 1; });
    const fr = takeFree(actor.id, "strike");
    if (fr) { consumeReminder(cb, "strike", fr.data?.reminderId); return; }
    if (hasReminder(cb, "strike")) { consumeReminder(cb, "strike"); return; }
    recordEntry(actor, { kind: "strike", name: item?.name ?? stripHtml(msg.flavor).slice(0, 30) ?? L("tracker.strike"), img: item?.img, uuid: item?.uuid, type: "action", cost: 1 });
    return;
  }
  if (ctx?.options?.some?.((o) => String(o).startsWith("action:"))) {
    const slug = String(ctx.options.find((o) => String(o).startsWith("action:"))).slice(7);
    if (takeFree(actor.id, "action")) return;
    const c = BASIC_ACTION_COST[slug] ?? 1;
    const type = c === "reaction" ? "reaction" : c === "free" ? "free" : "action";
    recordEntry(actor, { kind: "skill", name: stripHtml(msg.flavor).slice(0, 30) || slug, img: item?.img, uuid: item?.uuid, type, cost: typeof c === "number" ? c : 0 });
    return;
  }
  if (ctx || !item || !origin) return;
  if (origin.type === "spell") {
    if (!msg.flags.pf2e.casting) return;
    if (takeFree(actor.id, "action")) return;
    recordEntry(actor, { kind: "spell", name: item.name, img: item.img, uuid: item.uuid, ...spellCost(item.system?.time?.value) });
  } else if (["action", "feat"].includes(origin.type)) {
    const c = itemCost(item);
    if (!c) return;
    if (takeFree(actor.id, "action")) return;
    const sp = item.getFlag?.(MODULE_ID, "spec");
    recordEntry(actor, { kind: "action", name: item.name, img: item.img, uuid: item.uuid, ...(sp && hasStrike(sp) ? { hasStrike: true } : {}), ...c }).then(() => afterAction(cb, actor, item));
  }
}
const hasReminder = (cb, type) => !!getState(cb)?.reminders?.some((r) => r.type === type);
function consumeReminder(cb, type, id = null) {
  return mutate(cb, (st) => { let i = id ? st.reminders.findIndex((r) => r.id === id) : -1; if (i < 0) i = st.reminders.findIndex((r) => r.type === type); if (i < 0) return false; st.reminders[i].count -= 1; if (st.reminders[i].count <= 0) st.reminders.splice(i, 1); });
}

/* ---------- 이동 인식 ---------- */
function measure(from, to, doc, options) {
  let d = 0;
  try { d = canvas.grid.measurePath([from, to]).distance; } catch { d = Math.hypot(to.x - from.x, to.y - from.y) / canvas.grid.size * canvas.scene.grid.distance; }
  const mv = options?.movement?.[doc.id]?.passed?.distance;
  return Math.max(d, Number(mv) || 0);
}
function speedOf(actor) {
  const sp = actor?.system?.attributes?.speed;
  const v = Number(sp?.total ?? sp?.value);
  return v > 0 ? v : 25;
}
function onMove(doc, changes, options) {
  const combat = game.combat;
  if (!combat?.started || !setting("trackerWorldEnabled")) return;
  const cb = combat.combatants.find((c) => c.tokenId === doc.id);
  if (!cb || !isCurrent(cb)) return;
  const mv = options?.movement?.[doc.id];
  const to = { x: doc.x, y: doc.y };
  const actor = cb.actor;
  const grid = canvas.scene.grid.distance || 5;
  const prevFrom = options[FROM] ?? mv?.origin ?? mv?.passed?.waypoints?.[0] ?? null;
  mutate(cb, (st) => {
    const from = prevFrom ? { x: prevFrom.x, y: prevFrom.y } : (st.chain.at(-1)?.to ?? st.startPos);
    if (!from || (Math.abs(from.x - to.x) < 1 && Math.abs(from.y - to.y) < 1)) return false;
    const dist = measure(from, to, doc, options);
    if (st.blocked) warn(L("tracker.blocked"), cb);
    const before = st.entries.length;
    applyMove(st, { dist, speed: speedOf(actor), gridDist: grid, prone: hasCond(actor, "prone"), from, to, tol: canvas.grid.size / 2, id: uid });
    for (const e of st.entries) if (MOVE_KINDS.includes(e.kind) && !e.name) { e.name = L(`tracker.${e.kind}`); e.icon = KIND_ICON[e.kind]; }
    if (st.entries.length > before && pack(st.entries, maxOf(st, actor)).over.length) warn(L("tracker.over"), cb);
  });
  Hooks.callAll(`${MODULE_ID}.move`, { token: doc.object, actor });
}

/* ---------- 취소 ---------- */
async function cancelEntry(cb, id) {
  const actor = cb.actor;
  let revert = null, addProne = false;
  await mutate(cb, (st) => {
    const free = st.free.findIndex((e) => e.id === id);
    if (free >= 0) { st.free.splice(free, 1); return; }
    const i = st.entries.findIndex((e) => e.id === id);
    if (i < 0) return false;
    const e = st.entries[i];
    if (MOVE_KINDS.includes(e.kind)) {
      revert = e.from;
      st.chain.splice(e.chain);
      st.entries = st.entries.filter((x) => !MOVE_KINDS.includes(x.kind) || x.chain < e.chain);
    } else {
      if (e.kind === "stand") addProne = true;
      st.entries.splice(i, 1);
    }
  });
  const tok = cb.token;
  if (revert && tok) await tok.update({ x: revert.x, y: revert.y }, { [SKIP]: true, animate: true });
  if (addProne) try { await actor.increaseCondition("prone"); } catch (e) { console.warn(MODULE_ID, e); }
}

/* ---------- 경고 / 렌더 ---------- */
let warnText = null, warnTimer = null, lastOver = 0, shakeUntil = 0;
function warn(text, cb) {
  Hooks.callAll(`${MODULE_ID}.warn`, text);
  warnText = text; shakeUntil = Date.now() + 700;
  clearTimeout(warnTimer);
  warnTimer = setTimeout(() => { warnText = null; render(); }, 4500);
  render();
}
let root = null, rt = null;
const canEdit = (cb) => !!cb && (game.user.isGM || cb.isOwner);

function visibleFor(cb) {
  if (!cb || !game.combat?.started) return false;
  if (!setting("trackerWorldEnabled") || setting("trackerMode") === "off") return false;
  if (game.user.isGM) return true;
  if (cb.hidden) return false;
  if (cb.actor?.testUserPermission?.(game.user, "OWNER")) return true; // 내 캐릭터의 차례
  return !!setting("showOthersToPlayers"); // 다른 플레이어·NPC 의 차례도 볼 수 있게 (기본 켜짐)
}
function boxes(n, cls = "") { return Array.from({ length: n }, () => `<span class="af-box ${cls}"></span>`).join(""); }
function entryHTML(e, cb, edit, over = false) {
  const n = Math.max(1, e.cost ?? 1);
  const icon = e.img ? `<img src="${esc(e.img)}">` : `<i class="fa-solid ${esc(e.icon ?? KIND_ICON[e.kind] ?? "fa-circle-dot")}"></i>`;
  const name = `${e.name ?? ""}${e.cost ? ` (${e.cost})` : ""}`;
  const type = e.type === "reaction" ? "af-reaction" : e.type === "free" ? "af-free" : "";
  return `<div class="af-entry ${type} ${over ? "af-overrun" : ""}" data-id="${esc(e.id)}" data-var="${e.variable ? 1 : 0}" style="--n:${n}" data-name="${esc(name)}">${boxes(n, "af-filled")}<span class="af-icon">${icon}</span>${e.type === "reaction" ? `<b class="af-tag">R</b>` : e.type === "free" ? `<b class="af-tag">F</b>` : ""}${e.variable ? `<b class="af-varbtn" data-var-btn title="${esc(L("tracker.varHint"))}">↻</b>` : ""}</div>`;
}

/** 액션 설명 보기 */
async function showInfo(cb, id) {
  const st = getState(cb);
  const e = st?.entries?.find((x) => x.id === id) ?? st?.free?.find((x) => x.id === id);
  if (!e) return;
  let desc = "";
  try {
    const doc = e.uuid ? await fromUuid(e.uuid) : null;
    const raw = doc?.system?.description?.value ?? doc?.description ?? "";
    if (raw) desc = await (foundry.applications.ux?.TextEditor?.implementation ?? TextEditor).enrichHTML(raw, { rollData: doc?.getRollData?.() ?? {}, relativeTo: doc });
  } catch { /* 설명 없음 */ }
  if (!desc) desc = `<p>${esc(L(`tracker.desc.${e.kind}`) ?? "")}</p>`;
  const icon = e.img ? `<img src="${esc(e.img)}" class="af-info-img">` : `<i class="fa-solid ${esc(e.icon ?? KIND_ICON[e.kind] ?? "fa-circle-dot")} af-info-ico"></i>`;
  foundry.applications.api.DialogV2.wait({
    window: { title: e.name ?? "" }, classes: ["af-glow-dialog"], position: { width: 460 }, rejectClose: false,
    content: `<div class="af-info"><h3 class="af-dlg-title">${esc(e.name ?? "")}</h3><div class="af-info-head">${icon}<span class="af-grow"></span><span>${e.cost ? esc(F("tracker.costN", { n: e.cost })) : ""}</span></div><div class="af-info-body">${desc}</div></div>`,
    buttons: [{ action: "ok", label: L("ui.ok"), default: true, callback: () => null }]
  }).catch(() => {});
}

function ensureRoot() {
  if (root?.isConnected) return root;
  root = document.createElement("div");
  root.id = "af-tracker";
  document.body.appendChild(root);
  return root;
}
const DEF_POS = { bottom: { x: 50, y: 40 }, left: { x: 6, y: 40 }, right: { x: 88, y: 40 } };
const modeNow = () => setting("trackerMode") || "bottom";
const posOf = () => ({ ...(DEF_POS[modeNow()] ?? DEF_POS.bottom), ...((setting("trackerPos") ?? {})[modeNow()] ?? {}) });
async function setPos(p) {
  const all = { ...(setting("trackerPos") ?? {}) };
  if (p) all[modeNow()] = p; else delete all[modeNow()];
  await game.settings.set(MODULE_ID, "trackerPos", all);
  render();
}
function onDragStart(ev) {
  const h = ev.target.closest(".af-tr-head, .af-tab");
  if (!h || ev.target.closest("button, [data-af-hide]") && !ev.target.closest(".af-tab") || ev.button !== 0) return;
  const el = root;
  const sx = ev.clientX, sy = ev.clientY, p0 = posOf();
  let moved = false, np = p0;
  const mv = (e) => {
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    np = { x: Math.min(98, Math.max(2, p0.x + (dx / innerWidth) * 100)), y: Math.min(98, Math.max(2, p0.y + (dy / innerHeight) * 100)) };
    el.style.setProperty("--af-x", `${np.x}%`);
    el.style.setProperty("--af-y", `${np.y}%`);
  };
  const up = () => {
    removeEventListener("pointermove", mv);
    removeEventListener("pointerup", up);
    if (moved) { lastDrag = Date.now(); setPos(np); }
  };
  addEventListener("pointermove", mv);
  addEventListener("pointerup", up);
}
async function onClick(ev) {
  const cb = game.combat?.combatant;
  const t = ev.target;
  if (t.closest("[data-af-hide]")) { await game.settings.set(MODULE_ID, "trackerHidden", !setting("trackerHidden")); return render(); }
  const ent = t.closest(".af-entry[data-id]");
  if (!canEdit(cb) && !ent) return;
  if (ent && t.closest("[data-var-btn]")) {
    return mutate(cb, (st) => { const e = st.entries.find((x) => x.id === ent.dataset.id); if (e) e.cost = (e.cost % 3) + 1; });
  }
  if (ent) return showInfo(cb, ent.dataset.id);
  if (t.closest(".af-box.af-empty")) {
    mutate(cb, (st) => { st.entries.push({ id: uid(), kind: "other", name: L("tracker.manual"), type: "action", cost: 1 }); });
  }
}
function onContext(ev) {
  const cb = game.combat?.combatant;
  const ent = ev.target.closest(".af-entry[data-id]");
  if (!ent || !canEdit(cb)) return;
  ev.preventDefault();
  cancelEntry(cb, ent.dataset.id);
}

function render() {
  clearTimeout(rt);
  rt = setTimeout(draw, 20);
}
function draw() {
  const el = ensureRoot();
  const combat = game.combat;
  const cb = combat?.combatant;
  if (!visibleFor(cb)) { el.style.display = "none"; renderReminders(); return; }
  const mode = setting("trackerMode") || "bottom";
  const actor = cb.actor;
  const st = getState(cb);
  el.style.display = "";
  el.className = `af-tracker af-${mode === "bottom" ? "bottom" : "side"} af-${mode} ${setting("trackerHidden") ? "af-min" : ""} ${shakeUntil > Date.now() ? "af-shake" : ""}`;
  const pp = posOf();
  el.style.setProperty("--af-x", `${pp.x}%`);
  el.style.setProperty("--af-y", `${pp.y}%`);
  el.style.setProperty("--af-scale", String(setting("trackerScale") ?? 1));
  if (setting("trackerHidden")) { el.innerHTML = `<button type="button" class="af-tab" data-af-hide data-tooltip="${esc(L("tracker.show"))}"><i class="fa-solid fa-diamond"></i> ${esc(cb.name)}</button>`; renderReminders(); return; }
  if (!st) { el.innerHTML = `<div class="af-tr-head"><b>${esc(cb.name)}</b></div>`; renderReminders(); return; }
  const edit = canEdit(cb);
  const max = maxOf(st, actor);
  const p = pack(st.entries, max);
  const empty = Math.max(0, max - p.used);
  const lost = (st.lost ?? []).reduce((a, b) => a + b.n, 0);
  const lostTip = (st.lost ?? []).map((l) => `${L(`tracker.lost.${l.reason}`)} ${l.n}`).join(", ");
  const conds = [];
  if (hasCond(actor, "quickened")) conds.push(L("tracker.quickened"));
  if (condVal(actor, "slowed")) conds.push(`${L("tracker.slowedName")} ${condVal(actor, "slowed")}`);
  if (condVal(actor, "stunned")) conds.push(`${L("tracker.stunnedName")} ${condVal(actor, "stunned")}`);
  const blockedTxt = st.blocked ? `<span class="af-blocked">${esc(L("tracker.blocked"))}</span>` : "";
  const overN = p.over.length;
  const xs = st.extraStrike ?? 0;
  const body = `
    <div class="af-tr-free">${st.free.map((e) => entryHTML(e, cb, edit)).join("")}</div>
    <div class="af-tr-slots">${p.slots.map((e) => entryHTML(e, cb, edit)).join("")}<span class="af-empties">${Array.from({ length: empty }, () => `<span class="af-box af-empty" data-tooltip="${esc(edit ? L("tracker.addHint") : "")}"></span>`).join("")}</span>${xs ? `<span class="af-xswrap" data-tooltip="${esc(L("tracker.extraStrikeTip"))}">${Array.from({ length: xs }, () => `<span class="af-box af-xs"><i class="fa-solid fa-gavel"></i></span>`).join("")}</span>` : ""}${lost ? `<span class="af-lostwrap" data-tooltip="${esc(lostTip)}">${boxes(lost, "af-lost")}</span>` : ""}</div>
    <div class="af-tr-over ${overN ? "af-on" : ""}">${p.over.map((e) => entryHTML(e, cb, edit, true)).join("")}</div>`;
  el.innerHTML = `
    <div class="af-tr-head"><img src="${esc(cb.img ?? actor?.img ?? "")}" class="af-portrait"><b class="af-name">${esc(cb.name)}</b><span class="af-conds">${esc(conds.join(" · "))}</span>${blockedTxt}<button type="button" data-af-hide class="af-hidebtn" data-tooltip="${esc(L("tracker.hide"))}"><i class="fa-solid fa-eye-slash"></i></button></div>
    <div class="af-tr-body">${body}</div>
    ${warnText ? `<div class="af-warn">${esc(warnText)}</div>` : ""}`;
  if (overN > lastOver) shakeUntil = Date.now() + 700;
  lastOver = overN;
  renderReminders();
}

/* ---------- 리마인더 아이콘 ---------- */
let remRoot = null;
function ensureRem() {
  if (remRoot?.isConnected) return remRoot;
  remRoot = document.createElement("div");
  remRoot.id = "af-reminders";
  document.body.appendChild(remRoot);
  remRoot.addEventListener("click", onRemClick);
  return remRoot;
}
const REM_ICON = { strike: "fa-hand-fist", stride: "fa-person-running", step: "fa-shoe-prints" };
function renderReminders() {
  const el = ensureRem();
  const cb = game.combat?.combatant;
  const st = getState(cb);
  const tok = cb?.token?.object;
  el.innerHTML = "";
  if (!setting("remindersEnabled") || !st?.reminders?.length || !tok || !canEdit(cb) || !game.combat?.started) return;
  for (const r of st.reminders) {
    const d = document.createElement("div");
    d.className = `af-rem af-rem-${r.type}`;
    d.dataset.id = r.id;
    d.dataset.tooltip = `${L("rem.hint")}`;
    const total = Math.max(r.total ?? r.count ?? 1, r.count ?? 1);
    d.innerHTML = `<div class="af-rem-in"><span class="af-rem-ico">${r.img ? `<img src="${esc(r.img)}">` : ""}<i class="fa-solid ${REM_ICON[r.type] ?? "fa-bolt"}"></i></span><span class="af-rem-txt"><b>${esc(r.source || L(`rem.${r.type}`))}</b><small>${esc(L(`rem.${r.type}`))}${r.note ? ` (${esc(r.note)}${r.maxFt ? ` ${r.maxFt}ft` : ""})` : ""} · ${F("rem.left", { n: r.count ?? 1, total })}</small></span></div>`;
    el.appendChild(d);
  }
  layoutReminders();
}
/** 택틱스 뷰(rutz-diorama) 3D 화면 정보 */
const dioramaApi = () => { const m = game.modules.get("rutz-diorama"); return m?.active ? m.api ?? null : null; };
function tacticsHost() {
  const api = dioramaApi();
  const host = document.getElementById("rutz-diorama");
  return api?.isOpen && host && typeof api.tokenTipPoint === "function" ? { api, host } : null;
}
/** 토큰 우측에서 맨 윗줄부터 아래로 한 줄씩. 토큰 경계 대신 문서 좌표로 계산해 호버 시 흔들리지 않음 */
export function layoutReminders() {
  const el = remRoot;
  if (!el) return;
  const tok = game.combat?.combatant?.token?.object;
  const tac = tacticsHost();
  if (tac && el.parentElement !== tac.host) { el.classList.add("af-in-host"); tac.host.append(el); }
  else if (!tac && el.parentElement !== document.body) { el.classList.remove("af-in-host"); document.body.append(el); }
  if (!el.children.length || !tok) return;
  const h = 36, gap = 4;
  let x, y;
  if (tac) {
    const p = tac.api.tokenTipPoint(tok.id);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const box = el.getBoundingClientRect();
    x = p.x - box.left + 40; y = p.y - box.top - 8;
  } else {
    const t = canvas.stage.worldTransform;
    const d = tok.document, size = canvas.grid.size;
    const X = d.x + d.width * size, Y = d.y;
    const view = canvas.app.view.getBoundingClientRect();
    x = view.left + t.a * X + t.c * Y + t.tx + 10;
    y = view.top + t.b * X + t.d * Y + t.ty;
  }
  [...el.children].forEach((r, i) => {
    r.style.left = `${Math.round(x)}px`;
    r.style.top = `${Math.round(y + i * (h + gap))}px`;
  });
}
let rafId = 0;
function startFrame() {
  if (rafId) return;
  const loop = () => { rafId = requestAnimationFrame(loop); try { if (remRoot?.children.length && tacticsHost()) layoutReminders(); else if (remRoot && remRoot.parentElement !== document.body) layoutReminders(); } catch { /* 무시 */ } };
  rafId = requestAnimationFrame(loop);
}
async function onRemClick(ev) {
  const d = ev.target.closest(".af-rem");
  const cb = game.combat?.combatant;
  if (!d || !cb) return;
  const r = getState(cb)?.reminders?.find((x) => x.id === d.dataset.id);
  if (!r) return;
  if (r.type === "strike") {
    const { doStrike } = await import("./exec.js");
    doStrike(cb.actor, { messageId: r.messageId ?? null, blockId: r.blockId ?? null, count: 1, itemName: r.source ?? "", reminderId: r.id });
  } else ui.notifications.info(F("rem.moveNow", { kind: L(`rem.${r.type}`) }));
}
function onRemContext(ev) {
  const d = ev.target.closest(".af-rem");
  const cb = game.combat?.combatant;
  if (!d || !cb) return;
  ev.preventDefault();
  mutate(cb, (st) => { st.reminders = st.reminders.filter((x) => x.id !== d.dataset.id); });
}

/* ---------- 훅 ---------- */
let lastCombatant = null;
/** 다른 요소가 위를 덮고 있어도 좌표로 트래커 요소를 찾는다 */
function hit(ev, sel) {
  const root0 = ev.target?.closest?.(sel);
  if (root0) return root0;
  try { for (const e of document.elementsFromPoint(ev.clientX, ev.clientY)) { const m = e.closest?.(sel); if (m) return m; } } catch { /* 무시 */ }
  return null;
}
const SEL_ENTRY = "#af-tracker .af-entry[data-id]";
const SEL_REM = "#af-reminders .af-rem";
let rcAt = 0, tip = null, lastDrag = 0;
function globalPointer(ev) {
  if (!document.getElementById("af-tracker") && !document.getElementById("af-reminders")) return;
  const type = ev.type;
  if (type === "mousemove") return hoverTip(ev);
  const right = type === "contextmenu" || ev.button === 2;
  if (right) {
    const tr = hit(ev, `${SEL_ENTRY}, ${SEL_REM}`);
    if (!tr) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (Date.now() - rcAt < 400) return;
    rcAt = Date.now();
    const fake = { target: tr, clientX: ev.clientX, clientY: ev.clientY, preventDefault() {} };
    return tr.classList.contains("af-rem") ? onRemContext(fake) : onContext(fake);
  }
  if (type === "click") {
    if (Date.now() - lastDrag < 400) return;
    const el = hit(ev, "#af-tracker [data-af-hide], #af-tracker .af-tab, #af-tracker .af-entry[data-id], #af-tracker .af-box.af-empty");
    if (!el) return;
    ev.stopPropagation();
    return onClick({ target: el });
  }
  if (type === "pointerdown" && ev.button === 0) {
    const h = hit(ev, "#af-tracker .af-tr-head, #af-tracker .af-tab");
    if (h && !hit(ev, "#af-tracker .af-hidebtn")) onDragStart({ target: h, clientX: ev.clientX, clientY: ev.clientY, button: 0 });
    return;
  }
  if (type === "dblclick" && hit(ev, "#af-tracker .af-tr-head")) setPos(null);
}
function hoverTip(ev) {
  const e = hit(ev, SEL_ENTRY);
  if (!e) { tip?.remove(); tip = null; return; }
  if (!tip) { tip = document.createElement("div"); tip.id = "af-tip"; document.body.append(tip); }
  tip.textContent = e.dataset.name ?? "";
  const r = e.getBoundingClientRect();
  tip.style.left = `${r.left + r.width / 2}px`;
  tip.style.top = `${r.top - 8}px`;
}
export function registerTrackerHooks() {
  for (const t of ["pointerdown", "mousedown", "auxclick", "contextmenu", "click", "dblclick", "mousemove"]) window.addEventListener(t, globalPointer, true);
  Hooks.on("preUpdateCombat", (combat, changes, options) => {
    if (!("turn" in changes) && !("round" in changes)) return;
    const idx = changes.turn ?? combat.turn;
    const next = combat.turns?.[idx];
    if (next?.actor) options[`${MODULE_ID}Snap`] = { id: next.id, snap: snapshot(next.actor) };
  });
  Hooks.on("updateCombat", async (combat, changes, options) => {
    if (("turn" in changes || "round" in changes) && combat.started) {
      const s = options?.[`${MODULE_ID}Snap`];
      const cb = combat.combatant;
      if (cb && (s?.id === cb.id || game.users.activeGM?.isSelf)) {
        const cur = getState(cb);
        if (!cur || cur.round !== combat.round || cur.turn !== combat.turn) {
          // 턴 시작 초기화는 변경을 일으킨 클라이언트(스냅샷 보유) 또는 활성 GM 이 한 번만
          if (s?.id === cb.id || !cur || cur.round !== combat.round) await save(cb, blankState(cb, s?.id === cb.id ? s.snap : null));
        }
      }
    }
    render();
  });
  for (const h of ["updateCombatant", "createCombatant", "deleteCombatant", "deleteCombat", "createCombat", "combatStart"]) Hooks.on(h, () => render());
  Hooks.on("canvasReady", () => render());
  startFrame();
  Hooks.on("canvasPan", () => layoutReminders());
  Hooks.on("hoverToken", (token, hovered) => {
    const cur = game.combat?.combatant?.token?.object;
    if (remRoot && cur && token === cur) remRoot.classList.toggle("af-hover", !!hovered);
  });
  Hooks.on("refreshToken", () => layoutReminders());
  Hooks.on("collapseSidebar", () => render());
  Hooks.on("createItem", (it) => { if (it.type === "condition" && it.actor && it.actor === game.combat?.combatant?.actor) render(); });

  Hooks.on("preUpdateToken", (doc, changes, options) => { if ("x" in changes || "y" in changes || options?.movement) options[FROM] = { x: doc.x, y: doc.y }; });
  Hooks.on("updateToken", (doc, changes, options, userId) => {
    if (userId !== game.user.id || options[SKIP] || !("x" in changes || "y" in changes || options?.movement?.[doc.id])) return;
    try { onMove(doc, changes, options); } catch (e) { console.warn(MODULE_ID, "이동 감지 오류", e); }
  });
  Hooks.on("deleteItem", (item, _o, userId) => {
    if (userId !== game.user.id || item.type !== "condition" || item.slug !== "prone") return;
    const actor = item.actor;
    const cb = combatantOf(actor);
    if (!cb || !isCurrent(cb) || !setting("trackerWorldEnabled")) return;
    if (actor.items.some((i) => i.slug === "kip-up")) return;
    recordEntry(actor, { kind: "stand", name: L("tracker.stand"), icon: KIND_ICON.stand, type: "action", cost: 1 });
  });
  Hooks.on("createChatMessage", (msg) => { try { onMessage(msg); } catch (e) { console.warn(MODULE_ID, e); } });
  render();
}
export const refreshTracker = render;
export function currentReminders() { return getState(game.combat?.combatant)?.reminders ?? []; }
