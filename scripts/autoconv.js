/** 모든 아이템의 '활성화' 문단을 읽어 이 모듈의 액션 사양으로 변환 (Foundry 비의존 순수 로직) */
import { defaultSpec, newEffect, newResult, normalize } from "./spec.js";
import { SAVES } from "./constants.js";
import { parseReminders } from "./tracklogic.js";

const HEAD = "(?:Activate|Activation|활성화|발동)";
const L_FREQ = "(?:Frequency|사용 빈도|발동 빈도|빈도)", L_REQ = "(?:Requirements?|요구 ?사항)", L_TRIG = "(?:Trigger|발동 조건|트리거)", L_EFF = "(?:Effect|효과)";
const GLYPH = { 1: "1", a: "1", A: "1", 2: "2", d: "2", D: "2", 3: "3", t: "3", T: "3", f: "free", F: "free", r: "reaction", R: "reaction" };
const stripTags = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const NUMW = { once: 1, twice: 2, one: 1, two: 2, three: 3, four: 4, five: 5, 한: 1, 두: 2, 세: 3 };
const UNIT_EN = { round: "turn", turn: "turn", minute: "minute", minutes: "minute", hour: "hour", hours: "hour", day: "day", week: "week", month: "month", year: "year" };
const UNIT_KO = { 라운드: "turn", 턴: "turn", 분: "minute", 시간: "hour", 일: "day", 하루: "day", 주: "week", 달: "month", 개월: "month", 년: "year" };

export function parseFrequency(text) {
  const t = stripTags(text).toLowerCase();
  let m = t.match(/(once|twice|one|two|three|four|five|\d+)(?:\s+times?)?\s+(?:per|each|every)\s+(?:(\d+)\s+)?(round|turn|minutes?|hours?|day|week|month|year)/);
  if (m) return { on: true, max: NUMW[m[1]] ?? (Number(m[1]) || 1), span: Number(m[2]) || 1, unit: UNIT_EN[m[3]] };
  m = t.match(/(?:once|twice) a (day|week|month|year|round|minute|hour)/);
  if (m) return { on: true, max: t.includes("twice") ? 2 : 1, span: 1, unit: UNIT_EN[m[1]] };
  m = stripTags(text).match(/(?:(\d+)\s*)?(하루|일|시간|분|주|달|개월|년|라운드|턴)(?:에|마다|당)?\s*(한|두|세|\d+)\s*(?:번|회)/);
  if (m) return { on: true, max: NUMW[m[3]] ?? (Number(m[3]) || 1), span: Number(m[1]) || 1, unit: UNIT_KO[m[2]] };
  return null;
}

