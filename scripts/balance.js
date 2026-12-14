/**
 * 사전 평가 엔진 (Foundry 비의존 순수 함수)
 * - 옵션(효과/피해/상태/보너스 …)마다 점수를 매기고, 액션 수·사용 빈도 등으로 보정해 합산한다.
 * - 합산 점수를 'PF2e 피트 / 아이템 / 소모품' 레벨별 기준 점수(balance-table.js)와 비교해
 *   '매우 약함 · 약함 · 적절 · 강함 · 매우 강함' 등급과 '적합한 레벨'을 구한다.
 * - 기준 점수표는 dev/calibrate.mjs 가 PF2e 팩의 활성화 액션 피트·아이템을 같은 엔진으로 점수화해 생성한다.
 */
import { BAL_TABLE } from "./balance-table.js";

/* ------------------------------------------------------------------ */
/* 점수 가중치                                                          */
/* ------------------------------------------------------------------ */
export const BAL = {
  action: { "1": 1.45, "2": 1, "3": 0.8, var: 1.1, reaction: 1.7, free: 2.2 },
  /** 사용 빈도: 하루 환산 사용 횟수 U 에 대해 (U/4)^freqExp */
  freqExp: 0.3, freqUnlimited: 16, freqMin: 0.15,
  reqK: 0.95, trigK: 0.92, traitRemove: 0.05,
  hit: 0.85, crit: 0.2, miss: 0.15, basic: 0.9, fail: 0.55, failPlus: 0.67, critfail: 0.12, success: 0.4, successPlus: 0.45, critsuccess: 0.1,
  noRollDmg: 1.4, noRollCond: 2.2, condK: 1.6,
  targetBase: 1.25, targetExp: 0.3, areaDiv: 8,
  persistentTurns: 1.8, healK: 0.7, tempHPK: 0.6,
  /** 이동 1회: Stride 한 번의 점수 */
  moveFull: 9, moveHalf: 5, moveLeap: 11, moveMult: 1,
  actionPerCost: 0.72, // 행동 1개의 가치 = 무기 타격 평균 × 이 값
  mapHit: [0.85, 0.65, 0.45],
  speedPer5: 2.5,
  markHits: 3,
  guardEach: 9, equipPts: 2, skillBase: 4, fortune: 9, push5: 2.5,
  spellPerRank: 10, spellExp: 1.1, spellK: 0.9
};

/** 지속시간 보정 (스펠 제작기와 같은 값) */
export const DUR_F = { t1: 0.5, r1: 0.6, r2: 0.75, r3: 0.9, r5: 1.1, m1: 1.3, m10: 1.4, h1: 1.5, h8: 1.6, d1: 1.7, perm: 1.8 };

/** 조건(상태) 기본 점수 (값 1 기준) */
export const COND_PTS = {
  blinded: { pts: 30 }, clumsy: { pts: 10, valued: true }, concealed: { pts: 10, benefit: true }, confused: { pts: 28 }, controlled: { pts: 50 },
  dazzled: { pts: 8 }, deafened: { pts: 6 }, drained: { pts: 18, valued: true }, encumbered: { pts: 6 }, enfeebled: { pts: 10, valued: true },
  fascinated: { pts: 14 }, fatigued: { pts: 8 }, fleeing: { pts: 22 }, frightened: { pts: 12, valued: true }, grabbed: { pts: 12 },
  hidden: { pts: 10, benefit: true }, immobilized: { pts: 20 }, invisible: { pts: 24, benefit: true }, "off-guard": { pts: 10 }, observed: { pts: 0 },
  paralyzed: { pts: 60 }, petrified: { pts: 75 }, prone: { pts: 10 }, quickened: { pts: 22, benefit: true }, restrained: { pts: 24 },
  sickened: { pts: 10, valued: true }, slowed: { pts: 30, valued: true }, stunned: { pts: 24, valued: true }, stupefied: { pts: 10, valued: true },
  unconscious: { pts: 45 }
};

