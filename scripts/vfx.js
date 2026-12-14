/** 시각 이펙트(JB2A) 자동 연결: 주문 사양 → 이펙트 선택 규칙, Sequencer 재생 */
import { MODULE_ID } from "./constants.js";
import { VFX_BASE, VFX_EXT, VFX_DATA } from "./vfx-data.js";

const COLOR_RE = /^(Blue|Green|Orange|Purple|Red|Yellow|White|Grey|Black|Pink|Brown|Teal)+$/;
let _index = null;
/** 이펙트 목록 색인 */
export function catalog() {
  if (_index) return _index;
  _index = VFX_DATA.map(([rel, sx, ax, ay, ang]) => {
    const name = rel.split("/").pop();
    const color = name.split("_").filter((t) => COLOR_RE.test(t)).join("");
    return { rel, name, sx, ax, ay, ang, color, regular: /_Regular_/.test(name), loop: /Loop|OPA/.test(name) };
  });
  return _index;
}

/* ---------- 규칙표 ---------- */
// 속성·모양별 "후보 계열" 목록. 앞쪽이 우선이지만, 다른 주문이 이미 쓴 계열은 뒤로 밀려 서로 다른 이펙트가 배정된다.
// 모양: single(대상마다) / burst(지점) / cone / line / emanation(시전자 중심). 없는 모양은 FALLBACK 순서로 대체
const FALLBACK = { cone: ["cone", "burst", "single"], line: ["line", "burst", "single"], burst: ["burst", "single"], emanation: ["emanation", "burst", "single"], single: ["single"] };
const R = (...a) => a;
export const ELEMENTS = {
  fire: { color: "Orange",
    single: R(/Explosion_02/, /Explosion_01/, /Impact_05_Regular/, /Impact_08_Regular/, /Impact_10_Regular/, /Impact_09_Regular/, /Impact_07_Regular/, /FireJet_01_.*15ft/),
    burst: R(/Explosion_04_Regular/, /Explosion_01/, /Explosion_03_Regular_GreenOrange/, /ScorchedEarth_01/, /GroundCrackImpact_01/, /Explosion_02/),
    cone: R(/BreathWeapon_Fire01_.*Cone/, /BreathWeapon_Fire02/, /BurningHands_01/, /BurningHands_02/),
    line: R(/BreathWeapon_Fire01_.*Line/, /FireJet_01_.*30ft/, /FireJet_01_.*15ft/),
    emanation: R(/ScorchedEarth_01/, /GroundCrackImpact_02/, /Explosion_04_Regular/, /OutPulse_01/) },
  cold: { color: "Blue",
    single: R(/IceSpikesWallBurst/, /IceSpikesRadialBurst/, /SnowflakeBurst/, /Impact_01_Regular/, /Impact_11_Regular/),
    burst: R(/IceSpikesRadialBurst/, /SnowflakeBurst/, /Sleet_Storm/, /Explosion_01/),
    cone: R(/BreathWeapon_Cold01/, /ConeOfCold_01/, /BurningHands_02/),
    line: R(/IceSpikesWallBurst/, /GustOfWind_01_White_1200x200/),
    emanation: R(/SnowflakeBurst/, /Sleet_Storm/, /OutPulse_02/, /Vortex_01/) },
  electricity: { color: "Blue",
    single: R(/Call_Lightning/, /Impact_07_Regular/, /Impact_09_Regular/, /Impact_12_Regular/),
    burst: R(/Call_Lightning/, /Thunderwave_01_.*Center/, /Explosion_01/, /Impact_12_Regular/),
    cone: R(/BurningHands_01/, /DetectMagicCone_01_.*15ft/, /BurningHands_02/),
    line: R(/BreathWeapon_Lightning01/, /LightningBolt_01_.*4000x200/),
    emanation: R(/OutPulse_01/, /Thunderwave_01_.*Center/, /Vortex_01/) },
  acid: { color: "Green",
    single: R(/Impact_0[1-4]_Regular/, /Impact_05_Regular/, /Impact_12_Regular/, /Explosion_01/),
    burst: R(/Explosion_01/, /Explosion_04_Regular/, /ScorchedEarth_01/, /GroundCrackImpact_01/),
    cone: R(/BreathWeapon_Poison01/, /BurningHands_02/),
    line: R(/BreathWeapon_Acid01/, /FireJet_01_.*30ft/),
    emanation: R(/ScorchedEarth_01/, /Sleep\/Cloud01_02/, /Whirl_01/) },
  poison: { color: "Green",
    single: R(/Impact_05_Regular/, /Impact_12_Regular/, /Bite_01_Regular/, /Impact_0[1-4]_Regular/),
    burst: R(/Explosion_02/, /Sleep\/Cloud01_01/, /Fog_Cloud/, /Explosion_01/),
    cone: R(/BreathWeapon_Poison01/, /BurningHands_01/),
    line: R(/BreathWeapon_Acid01/, /FireJet_01_.*30ft/),
    emanation: R(/Sleep\/Cloud01_02/, /Fog_Cloud/, /Whirl_01/) },
  sonic: { color: "Blue",
    single: R(/Shatter_01/, /Impact_09_Regular/, /Impact_12_Regular/, /Impact_07_Regular/),
    burst: R(/Shatter_01/, /Thunderwave_01_.*Center/, /OutPulse_02/, /Explosion_01/),
    cone: R(/DetectMagicCone_01_.*30ft/, /BurningHands_02/, /DetectMagicCone_01_.*15ft/),
    line: R(/GustOfWind_01_White_VeryFast/, /GustOfWind_01_White_1200x200/),
    emanation: R(/OutPulse_01/, /OutPulse_02/, /Thunderwave_01_.*Center/) },
  force: { color: "Purple",
    single: R(/Impact_11_Regular/, /Impact_12_Regular/, /Impact_05_Regular/, /Impact_09_Regular/),
    burst: R(/Explosion_03_Regular_PurplePink/, /Explosion_04_Regular/, /Explosion_01/, /Explosion_02/),
    cone: R(/BreathWeapon_Poison01/, /DetectMagicCone_01_.*30ft/),
    line: R(/BreathWeapon_Lightning01/, /LightningBolt_01_.*4000x200/),
    emanation: R(/OutPulse_01/, /Vortex_01/, /Whirl_01/) },
  mental: { color: "Purple",
    single: R(/Marker_02_Regular/, /Marker_01_Regular/, /MusicMarker_01/, /SleepSymbol01/, /SleepMarker01/),
    burst: R(/OutPulse_01/, /OutPulse_02/, /Sleep\/Cloud01_01/),
    cone: R(/DetectMagicCone_01_.*15ft/, /BurningHands_01/),
    emanation: R(/OutPulse_02/, /Vortex_01/, /Sleep\/Cloud01_02/) },
  vitality: { color: "Yellow",
    single: R(/HealingAbility_01/, /CureWounds_01/, /BardicInspiration_01/),
    burst: R(/HealingAbility_02/, /OutPulse_01_.*TealYellow/),
    emanation: R(/HealingAbility_02/, /SpiritGuardians_01_Light/) },
  healing: { color: "Yellow",
    single: R(/CureWounds_01/, /HealingAbility_01/, /BardicInspiration_01/),
    burst: R(/HealingAbility_02/, /OutPulse_01_.*TealYellow/),
    emanation: R(/HealingAbility_02/, /SpiritGuardians_01_Light/) },
  void: { color: "Purple",
    single: R(/TollTheDeadSkullSmoke/, /TollTheDead_01/, /Claws_01/, /Bite_01_Regular/),
    burst: R(/TollTheDeadShockwave/, /TollTheDeadBell/, /Cloud_Of_Daggers\/CloudOfDaggers_01_Dark/),
    emanation: R(/TollTheDeadShockwave/, /Darkness_01_Black_600/, /CloudOfDaggers_01$|CloudOfDaggers_01_Dark/) },
  spirit: { color: "Blue",
    single: R(/Divine_Smite.*Target/, /Divine_Smite.*Caster/, /Impact_12_Regular/),
    burst: R(/SpiritGuardians_01_(?!Light)/, /SpiritGuardians_01_Light/, /OutPulse_02/),
    emanation: R(/SpiritGuardians_01_(?!Light)/, /SpiritGuardians_01_Light/, /AntilifeShell/) },
  curse: { color: "Purple",
    single: R(/TollTheDeadBell/, /TollTheDeadSkullSmoke/, /Claws_01/),
    burst: R(/TollTheDead_01/, /TollTheDeadBell/, /Cloud_Of_Daggers\/CloudOfDaggers_01_Dark/),
    emanation: R(/TollTheDeadShockwave/, /Sleep\/Cloud01_02/) },
  disease: { color: "Green",
    single: R(/TollTheDeadSkullSmoke/, /Bite_01_Regular/, /Impact_05_Regular/),
    burst: R(/TollTheDeadShockwave/, /Sleep\/Cloud01_01/),
    emanation: R(/Fog_Cloud/, /TollTheDead_01/) },
  bludgeoning: { color: "Yellow", single: R(/DmgBludgeoning_01_Regular_Yellow_1Handed/, /DmgBludgeoning_01_Regular_Yellow_2Handed/, /Mace01_01/, /Maul01_01/, /GreatClub01_01/, /BoulderImpact/) },
  piercing: { color: "Yellow", single: R(/DmgPiercing_01_Regular_Yellow_1Handed/, /DmgPiercing_01_Regular_Yellow_2Handed/, /Spear01_01/, /Rapier01_01/, /Dagger02_01/) },
  slashing: { color: "Yellow", single: R(/DmgSlashing_01_Regular_Yellow_1Handed/, /DmgSlashing_01_Regular_Yellow_2Handed/, /Sword01_01/, /GreatSword01_01/, /HandAxe02_01/, /GreatAxe01_01/, /Claws_01/) },
  light: { color: "Yellow",
    single: R(/Divine_Smite.*BlueYellow.*Target/, /Divine_Smite.*Target/, /Impact_06/, /Impact_07_Regular/),
    burst: R(/OutPulse_01_.*TealYellow/, /DetectMagicCircle_01/, /SpiritGuardians_01_Light/),
    emanation: R(/SpiritGuardians_01_Light/, /OutPulse_01_.*TealYellow/, /DetectMagicCircle_01/) },
  darkness: { color: "Black",
    single: R(/Darkness_01_Black_600/, /Cloud_Of_Daggers\/CloudOfDaggers_01_Dark/, /TollTheDeadSkullSmoke/),
    burst: R(/Darkness_01_Black_600/, /Sleep\/Cloud01_01/),
    emanation: R(/Darkness_01_Black_600/, /Sleep\/Cloud01_02/, /TollTheDeadShockwave/) },
  earth: { color: "Orange",
    single: R(/GroundCrackImpact_01/, /GroundCrackImpact_03/, /BoulderImpact/, /Impact_08_Regular/),
    burst: R(/GroundCrackImpact_02/, /GroundCrackImpact_01/, /BoulderImpact/),
    emanation: R(/GroundCrackImpact_03/, /ScorchedEarth_01/, /GroundCrackImpact_02/) },
  water: { color: "Blue",
    single: R(/Impact_01_Regular/, /Impact_09_Regular/, /Impact_10_Regular/),
    burst: R(/Sleet_Storm/, /Whirl_01/, /Explosion_01/),
    emanation: R(/Sleet_Storm/, /Whirl_01/, /OutPulse_02/) },
  air: { color: "White",
    single: R(/Impact_07_Regular/, /Impact_10_Regular/),
    burst: R(/Whirl_01/, /Vortex_01/, /Thunderwave_01_.*Center/),
    line: R(/GustOfWind_01_White_1200x200/, /GustOfWind_01_White_VeryFast/),
    emanation: R(/Vortex_01/, /Whirl_01/, /GustOfWind_01_White_VeryFast/) },
  wood: { color: "Green", single: R(/Entangle_01/, /Impact_05_Regular/), burst: R(/Entangle_01/, /Sleep\/Cloud01_01/), emanation: R(/Entangle_01/, /Whirl_01/) },
  metal: { color: "Orange", single: R(/Impact_08_Regular/, /Impact_10_Regular/, /GroundCrackImpact_03/), burst: R(/Explosion_04_Regular/, /GroundCrackImpact_02/), emanation: R(/GroundCrackImpact_03/, /ScorchedEarth_01/) },
  arcane: { color: "BlueYellow", single: R(/Marker_01/, /Marker_02/, /EnergyStrands_01/, /MusicMarker_01/), burst: R(/OutPulse_01_.*BlueWhite/, /OutPulse_02/), emanation: R(/OutPulse_01_.*BlueWhite/, /DetectMagicCircle_01/) }
};
// 트레잇 → 속성 (피해 유형이 없을 때만 사용). 먼저 나온 것이 우선
const TRAIT_ELEMENT = [
  ["fire", "fire"], ["cold", "cold"], ["electricity", "electricity"], ["acid", "acid"], ["sonic", "sonic"], ["poison", "poison"],
  ["force", "force"], ["vitality", "vitality"], ["void", "void"], ["spirit", "spirit"], ["light", "light"], ["darkness", "darkness"],
  ["earth", "earth"], ["water", "water"], ["air", "air"], ["wood", "wood"], ["metal", "metal"],
  ["healing", "healing"], ["death", "void"], ["necromancy", "void"], ["mental", "mental"], ["emotion", "mental"], ["fear", "mental"], ["enchantment", "mental"]
];
const TRADITION_COLOR = { arcane: "Blue", divine: "Yellow", occult: "Purple", primal: "Green" };

