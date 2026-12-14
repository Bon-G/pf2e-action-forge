/** 선택 요소 → 설명문(HTML) 자동 생성 */
import { L, F, has, esc } from "./i18n.js";
import { formula, traitsOf } from "./spec.js";

const tr = (prefix, key) => (has(`${prefix}.${key}`) ? L(`${prefix}.${key}`) : key);
export const traitName = (t) => tr("trait", t);
const rangeName = (r) => tr("range", r);

/** PF2e 액션 아이콘(글꼴) */
export function glyph(actions) {
  const g = (c) => `<span class="action-glyph">${c}</span>`;
  switch (String(actions)) {
    case "1": return g("1");
    case "2": return g("2");
    case "3": return g("3");
    case "var": return `${g("1")} ${L("desc.to")} ${g("3")}`;
    case "reaction": return g("R");
    case "free": return g("F");
    default: return g("1");
  }
}
/** 아이콘 없이 쓰는 짧은 텍스트 */
export function actionLabel(actions) { return L(`act.${actions}`); }

export function freqText(f) {
  const unit = L(`freq.${f.unit}`);
  const span = f.span === 1 && ["day", "week", "month"].includes(f.unit) ? unit : `${f.span}${unit}`;
  return F("desc.freq", { max: f.max, span });
}

function reqLine(r) {
  if (r.kind === "owns") return F("desc.reqOwns", { kind: L(`own.${r.own}`), name: r.name || "?" });
  const parts = [L(`itemType.${r.itemType}`)];
  if (r.itemType === "weapon" && r.weaponRange !== "any") parts.push(L(`weaponRange.${r.weaponRange}`));
  if (r.usage !== "any") parts.push(L(`usage.${r.usage}`));
  return F("desc.reqItem", { desc: parts.join(" · ") });
}

export function triggerText(t) {
  const subj = L(`subject.${t.subject}`);
  const range = rangeName(t.range);
  switch (t.kind) {
    case "hit": return F("desc.trigHit", { subject: subj, range, result: L(`hitResult.${t.hitResult}`) });
    case "attacked": return F("desc.trigAttacked", { subject: subj, range });
    case "act": return F("desc.trigAct", { subject: subj, range, trait: traitName(t.trait) });
    case "save": return F("desc.trigSave", { subject: subj, range, save: t.save === "any" ? L("save.any") : L(`save.${t.save}`), result: L(`saveResult.${t.result}`) });
    case "cast": return F("desc.trigCast", { subject: subj, range });
    default: return "";
  }
}

export function resultText(r) {
  switch (r.type) {
    case "damage": return F("desc.rDamage", { formula: formula(r), type: L(`dmg.${r.dtype}`), persistent: r.persistent ? L("desc.persistent") : "" }).replace(/\s+/g, " ").trim();
    case "healing": return F("desc.rHealing", { formula: formula(r) });
    case "condition": return F("desc.rCondition", { cond: `${L(`cond.${r.slug}`)}${Number(r.value) > 1 ? ` ${r.value}` : ""}`, dur: L(`dur.${r.dur}`) });
    case "bonus": return F("desc.rBonus", { type: L(`btype.${r.btype}`), value: r.value, sel: L(`sel.${r.selector}`), dur: L(`dur.${r.dur}`) });
    case "penalty": return F("desc.rPenalty", { type: L(`btype.${r.btype}`), value: r.value, sel: L(`sel.${r.selector}`), dur: L(`dur.${r.dur}`) });
    case "fortune": return F("desc.rFortune", { sel: L(`sel.${r.selector}`), dur: L(`dur.${r.dur}`) });
    case "misfortune": return F("desc.rMisfortune", { sel: L(`sel.${r.selector}`), dur: L(`dur.${r.dur}`) });
    case "tempHP": return F("desc.rTempHP", { value: r.value, dur: L(`dur.${r.dur}`) });
    case "push": return F("desc.rPush", { dist: r.dist });
    default: return "";
  }
}

export function checkText(e) {
  const c = e.check;
  if (c.kind === "strike") return F("desc.chkStrike", { n: c.count });
  if (c.kind === "save") {
    const dc = c.dc.mode === "fixed" ? `DC ${c.dc.value}` : L(`dcShort.${c.dc.mode}`);
    return F("desc.chkSave", { basic: c.basic ? L("desc.basic") : "", save: L(`save.${c.save}`), dc });
  }
  return "";
}

