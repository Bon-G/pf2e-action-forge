/** 액션 트래커의 순수 로직 (Foundry 비의존, dev/test-track.mjs 로 검증) */
export const MOVE_KINDS = ["stride", "step", "crawl"];
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, 한: 1, 두: 2, 세: 3, 네: 4 };

/** 턴 시작 시 기본 액션 수: 3 + 가속 − 느려짐 − 기절. 행동 불능이면 0 */
export function computeBase({ quickened = false, slowed = 0, stunned = 0, incapacitated = false } = {}) {
  const lost = [];
  if (incapacitated) return { base: 0, lost: [{ reason: "incapacitated", n: 3 }], blocked: true };
  const max = 3 + (quickened ? 1 : 0);
  if (slowed) lost.push({ reason: "slowed", n: slowed });
  if (stunned) lost.push({ reason: "stunned", n: stunned });
  const loss = lost.reduce((a, b) => a + b.n, 0);
  return { base: Math.max(0, max - loss), lost, blocked: false, max };
}

/** 순서대로 칸 채우기. 넘치는 항목은 over 로 */
export function pack(entries, max) {
  const slots = [], over = [];
  let used = 0;
  for (const e of entries) {
    const c = Math.max(1, e.cost ?? 1);
    if (over.length === 0 && used + c <= max) { slots.push(e); used += c; } else over.push(e);
  }
  return { slots, over, used };
}

/* ---- 한국어 번역 패턴 (PF2e-KR 번역본 대조로 수집) ---- */
// 번역본은 Make a Strike 를 '공격을 가하다/시도하다/수행하다', '근접 공격을 한 번 수행' 등으로 옮긴다
const KO_ATK = "(?:공격|타격|강타|일격)";
const KO_DO = "(?:가하|가합|가한|가할|가해|시도|수행|하세요|하십시오|하라|하며|하고|하여|합니다|한다|할 수|취하|사용)";
const KO_NUM = "(한|두|세|네|다섯|\\d+)";
const KO_STRONG = "(?:가하|가합|가한|가할|가해|시도|수행)";
const KO_STRIKE_A = new RegExp(`${KO_ATK}(?:\\s*(?:검사|체크|굴림))?(?:을|를|으로)?\\s*(?:${KO_NUM}\\s*번\\s*)?(?:더\\s*)?${KO_STRONG}|${KO_ATK}(?:\\s*(?:검사|체크|굴림))?(?:을|를)\\s*(?:${KO_NUM}\\s*번\\s*)?${KO_DO}`);
const KO_STRIKE_B = new RegExp(`${KO_NUM}\\s*(?:번|개)(?:의|씩)?\\s*(?:[가-힣]+\\s*){0,2}${KO_ATK}`);
const KO_NOT = /간주|이동하는 동안|이동 후에도|유발하지|밀쳐|재위치|강제 이동|이동 유형|이동 종류|이동 중|이동으로 인한|이동 속도(?:가|를|는|\s*보너스|\s*페널티)|이동하지|이동할 수 없|공격하지|공격할 수 없/;
// 이동(Stride): '이동'을 수행/사용, 이동 속도만큼 전진, 이동하여/한 뒤, 대걸음·장거리 이동·스트라이드
const KO_STRIDE = [
  /['‘’"“”]\s*(?:이동|장거리 이동|대걸음|대보행)\s*['‘’"“”]/,
  /(?:대걸음|대보행|스트라이드|장거리 이동)/,
  new RegExp(`이동(?:을|를)\\s*(?:${KO_NUM}\\s*번\\s*)?${KO_DO}`),
  new RegExp(`${KO_NUM}\\s*(?:번|걸음)\\s*이동`),
  /이동\s*(?:속도|력)(?:의\s*[가-힣]+)?(?:만큼|까지)\s*(?:[가-힣]+\s*){0,2}(?:이동|전진|나아)/,
  /이동(?:하(?:여|고|며|세요|십시오|라|는|다|거나)|합니다|한다|한 뒤|한 후|할 수)/,
  /(?:한|두|세|네)\s*(?:번의\s*)?이동(?:으로|을)/,
  /이동\s*속도[^.]{0,20}(?:걸을|걷|나아|전진)/,
  /이동\s*또는\s*(?:[가-힣]+\s*){0,2}공격/
];
const KO_STEP = /\{신중한\s*발걸음\}|(?:신중(?:한|하게|함을?[^.]{0,6})\s*발걸음|스텝|소보행)(?:을|를)?\s*(?:[가-힣]{0,3}\s*)?(?:하|합|한|할|내딛|옮기|사용|취|후|뒤|또는|및|이나|,|\s*$)|발을\s*내(?:딛|디)/;

/** 문장 하나에서 {strike, stride, step} 횟수 */
export function classifySentence(s) {
  const out = { strike: 0, stride: 0, step: 0 };
  let m = s.match(/\bMake\s+(a|an|one|two|three|\d+)\b[^]*?\bStrikes?\b/);
  if (m) out.strike = NUM[m[1].toLowerCase()] ?? (Number(m[1]) || 1);
  const hangul = /[가-힣]/.test(s);
  if (!out.strike && hangul && !KO_NOT.test(s)) {
    const num = (x) => NUM[x] ?? (Number(x) || 1);
    if (/\bStrikes?\b/.test(s) && (new RegExp(KO_DO).test(s) || /번/.test(s))) { m = s.match(new RegExp(`${KO_NUM}\\s*번`)); out.strike = m ? num(m[1]) : 1; }
    else if ((m = s.match(KO_STRIKE_A))) out.strike = m[1] ? num(m[1]) : (s.match(new RegExp(`${KO_NUM}\\s*번`)) ? num(s.match(new RegExp(`${KO_NUM}\\s*번`))[1]) : 1);
    else if (new RegExp(`${KO_ATK}(?:한다|합니다|하세요|하십시오|하라)\\s*$`).test(s)) out.strike = 1;
    else if ((m = s.match(KO_STRIKE_B)) && new RegExp(KO_DO).test(s)) out.strike = num(m[1]);
    else if ((m = s.match(new RegExp(`${KO_ATK}\\s*${KO_NUM}\\s*번`))) && new RegExp(KO_DO).test(s)) out.strike = num(m[1]);
  }
  const isStep = /\bSteps?\b/.test(s) || (hangul && KO_STEP.test(s));
  const isStride = /\bStride\b/.test(s) || (hangul && !KO_NOT.test(s) && KO_STRIDE.some((r) => r.test(s)));
  if (isStep) out.step = 1;
  else if (isStride) out.stride = 1;
  return out;
}

/** 설명문에서 Strike / 이동(Stride) / 신중한 발걸음(Step) 문장을 찾아 리마인더 후보로 */
export function parseReminders(html) {
  // 번역 모듈이 이름을 바꿔도 남는 원문 링크(@UUID[...Item.Strike|Stride|Step])는 영어 토큰으로 되돌려 보조 신호로 쓴다
  html = String(html ?? "").replace(/@UUID\[[^\]]*actionspf2e\.Item\.(Strike|Stride|Step)\](?:\{[^}]*\})?/g, " $1 ");
  const text = html.replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, ". ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  const sentences = text.split(/[.。]\s*|\n+/).map((s) => s.trim()).filter(Boolean);
  const out = { strike: 0, stride: 0, step: 0 };
  for (const s of sentences) { const c = classifySentence(s); out.strike += c.strike; out.stride += c.stride; out.step += c.step; }
  return Object.entries(out).filter(([, n]) => n > 0).map(([type, count]) => ({ type, count }));
}

