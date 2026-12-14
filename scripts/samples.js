/** 샘플 액션 17종: 모듈의 선택 요소만으로 만든 시험용 액션 (GM 이 한 번에 생성) */
import { defaultSpec, newEffect, newResult, normalize } from "./spec.js";

const RAISE_SHIELD = "Compendium.pf2e.actionspf2e.Item.xjGwis0uaC2305pm";
const mk = (name, actions, img, text, { freq = [1, 1, "minute"], traits = [], manipulate = false, map = "normal", effects = [], trigger = null } = {}) => {
  const s = defaultSpec();
  Object.assign(s, { name, actions, img, imgAuto: false, traits, manipulate, mapMode: map, effects, author: { description: text } });
  s.frequency = { on: true, max: freq[0], span: freq[1], unit: freq[2] };
  if (trigger) s.trigger = { ...s.trigger, on: true, ...trigger };
  return s;
};
const eff = (kind, patch = {}) => { const e = newEffect(kind); for (const [k, v] of Object.entries(patch)) e[k] = typeof v === "object" && !Array.isArray(v) && e[k] && typeof e[k] === "object" ? { ...e[k], ...v } : v; return e; };
const res = (type, when, patch = {}) => Object.assign(newResult(type, when), patch);
const atk = (patch = {}, top = {}) => eff("attack", { ...top, attack: patch });

