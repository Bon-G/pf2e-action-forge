import assert from "node:assert/strict";
import { computeBase, pack, parseReminders, applyMove } from "../scripts/tracklogic.js";

assert.equal(computeBase({}).base, 3);
assert.equal(computeBase({ quickened: true }).base, 4);
assert.equal(computeBase({ slowed: 1 }).base, 2);
assert.equal(computeBase({ quickened: true, slowed: 2, stunned: 1 }).base, 1);
assert.equal(computeBase({ stunned: 5 }).base, 0);
assert.equal(computeBase({ incapacitated: true }).blocked, true);

const p = pack([{ cost: 2 }, { cost: 1 }, { cost: 1 }, { cost: 1 }], 3);
assert.equal(p.slots.length, 2); assert.equal(p.over.length, 2);
assert.equal(pack([{ cost: 1 }], 0).over.length, 1);

const r1 = parseReminders("<p>Make a Strike. If it hits, do more.</p>");
assert.deepEqual(r1, [{ type: "strike", count: 1 }]);
assert.deepEqual(parseReminders("You Make two Strikes against the same foe."), [{ type: "strike", count: 2 }]);
assert.deepEqual(parseReminders("<p>대상에게 두 번 공격을 하세요.</p>"), [{ type: "strike", count: 2 }]);
assert.deepEqual(parseReminders("<p>대상을 공격한다.</p>"), [{ type: "strike", count: 1 }]);
assert.deepEqual(parseReminders("<p>두 번의 근접 공격을 가합니다.</p>"), [{ type: "strike", count: 2 }]);
assert.deepEqual(parseReminders("<p>적에게 공격을 가하세요.</p>"), [{ type: "strike", count: 1 }]);
assert.deepEqual(parseReminders("<p>공격 굴림에 +1 상황 보너스를 받습니다.</p>"), []);
assert.deepEqual(parseReminders("You Stride up to your Speed. Then Step."), [{ type: "stride", count: 1 }, { type: "step", count: 1 }]);
assert.deepEqual(parseReminders("이동 속도가 10피트 증가합니다."), []);
assert.deepEqual(parseReminders("신중한 발걸음을 할 수 있습니다."), [{ type: "step", count: 1 }]);
assert.deepEqual(parseReminders("Nothing relevant here."), []);

let n = 0; const id = () => `e${n++}`;
const S = (x, y) => ({ x, y });
const st = { entries: [], chain: [], reminders: [], startPos: S(0, 0) };
// 15피트 이동, 속도 25 → 1칸
let o = applyMove(st, { dist: 15, speed: 25, gridDist: 5, prone: false, from: S(0, 0), to: S(300, 0), id });
assert.equal(o.kind, "stride"); assert.equal(st.entries.length, 1);
// 10피트 더 → 같은 칸에 합쳐짐 (15+10=25)
applyMove(st, { dist: 10, speed: 25, gridDist: 5, prone: false, from: S(300, 0), to: S(500, 0), id });
assert.equal(st.entries.length, 1);
// 5피트 → step 새 칸
o = applyMove(st, { dist: 5, speed: 25, gridDist: 5, prone: false, from: S(500, 0), to: S(600, 0), id });
assert.equal(o.kind, "step"); assert.equal(st.entries.length, 2);
// 시작 위치로 복귀 → 모든 이동 제거
o = applyMove(st, { dist: 30, speed: 25, gridDist: 5, prone: false, from: S(600, 0), to: S(0, 0), id });
assert.equal(o.removed, true); assert.equal(st.entries.length, 0); assert.equal(st.chain.length, 0);
// 50피트 → 속도 25 두 칸
applyMove(st, { dist: 50, speed: 25, gridDist: 5, prone: false, from: S(0, 0), to: S(1000, 0), id });
assert.equal(st.entries.length, 2);
// 엎드림 10피트 → 기어가기 2칸
const st2 = { entries: [], chain: [], reminders: [], startPos: S(0, 0) };
o = applyMove(st2, { dist: 10, speed: 25, gridDist: 5, prone: true, from: S(0, 0), to: S(200, 0), id });
assert.equal(o.kind, "crawl"); assert.equal(st2.entries.length, 2);
// 이동 리마인더가 있으면 속도 만큼 무료
const st3 = { entries: [], chain: [], reminders: [{ type: "stride", count: 1 }], startPos: S(0, 0) };
o = applyMove(st3, { dist: 25, speed: 25, gridDist: 5, prone: false, from: S(0, 0), to: S(500, 0), id });
assert.equal(o.free, true); assert.equal(st3.entries.length, 0); assert.equal(st3.reminders.length, 0);
// 한 칸 이동(5ft) + step 리마인더
const st4 = { entries: [], chain: [], reminders: [{ type: "step", count: 1 }], startPos: S(0, 0) };
applyMove(st4, { dist: 5, speed: 25, gridDist: 5, prone: false, from: S(0, 0), to: S(100, 0), id });
assert.equal(st4.entries.length, 0);
console.log("track logic OK");
