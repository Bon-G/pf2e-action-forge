/** 액션 사양(spec): 기본값 / 정규화 / 보조 함수. Foundry 에 의존하지 않는 순수 로직 */
import { ACTION_KEYS, RANGES, WHO_EXT, AREA_SHAPES, SAVES, DAMAGE_TYPES, DIE, FREQ_UNITS, ATTACK_MODES, ATTACK_RANGES, MAP_MODES, SKILL_STATS, SKILL_VS, SKILL_RESULTS, MOVE_FRACS, AREA_ORIGINS, REQ_PREV } from "./constants.js";

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clone = (o) => JSON.parse(JSON.stringify(o));

export function defaultSpec() {
  return {
    version: 1,
    name: "",
    img: "icons/svg/aura.svg",
    imgAuto: true,
    output: "action", // action | consumable
    actions: "1", // 1 | 2 | 3 | var | reaction | free
    concentrate: false,
    manipulate: false,
    traits: [],
    frequency: { on: false, max: 1, span: 1, unit: "day" },
    mapMode: "normal",
    evalKind: "feat",
    evalLevel: 5,
    requirements: { on: false, items: [] },
    trigger: { on: false, kind: "hit", subject: "self", range: "adjacent", trait: "move", save: "any", result: "any", hitResult: "hit" },
    effects: [],
    vfx: { auto: true, color: "auto", over: {} },
    author: { description: "" }
  };
}

export function newRequirement(kind = "item") {
  if (kind === "owns") return { id: uid(), kind: "owns", own: "feat", uuid: "", name: "", slug: "", img: "" };
  return { id: uid(), kind: "item", itemType: "weapon", usage: "any", weaponRange: "any" };
}

export function newResult(type = "damage", when = "auto") {
  const r = { id: uid(), type, when };
  if (type === "damage") Object.assign(r, { dice: 2, die: 6, flat: 0, dtype: "bludgeoning", persistent: false });
  else if (type === "healing") Object.assign(r, { dice: 2, die: 8, flat: 0 });
  else if (type === "condition") Object.assign(r, { slug: "frightened", value: 1, dur: "r1" });
  else if (type === "bonus" || type === "penalty") Object.assign(r, { selector: "ac", value: 1, btype: "status", dur: "r1" });
  else if (type === "fortune" || type === "misfortune") Object.assign(r, { selector: "attack-roll", dur: "r1" });
  else if (type === "tempHP") Object.assign(r, { value: 5, dur: "m1" });
  else if (type === "push") Object.assign(r, { dist: 5 });
  r.choice = false;
  return r;
}

export function newEffect(kind = "target") {
  const e = { id: uid(), kind };
  if (kind === "target" || kind === "area") {
    Object.assign(e, {
      who: kind === "area" ? "any" : "enemy",
      range: "adjacent",
      area: { shape: "burst", size: 20, width: 5, origin: "cursor" },
      check: { kind: kind === "area" ? "save" : "strike", save: "reflex", basic: kind === "area", dc: { mode: "auto", value: 20 }, count: 1 },
      req: "any", choose: 1,
      results: []
    });
    // 기본값: 대상 적 / 판정 명중(범위는 기본 내성) / 피해(명중 시·실패 시) 유형 타격
    const r = newResult("damage");
    r.when = defaultWhen(e, "damage");
    e.results.push(r);
  } else if (kind === "action") Object.assign(e, { action: { uuid: "", name: "", img: "", slug: "" } });
  else if (kind === "spell") Object.assign(e, { spell: { uuid: "", name: "", img: "", rank: 0 } });
  else if (kind === "gain") Object.assign(e, { gain: { n: 1, restrict: "" } });
  else if (kind === "attack") Object.assign(e, { req: "any", attack: { mode: "single", count: 1, range: "weapon", mod: 0, bonusDie: false, lineLen: 15 } });
  else if (kind === "skill") Object.assign(e, { req: "any", skill: { stat: "athletics", vs: "reflex", mod: 0, result: "prone", range: "adjacent", map: true } });
  else if (kind === "move") Object.assign(e, { move: { frac: "full", leap: false, wait: true } });
  else if (kind === "mark") Object.assign(e, { mark: { range: "30", dice: 1, die: 4, dur: "m1" } });
  else if (kind === "equip") Object.assign(e, { equip: {} });
  else if (kind === "guard") Object.assign(e, { guard: { len: 15, count: 2, dur: "t1" } });
  return e;
}

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);