const near = (a, b, tol) => a && b && Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;

/** 상태에 이동 한 번을 반영. state: {entries, chain, reminders, startPos}. 반환: {kind, removed, free} */
export function applyMove(state, m) {
  state.chain ??= [];
  state.reminders ??= [];
  const tol = m.tol ?? 10;
  // 시작 위치 또는 이전 이동 위치로 돌아왔다면 그 이후 이동 액션 제거
  const origin = (i) => (i === 0 ? state.startPos ?? state.chain[0]?.from : state.chain[i]?.from);
  for (let i = 0; i < state.chain.length; i++) {
    if (near(origin(i), m.to, tol)) {
      state.chain.splice(i);
      state.entries = state.entries.filter((e) => !MOVE_KINDS.includes(e.kind) || e.chain < i);
      return { kind: "return", removed: true };
    }
  }
  const idx = state.chain.length;
  state.chain.push({ from: m.from, to: m.to });
  let dist = m.dist;
  let kind = m.prone ? "crawl" : dist <= m.gridDist + 0.01 ? "step" : "stride";
  const takeReminder = (types) => { const i = state.reminders.findIndex((r) => types.includes(r.type)); if (i < 0) return null; const r = state.reminders[i]; const snap = { ...r }; r.count = (r.count ?? 1) - 1; if (r.count <= 0) state.reminders.splice(i, 1); return snap; };
  let free = false;
  if (kind === "step") { if (takeReminder(["step", "stride"])) { dist = 0; free = true; } }
  else if (kind === "stride") { const r = takeReminder(["stride"]); if (r) { dist = Math.max(0, dist - (r.maxFt ?? m.speed)); free = true; } }
  if (dist <= 0) return { kind, free, removed: false };
  const budget = kind === "crawl" ? m.gridDist : m.speed;
  const speed = Math.max(budget, 1);
  let remaining = dist;
  const last = state.entries[state.entries.length - 1];
  if (kind === "stride" && last && last.kind === "stride" && last.used < last.budget) {
    const take = Math.min(last.budget - last.used, remaining);
    last.used += take; last.to = m.to; last.chain = idx; remaining -= take;
  }
  if (kind === "step") { state.entries.push({ id: m.id(), kind, cost: 1, from: m.from, to: m.to, chain: idx, dist }); return { kind, free, removed: false }; }
  while (remaining > 0) {
    const used = Math.min(speed, remaining);
    state.entries.push({ id: m.id(), kind, cost: 1, from: m.from, to: m.to, chain: idx, used, budget: speed });
    remaining -= used;
  }
  return { kind, free, removed: false };
}