/** 보너스/페널티 대상별 +1(속도는 5ft)당 점수 */
export const SEL_W = {
  ac: 6, "saving-throw": 7.5, fortitude: 3.5, reflex: 3.5, will: 3.5, "attack-roll": 5, damage: 4, perception: 2.5, "skill-check": 4, initiative: 2, speed: 2.5
};

/* ------------------------------------------------------------------ */
/* 레벨 의존 값                                                          */
/* ------------------------------------------------------------------ */
/** 레벨 L 캐릭터가 무기 타격 1회에 입히는 평균 피해 */
export function weaponAvg(L) {
  const dice = L < 4 ? 1 : L < 12 ? 2 : L < 19 ? 3 : 4;
  return dice * 4.5 + Math.min(7, 3 + Math.floor(L / 5)) + (L >= 8 ? 3.5 : 0) + (L >= 15 ? 3.5 : 0);
}
export const actionValue = (L) => weaponAvg(L) * BAL.actionPerCost;
export const spellBudget = (rank) => BAL.spellPerRank * Math.pow(Math.max(1, rank), BAL.spellExp);
export const rankOfLevel = (L) => Math.min(10, Math.max(1, Math.ceil(L / 2)));

/* ------------------------------------------------------------------ */
/* 보조 함수                                                            */
/* ------------------------------------------------------------------ */
export const avgDice = (count, die, flat = 0) => (Number(count) || 0) * ((Number(die) || 0) + 1) / 2 + (Number(flat) || 0);

export function areaTargets(area) {
  const size = Number(area?.size) || 0;
  let ft2 = 0;
  switch (area?.shape) {
    case "burst": case "emanation": ft2 = Math.PI * size * size; break;
    case "cone": ft2 = Math.PI * size * size / 4; break;
    case "line": ft2 = size * (Number(area.width) || 5); break;
    default: return 1;
  }
  return Math.max(1, 1 + Math.sqrt(ft2) / BAL.areaDiv);
}
export const targetMult = (n) => BAL.targetBase * Math.pow(Math.max(1, n), BAL.targetExp);

/** 사용 빈도 → 보정 계수 */
export function freqFactor(f) {
  let U = BAL.freqUnlimited;
  if (f?.on) {
    const unit = { turn: 6, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 }[f.unit] ?? 86400;
    const sec = Math.max(1, Number(f.span) || 1) * unit, max = Math.max(1, Number(f.max) || 1);
    if (sec <= 6) U = Math.min(16, 4 * Math.min(4, 4 * max / Math.max(1, Number(f.span) || 1)));
    else if (sec <= 7200) U = 4 * Math.min(4, max);
    else U = Math.max(BAL.freqMin, max * 86400 / sec);
  }
  return Math.pow(U / 4, BAL.freqExp);
}

/** 판정 종류와 '적용 조건'으로 발동 확률 */
export function gateOf(checkKind, when) {
  switch (when) {
    case "hit": return BAL.hit;
    case "crit": return BAL.crit;
    case "miss": return BAL.miss;
    case "basic": return BAL.basic;
    case "failure": return BAL.fail;
    case "failureplus": return BAL.failPlus;
    case "critfailure": return BAL.critfail;
    case "success": return BAL.success;
    case "successplus": return BAL.successPlus;
    case "critsuccess": return BAL.critsuccess;
    default: return checkKind === "strike" ? BAL.hit : 1; // auto
  }
}

const durOf = (d) => DUR_F[d] ?? DUR_F.r1;