// 상태이상별 해로운 효과 이펙트 후보 (서로 다른 계열을 폭넓게 배정)
const DEBUFF_BY_SLUG = [
  [["immobilized", "restrained", "grabbed"], R(/Entangle_01/, /Web_01_01/, /Web_01_02/), "Green"],
  [["slowed", "stunned", "paralyzed", "petrified"], R(/Web_01_02/, /Sleep\/SleepSymbol01/, /Cloud_Of_Daggers\/CloudOfDaggers_01_Light/, /Whirl_01/), "Purple"],
  [["unconscious", "fascinated", "stupefied", "confused", "controlled"], R(/Sleep\/Cloud01_01/, /Sleep\/SleepMarker01/, /Sleep\/SleepSymbol01/, /MusicMarker_01/, /Vortex_01/), "Purple"],
  [["frightened", "fleeing"], R(/EnergyStrands_01_Dark_Red/, /Marker_02_Dark_BlueWhite/, /Hunters_Mark.*02_Pulse/, /Claws_01/), "Red"],
  [["blinded", "dazzled", "deafened"], R(/Marker_0[12]_Dark_BlueWhite/, /Darkness_01_Black_600/, /DetectMagicCircle_01/), "BlueWhite"],
  [["drained", "enfeebled", "clumsy", "sickened", "weakened", "doomed", "wounded"], R(/TollTheDeadSkullSmoke/, /TollTheDeadBell/, /Bite_01_Regular/, /Claws_01/), "Green"]
];
const DEBUFF_DEFAULT = R(/Hunters_Mark.*01_Pulse/, /Hunters_Mark.*02_Pulse/, /Impact_04_Dark_Red|Impact_0[1-4]_Dark_Red/, /Marker_01_Regular/);
const BUFF_AC = R(/Shield_01_Regular_.*Intro_400/, /Shield_02_Regular_.*Intro_400/, /Shield_03_Regular_.*Intro_400/, /AntilifeShell/);
const BUFF_DEFAULT = R(/Bless_01_Regular_.*Intro_400/, /BardicInspiration_01/, /Hunters_Mark.*01_Pulse/, /HealingAbility_01/, /Marker_02_Regular/);
const BUFF_POLY = R(/EnergyStrands_01_Regular/, /Claws_01/, /Vortex_01/, /MistyStep_02/);
const BUFF_INVIS = R(/MistyStep_01/, /MistyStep_02/, /Fog_Cloud/);
const SCHOOL_CAST = {
  conjuration: R(/MistyStep_01/, /MistyStep_02/), illusion: R(/MistyStep_02/, /Sleep\/SleepSymbol01/, /MistyStep_01/),
  abjuration: R(/Shield_02_Regular_.*Intro_400/, /Shield_03_Regular_.*Intro_400/), divination: R(/DetectMagicCircle_01/, /DetectMagicCone_01_05ft/), detection: R(/DetectMagicCircle_01/)
};
const CAST_FALLBACK = R(/Generic\/Marker\/Marker_01_Regular/, /Generic\/Marker\/Marker_02_Regular/, /EnergyStrands_01_Regular/, /MusicMarker_01/, /OutPulse_02/);