export function sampleSpecs() {
  const list = [];
  // 1
  list.push(mk("무기 변경", "free", "icons/svg/combat.svg", "들고 있는 무기를 집어넣고, 이 능력을 부여한 무기를 꺼내 든다.", { freq: [1, 10, "minute"], manipulate: true, effects: [eff("equip")] }));
  // 2
  list.push(mk("넘어뜨려 베기", "1", "icons/svg/net.svg", "운동(Athletics)으로 넘어뜨리기를 시도하고, 성공하면 Strike 를 한다. 두 행동 동안 MAP 은 오르지 않고, 둘 다 끝난 뒤에 함께 센다.", {
    traits: ["attack"], map: "deferred",
    effects: [eff("skill", { skill: { stat: "athletics", vs: "reflex", result: "prone", map: true, range: "adjacent" } }), atk({ mode: "single" }, { req: "hit" })]
  }));
  // 3
  list.push(mk("행동 폭증", "free", "icons/svg/lightning.svg", "즉시 Strike 에만 쓸 수 있는 행동 1개를 얻는다. 공격을 유발하는 2행동 이상의 능력의 일부로 사용할 수 있다. 가속(quickened)과는 다르다.", {
    effects: [eff("gain", { gain: { n: 1, restrict: "strike" } })]
  }));
  // 4
  list.push(mk("표식", "1", "icons/svg/target.svg", "30피트 이내의 적 하나를 표식으로 지정한다(판정 없음). 표식 대상에게 주는 무기 피해에 같은 유형의 1d4 피해가 추가된다. 1분 동안 지속된다.", {
    freq: [1, 10, "minute"], effects: [eff("mark", { mark: { range: "30", dice: 1, die: 4, dur: "m1" } })]
  }));
  // 5
  list.push(mk("휩쓸기", "2", "icons/svg/explosion.svg", "공격 굴림 한 번을 인접한 모든 적에게 각각 적용한다. 명중한 적들에게 피해를 나누어 준다.", {
    traits: ["attack"], effects: [atk({ mode: "sweep", range: "adjacent" })]
  }));
  // 6
  const guardBuff = eff("target", { who: "self", check: { kind: "none" } });
  guardBuff.results = [res("bonus", "auto", { selector: "ac", value: 2, btype: "circumstance", dur: "t1" })];
  list.push(mk("견제", "1", "icons/svg/shield.svg", "사정거리 안의 적에게 Strike 를 한 뒤, 다음 자신의 턴 시작까지 AC 에 +2 상황 보너스를 받는다.", {
    traits: ["attack"], effects: [atk({ mode: "single" }), guardBuff]
  }));
  // 7
  list.push(mk("히트 앤 런", "1", "icons/svg/wing.svg", "-2 상황 페널티를 받고 Strike 를 한 뒤, 어떤 이동 유형이든 이동 속도만큼 이동한다.", {
    traits: ["attack", "move"], effects: [atk({ mode: "single", mod: -2 }), eff("move", { move: { frac: "full", leap: false, wait: true } })]
  }));
  // 8
  list.push(mk("마구잡이", "2", "icons/svg/daze.svg", "서로 다른 적 최대 3명에게 각각 공격한다. MAP 은 모든 공격이 끝난 뒤에 계산한다.", {
    traits: ["attack"], map: "deferred", effects: [atk({ mode: "multi", count: 3 })]
  }));
  // 9
  list.push(mk("수적천석", "2", "icons/svg/upgrade.svg", "한 적을 5번 공격해 가장 높은 굴림 하나만 명중으로 취급하고 피해는 한 번만 굴린다. 이후 MAP 을 모두 적용한다.", {
    traits: ["attack"], map: "deferred", effects: [atk({ mode: "best", count: 5 })]
  }));
  // 10
  list.push(mk("런 앤 히트", "1", "icons/svg/downgrade.svg", "어떤 이동 유형이든 이동 속도의 절반만큼 이동한 뒤, Strike 를 한 번 한다.", {
    traits: ["attack", "move"], effects: [eff("move", { move: { frac: "half", leap: false, wait: true } }), atk({ mode: "single" })]
  }));
  // 11
  list.push(mk("리프 어택", "2", "icons/svg/wing.svg", "도움닫기 없이 도약(Leap)한 뒤 Strike 를 한다. 명중하면 무기 피해 주사위를 하나 더 굴려 더한다.", {
    traits: ["attack", "move"], effects: [eff("move", { move: { frac: "full", leap: true, wait: true } }), atk({ mode: "single", bonusDie: true })]
  }));
  // 12
  list.push(mk("꿰뚫기", "2", "icons/svg/aura.svg", "Strike 를 한 뒤, 자신에게서 대상 방향으로 15피트 직선을 놓는다. 선 안의 생물 중 AC 가 공격 굴림 총합보다 낮은 모두에게 피해를 준다.", {
    traits: ["attack"], effects: [atk({ mode: "pierce", lineLen: 15 })]
  }));
  // 13
  const slam = eff("target", { who: "prev", check: { kind: "save", save: "fortitude", basic: false, dc: { mode: "auto", value: 20 } } });
  slam.results = [res("condition", "failureplus", { slug: "prone", value: 1, dur: "perm" })];
  list.push(mk("내려찍기", "1", "icons/svg/blood.svg", "Strike 를 한 뒤, 대상에게 강인(Fortitude) 내성을 요구한다. 실패하면 넘어진다.", {
    traits: ["attack"], effects: [atk({ mode: "single" }), slam]
  }));
  // 14
  const shove = eff("target", { who: "prev", check: { kind: "save", save: "fortitude", basic: false, dc: { mode: "auto", value: 20 } } });
  shove.results = [res("push", "failureplus", { dist: 10 })];
  list.push(mk("밀치기", "1", "icons/svg/combat.svg", "Strike 를 한 뒤, 대상에게 강인 내성을 요구한다. 실패하면 공격자에게서 멀어지는 방향으로 10피트 밀려난다.", {
    traits: ["attack"], effects: [atk({ mode: "single" }), shove]
  }));
  // 15
  list.push(mk("반격", "reaction", "icons/svg/sword.svg", "공격에 맞았을 때, 공격자에게 MAP 을 적용하여 Strike 를 한다.", {
    traits: ["attack"], effects: [atk({ mode: "single" })], trigger: { kind: "hit", subject: "self", range: "adjacent", hitResult: "hit" }
  }));
  // 16
  list.push(mk("수호", "2", "icons/svg/mage-shield.svg", "방패를 들어 올린 뒤, 자신에게서 나란한 15피트 원뿔 두 개를 놓는다. 한쪽 원뿔 안의 존재가 피해를 줄 때, 다른 쪽 원뿔 안의 아군을 대신해 반응 없이 방패 막기를 할 수 있다. 다음 자신의 턴 시작까지 유지된다.", {
    effects: [eff("action", { action: { uuid: RAISE_SHIELD, name: "Raise a Shield", img: "systems/pf2e/icons/actions/raise-a-shield.webp", slug: "raise-a-shield" } }), eff("guard", { guard: { len: 15, count: 2, dur: "t1" } })]
  }));
  // 17
  const rampage = eff("area", { who: "enemy", area: { shape: "cone", size: 15, width: 5, origin: "self" }, check: { kind: "save", save: "fortitude", basic: false, dc: { mode: "auto", value: 20 }, count: 1 }, choose: 1 });
  rampage.results = [
    res("condition", "failureplus", { slug: "slowed", value: 1, dur: "r1", choice: true }),
    res("condition", "failureplus", { slug: "prone", value: 1, dur: "perm", choice: true }),
    res("damage", "failureplus", { dice: 2, die: 6, flat: 0, dtype: "bludgeoning", choice: true }),
    res("push", "failureplus", { dist: 5, choice: true })
  ];
  list.push(mk("난동", "2", "icons/svg/skull.svg", "자신에게서 15피트 원뿔 범위의 모든 대상이 강인 내성을 굴린다. 실패한 대상마다 느려짐 1 또는 넘어짐을 주거나, 피해를 주거나, 5피트 밀어낼 수 있다(사용자가 대상별로 하나를 고른다).", {
    effects: [rampage]
  }));
  return list.map((s) => normalize(s));
}

/** 세계 아이템으로 생성 (GM). 이미 같은 이름의 샘플이 있으면 건너뜀 */
export async function createSamples() {
  if (!game.user.isGM) return ui.notifications.warn(game.i18n.localize("AF.samples.gmOnly"));
  const { request } = await import("./store.js");
  const { MODULE_ID } = await import("./constants.js");
  let made = 0, skipped = 0;
  for (const spec of sampleSpecs()) {
    if (game.items.some((i) => i.name === spec.name && i.getFlag(MODULE_ID, "spec"))) { skipped++; continue; }
    await request("gmCreate", { spec });
    made++;
  }
  ui.notifications.info(game.i18n.format("AF.samples.done", { made, skipped }));
}