/** 효과 하나(또는 연속 효과)의 결과들을 점수로 */
function resultPts(r, ctx) {
  const { e, L, tm, gate, hostile } = ctx;
  const auto = !r.when || r.when === "auto";
  const noRoll = hostile && e.check?.kind === "none" && auto;
  const g = e.check?.kind === "none" ? 1 : gate(r.when);
  switch (r.type) {
    case "damage": {
      const avg = avgDice(r.dice, r.die, r.flat);
      return { pts: avg * (r.persistent ? BAL.persistentTurns : 1) * g * tm * (noRoll ? BAL.noRollDmg : 1), avg };
    }
    case "healing": return { pts: avgDice(r.dice, r.die, r.flat) * BAL.healK * tm * g };
    case "condition": {
      const c = COND_PTS[r.slug];
      if (!c) return { pts: 0 };
      const v = c.valued ? Math.pow(Math.max(1, Number(r.value) || 1), 0.95) : 1;
      if (e.who === "self" && !c.benefit) return { pts: -0.5 * c.pts * v * durOf(r.dur) }; // 스스로 받는 불이익
      const k = c.benefit ? 1 : BAL.condK * (noRoll ? BAL.noRollCond : 1);
      return { pts: c.pts * v * k * g * tm * durOf(r.dur) };
    }
    case "bonus": case "penalty": {
      const w = SEL_W[r.selector];
      if (w == null) return { pts: 0 };
      let v = Math.abs(Number(r.value) || 0);
      if (r.selector === "speed") v /= 5;
      const typeMul = r.btype === "circumstance" ? 0.95 : 1;
      const nm = r.type === "penalty" && noRoll ? BAL.noRollCond : 1;
      return { pts: w * v * typeMul * nm * g * tm * durOf(r.dur) };
    }
    case "fortune": case "misfortune": return { pts: BAL.fortune * g * tm * durOf(r.dur) / 0.6 * 0.5 };
    case "tempHP": return { pts: (Number(r.value) || 0) * BAL.tempHPK * durOf(r.dur) / 1.3 * tm };
    case "push": return { pts: ((Number(r.dist) || 5) / 5) * BAL.push5 * g * tm };
    default: return { pts: 0 };
  }
}