/* ---------- 선택 ---------- */
export function familyOf(e) {
  const dir = e.rel.split("/").slice(0, -1).join("/");
  const stem = e.name.split("_").filter((t) => !COLOR_RE.test(t) && !/^\d+x\d+$/.test(t) && !/^(Regular|Dark|Bright)$/.test(t)).join("_");
  return `${dir}::${stem}`;
}
function colorScore(c, pref) {
  if (!pref || !c) return 0;
  if (c === pref) return 3;
  if (c.startsWith(pref)) return 2;
  return c.includes(pref) ? 1 : 0;
}
function rank(list, color) {
  return list.map((e) => ({ e, s: colorScore(e.color, color) * 10 + (e.regular ? 2 : 0) + (/_400x400/.test(e.name) ? 1 : 0) })).sort((a, b) => b.s - a.s).map((x) => x.e);
}
/** 정규식에 맞는 후보를 색상 선호도 순으로 정렬 */
export function candidates(re, color, { loops = false } = {}) {
  return rank(catalog().filter((e) => re.test(e.rel) && (loops || !e.loop)), color);
}
/** 후보 계열 목록 중 사용 횟수가 가장 적은(동률이면 앞쪽) 계열의 최적 파일 */
function pickPool(pool, color, used) {
  const cnt = new Map();
  for (const f of used) cnt.set(f, (cnt.get(f) ?? 0) + 1);
  let best = null;
  pool.forEach((re, i) => {
    const c = candidates(re, color);
    if (!c.length) return;
    const fam = familyOf(c[0]);
    // 색이 전혀 맞지 않는 계열은 불이익
    const penalty = colorScore(c[0].color, color) === 0 ? 0.5 : 0;
    const score = (cnt.get(fam) ?? 0) + penalty + i * 0.01;
    if (!best || score < best.score) best = { score, e: c[0] };
  });
  if (!best) return null;
  used.push(familyOf(best.e)); // 한 주문 안에서도 중복 방지
  return best.e;
}
const slim = (e) => (e ? { rel: e.rel, name: e.name, sx: e.sx, ax: e.ax, ay: e.ay, ang: e.ang } : null);

