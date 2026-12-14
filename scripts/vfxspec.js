/** 액션 spec → 이펙트 선택용 주문형 spec 변환 (vfx.js 의 planVfx 입력 형식) */
const BENEFIT_CONDITIONS = new Set(["concealed", "invisible", "quickened", "hidden"]);

export function toVfxSpec(spec, { weaponType = null } = {}) {
  const damages = [];
  const effects = [];
  let area = "none";
  for (const e of spec.effects ?? []) {
    if (e.kind === "area" && area === "none") area = e.area.shape;
    if (e.kind !== "target" && e.kind !== "area") continue;
    for (const r of e.results ?? []) {
      if (r.type === "damage") damages.push({ kind: "damage", type: r.dtype });
      else if (r.type === "healing") damages.push({ kind: "healing", healType: "vitality" });
      else if (r.type === "condition") effects.push({ type: "condition", slug: r.slug, side: BENEFIT_CONDITIONS.has(r.slug) ? "buff" : "debuff" });
      else if (r.type === "bonus") effects.push({ type: "bonus", selector: r.selector, side: "buff" });
      else if (r.type === "penalty") effects.push({ type: "penalty", selector: r.selector, side: "debuff" });
      else if (r.type === "fortune" || r.type === "tempHP") effects.push({ type: "bonus", selector: r.selector ?? "attack-roll", side: "buff" });
      else if (r.type === "misfortune") effects.push({ type: "penalty", selector: r.selector ?? "attack-roll", side: "debuff" });
    }
    if (e.check?.kind === "strike" && !damages.length) damages.push({ kind: "damage", type: weaponType ?? "slashing" });
  }
  return { rank: 1, tradition: "arcane", cantrip: false, traits: [...(spec.traits ?? [])], damages, area: { type: area }, effects, vfx: spec.vfx ?? { auto: true } };
}
