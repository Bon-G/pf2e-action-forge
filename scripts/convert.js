/** spec → PF2e 아이템 데이터 (액션 / 소모품) */
import { MODULE_ID } from "./constants.js";
import { L, esc } from "./i18n.js";
import { buildDescription } from "./describe.js";
import { costOf, traitsOf, clone, normalize, nativeFreq } from "./spec.js";

const ACTION_TYPE = { reaction: "reaction", free: "free" };

export function buildActionItemData(specIn, { grant = null, ownerId = null } = {}) {
  const spec = normalize(specIn);
  const c = costOf(spec.actions);
  const system = {
    description: { value: buildDescription(spec) },
    actionType: { value: ACTION_TYPE[spec.actions] ?? "action" },
    actions: { value: c.type === "action" ? c.cost : null },
    category: null,
    traits: { value: traitsOf(spec), rarity: "common" },
    rules: []
  };
  const nf = nativeFreq(spec.frequency);
  if (nf) system.frequency = nf;
  const data = {
    name: spec.name.trim() || L("ui.unnamed"),
    type: "action",
    img: spec.img,
    system,
    flags: { [MODULE_ID]: { spec: clone(spec), version: 1, ...(grant ? { grantedBy: grant } : {}) } }
  };
  if (ownerId) data.ownership = { default: 0, [ownerId]: 3 };
  return data;
}

export function buildConsumableData(specIn, { ownerId = null } = {}) {
  const spec = normalize(specIn);
  const intro = `<p>${esc(L("consumable.intro"))}</p><hr>`;
  const data = {
    name: spec.name.trim() || L("ui.unnamed"),
    type: "consumable",
    img: spec.img,
    system: {
      description: { value: `${intro}${buildDescription(spec)}` },
      category: "other",
      quantity: 1,
      uses: { value: 1, max: 1, autoDestroy: true },
      traits: { value: [], rarity: "common" },
      usage: { value: "held-in-one-hand" }
    },
    flags: { [MODULE_ID]: { kind: "enchant", spec: clone(spec), version: 1 } }
  };
  if (ownerId) data.ownership = { default: 0, [ownerId]: 3 };
  return data;
}

export function buildItemData(spec, opts) {
  return spec.output === "consumable" ? buildConsumableData(spec, opts) : buildActionItemData(spec, opts);
}
