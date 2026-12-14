// JB2A 이펙트 목록(effects.js)에서 모듈용 압축 데이터(scripts/vfx-data.js)를 생성한다.
// 사용법: dev/effects-source.mjs 를 새 effects.js 로 교체 후 `node dev/gen-vfx.mjs`
import { Effects } from "./effects-source.mjs";
import { writeFileSync } from "node:fs";
const BASE = "modules/jb2a_patreon/Library/";
const rows = [];
for (const f of Object.values(Effects)) for (const e of f.effects) {
  if (!e.file.startsWith(BASE) || !e.file.endsWith(".webm")) continue;
  const rel = e.file.slice(BASE.length, -5);
  rows.push([rel, e.scale?.x ?? 1, e.anchor?.x ?? 0.5, e.anchor?.y ?? 0.5, e.angle ?? 0]);
}
const out = `/** 자동 생성 파일 (dev/gen-vfx.mjs). JB2A Patreon 이펙트 목록: [상대경로(확장자 제외), 배율, 기준점x, 기준점y, 각도] */
export const VFX_BASE = ${JSON.stringify(BASE)};
export const VFX_EXT = ".webm";
export const VFX_DATA = [
${rows.map((r) => "  " + JSON.stringify(r)).join(",\n")}
];
`;
writeFileSync(new URL("../scripts/vfx-data.js", import.meta.url), out);
console.log(rows.length, "entries,", out.length, "bytes");