/** 효과 문단의 인라인 enricher → 구조화된 효과 */
function parseEffects(raw) {
  const out = [];
  const tpl = raw.match(/@Template\[([^\]]+)\]/i);
  const chk = raw.match(/@Check\[([^\]]+)\]/i);
  const dmgs = [...raw.matchAll(/@Damage\[((?:[^\[\]]|\[[^\]]*\])*)\]/gi)];
  const results = [];
  for (const d of dmgs) {
    for (const part of d[1].split(/,(?![^\[]*\])/)) {
      const m = part.match(/\(?(\d+)d(\d+)(?:\s*\+\s*(\d+))?\)?\s*\[([^\]]*)\]/i);
      if (!m) continue;
      const tags = m[4].split(",").map((x) => x.trim().toLowerCase());
      const isHeal = tags.includes("healing");
      const type = tags.find((x) => !["persistent", "splash", "healing", "precision"].includes(x)) ?? "bludgeoning";
      if (isHeal) results.push({ type: "healing", dice: Number(m[1]), die: Number(m[2]), flat: Number(m[3]) || 0 });
      else results.push({ type: "damage", dice: Number(m[1]), die: Number(m[2]), flat: Number(m[3]) || 0, dtype: type, persistent: tags.includes("persistent") });
    }
  }
  let save = null, basic = false, dc = null;
  if (chk) {
    const parts = chk[1].split("|").map((x) => x.trim());
    const ty = parts.map((p) => p.replace(/^type:/i, "").toLowerCase()).find((p) => SAVES.includes(p));
    if (ty) { save = ty; basic = parts.some((p) => /^basic(:true)?$/i.test(p)); const d = parts.find((p) => /^dc:\d+/i.test(p)); dc = d ? Number(d.split(":")[1]) : null; }
  }
  // 주문 시전: "N등급 @UUID[...주문]{이름}을 시전" 형태
  for (const m of raw.matchAll(/@UUID\[([^\]]+)\](?:\{([^}]*)\})?/g)) {
    if (!/\.[^.]*spell[^.]*\./i.test(m[1]) && !/Spell/i.test(m[1])) continue;
    const before = stripTags(raw.slice(Math.max(0, m.index - 60), m.index));
    const after = stripTags(raw.slice(m.index + m[0].length, m.index + m[0].length + 60));
    if (!/시전|cast/i.test(`${before} ${after}`)) continue;
    const rk = after.slice(0, 30).match(/(\d+)\s*등급|rank\s*(\d+)|(\d+)(?:st|nd|rd|th)[- ]rank/i) ?? before.slice(-30).match(/(\d+)\s*등급|rank\s*(\d+)|(\d+)(?:st|nd|rd|th)[- ]rank/i);
    const se = newEffect("spell");
    se.spell = { uuid: m[1], name: m[2] ?? "", img: "", rank: rk ? Number(rk[1] ?? rk[2] ?? rk[3]) || 0 : 0 };
    out.push(se);
  }
  if (!results.length && !tpl && !save) return out;
  const area = !!tpl;
  const e = newEffect(area ? "area" : "target");
  e.who = "any";
  e.results = [];
  if (area) {
    const sp = Object.fromEntries(tpl[1].split("|").map((p) => p.split(":").map((x) => x.trim())));
    e.area = { shape: ["burst", "cone", "line", "emanation"].includes(sp.type) ? sp.type : "burst", size: Number(sp.distance) || 20, width: Number(sp.width) || 5 };
  }
  if (save) e.check = { kind: "save", save, basic, dc: dc ? { mode: "fixed", value: dc } : { mode: "auto", value: 20 }, count: 1 };
  else e.check = { kind: "none", save: "reflex", basic: false, dc: { mode: "auto", value: 20 }, count: 1 };
  if (!save) e.who = "any";
  for (const r of results) {
    const res = newResult(r.type);
    Object.assign(res, r);
    res.when = save ? (basic ? "basic" : "failure") : "auto";
    e.results.push(res);
  }
  out.push(e);
  return out;
}

function cleanSegment(html) {
  return String(html).replace(/<span class="action-glyph">[^<]*<\/span>/g, "").trim();
}

