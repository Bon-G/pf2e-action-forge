/** 액션 옵션에 따른 아이콘 자동 선택 (Foundry 기본 icons/magic 폴더 사용) */
import { elementOf } from "./vfx.js";
import { toVfxSpec } from "./vfxspec.js";

const FOLDER = {
  fire: "fire", cold: "water", electricity: "lightning", acid: "acid", poison: "death", sonic: "sonic", force: "control", mental: "control",
  vitality: "life", healing: "life", void: "death", spirit: "holy", curse: "unholy", disease: "death", light: "light", darkness: "death",
  earth: "earth", water: "water", air: "air", wood: "nature", metal: "damage", bludgeoning: "damage", piercing: "damage", slashing: "damage"
};

export function iconKey(spec) {
  const v = toVfxSpec(spec);
  let folder = FOLDER[elementOf(v)] ?? null;
  const kinds = new Set((spec.effects ?? []).map((e) => e.kind));
  if (!folder) {
    if (v.effects.some((e) => e.side === "debuff")) folder = "control";
    else if (v.effects.length) folder = "defensive";
    else if (kinds.has("gain")) folder = "time";
    else if (kinds.has("spell")) folder = "symbols";
    else if (kinds.has("action")) folder = "movement";
  }
  folder ??= "symbols";
  const seed = [folder, spec.actions, v.area.type, v.effects.map((e) => e.slug ?? e.selector ?? e.type).join(","), v.damages.map((d) => d.type).join(","), [...kinds].join(",")].join("|");
  return { folder, seed };
}
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
const cache = new Map();

async function listDir(dir) {
  if (cache.has(dir)) return cache.get(dir);
  const FP = foundry.applications.apps?.FilePicker?.implementation ?? FilePicker;
  const browse = async (t) => { try { return await FP.browse("public", t); } catch { return await FP.browse("data", t); } };
  const r = await browse(dir);
  const out = { dirs: [...r.dirs], files: r.files.filter((f) => /\.(webp|png|jpg|jpeg|svg|avif)$/i.test(f)).sort() };
  cache.set(dir, out);
  return out;
}

export async function pickIcon(spec) {
  const { folder, seed } = iconKey(spec);
  try {
    const top = await listDir("icons/magic");
    const dir = top.dirs.find((d) => d.split("/").pop() === folder) ?? top.dirs.find((d) => d.split("/").pop() === "symbols");
    if (!dir) return null;
    let { files, dirs } = await listDir(dir);
    for (const d of dirs.slice(0, 12)) files = files.concat((await listDir(d)).files);
    files = [...new Set(files)].sort();
    return files.length ? files[hash(seed) % files.length] : null;
  } catch (e) { console.warn("pf2e-action-forge | 아이콘 자동 선택 실패", e); return null; }
}
