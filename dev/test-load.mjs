// Foundry 없이 모든 모듈이 import 되는지(내보내기 이름 오류 등) 확인하는 스모크 테스트
globalThis.foundry = { applications: { api: { ApplicationV2: class {}, DialogV2: class {} }, ux: {} }, utils: {} };
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.game = { i18n: { localize: (k) => k, format: (k) => k, has: () => false }, settings: { get: () => true, register() {} }, modules: new Map(), users: [], system: { id: "pf2e" } };
for (const m of ["main", "exec", "resolve", "tracker", "triggers", "hooks", "grants", "apps", "convert", "describe", "autoicon", "search"]) {
  await import(`../scripts/${m}.js`);
  console.log("import ok:", m);
}
// 사양 → 설명/아이템 데이터 (Foundry 없이)
const { normalize, newEffect, newResult } = await import("../scripts/spec.js");
const { buildDescription } = await import("../scripts/describe.js");
const { buildActionItemData, buildConsumableData } = await import("../scripts/convert.js");
const s = normalize({ name: "화염 일격", actions: "2", concentrate: true, frequency: { on: true, max: 1, span: 1, unit: "day" },
  requirements: { on: true, items: [{ kind: "item", itemType: "weapon", usage: "held1", weaponRange: "melee" }] },
  trigger: { on: true, kind: "hit", subject: "self", range: "adjacent" } });
const a = newEffect("area"); a.check.kind = "save"; a.check.basic = true; const d = newResult("damage", "basic"); a.results.push(d, Object.assign(newResult("condition", "failure"), { slug: "frightened" }));
s.effects.push(a, newEffect("gain"));
console.log(buildDescription(s).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
const it = buildActionItemData(s); console.log(it.type, it.system.actions.value, it.system.actionType.value, it.system.traits.value);
console.log(buildConsumableData(s).type);