/** 저장/불러오기 시 형식을 보정 */
export function normalize(input) {
  const base = defaultSpec();
  const s = Object.assign(base, clone(input ?? {}));
  s.name = String(s.name ?? "");
  s.output = pick(s.output, ["action", "consumable"], "action");
  s.actions = pick(String(s.actions), ACTION_KEYS, "1");
  s.mapMode = pick(s.mapMode, MAP_MODES, "normal");
  s.evalKind = pick(s.evalKind, ["feat", "item"], "feat");
  s.evalLevel = Math.min(20, Math.max(1, Math.round(Number(s.evalLevel) || 5)));
  s.concentrate = !!s.concentrate;
  s.manipulate = !!s.manipulate;
  s.traits = [...new Set((s.traits ?? []).filter((t) => typeof t === "string"))];
  const f = Object.assign({ on: false, max: 1, span: 1, unit: "day" }, s.frequency ?? {});
  f.max = Math.max(1, Math.floor(num(f.max, 1)));
  f.span = Math.max(1, Math.floor(num(f.span, 1)));
  f.unit = pick(f.unit, Object.keys(FREQ_UNITS), "day");
  s.frequency = f;
  s.requirements = { on: !!s.requirements?.on, items: (s.requirements?.items ?? []).map((r) => Object.assign(newRequirement(r.kind), r, { id: r.id ?? uid() })) };
  s.trigger = Object.assign(defaultSpec().trigger, s.trigger ?? {});
  s.trigger.range = pick(s.trigger.range, RANGES, "adjacent");
  s.effects = (s.effects ?? []).map((e) => {
    const n = Object.assign(newEffect(e.kind), clone(e));
    n.id = e.id ?? uid();
    if (n.kind === "target" || n.kind === "area") {
      n.who = pick(n.who, WHO_EXT, "enemy");
      n.range = pick(n.range, RANGES, "adjacent");
      n.req = pick(n.req, REQ_PREV, "any");
      n.choose = Math.max(1, Math.floor(num(n.choose, 1)));
      n.area = Object.assign({ shape: "burst", size: 20, width: 5, origin: "cursor" }, n.area);
      n.area.origin = pick(n.area.origin, AREA_ORIGINS, "cursor");
      n.area.shape = pick(n.area.shape, AREA_SHAPES, "burst");
      n.area.size = Math.max(5, num(n.area.size, 20));
      n.check = Object.assign({ kind: "none", save: "reflex", basic: false, dc: { mode: "auto", value: 20 }, count: 1 }, n.check);
      n.check.dc = Object.assign({ mode: "auto", value: 20 }, n.check.dc);
      n.check.save = pick(n.check.save, SAVES, "reflex");
      n.check.count = Math.max(1, Math.floor(num(n.check.count, 1)));
      n.results = (n.results ?? []).map((r) => Object.assign(newResult(r.type), r, { id: r.id ?? uid() }));
      for (const r of n.results) r.choice = !!r.choice;
      if (n.kind === "target" && n.who === "self") n.range = "adjacent";
    } else if (n.kind === "gain") {
      n.gain = Object.assign({ n: 1, restrict: "" }, n.gain);
      n.gain.restrict = pick(n.gain.restrict, ["", "strike"], "");
    } else if (n.kind === "attack") {
      n.req = pick(n.req, REQ_PREV, "any");
      n.attack = Object.assign({ mode: "single", count: 1, range: "weapon", mod: 0, bonusDie: false, lineLen: 15 }, n.attack);
      n.attack.mode = pick(n.attack.mode, ATTACK_MODES, "single");
      n.attack.range = pick(n.attack.range, ATTACK_RANGES, "weapon");
      n.attack.count = Math.min(10, Math.max(1, Math.floor(num(n.attack.count, 1))));
      if (n.attack.mode === "single" || n.attack.mode === "sweep" || n.attack.mode === "pierce") n.attack.count = 1;
      n.attack.mod = num(n.attack.mod, 0);
      n.attack.bonusDie = !!n.attack.bonusDie;
      n.attack.lineLen = Math.max(5, num(n.attack.lineLen, 15));
    } else if (n.kind === "skill") {
      n.req = pick(n.req, REQ_PREV, "any");
      n.skill = Object.assign({ stat: "athletics", vs: "reflex", mod: 0, result: "prone", range: "adjacent", map: true }, n.skill);
      n.skill.map = n.skill.map !== false;
      n.skill.stat = pick(n.skill.stat, SKILL_STATS, "athletics");
      n.skill.vs = pick(n.skill.vs, SKILL_VS, "reflex");
      n.skill.result = pick(n.skill.result, SKILL_RESULTS, "prone");
      n.skill.range = pick(n.skill.range, RANGES, "adjacent");
      n.skill.mod = num(n.skill.mod, 0);
    } else if (n.kind === "move") {
      n.move = Object.assign({ frac: "full", leap: false, wait: true }, n.move);
      n.move.frac = pick(n.move.frac, MOVE_FRACS, "full");
      n.move.leap = !!n.move.leap; n.move.wait = !!n.move.wait;
    } else if (n.kind === "mark") {
      n.mark = Object.assign({ range: "30", dice: 1, die: 4, dur: "m1" }, n.mark);
      n.mark.range = pick(String(n.mark.range), RANGES, "30");
      n.mark.dice = Math.max(1, Math.floor(num(n.mark.dice, 1)));
      n.mark.die = pick(Number(n.mark.die), DIE, 4);
    } else if (n.kind === "guard") {
      n.guard = Object.assign({ len: 15, count: 2, dur: "t1" }, n.guard);
      n.guard.len = Math.max(5, num(n.guard.len, 15));
      n.guard.count = Math.min(4, Math.max(1, Math.floor(num(n.guard.count, 2))));
    }
    return n;
  });
  s.vfx = Object.assign({ auto: true, color: "auto", over: {} }, s.vfx ?? {});
  s.author = Object.assign({ description: "" }, s.author ?? {});
  return s;
}