/** 주문의 주 속성 결정 */
export function elementOf(spec) {
  const heal = (spec.damages ?? []).find((x) => x.kind === "healing");
  const dmg = (spec.damages ?? []).find((x) => x.kind !== "healing" && ELEMENTS[x.type]);
  if (dmg) return dmg.type;
  if (heal) return heal.healType === "void" ? "void" : "vitality";
  for (const [t, el] of TRAIT_ELEMENT) if ((spec.traits ?? []).includes(t)) return el;
  return null;
}
export function shapeOf(spec) {
  const t = spec.area?.type;
  return ["burst", "cone", "line", "emanation"].includes(t) ? t : "single";
}
export const ROLE_KEYS = ["cast", "main", "buff", "debuff"];

/** 계획: 역할별로 연결된 이펙트. used = 다른 주문들이 이미 쓴 계열(familyOf) 목록 */
export function planVfx(spec, { used = [] } = {}) {
  const v = spec.vfx ?? {};
  const element = elementOf(spec);
  const shape = shapeOf(spec);
  const base = ELEMENTS[element];
  const forced = v.color && v.color !== "auto" ? v.color : null;
  const color = forced ?? base?.color ?? TRADITION_COLOR[spec.tradition] ?? "Blue";
  const taken = [...used];
  const roles = {};
  const sigParts = [element, shape, color, spec.rank <= 2];

  const hasStatus = (spec.effects ?? []).some((e) => e.type !== "trigger" && e.type !== "counter");
  const hasMain = spec.damages?.length ? true : !!base && !hasStatus;
  if (hasMain) {
    const el = base ?? ELEMENTS.arcane;
    let use = shape, pool = null;
    for (const m of FALLBACK[shape]) if (el[m]) { use = m; pool = el[m]; break; }
    if (!pool) { use = "single"; pool = ELEMENTS.arcane.single; }
    if (element === "fire" && use === "cone" && spec.rank <= 2) pool = [/Burning_Hands\/BurningHands_01/, ...pool];
    const e = pickPool(pool, color, taken);
    if (e) roles.main = { mode: use, ...slim(e) };
  }
  for (const [t, pool] of Object.entries(SCHOOL_CAST)) {
    if ((spec.traits ?? []).includes(t)) { const e = pickPool(pool, color, taken); if (e) roles.cast = { mode: "caster", ...slim(e) }; sigParts.push(t); break; }
  }
  for (const side of ["buff", "debuff"]) {
    const list = (spec.effects ?? []).filter((e) => (e.side ?? (e.type === "bonus" ? "buff" : "debuff")) === side && e.type !== "trigger" && e.type !== "counter");
    if (!list.length) continue;
    const e = list[0];
    let pool, col;
    if (e.type === "polymorph") { pool = BUFF_POLY; col = "Purple"; }
    else if (side === "buff") {
      pool = e.type === "bonus" && e.selector === "ac" ? BUFF_AC : e.type === "condition" && e.slug === "invisible" ? BUFF_INVIS : BUFF_DEFAULT;
      col = "Blue";
    } else if (e.type === "condition") {
      const hit = DEBUFF_BY_SLUG.find(([slugs]) => slugs.includes(e.slug));
      pool = hit?.[1] ?? DEBUFF_DEFAULT; col = hit?.[2] ?? "Red";
    } else { pool = DEBUFF_DEFAULT; col = "Red"; }
    if (forced) col = forced;
    const f = pickPool(pool, col, taken);
    if (f) roles[side] = { mode: "attach", ...slim(f) };
    sigParts.push(side, e.type, e.slug ?? e.selector ?? "");
  }
  if (!Object.keys(roles).length) {
    const e = pickPool(CAST_FALLBACK, forced ?? TRADITION_COLOR[spec.tradition] ?? "Blue", taken);
    if (e) roles.cast = { mode: "caster", ...slim(e) };
  }
  // 저장 당시 배정(다른 주문과 겹치지 않도록 정한 값)이 있고 구성이 같으면 그대로 사용
  const sig = JSON.stringify(sigParts);
  const as = v.assigned;
  if (as?.sig === sig) for (const k of Object.keys(roles)) {
    const e = as.roles?.[k] && catalog().find((x) => x.rel === as.roles[k]);
    if (e) roles[k] = { mode: roles[k].mode, ...slim(e) };
  }
  for (const k of Object.keys(roles)) {
    const o = v.over?.[k];
    if (o === "none") delete roles[k];
    else if (o) {
      const e = catalog().find((x) => x.rel === o);
      if (e) roles[k] = { mode: roles[k].mode, ...slim(e) };
    }
  }
  return { element, shape, color, sig, roles };
}