/** 한 레벨 L 에서의 점수 */
export function scoreAt(specIn, L) {
  const s = specIn;
  const items = [];
  const add = (kind, ref, pts, extra = {}) => { if (Math.abs(pts) > 0.0001) items.push({ kind, ref, pts, ...extra }); };
  const av = actionValue(L), wa = weaponAvg(L);

  for (const e of s.effects ?? []) {
    if (e.kind === "target" || e.kind === "area") {
      const area = e.kind === "area";
      const n = area ? areaTargets(e.area) : Math.max(1, Number(e.check?.count) || 1) * (e.who === "self" ? 1 : 1);
      const tm = e.who === "self" ? targetMult(1) : targetMult(n);
      const hostile = e.who === "enemy" || e.who === "any";
      const gate = (w) => gateOf(e.check?.kind, w);
      const rankScale = 1;
      for (const r of e.results ?? []) {
        const { pts } = resultPts(r, { e, L, tm, gate, hostile });
        add(r.type, r.id, pts * rankScale, { effect: e.id });
      }
      if (e.kind === "target" && e.check?.kind === "strike" && !(e.results ?? []).some((r) => r.type === "damage")) {
        // 결과 피해가 없는 '명중 굴림'은 무기 피해를 입힌다
        add("strike", e.id, wa * BAL.hit * Math.max(1, Number(e.check.count) || 1) * 0.8 * (e.req === "hit" ? 0.9 : 1));
      }
    } else if (e.kind === "attack") {
      const a = e.attack ?? {};
      const cnt = Math.max(1, Number(a.count) || 1);
      let dmg = wa + (a.bonusDie ? 3.5 : 0);
      const hitAdj = (Number(a.mod) || 0) * 0.05;
      const none = s.mapMode === "none";
      const map = none ? [BAL.hit, BAL.hit, BAL.hit] : BAL.mapHit;
      let pts = 0;
      switch (a.mode) {
        case "multi": for (let i = 0; i < cnt; i++) pts += dmg * Math.min(0.97, (map[Math.min(i, 2)] ?? map[2]) + hitAdj); break;
        case "best": pts = dmg * Math.min(0.97, BAL.hit + hitAdj + 0.03 * (cnt - 1)) * (1 + 0.04 * (cnt - 1)); break;
        case "sweep": pts = dmg * Math.min(0.97, BAL.hit + hitAdj) * 2.2; break;
        case "pierce": pts = dmg * Math.min(0.97, BAL.hit + hitAdj) * (1 + Math.sqrt((Number(a.lineLen) || 15) / 5) * 0.55); break;
        default: pts = dmg * Math.min(0.97, BAL.hit + hitAdj);
      }
      if (a.range && a.range !== "weapon" && a.range !== "adjacent") pts *= 1 + Math.min(0.12, (Number(a.range) || 0) / 600);
      if (e.req === "hit") pts *= 0.9;
      add("attack", e.id, pts);
    } else if (e.kind === "skill") {
      const k = e.skill ?? {};
      const g = k.vs === "ac" || k.vs === "perception" ? 0.6 : BAL.fail;
      add("skill", e.id, (BAL.skillBase + (k.result === "prone" ? COND_PTS.prone.pts * BAL.condK * g : 0)) * (e.req === "hit" ? 0.9 : 1));
    } else if (e.kind === "move") {
      const m = e.move ?? {};
      add("move", e.id, (m.leap ? BAL.moveLeap : m.frac === "half" ? BAL.moveHalf : BAL.moveFull) * BAL.moveMult);
    } else if (e.kind === "gain") {
      const g = e.gain ?? {};
      add("gain", e.id, (Number(g.n) || 1) * av * (g.restrict === "strike" ? 0.95 : 1));
    } else if (e.kind === "action") {
      const slug = e.action?.slug ?? "";
      add("action", e.id, av * 0.9);
      if (slug === "stride") items[items.length - 1].pts = BAL.moveFull;
    } else if (e.kind === "spell") {
      const rk = Number(e.spell?.rank) || rankOfLevel(L);
      add("spell", e.id, spellBudget(rk) * BAL.spellK);
    } else if (e.kind === "mark") {
      const m = e.mark ?? {};
      add("mark", e.id, avgDice(m.dice, m.die) * BAL.markHits * Math.min(1.3, durOf(m.dur)) / 0.9);
    } else if (e.kind === "guard") {
      const g = e.guard ?? {};
      add("guard", e.id, BAL.guardEach * (Number(g.count) || 1) * (0.75 + 0.1 * ((Number(g.len) || 15) / 15)));
    } else if (e.kind === "equip") {
      add("equip", e.id, BAL.equipPts);
    }
  }

  // 보정
  const af = BAL.action[s.actions] ?? 1;
  const removed = [s.concentrate, s.manipulate].filter((t) => !t).length;
  const mod = af * freqFactor(s.frequency) * (s.requirements?.on && s.requirements.items?.length ? BAL.reqK : 1) * (s.trigger?.on ? BAL.trigK : 1) * (1 + BAL.traitRemove * removed);
  const raw = items.reduce((a, b) => a + b.pts, 0);
  for (const it of items) it.pts *= mod;
  return { total: Math.max(0, raw) * mod, raw, mod, items, actionF: af, freqF: freqFactor(s.frequency) };
}

/* ------------------------------------------------------------------ */
/* 기준표 조회                                                          */
/* ------------------------------------------------------------------ */
/** 적합 레벨: 점수가 그 레벨 기준 점수의 이 범위 안에 드는 레벨 */
export const FIT_LO = 0.85, FIT_HI = 1.18;
export const KINDS = ["feat", "item", "consumable"];
export const GRADES = ["veryweak", "weak", "fair", "strong", "verystrong"];

/** 레벨 L 의 기준 점수 */
export function refAt(kind, L, table = BAL_TABLE) {
  const t = table[kind] ?? table.feat;
  const lv = Math.min(20, Math.max(1, Math.round(L)));
  return t.ref[lv - 1];
}
export function gradeOf(ratio, kind, table = BAL_TABLE) {
  const b = (table[kind] ?? table.feat).bands;
  return ratio <= b[0] ? "veryweak" : ratio <= b[1] ? "weak" : ratio <= b[2] ? "fair" : ratio <= b[3] ? "strong" : "verystrong";
}

