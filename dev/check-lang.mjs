// 코드에서 쓰는 번역 키가 lang/ko.json 에 있는지 검사
import { readFileSync, readdirSync } from "node:fs";
const lang = JSON.parse(readFileSync(new URL("../lang/ko.json", import.meta.url))).AF;
const get = (k) => k.split(".").reduce((o, p) => (o == null ? o : o[p]), lang);
let bad = 0;
for (const f of readdirSync(new URL("../scripts/", import.meta.url))) {
  if (!f.endsWith(".js") || f === "vfx-data.js") continue;
  const src = readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
  for (const m of src.matchAll(/\b[LF]\("([a-zA-Z0-9_.]+)"/g)) if (get(m[1]) === undefined) { console.log("MISSING", f, m[1]); bad++; }
}
// 동적 키 샘플 검사
const dyn = { act: ["1","2","3","var","reaction","free"], freq: ["turn","minute","hour","day","week","month","year"], range: ["adjacent","15","30","60","sight"], who: ["enemy","ally","self","any"], shape: ["burst","cone","line","emanation"],
  dur: ["r1","r2","r3","r5","m1","m10","h1","h8","d1","perm"], when: ["auto","basic","critsuccess","success","successplus","failure","failureplus","critfailure","hit","crit","miss"], degree: ["0","1","2","3"],
  dmg: ["acid","bludgeoning","cold","electricity","fire","force","mental","piercing","poison","slashing","sonic","vitality","void","spirit"], sel: ["ac","saving-throw","fortitude","reflex","will","attack-roll","damage","perception","skill-check","initiative","speed"],
  resType: ["damage","healing","condition","bonus","penalty","fortune","misfortune","tempHP"], effKind: ["target","area","action","spell","gain"], trigKind: ["hit","attacked","act","save","cast"],
  tracker: ["stride","step","crawl"], rem: ["strike","stride","step"], vfxRole: ["cast","main","buff","debuff"], itemType: ["any","weapon","armor","shield","equipment"], usage: ["any","worn","held1","held2"], weaponRange: ["any","melee","ranged"],
  saveResult: ["any","critsuccess","success","failure","critfailure"], hitResult: ["hit","crit"], subject: ["self","ally","enemy"], status: ["pending","approved","rejected"], output: ["action","consumable"], own: ["feat","action"], reqKind: ["item","owns"], btype: ["status","circumstance","item"], dcMode: ["auto","class","spell","fixed"], check: ["none","strike","save"] };
for (const [p, ks] of Object.entries(dyn)) for (const k of ks) if (get(`${p}.${k}`) === undefined) { console.log("MISSING dyn", p, k); bad++; }
import("../scripts/constants.js").then((c) => {
  for (const k of Object.keys(c.CONDITIONS)) if (get(`cond.${k}`) === undefined) { console.log("MISSING cond", k); bad++; }
  for (const k of c.EXTRA_TRAITS) if (get(`trait.${k}`) === undefined) { console.log("MISSING trait", k); bad++; }
  for (const k of c.TRIGGER_TRAITS) if (get(`trait.${k}`) === undefined) { console.log("MISSING trait", k); bad++; }
  for (const s of ["secBasic","secActivate","secFreq","secReq","secTrigger","secEffects","secVfx","secAuthor"]) if (get(`ui.${s}`) === undefined) { console.log("MISSING ui", s); bad++; }
  console.log(bad ? `${bad} missing` : "lang OK");
});
