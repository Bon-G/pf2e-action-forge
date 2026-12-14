/** 순수 기하/판정 보조 함수 (Foundry 비의존, dev/test-combo.mjs 로 검증). 좌표 단위는 피트 */
export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;
/** Foundry 방향: 0 = 동쪽, 시계 방향(화면 y 아래 +) */
export const angleOf = (dx, dy) => deg(Math.atan2(dy, dx));
export function angDiff(a, b) { return Math.abs(((a - b + 540) % 360) - 180); }

/** 점이 원뿔(origin 에서 dir 방향, 길이 len, 각도 angle) 안에 있는가 */
export function inCone(o, dir, len, angle, p) {
  const dx = p.x - o.x, dy = p.y - o.y;
  const d = Math.hypot(dx, dy);
  if (d > len + 1e-6) return false;
  if (d < 1e-6) return true;
  return angDiff(angleOf(dx, dy), dir) <= angle / 2 + 1e-6;
}
/** 점이 직선(origin 에서 dir 방향, 길이 len, 폭 width) 안에 있는가 */
export function inLine(o, dir, len, width, p) {
  const dx = p.x - o.x, dy = p.y - o.y;
  const c = Math.cos(rad(dir)), s = Math.sin(rad(dir));
  const t = dx * c + dy * s;
  const n = -dx * s + dy * c;
  return t >= -1e-6 && t <= len + 1e-6 && Math.abs(n) <= width / 2 + 1e-6;
}
/** 구역 객체({type:"cone"|"line", o:{x,y}, dir, len, angle, width}) 안에 점이 있는가 */
export function inZone(z, p, pad = 0) {
  if (z.type === "line") return inLine(z.o, z.dir, z.len + pad, z.width ?? 5, p);
  return inCone(z.o, z.dir, z.len + pad, z.angle ?? 90, p);
}
/** 여러 점(토큰이 차지한 칸 중심들) 중 하나라도 구역 안이면 true */
export const anyInZone = (z, pts, pad = 0) => pts.some((p) => inZone(z, p, pad));

/** 방어 DC 에 대한 단계(0 대실패 ~ 3 대성공). 자연 20/1 은 한 단계 조정 */
export function degreeFor(total, d20, dc) {
  let d = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
  if (d20 === 20) d = Math.min(3, d + 1); else if (d20 === 1) d = Math.max(0, d - 1);
  return d;
}

/** MAP 단계(0~2) 계산. normal: 순서대로 / deferred: 모두 시작값 / none: 0 */
export function mapIndex(mode, start, i) {
  if (mode === "none") return 0;
  if (mode === "deferred") return Math.min(2, Math.max(0, start));
  return Math.min(2, Math.max(0, start + i));
}
/** 속도 절반 (5피트 단위 내림) */
export const halfSpeed = (v) => Math.floor(v / 2 / 5) * 5;
/** 도약 거리: 속도 30 이상이면 15, 아니면 10 */
export const leapFt = (speed) => (speed >= 30 ? 15 : 10);
/** 밀치기 방향(단위벡터): 가해자 → 대상 */
export function pushVector(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}
/** 피해 나누기 (인접 전체 휩쓸기): 명중한 수로 균등 분할, 내림 */
export const splitDamage = (total, k) => (k > 0 ? Math.floor(total / k) : 0);
/** 가장 높은 굴림의 인덱스 (동률이면 앞쪽) */
export function bestIndex(totals) {
  let bi = -1;
  totals.forEach((t, i) => { if (t != null && (bi < 0 || t > totals[bi])) bi = i; });
  return bi;
}