/** 역할별 교체 후보 (UI 용): 같은 폴더의 비순환(non-loop) 이펙트 */
export function roleChoices(spec, opt) {
  const out = {};
  const plan = planVfx({ ...spec, vfx: { ...(spec.vfx ?? {}), over: {} } }, opt);
  for (const k of Object.keys(plan.roles)) {
    const cur = plan.roles[k];
    const family = cur.rel.split("/").slice(0, -1).join("/");
    out[k] = catalog().filter((e) => e.rel.startsWith(family + "/") && !e.loop).slice(0, 60).map((e) => ({ rel: e.rel, label: e.name }));
  }
  return out;
}

/** 순환(지속) 재생용 파일: Intro/Pulse 의 Loop 변형이 있으면 그것을 사용 */
export function loopFor(r) {
  const alt = r.rel.replace(/_(Intro|Pulse)_/, "_Loop_");
  if (alt !== r.rel && catalog().some((e) => e.rel === alt)) return { ...r, rel: alt };
  return r;
}

/* ---------- 재생 ---------- */
export function vfxAvailable() {
  return !!(game.modules.get("sequencer")?.active && typeof Sequence !== "undefined");
}
const fileOf = (r) => VFX_BASE + r.rel + VFX_EXT;
/** 이름이 같은 지속 이펙트 모두 종료 */
export function endVfx(name) {
  try { if (vfxAvailable()) Sequencer.EffectManager.endEffects({ name }); } catch (e) { console.warn(MODULE_ID, e); }
}