/** 평가 대상 종류 (spec.output 이 소모품이면 소모품, 아니면 spec.evalKind: feat|item) */
export function kindOf(spec) {
  if (spec.output === "consumable") return "consumable";
  return spec.evalKind === "item" ? "item" : "feat";
}

/**
 * 평가: 선택 레벨 기준 등급 + 1~20 레벨별 비율 + 적합 레벨 범위
 * @returns {{total,ratio,grade,level,kind,levels,fit,items,groups,warnings}}
 */
export function evaluate(spec, opts = {}, table = BAL_TABLE) {
  const kind = opts.kind ?? kindOf(spec);
  const level = Math.min(20, Math.max(1, Math.round(opts.level ?? spec.evalLevel ?? 5)));
  const levels = [];
  for (let L = 1; L <= 20; L++) {
    const sc = scoreAt(spec, L);
    const ref = refAt(kind, L, table);
    const ratio = ref ? sc.total / ref : 0;
    levels.push({ level: L, total: sc.total, ref, ratio, grade: gradeOf(ratio, kind, table) });
  }
  const main = scoreAt(spec, level);
  const ref = refAt(kind, level, table);
  const ratio = ref ? main.total / ref : 0;
  const grade = gradeOf(ratio, kind, table);
  const fair = levels.filter((x) => x.ratio >= FIT_LO && x.ratio <= FIT_HI).map((x) => x.level);
  let fit;
  if (!main.total) fit = { none: true, lo: null, hi: null, best: null, state: "none" };
  else {
    // 가장 가까운 레벨(비율이 1에 가장 가까운 레벨)
    const best = levels.reduce((a, b) => (Math.abs(Math.log(b.ratio || 1e-9)) < Math.abs(Math.log(a.ratio || 1e-9)) ? b : a)).level;
    const lo = fair.length ? Math.min(...fair) : best, hi = fair.length ? Math.max(...fair) : best;
    const state = fair.length ? "range" : levels[19].ratio < 0.85 ? "above" : levels[0].ratio > 1.15 ? "below" : "range";
    fit = { lo, hi, best, state };
  }
  const groups = { damage: 0, support: 0, control: 0, move: 0 };
  const side = { damage: "damage", strike: "damage", attack: "damage", persistent: "damage", healing: "support", tempHP: "support", bonus: "support", fortune: "support", gain: "support", guard: "support", mark: "damage", spell: "damage", condition: "control", penalty: "control", misfortune: "control", push: "control", skill: "control", move: "move", action: "move", equip: "support" };
  for (const it of main.items) groups[side[it.kind] ?? "support"] += it.pts;
  return { kind, level, total: main.total, ref, ratio, grade, levels, fit, items: main.items, groups, mod: main.mod, actionF: main.actionF, freqF: main.freqF, warnings: warningsOf(spec, main, ratio), table: (table[kind] ?? table.feat).n ?? 0 };
}

export function warningsOf(s, sc, ratio) {
  const w = [];
  const push = (key, sev, args = {}) => w.push({ key, sev, args });
  if (!(s.effects ?? []).length) push("empty", "yellow");
  else if (!sc.total) push("zero", "yellow");
  if (["reaction"].includes(s.actions) && !s.trigger?.on) push("reactNoTrig", "yellow");
  const fx = s.effects ?? [];
  if (fx.some((e) => (e.kind === "target" || e.kind === "area") && e.who === "enemy" && e.check?.kind === "none" && (e.results ?? []).some((r) => ["damage", "condition", "penalty"].includes(r.type) && (!r.when || r.when === "auto"))))
    push("autoDebuff", "yellow");
  if (!s.frequency?.on && ratio > 1.15 && s.actions !== "3") push("noFreq", "yellow");
  if (s.actions === "free" && ratio > 1.15) push("freeStrong", "yellow");
  if (fx.some((e) => e.kind === "attack" && e.attack?.mode === "multi" && (e.attack.count ?? 1) >= 4) && s.mapMode === "none") push("mapNone", "yellow");
  return w;
}