/** 설명 HTML → [{spec, hashKey}] */
export function parseActivations(html, { name = "", img = "icons/svg/aura.svg" } = {}) {
  let h = String(html ?? "").replace(/<section class="af-grant"[\s\S]*?<\/section>/g, "");
  // 제목은 '활성화' / '활성화—이름' 처럼 키워드 단독 또는 구분 기호 뒤 이름만 허용 ('발동 빈도' 등은 제외)
  const heads = [...h.matchAll(new RegExp(`<strong>\\s*${HEAD}\\s*(?:[—–\\-:·]\\s*([^<]*?))?\\s*</strong>`, "gi"))];
  const STOP = /<strong>\s*(?:Craft Requirements|제작 요구 ?사항|Access|접근)/i;
  const specs = [];
  // 룬 설명 구간(<details data-af-rune>) : 안에 있는 활성화는 구간 끝에서 끊고, 이름 기본값은 룬 이름
  const runeRanges = [...h.matchAll(/<details class="af-rune" data-af-rune="([^"]*)">[\s\S]*?<\/details>/g)].map((x) => ({ a: x.index, b: x.index + x[0].length, name: x[1] }));
  heads.forEach((m, i) => {
    const start = m.index;
    let end = i + 1 < heads.length ? heads[i + 1].index : h.length;
    const inRune = runeRanges.find((r) => start > r.a && start < r.b);
    if (inRune) end = Math.min(end, inRune.b - "</details>".length);
    const rest = h.slice(start, end);
    const st = rest.search(STOP);
    if (st > 0) end = start + st;
    const seg = h.slice(start, end);
    const after = seg.slice(m[0].length);
    // 활성화 문단(첫 </p>까지)에 행동 수가 있어야 인식
    const pEnd = seg.indexOf("</p>");
    const para = pEnd > 0 ? seg.slice(0, pEnd) : seg;
    const g1 = para.match(/<span class="action-glyph">\s*([^<]*?)\s*<\/span>(?:\s*(?:to|or|~|-|–|또는|에서)\s*<span class="action-glyph">\s*([^<]*?)\s*<\/span>)?/);
    let actions = null, castUuid = null;
    if (g1) {
      actions = GLYPH[g1[1]] ?? (/^[123]$/.test(g1[1]) ? g1[1] : null);
      if (g1[2]) actions = "var";
      else if (/^(\d)\s*(?:to|-|~|–|or)\s*(\d)$/i.test(g1[1])) actions = "var";
    } else {
      // 행동 수가 없고 '주문 시전'인 활성화: 해당 주문의 시전 행동 수를 따른다
      const sp = parseEffects(seg.slice(m[0].length)).find((x) => x.kind === "spell");
      if (sp && /Cast a Spell|Cast Spell|주문 ?시전|주문을 ?시전|시전/i.test(stripTags(para))) { actions = "1"; castUuid = sp.spell.uuid; }
    }
    if (!actions) return;
    // 이름
    let nm = (m[1] ?? "").trim();
    if (!nm) { const n2 = after.match(/^\s*[—–\-:]\s*([^<\[(;]+?)\s*(?=<|\(|;|$)/); if (n2) nm = n2[1].trim(); }
    const head = para;
    // 트레잇
    const tr = stripTags(head).match(/\(([^)]*)\)/);
    const tl = (tr?.[1] ?? "").toLowerCase();
    const concentrate = /concentrate|집중/.test(tl), manipulate = /manipulate|조작/.test(tl);
    // 항목
    const field = (label) => { const mm = seg.match(new RegExp(`<strong>\\s*${label}\\s*</strong>\\s*([\\s\\S]*?)(?=;\\s*<strong>|<strong>|</p>|<hr|$)`, "i")); return mm ? mm[1] : null; };
    const freq = parseFrequency(field(L_FREQ) ?? "");
    const effRaw = (() => { const mm = seg.match(new RegExp(`<strong>\\s*${L_EFF}\\s*</strong>([\\s\\S]*)$`, "i")); return mm ? mm[1] : after; })();
    const s = defaultSpec();
    s.name = nm ? (nm.length > 40 ? nm.slice(0, 40) : nm) : (inRune?.name ? `${name ? `${name}: ` : ""}${inRune.name}`.slice(0, 40) : name);
    s.img = img; s.imgAuto = false;
    s.actions = actions; s.concentrate = concentrate; s.manipulate = manipulate;
    if (freq?.unit) s.frequency = freq;
    s.effects = parseEffects(effRaw);
    // '공격을 가한다 / Make a Strike' (번역본 문구 포함): 다른 대상 효과가 없다면 명중 굴림 효과를 추가
    const sk = parseReminders(effRaw).find((r) => r.type === "strike");
    if (sk && !s.effects.some((x) => x.kind === "target" || x.kind === "area")) {
      const se = newEffect("target");
      se.results = [];
      se.check = { ...se.check, kind: "strike", count: Math.min(sk.count, 4) };
      s.effects.unshift(se);
    }
    s.vfx.auto = false;
    s.author = { description: "", html: cleanSegment(seg) };
    specs.push({ spec: normalize(s), seg, cast: castUuid });
  });
  return specs;
}

export function hashStr(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