/** 액션 수 → 소모 정보 */
export function costOf(actions) {
  const a = String(actions);
  if (a === "reaction") return { type: "reaction", cost: 0, variable: false };
  if (a === "free") return { type: "free", cost: 0, variable: false };
  if (a === "var") return { type: "action", cost: 1, variable: true };
  return { type: "action", cost: Number(a) || 1, variable: false };
}

/** 선택된 트레잇 목록 (기본적으로 아무 특성도 붙지 않음) */
export function traitsOf(spec) {
  const t = new Set(spec.traits ?? []);
  if (spec.concentrate) t.add("concentrate");
  if (spec.manipulate) t.add("manipulate");
  return [...t];
}

/** 피해 공식 문자열 */
export function formula(r) {
  const n = Number(r.dice) || 0;
  const f = Number(r.flat) || 0;
  let s = n ? `${n}d${r.die}` : "";
  if (f) s += n ? (f > 0 ? `+${f}` : `${f}`) : `${f}`;
  return s || "0";
}

/** 결과가 해당 단계(0 대실패 ~ 3 대성공)에 적용되는가. kind: save | strike | none */
export function whenMatches(when, degree, kind, basic = false) {
  if (when === "auto") return true;
  if (kind === "strike") {
    if (when === "hit") return degree >= 2;
    if (when === "crit") return degree === 3;
    if (when === "miss") return degree <= 1;
    return false;
  }
  switch (when) {
    case "critsuccess": return degree === 3;
    case "success": return degree === 2;
    case "successplus": return degree >= 2;
    case "failure": return degree === 1;
    case "failureplus": return degree <= 1;
    case "critfailure": return degree === 0;
    case "basic": return true; // 배수는 basicMultiplier 가 처리
    default: return false;
  }
}
export const basicMultiplier = (degree) => [2, 1, 0.5, 0][degree] ?? 1;
/** 결과의 사용 가능한 when 목록 */
export function defaultWhen(effect, type) {
  const k = effect.check?.kind, list = whenOptions(effect, type);
  if (k === "strike" && type === "damage") return "hit";
  if (k === "save" && (type === "damage" || type === "healing")) return "failure";
  return list[0];
}
export function whenOptions(effect, type) {
  const k = effect.check?.kind;
  if (k === "strike") return ["auto", "hit", "crit", "miss"];
  if (k === "save") {
    const list = ["critsuccess", "success", "successplus", "failure", "failureplus", "critfailure", "auto"];
    if ((type === "damage" || type === "healing") && effect.check.basic) list.unshift("basic");
    return list;
  }
  return ["auto"];
}

/** 방어 구조에서 쓰이는 범위(피트) */
export function rangeFt(r) { return r === "sight" ? Infinity : r === "adjacent" ? 5 : Number(r); }

/** PF2e 기본 사용 빈도 필드로 대응되는 경우만 반환 (아니면 null → 모듈 자체 집계) */
export function nativeFreq(f) {
  if (!f?.on) return null;
  const span = Number(f.span) || 1;
  const per = { turn: span === 1 ? "turn" : null, minute: span === 1 ? "PT1M" : span === 10 ? "PT10M" : null, hour: span === 1 ? "PT1H" : null, day: span === 1 ? "PT24H" : null, week: span === 1 ? "P1W" : null, month: span === 1 ? "P1M" : null, year: span === 1 ? "P1Y" : null }[f.unit];
  if (!per) return null;
  const max = Math.max(1, Math.floor(Number(f.max) || 1));
  return { value: max, max, per };
}

/** 이 액션이 Strike(공격)를 포함하는가 (트래커의 행동 폭증 소모 판정용) */
export function hasStrike(spec) {
  return (spec?.effects ?? []).some((e) => e.kind === "attack" || (e.kind === "target" && e.check?.kind === "strike"));
}
