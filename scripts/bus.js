/** 모듈 내부 공유 상태 (클라이언트 로컬) */
export const free = []; // 액션 칸을 소모하지 않는 행동 허용 표식: {actorId, kind:"strike"|"action", exp}
export const pendingStrikes = []; // 이 모듈 액션이 요청한 Strike 결과 처리: {actorId, messageId, blockId, left, exp}
const now = () => Date.now();

export function allowFree(actorId, kind, ms = 90000, data = {}) { free.push({ actorId, kind, data, exp: now() + ms }); }
/** 허용 표식 하나를 소비. 있었으면 그 표식(객체), 없으면 false */
export function takeFree(actorId, kind) {
  const t = now();
  for (let i = free.length - 1; i >= 0; i--) if (free[i].exp < t) free.splice(i, 1);
  const i = free.findIndex((f) => f.actorId === actorId && f.kind === kind);
  if (i < 0) return false;
  return free.splice(i, 1)[0];
}
export function addPending(p) { pendingStrikes.push({ ...p, exp: now() + 5 * 60000 }); }
export function takePending(actorId) {
  const t = now();
  for (let i = pendingStrikes.length - 1; i >= 0; i--) if (pendingStrikes[i].exp < t) pendingStrikes.splice(i, 1);
  const p = pendingStrikes.find((x) => x.actorId === actorId);
  if (!p) return null;
  p.left -= 1;
  const copy = { ...p };
  if (p.left <= 0) pendingStrikes.splice(pendingStrikes.indexOf(p), 1);
  return copy;
}
export const degreeFromOutcome = (o) => ({ criticalFailure: 0, failure: 1, success: 2, criticalSuccess: 3 })[o] ?? null;
/** 토큰/액터 UUID → 액터 */
export async function actorFrom(uuid) { const d = await fromUuid(uuid); return d?.actor ?? d ?? null; }
export function tokensFromUuids(list) {
  return (list ?? []).map((u) => { try { const d = fromUuidSync(u); return d?.object ?? d?.getActiveTokens?.()[0] ?? null; } catch { return null; } }).filter(Boolean);
}
