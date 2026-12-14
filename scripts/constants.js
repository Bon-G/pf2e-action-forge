/** 상수 / 선택지 모음 */
export const MODULE_ID = "pf2e-action-forge";
export const SPELL_FORGE_ID = "pf2e-spell-forge";

/** 활성화(액션 수): 1~3, 다양함(1~3), 반응, 자유행동 */
export const ACTION_KEYS = ["1", "2", "3", "var", "reaction", "free"];
export const RANGES = ["adjacent", "15", "30", "60", "sight"];
export const RANGE_FT = { adjacent: 5, "15": 15, "30": 30, "60": 60, sight: Infinity };
export const WHO = ["enemy", "ally", "self", "any"];
/** 대상 효과에서 쓰는 확장 목록: 앞 단계(공격/판정)의 대상 */
export const WHO_EXT = [...WHO, "prev"];
export const AREA_SHAPES = ["burst", "cone", "line", "emanation"];
export const SAVES = ["fortitude", "reflex", "will"];
export const DIE = [4, 6, 8, 10, 12];
export const DAMAGE_TYPES = [
  "acid", "bludgeoning", "cold", "electricity", "fire", "force", "mental", "piercing", "poison", "slashing", "sonic", "vitality", "void", "spirit"
];
export const DC_MODES = ["class", "key", "auto", "spell", "higher", "fixed"];
export const CHECK_KINDS = ["none", "strike", "save"];

/** 사용 빈도 단위 (초 환산) */
export const FREQ_UNITS = { turn: 6, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 };

/** 기본 트레잇 / 선택 트레잇 */
export const BASIC_TRAITS = ["concentrate", "manipulate"];
export const EXTRA_TRAITS = [
  "attack", "flourish", "press", "open", "move", "auditory", "visual", "emotion", "fear", "mental", "incapacitation", "healing",
  "light", "darkness", "death", "morph", "polymorph", "fortune", "misfortune", "magical", "arcane", "divine", "occult", "primal",
  "illusion", "enchantment", "evocation", "necromancy", "transmutation", "abjuration", "divination", "conjuration",
  "fire", "cold", "electricity", "acid", "sonic", "poison", "force", "vitality", "void", "spirit"
];

/** 결과(효과) 종류 */
export const RESULT_TYPES = ["damage", "healing", "condition", "bonus", "penalty", "fortune", "misfortune", "tempHP", "push"];
export const BONUS_TYPES = ["status", "circumstance", "item"];
/** 적용 조건 */
export const WHEN_SAVE = ["auto", "critsuccess", "success", "successplus", "failure", "failureplus", "critfailure", "basic"];
export const WHEN_STRIKE = ["auto", "hit", "crit", "miss"];

/** 조건(상태) */
export const CONDITIONS = {
  blinded: false, clumsy: true, concealed: false, confused: false, controlled: false, dazzled: false, deafened: false, drained: true,
  encumbered: false, enfeebled: true, fascinated: false, fatigued: false, fleeing: false, frightened: true, grabbed: false,
  immobilized: false, invisible: false, "off-guard": false, paralyzed: false, petrified: false, prone: false, quickened: false,
  restrained: false, sickened: true, slowed: true, stunned: true, stupefied: true, unconscious: false, hidden: false, observed: false
};
export const SELECTORS = {
  ac: "ac", "saving-throw": "saving-throw", fortitude: "fortitude", reflex: "reflex", will: "will", "attack-roll": "attack-roll",
  damage: "damage", perception: "perception", "skill-check": "skill-check", initiative: "initiative", speed: "land-speed"
};
export const ROLL_SELECTORS = ["attack-roll", "saving-throw", "skill-check", "perception", "initiative", "damage"];

/** 효과 지속시간 (value: 수, unit: PF2e 단위) */
export const DURS = {
  r1: { value: 1, unit: "rounds" }, r2: { value: 2, unit: "rounds" }, r3: { value: 3, unit: "rounds" }, r5: { value: 5, unit: "rounds" },
  m1: { value: 1, unit: "minutes" }, m10: { value: 10, unit: "minutes" }, h1: { value: 1, unit: "hours" }, h8: { value: 8, unit: "hours" },
  d1: { value: 1, unit: "days" }, perm: { value: -1, unit: "unlimited" },
  /** 자신의 다음 턴 시작까지 */
  t1: { value: 1, unit: "rounds", expiry: "turn-start" }
};

/** 요구 사항 */
export const REQ_KINDS = ["item", "owns"];
export const ITEM_TYPES = ["any", "weapon", "armor", "shield", "equipment"];
export const ITEM_USAGES = ["any", "worn", "held1", "held2"];
export const WEAPON_RANGES = ["any", "melee", "ranged"];
export const OWN_KINDS = ["feat", "action"];

/** 트리거 */
export const TRIGGER_KINDS = ["hit", "attacked", "act", "save", "cast"];
export const TRIGGER_SUBJECTS = ["self", "ally", "enemy"];
export const TRIGGER_TRAITS = ["move", "manipulate", "concentrate", "attack", "auditory", "visual", "flourish", "open"];
export const SAVE_RESULTS = ["any", "critsuccess", "success", "failure", "critfailure"];
export const HIT_RESULTS = ["hit", "crit"];

/** 효과 종류 */
export const EFFECT_KINDS = ["target", "area", "action", "spell", "gain", "attack", "skill", "move", "mark", "equip", "guard"];
/** 공격 방식: 단일 / 서로 다른 여러 대상 / 한 대상 여러 번 중 최고값 / 인접 전체 한 번 굴림 / 관통(직선) */
export const ATTACK_MODES = ["single", "multi", "best", "sweep", "pierce"];
export const ATTACK_RANGES = ["weapon", "adjacent", "15", "30", "60"];
/** 다중 공격 페널티(MAP) 계산: 순서대로 / 모두 끝난 뒤 한꺼번에 / 적용 안 함 */
export const MAP_MODES = ["normal", "deferred", "none"];
export const SKILL_STATS = ["athletics", "acrobatics", "deception", "intimidation", "thievery"];
export const SKILL_VS = ["ac", "fortitude", "reflex", "will", "perception"];
export const SKILL_RESULTS = ["none", "prone"];
export const MOVE_FRACS = ["full", "half"];
export const AREA_ORIGINS = ["cursor", "self"];
export const REQ_PREV = ["any", "hit"];

/** 기본 액션들의 소모 액션 수 (액션 탭의 기본 액션 인식용) */
export const BASIC_ACTION_COST = {
  grapple: 1, trip: 1, disarm: 1, shove: 1, escape: 1, demoralize: 1, feint: 1, seek: 1, "sense-motive": 1, hide: 1, sneak: 1, balance: 1,
  "tumble-through": 1, "high-jump": 2, "long-jump": 2, climb: 1, swim: 1, "force-open": 1, "create-a-diversion": 1, "bon-mot": 1, request: 1,
  "administer-first-aid": 2, "recall-knowledge": 1, "maneuver-in-flight": 1, "arrest-a-fall": "reaction", aid: "reaction", "raise-a-shield": 1,
  "take-cover": 1, "point-out": 1, "palm-an-object": 1, "steal": 1, "pick-a-lock": 2, "disable-a-device": 2, "affix-a-talisman": 1, "squeeze": 1,
  "stand": 1, stride: 1, step: 1, crawl: 1, "drop-prone": 1, interact: 1, ready: 2, release: "free", "sustain": 1, dismiss: 1, "avert-gaze": 1
};