/** 시전자→대상 방향으로 범위를 "최대한" 배치한 가상 템플릿 (시전자/대상 토큰 기준, 픽셀 좌표) */
function synthTemplate(mode, caster, target, areaFt, rangeFt) {
  const gridPx = canvas.grid?.size || 100, gridFt = canvas.scene?.grid?.distance || 5;
  const c = caster.center, t = target.center;
  const dx = t.x - c.x, dy = t.y - c.y;
  const d = Math.hypot(dx, dy) || 1;
  const u = { x: dx / d, y: dy / d };
  const lenPx = (areaFt / gridFt) * gridPx;
  if (mode === "burst") {
    const maxPx = rangeFt ? (rangeFt / gridFt) * gridPx : d;
    const k = Math.min(d, maxPx);
    return { origin: { x: c.x + u.x * k, y: c.y + u.y * k }, end: null, lenFt: areaFt };
  }
  return { origin: { x: c.x, y: c.y }, end: { x: c.x + u.x * lenPx, y: c.y + u.y * lenPx }, lenFt: areaFt };
}

/** 지정 역할 재생.
 *  ctx: { caster: Token, targets: Token[], areaFt, rangeFt, template?: {x,y,direction,distance,width}, persistName?, durationMs? }
 *  주 이펙트: 대상 지정형은 대상마다, 방출은 시전자 중심,
 *  폭발/원뿔/직선은 배치한 템플릿(ctx.template)에 맞춰, 템플릿이 없고 대상이 있으면 시전자→대상 방향으로 최대한 배치 */