export function effectText(e) {
  if (e.kind === "gain") return F(e.gain.restrict === "strike" ? "desc.gainStrike" : "desc.gain", { n: e.gain.n });
  if (e.kind === "attack") {
    const a = e.attack;
    const range = a.range === "weapon" ? L("desc.weaponReach") : rangeName(a.range);
    const mod = a.mod ? ` ${F(a.mod < 0 ? "desc.atkPenalty" : "desc.atkBonus", { n: Math.abs(a.mod) })}` : "";
    const extra = a.bonusDie ? ` ${L("desc.bonusDie")}` : "";
    const pre = e.req === "hit" ? `${L("desc.ifPrev")} ` : "";
    return esc(`${pre}${F(`desc.atk.${a.mode}`, { n: a.count, range, len: a.lineLen })}${mod}${extra}`);
  }
  if (e.kind === "skill") {
    const k = e.skill;
    const pre = e.req === "hit" ? `${L("desc.ifPrev")} ` : "";
    const res = k.result === "prone" ? ` ${L("desc.skillProne")}` : "";
    return esc(`${pre}${F("desc.skill", { stat: L(`skill.${k.stat}`), vs: L(`vs.${k.vs}`), range: rangeName(k.range) })}${res}`);
  }
  if (e.kind === "move") return esc(F(e.move.leap ? "desc.moveLeap" : e.move.frac === "half" ? "desc.moveHalf" : "desc.moveFull"));
  if (e.kind === "mark") return esc(F("desc.mark", { range: rangeName(e.mark.range), dice: `${e.mark.dice}d${e.mark.die}`, dur: L(`dur.${e.mark.dur}`) }));
  if (e.kind === "equip") return esc(L("desc.equip"));
  if (e.kind === "guard") return esc(F("desc.guard", { n: e.guard.count, len: e.guard.len }));
  if (e.kind === "action") return F("desc.useAction", { name: e.action.name || "?" });
  if (e.kind === "spell") return F("desc.useSpell", { name: e.spell.name || "?", rank: e.spell.rank ? F("desc.rank", { n: e.spell.rank }) : L("desc.minRank") });
  let head = e.kind === "area"
    ? F("desc.area", { shape: L(`shape.${e.area.shape}`), size: e.area.size, range: e.area.shape === "emanation" ? "" : rangeName(e.range), who: L(`who.${e.who}`) })
    : e.who === "self" ? L("desc.self") : e.who === "prev" ? L("desc.prevTarget") : F("desc.target", { who: L(`who.${e.who}`), range: rangeName(e.range) });
  if (e.kind === "area" && e.area.origin === "self") head = F("desc.areaSelf", { shape: L(`shape.${e.area.shape}`), size: e.area.size, who: L(`who.${e.who}`) });
  if (e.req === "hit") head = `${L("desc.ifPrev")} ${head}`;
  const lines = [];
  const chk = checkText(e);
  if (chk) lines.push(chk);
  const byWhen = new Map();
  for (const r of e.results) { const k = r.when; if (!byWhen.has(k)) byWhen.set(k, []); byWhen.get(k).push(resultText(r)); }
  for (const [w, list] of byWhen) lines.push(`${w === "auto" ? "" : `<em>${esc(L(`when.${w}`))}</em> `}${list.map(esc).join(", ")}`);
  if (e.results.some((r) => r.choice)) lines.push(esc(F("desc.choose", { n: e.choose ?? 1 })));
  return `${esc(head)}${lines.length ? `<br>${lines.join("<br>")}` : ""}`;
}

/** 설명 전체 (아이템에 들어가는 HTML) */
export function buildDescription(spec) {
  const out = [];
  const tr = traitsOf(spec);
  out.push(`<p><strong>${esc(L("desc.activate"))}</strong> ${glyph(spec.actions)}${tr.length ? ` (${esc(tr.map(traitName).join(", "))})` : ""}</p>`);
  if (spec.frequency.on) out.push(`<p><strong>${esc(L("desc.frequency"))}</strong> ${esc(freqText(spec.frequency))}</p>`);
  if (spec.requirements.on && spec.requirements.items.length) out.push(`<p><strong>${esc(L("desc.requirements"))}</strong> ${spec.requirements.items.map((r) => esc(reqLine(r))).join("; ")}</p>`);
  if (spec.trigger.on) out.push(`<p><strong>${esc(L("desc.trigger"))}</strong> ${esc(triggerText(spec.trigger))}</p>`);
  if (spec.effects.length) {
    out.push("<hr>");
    if (spec.mapMode === "deferred") out.push(`<p class="af-muted">${esc(L("desc.mapDeferred"))}</p>`);
    else if (spec.mapMode === "none") out.push(`<p class="af-muted">${esc(L("desc.mapNone"))}</p>`);
    for (const e of spec.effects) out.push(`<p>${effectText(e)}</p>`);
  }
  if (spec.author.html?.trim()) out.push(`<hr><div class="af-author">${spec.author.html}</div>`);
  if (spec.author.description?.trim()) {
    out.push(`<hr><div class="af-author"><p>${esc(spec.author.description).replace(/\n/g, "<br>")}</p></div>`);
  }
  return out.join("\n");
}
