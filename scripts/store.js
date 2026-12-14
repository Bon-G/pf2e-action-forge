/** 제작 목록 저장 / 소켓 / GM 승인 */
import { MODULE_ID } from "./constants.js";
import { L, F } from "./i18n.js";
import { buildItemData } from "./convert.js";
import { uid, clone, normalize } from "./spec.js";

const SOCKET = `module.${MODULE_ID}`;
const isActiveGM = () => game.users.activeGM?.isSelf;
const gmOps = new Map(); // GM 클라이언트에서 실행할 원격 작업 (다른 파일이 등록)
export const registerGMOp = (name, fn) => gmOps.set(name, fn);

export const getEntries = () => game.settings.get(MODULE_ID, "entries")?.items ?? [];
const setEntries = (items) => game.settings.set(MODULE_ID, "entries", { items });

async function ensureFolder() {
  let f = game.folders.find((x) => x.type === "Item" && x.getFlag(MODULE_ID, "root"));
  if (!f) f = await Folder.create({ name: L("ui.folder"), type: "Item", flags: { [MODULE_ID]: { root: true } } });
  return f;
}
async function createItem(entry) {
  const data = buildItemData(normalize(entry.spec), { ownerId: entry.userId });
  data.folder = (await ensureFolder()).id;
  return Item.create(data);
}

const handlers = {
  async submit({ spec, entryId }, sender) {
    const items = clone(getEntries());
    const s = normalize(spec);
    const user = game.users.get(sender);
    const ex = entryId ? items.find((x) => x.id === entryId) : null;
    if (ex) {
      if (!user?.isGM && ex.userId !== sender) return;
      if (ex.status === "approved" && !user?.isGM) return;
      Object.assign(ex, { spec: s, status: ex.status === "approved" ? "approved" : "pending", updatedAt: Date.now() });
    } else items.push({ id: uid(), userId: sender, userName: user?.name ?? "?", createdAt: Date.now(), status: "pending", spec: s, itemUuid: null, gmNote: "" });
    await setEntries(items);
  },
  async approve({ id }, sender) {
    if (!game.users.get(sender)?.isGM) return;
    const items = clone(getEntries());
    const e = items.find((x) => x.id === id);
    if (!e) return;
    const item = await createItem(e);
    e.status = "approved"; e.itemUuid = item.uuid;
    await setEntries(items);
    ui.notifications.info(F("chat.created", { name: item.name }));
  },
  async reject({ id, note }, sender) {
    if (!game.users.get(sender)?.isGM) return;
    const items = clone(getEntries());
    const e = items.find((x) => x.id === id);
    if (!e) return;
    e.status = "rejected"; e.gmNote = note ?? "";
    await setEntries(items);
  },
  async remove({ id }, sender) {
    const u = game.users.get(sender);
    const items = clone(getEntries());
    const e = items.find((x) => x.id === id);
    if (!e) return;
    if (!u?.isGM && !(e.userId === sender && e.status !== "approved")) return;
    await setEntries(items.filter((x) => x.id !== id));
  },
  async gmCreate({ spec }, sender) {
    if (!game.users.get(sender)?.isGM) return;
    const entry = { id: uid(), userId: sender, userName: game.users.get(sender).name, createdAt: Date.now(), status: "approved", spec: normalize(spec), gmNote: "" };
    const item = await createItem(entry);
    entry.itemUuid = item.uuid;
    await setEntries([...clone(getEntries()), entry]);
    ui.notifications.info(F("chat.created", { name: item.name }));
  }
};

/* ---------- 응답을 돌려받는 요청 (GM 작업 / 특정 사용자에게 묻기) ---------- */
const askOps = new Map(); // 특정 사용자 클라이언트에서 실행할 작업 (팝업 등)
export const registerAskOp = (name, fn) => askOps.set(name, fn);
const waiting = new Map();
let rid = 0;
const wait = (id, ms) => new Promise((resolve) => {
  const t = setTimeout(() => { waiting.delete(id); resolve(null); }, ms);
  waiting.set(id, (v) => { clearTimeout(t); waiting.delete(id); resolve(v); });
});
/** 활성 GM 에서 작업을 실행하고 결과(JSON)를 돌려받는다. GM 이 없으면 null */
export function callGM(op, payload, ms = 60000) {
  if (isActiveGM()) return Promise.resolve(gmOps.get(op)?.(payload, game.user.id)).catch((e) => { console.error(MODULE_ID, e); return null; });
  if (!game.users.activeGM) { ui.notifications.warn(L("chat.noGM")); return Promise.resolve(null); }
  const id = `${game.user.id}:${++rid}`;
  const p = wait(id, ms);
  game.socket.emit(SOCKET, { type: "gm", op, payload, rid: id });
  return p;
}
/** 특정 사용자 클라이언트에 팝업 등을 요청하고 응답을 기다린다 (본인이면 직접 실행) */
export function askUser(userId, op, payload, ms = 120000) {
  if (!userId || userId === game.user.id) return Promise.resolve(askOps.get(op)?.(payload)).catch((e) => { console.error(MODULE_ID, e); return null; });
  const id = `${game.user.id}:${++rid}`;
  const p = wait(id, ms);
  game.socket.emit(SOCKET, { type: "ask", op, payload, to: userId, rid: id });
  return p;
}

export function registerSocket() {
  game.socket.on(SOCKET, async (msg, sender) => {
    if (!msg?.type) return;
    if (msg.type === "reply") { if (msg.to === game.user.id) waiting.get(msg.rid)?.(msg.result ?? null); return; }
    if (msg.type === "ask") {
      if (msg.to !== game.user.id) return;
      let result = null;
      try { result = (await askOps.get(msg.op)?.(msg.payload)) ?? null; } catch (e) { console.error(MODULE_ID, e); }
      game.socket.emit(SOCKET, { type: "reply", to: sender, rid: msg.rid, result });
      return;
    }
    if (msg.type === "gm") {
      if (!isActiveGM()) return;
      let result = null;
      try { result = (await gmOps.get(msg.op)?.(msg.payload, sender)) ?? null; } catch (e) { console.error(MODULE_ID, e); }
      if (msg.rid) game.socket.emit(SOCKET, { type: "reply", to: sender, rid: msg.rid, result });
    } else if (msg.type in handlers) {
      if (!isActiveGM()) return;
      try { await handlers[msg.type](msg.payload ?? {}, sender); } catch (e) { console.error(MODULE_ID, e); ui.notifications.error(String(e?.message ?? e)); }
    }
  });
}
export async function request(type, payload) {
  if (game.user.isGM && isActiveGM()) return handlers[type](payload, game.user.id);
  if (!game.users.activeGM) return ui.notifications.warn(L("chat.noGM"));
  game.socket.emit(SOCKET, { type, payload });
}
/** 활성 GM 클라이언트에서 작업 실행 (본인이 GM 이면 직접) */
export function emitGM(op, payload) {
  if (isActiveGM()) return Promise.resolve(gmOps.get(op)?.(payload, game.user.id));
  if (!game.users.activeGM) { ui.notifications.warn(L("chat.noGM")); return Promise.resolve(); }
  game.socket.emit(SOCKET, { type: "gm", op, payload });
  return Promise.resolve();
}