export async function playVfx(plan, which, ctx) {
  if (!vfxAvailable() || !plan?.roles) return false;
  if (!game.settings.get(MODULE_ID, "vfxPlay")) return false;
  const gridFt = canvas.scene?.grid?.distance || 5;
  const gridPx = canvas.grid?.size || 100;
  const seq = new Sequence();
  let n = 0;
  const persist = (eff, suffix) => {
    if (!ctx.persistName) return eff;
    eff.name(`${ctx.persistName}-${suffix}`);
    return ctx.durationMs ? eff.duration(ctx.durationMs).fadeOut(500) : eff.persist().fadeIn(300).fadeOut(500);
  };
  const fit = (eff, r, mult, suffix) => persist(eff.file(fileOf(ctx.persistName ? loopFor(r) : r)).scaleToObject(mult), suffix);
  for (const k of which) {
    const r = plan.roles[k];
    if (!r) continue;
    const caster = ctx.caster;
    const targets = ctx.targets ?? [];
    if (k === "cast") { if (caster) { fit(seq.effect().atLocation(caster), r, 1.5, k); n++; } continue; }
    if (k === "buff" || k === "debuff") {
      const list = targets.length ? targets : k === "buff" && caster ? [caster] : [];
      for (const t of list) { fit(seq.effect().attachTo(t), r, 1.6, k); n++; }
      continue;
    }
    if (k !== "main") continue;
    if (r.mode === "single") { for (const t of targets) { fit(seq.effect().atLocation(t), r, 1.8, k); n++; } continue; }
    if (r.mode === "emanation") {
      if (!caster) continue;
      const w = (Number(ctx.areaFt) || 15) / gridFt * 2 + (caster.document?.width ?? 1);
      persist((ctx.persistName ? seq.effect().file(fileOf(r)).attachTo(caster) : seq.effect().file(fileOf(r)).atLocation(caster)).size({ width: w, height: w }, { gridUnits: true }), k);
      n++;
      continue;
    }
    // 폭발·원뿔·직선
    let origin, end, lenFt = Number(ctx.areaFt) || 15;
    if (ctx.template) {
      const tp = ctx.template;
      origin = { x: tp.x, y: tp.y };
      lenFt = Number(tp.distance) || lenFt;
      const rad = ((tp.direction || 0) * Math.PI) / 180;
      end = { x: tp.x + Math.cos(rad) * (lenFt / gridFt) * gridPx, y: tp.y + Math.sin(rad) * (lenFt / gridFt) * gridPx };
    } else if (caster && targets[0]) {
      const g = synthTemplate(r.mode, caster, targets[0], lenFt, ctx.rangeFt);
      origin = g.origin; end = g.end;
    } else continue;
    const len = lenFt / gridFt;
    let e = seq.effect().file(fileOf(ctx.persistName ? loopFor(r) : r)).atLocation(origin);
    if (r.mode === "burst") e = e.size({ width: len * 2, height: len * 2 }, { gridUnits: true });
    else e = e.rotateTowards(end).anchor({ x: r.ax, y: r.ay }).size(r.mode === "line" ? { width: len, height: Math.max(1, (ctx.template?.width || gridFt) / gridFt) } : { width: len, height: len }, { gridUnits: true });
    persist(e, k);
    n++;
  }
  if (!n) return false;
  try { await seq.play(); return true; } catch (e) { console.warn(MODULE_ID, "이펙트 재생 실패", e); return false; }
}
