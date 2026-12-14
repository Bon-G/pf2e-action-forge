/** 제작 창(BuilderApp) / 제작 목록(ListApp) — ApplicationV2 */
import {
  MODULE_ID, ACTION_KEYS, RANGES, WHO, AREA_SHAPES, SAVES, DIE, DAMAGE_TYPES, DC_MODES, CHECK_KINDS, FREQ_UNITS, BASIC_TRAITS, EXTRA_TRAITS,
  RESULT_TYPES, BONUS_TYPES, CONDITIONS, SELECTORS, ROLL_SELECTORS, DURS, REQ_KINDS, ITEM_TYPES, ITEM_USAGES, WEAPON_RANGES, OWN_KINDS,
  TRIGGER_KINDS, TRIGGER_SUBJECTS, TRIGGER_TRAITS, SAVE_RESULTS, HIT_RESULTS, EFFECT_KINDS,
  WHO_EXT, ATTACK_MODES, ATTACK_RANGES, MAP_MODES, SKILL_STATS, SKILL_VS, SKILL_RESULTS, MOVE_FRACS, AREA_ORIGINS, REQ_PREV
} from "./constants.js";
import { L, F, esc, has } from "./i18n.js";
import { buildDescription, glyph } from "./describe.js";
import { evaluate } from "./balance.js";
import { defaultSpec, newEffect, newResult, newRequirement, normalize, clone, whenOptions, defaultWhen } from "./spec.js";
import { request, getEntries } from "./store.js";
import { pickIcon, iconKey } from "./autoicon.js";
import { searchItems, forgeSpells } from "./search.js";
import { planVfx, roleChoices, playVfx, vfxAvailable } from "./vfx.js";
import { pickIcon as browseIcons } from "./iconpicker.js";
import { toVfxSpec } from "./vfxspec.js";

const { ApplicationV2 } = foundry.applications.api;
const TE = () => foundry.applications.ux?.TextEditor?.implementation ?? TextEditor;

const opts = (pairs, value) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`).join("");
const select = (path, pairs, value, rr = false) => `<select data-path="${path}" ${rr ? "data-rerender" : ""}>${opts(pairs, value)}</select>`;
const num = (path, v, min = "", max = "", step = 1) => `<input type="number" data-path="${path}" data-type="n" value="${esc(v)}" min="${min}" max="${max}" step="${step}">`;
const text = (path, v, ph = "") => `<input type="text" data-path="${path}" value="${esc(v)}" placeholder="${esc(ph)}">`;
const check = (path, v, rr = false) => `<input type="checkbox" data-path="${path}" data-type="b" ${v ? "checked" : ""} ${rr ? "data-rerender" : ""}>`;
const field = (label, inner, cls = "") => `<label class="af-field ${cls}"><span>${esc(label)}</span>${inner}</label>`;
const loc = (prefix, keys) => keys.map((k) => [k, L(`${prefix}.${k}`)]);
const trName = (t) => (has(`trait.${t}`) ? L(`trait.${t}`) : t);

export class BuilderApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "af-builder", classes: ["af-app"], tag: "div",
    window: { title: "AF.title", icon: "fa-solid fa-hammer", resizable: true },
    position: { width: 1060, height: 820 }
  };

  constructor({ entry = null, spec = null } = {}, options = {}) {
    super(options);
    this.entryId = entry?.id ?? null;
    this.spec = normalize(spec ?? entry?.spec ?? defaultSpec());
    this._bound = false; this._scroll = 0; this._iconKey = null;
  }
  get title() { return `${L("title")}${this.spec.name ? ` — ${this.spec.name}` : ""}`; }
  async _prepareContext() { return {}; }

  async _renderHTML() {
    await this.#syncIcon();
    return `<div class="af-layout"><div class="af-form">${this.#formHTML()}</div><aside class="af-preview">${this.#previewHTML()}</aside></div>`;
  }
  _replaceHTML(result, content) {
    const old = content.querySelector(".af-form");
    if (old) this._scroll = old.scrollTop;
    content.innerHTML = result;
    const f = content.querySelector(".af-form");
    if (f) f.scrollTop = this._scroll;
  }
  _onRender() {
    if (this._bound) return;
    this._bound = true;
    const root = this.element;
    root.addEventListener("input", (ev) => this.#onInput(ev));
    root.addEventListener("change", (ev) => this.#onInput(ev, true));
    root.addEventListener("click", (ev) => this.#onClick(ev));
    root.addEventListener("dragover", (ev) => { if (ev.target.closest(".af-drop")) ev.preventDefault(); });
    root.addEventListener("drop", (ev) => this.#onDrop(ev));
  }

  /* ---------- 이벤트 ---------- */
  #sanitize() {
    const s = this.spec;
    if (s.actions === "reaction" || s.actions === "free") { /* 트리거 사용 가능 */ }
    for (const e of s.effects) {
      if (e.kind !== "target" && e.kind !== "area") continue;
      for (const r of e.results) if (!whenOptions(e, r.type).includes(r.when)) r.when = defaultWhen(e, r.type);
    }
  }
  #onInput(ev, isChange = false) {
    const el = ev.target;
    if (el.dataset?.trait) {
      if (!isChange) return;
      const set = new Set(this.spec.traits);
      el.checked ? set.add(el.dataset.trait) : set.delete(el.dataset.trait);
      this.spec.traits = [...set];
      return this.#refresh();
    }
    if (el.dataset?.search !== undefined) return this.#search(el);
    const path = el.dataset?.path;
    if (!path) return;
    if (el.dataset.rerender !== undefined && !isChange) return;
    let v = el.value;
    if (el.dataset.type === "n") v = Number(v) || 0;
    else if (el.dataset.type === "b") v = el.checked;
    foundry.utils.setProperty(this.spec, path, v);
    if (/\.check\.kind$/.test(path) && v === "save") foundry.utils.setProperty(this.spec, path.replace(/kind$/, "basic"), true);
    this.#sanitize();
    if (el.dataset.rerender !== undefined) return this.render();
    this.#refresh();
  }

  #at(path) { return foundry.utils.getProperty(this.spec, path); }

  async #onDrop(ev) {
    const z = ev.target.closest(".af-drop");
    if (!z) return;
    ev.preventDefault();
    const data = TE().getDragEventData(ev);
    if (data?.uuid) await this.#assign(z.dataset.drop, data.uuid);
  }
  async #assign(path, uuid) {
    const doc = await fromUuid(uuid);
    if (!doc || doc.documentName !== "Item") return ui.notifications.warn(L("ui.dropItem"));
    const o = this.#at(path);
    if (!o) return;
    Object.assign(o, { uuid: doc.uuid, name: doc.name, img: doc.img, slug: doc.slug ?? doc.system?.slug ?? "" });
    this.render();
  }
  async #search(input) {
    const box = input.parentElement.querySelector(".af-results");
    if (!box) return;
    clearTimeout(this._st);
    this._st = setTimeout(async () => {
      const types = input.dataset.types.split(",");
      let list = await searchItems(input.value, types);
      if (types.includes("spell") && !input.value.trim()) list = forgeSpells();
      box.innerHTML = list.map((r) => `<button type="button" class="af-res" data-action="pick:${esc(input.dataset.search)}" data-uuid="${esc(r.uuid)}"><img src="${esc(r.img)}" width="20" height="20"> ${esc(r.name)} <span class="af-muted">${esc(r.pack ?? "")}</span></button>`).join("") || `<span class="af-muted">${esc(L("ui.noResult"))}</span>`;
    }, 250);
  }

  async #onClick(ev) {
    const btn = ev.target.closest("[data-action]");
    if (!btn) return;
    ev.preventDefault();
    const [act, arg] = btn.dataset.action.split(":");
    const s = this.spec;
    switch (act) {
      case "addReq": s.requirements.items.push(newRequirement(this.element.querySelector("[data-new-req]").value)); break;
      case "rmReq": s.requirements.items.splice(Number(arg), 1); break;
      case "addEffect": { s.effects.push(newEffect(this.element.querySelector("[data-new-effect]").value)); break; }
      case "rmEffect": s.effects.splice(Number(arg), 1); break;
      case "upEffect": { const i = Number(arg); if (i > 0) [s.effects[i - 1], s.effects[i]] = [s.effects[i], s.effects[i - 1]]; break; }
      case "addResult": { const e = s.effects[Number(arg)]; const r = newResult(this.element.querySelector(`[data-new-result="${arg}"]`).value); r.when = defaultWhen(e, r.type); e.results.push(r); break; }
      case "rmResult": { const [ei, ri] = arg.split("."); s.effects[Number(ei)].results.splice(Number(ri), 1); break; }
      case "pick": return this.#assign(arg, btn.dataset.uuid);
      case "pickImg": return this.#pickFile();
      case "autoIcon": s.imgAuto = true; this._iconKey = null; break;
      case "vfxPreview": return this.#vfxPreview();
      case "reset": this.spec = defaultSpec(); this._iconKey = null; break;
      case "submit": return this.#submit(false);
      case "gmCreate": return this.#submit(true);
      case "grantItem": { if (!s.name.trim()) return ui.notifications.warn(L("warnB.name")); return (await import("./grants.js")).openGrantDialog(clone(s)); }
      default: return;
    }
    this.#sanitize();
    this.render();
  }

  #pickFile() {
    browseIcons(this.spec.img).then((src) => { if (src) { this.spec.img = src; this.spec.imgAuto = false; this.render(); } });
  }
  #vfxPreview() {
    if (!vfxAvailable()) return ui.notifications.warn(L("ui.vfxNoSeq"));
    const caster = canvas.tokens?.controlled[0];
    if (!caster) return ui.notifications.warn(L("ui.vfxNeedToken"));
    const plan = planVfx(toVfxSpec(this.spec));
    const targets = [...game.user.targets];
    playVfx(plan, ["cast", "main", "buff", "debuff"], { caster, targets: targets.length ? targets : [], areaFt: this.spec.effects.find((e) => e.kind === "area")?.area.size });
  }

  async #submit(gm) {
    if (!this.spec.name.trim()) return ui.notifications.warn(L("chat.needName"));
    await request(gm ? "gmCreate" : "submit", { spec: clone(this.spec), entryId: this.entryId });
    ui.notifications.info(F(gm ? "chat.created" : "chat.submitted", { name: this.spec.name }));
    this.close();
    foundry.applications.instances.get("af-list")?.render();
  }

  async #syncIcon() {
    const s = this.spec;
    if (!s.imgAuto) return;
    const key = JSON.stringify(iconKey(s));
    if (key === this._iconKey) return;
    this._iconKey = key;
    const img = await pickIcon(s);
    if (img && img !== s.img) s.img = img;
  }
  #refresh() {
    this.#syncIcon().then(() => { const i = this.element?.querySelector(".af-imgprev"); if (i) i.src = this.spec.img; });
    const p = this.element?.querySelector(".af-preview");
    if (p) p.innerHTML = this.#previewHTML();
    const t = this.element?.querySelector(".window-title");
    if (t) t.textContent = this.title;
  }

  /* ---------- 폼 ---------- */
  #dropField(path, obj, types, label) {
    const cur = obj?.uuid ? `<img src="${esc(obj.img)}" width="24" height="24"> <strong>${esc(obj.name)}</strong>` : `<span class="af-muted">${esc(L("ui.dropHere"))}</span>`;
    return `<div class="af-field af-grow"><span>${esc(label)}</span>
      <div class="af-drop" data-drop="${path}">${cur}</div>
      <input type="text" data-search="${path}" data-types="${types}" placeholder="${esc(L("ui.searchPh"))}" class="af-searchbox">
      <div class="af-results"></div></div>`;
  }

  #reqHTML(r, i) {
    const p = `requirements.items.${i}`;
    let inner;
    if (r.kind === "owns") {
      inner = `<div class="af-row">${field(L("ui.ownKind"), select(`${p}.own`, loc("own", OWN_KINDS), r.own, true), "af-sm")}${this.#dropField(p, r, r.own === "feat" ? "feat" : "action,feat", L("ui.ownWhat"))}</div>`;
    } else {
      inner = `<div class="af-row">${field(L("ui.itemType"), select(`${p}.itemType`, loc("itemType", ITEM_TYPES), r.itemType, true))}
        ${r.itemType === "weapon" ? field(L("ui.weaponRange"), select(`${p}.weaponRange`, loc("weaponRange", WEAPON_RANGES), r.weaponRange)) : ""}
        ${field(L("ui.usage"), select(`${p}.usage`, loc("usage", ITEM_USAGES), r.usage))}</div>`;
    }
    return `<div class="af-card af-t-req"><div class="af-effhead"><b>${esc(L(`reqKind.${r.kind}`))}</b><button type="button" class="af-del" data-action="rmReq:${i}"><i class="fa-solid fa-trash"></i></button></div>${inner}</div>`;
  }

  #triggerHTML() {
    const t = this.spec.trigger;
    const rangeSel = field(L("ui.trigRange"), select("trigger.range", loc("range", RANGES), t.range));
    const subj = field(L("ui.trigSubject"), select("trigger.subject", loc("subject", TRIGGER_SUBJECTS), t.subject));
    let more = "";
    if (t.kind === "hit") more = field(L("ui.hitResult"), select("trigger.hitResult", loc("hitResult", HIT_RESULTS), t.hitResult));
    if (t.kind === "act") more = field(L("ui.trigTrait"), select("trigger.trait", TRIGGER_TRAITS.map((x) => [x, trName(x)]), t.trait));
    if (t.kind === "save") more = field(L("ui.trigSave"), select("trigger.save", [["any", L("save.any")], ...loc("save", SAVES)], t.save)) + field(L("ui.trigSaveResult"), select("trigger.result", loc("saveResult", SAVE_RESULTS), t.result));
    return `<div class="af-row">${field(L("ui.trigKind"), select("trigger.kind", loc("trigKind", TRIGGER_KINDS), t.kind, true))}${subj}${rangeSel}${more}</div>`;
  }

  #resultHTML(e, ei, r, ri) {
    const p = `effects.${ei}.results.${ri}`;
    const whenSel = field(L("ui.when"), select(`${p}.when`, whenOptions(e, r.type).map((w) => [w, L(`when.${w}`)]), r.when));
    let inner = "";
    const dur = field(L("ui.dur"), select(`${p}.dur`, Object.keys(DURS).map((k) => [k, L(`dur.${k}`)]), r.dur));
    switch (r.type) {
      case "damage": inner = `${field(L("ui.dice"), num(`${p}.dice`, r.dice, 0, 30), "af-sm")}${field(L("ui.die"), select(`${p}.die`, DIE.map((d) => [d, `d${d}`]), r.die), "af-sm")}${field(L("ui.flat"), num(`${p}.flat`, r.flat), "af-sm")}${field(L("ui.dtype"), select(`${p}.dtype`, loc("dmg", DAMAGE_TYPES), r.dtype))}${field(L("ui.persistent"), check(`${p}.persistent`, r.persistent), "af-sm")}`; break;
      case "healing": inner = `${field(L("ui.dice"), num(`${p}.dice`, r.dice, 0, 30), "af-sm")}${field(L("ui.die"), select(`${p}.die`, DIE.map((d) => [d, `d${d}`]), r.die), "af-sm")}${field(L("ui.flat"), num(`${p}.flat`, r.flat), "af-sm")}`; break;
      case "condition": inner = `${field(L("ui.cond"), select(`${p}.slug`, Object.keys(CONDITIONS).map((c) => [c, L(`cond.${c}`)]), r.slug, true))}${CONDITIONS[r.slug] ? field(L("ui.value"), num(`${p}.value`, r.value, 1, 10), "af-sm") : ""}${dur}`; break;
      case "bonus": case "penalty": inner = `${field(L("ui.selector"), select(`${p}.selector`, Object.keys(SELECTORS).map((k) => [k, L(`sel.${k}`)]), r.selector))}${field(L("ui.value"), num(`${p}.value`, r.value, 1, 20), "af-sm")}${field(L("ui.btype"), select(`${p}.btype`, loc("btype", BONUS_TYPES), r.btype), "af-sm")}${dur}`; break;
      case "fortune": case "misfortune": inner = `${field(L("ui.selector"), select(`${p}.selector`, ROLL_SELECTORS.map((k) => [k, L(`sel.${k}`)]), r.selector))}${dur}`; break;
      case "tempHP": inner = `${field(L("ui.value"), num(`${p}.value`, r.value, 1, 200), "af-sm")}${dur}`; break;
      case "push": inner = field(L("ui.pushDist"), num(`${p}.dist`, r.dist, 5, 60, 5), "af-sm"); break;
    }
    if (e.kind === "target" || e.kind === "area") inner += field(L("ui.choice"), check(`${p}.choice`, r.choice, true), "af-sm");
    return `<div class="af-card af-r-${r.type}"><div class="af-effhead"><b>${esc(L(`resType.${r.type}`))}</b><button type="button" class="af-del" data-action="rmResult:${ei}.${ri}"><i class="fa-solid fa-trash"></i></button></div><div class="af-row">${whenSel}${inner}</div></div>`;
  }

  #effectHTML(e, i) {
    const p = `effects.${i}`;
    const head = `<div class="af-effhead"><b>${esc(L(`effKind.${e.kind}`))}</b><span><button type="button" class="af-del" data-action="upEffect:${i}" title="↑"><i class="fa-solid fa-arrow-up"></i></button><button type="button" class="af-del" data-action="rmEffect:${i}"><i class="fa-solid fa-trash"></i></button></span></div>`;
    let body = "";
    const reqSel = field(L("ui.req"), select(`${p}.req`, loc("reqPrev", REQ_PREV), e.req));
    if (e.kind === "gain") body = `<div class="af-row">${field(L("ui.gainN"), num(`${p}.gain.n`, e.gain.n, 1, 3), "af-sm")}${field(L("ui.gainRestrict"), select(`${p}.gain.restrict`, [["", L("gainR.any")], ["strike", L("gainR.strike")]], e.gain.restrict))}</div>`;
    else if (e.kind === "attack") {
      const a = e.attack;
      body = `<div class="af-row">${field(L("ui.atkMode"), select(`${p}.attack.mode`, loc("atkMode", ATTACK_MODES), a.mode, true))}
        ${a.mode === "multi" || a.mode === "best" ? field(L("ui.atkCount"), num(`${p}.attack.count`, a.count, 1, 10), "af-sm") : ""}
        ${field(L("ui.atkRange"), select(`${p}.attack.range`, loc("atkRange", ATTACK_RANGES), a.range))}
        ${field(L("ui.atkMod"), num(`${p}.attack.mod`, a.mod, -10, 10), "af-sm")}
        ${field(L("ui.bonusDie"), check(`${p}.attack.bonusDie`, a.bonusDie), "af-sm")}
        ${a.mode === "pierce" ? field(L("ui.lineLen"), num(`${p}.attack.lineLen`, a.lineLen, 5, 120, 5), "af-sm") : ""}${reqSel}</div><p class="af-muted">${esc(L(`ui.atkHint.${a.mode}`))}</p>`;
    } else if (e.kind === "skill") {
      const k = e.skill;
      body = `<div class="af-row">${field(L("ui.skillStat"), select(`${p}.skill.stat`, SKILL_STATS.map((x) => [x, L(`skill.${x}`)]), k.stat))}${field(L("ui.skillVs"), select(`${p}.skill.vs`, loc("vs", SKILL_VS), k.vs))}${field(L("ui.range"), select(`${p}.skill.range`, loc("range", RANGES), k.range))}${field(L("ui.atkMod"), num(`${p}.skill.mod`, k.mod, -10, 10), "af-sm")}${field(L("ui.skillMap"), check(`${p}.skill.map`, k.map), "af-sm")}${field(L("ui.skillResult"), select(`${p}.skill.result`, loc("skillRes", SKILL_RESULTS), k.result))}${reqSel}</div>`;
    } else if (e.kind === "move") body = `<div class="af-row">${field(L("ui.moveFrac"), select(`${p}.move.frac`, loc("moveFrac", MOVE_FRACS), e.move.frac))}${field(L("ui.moveLeap"), check(`${p}.move.leap`, e.move.leap), "af-sm")}${field(L("ui.moveWait"), check(`${p}.move.wait`, e.move.wait), "af-sm")}</div><p class="af-muted">${esc(L("ui.moveHint"))}</p>`;
    else if (e.kind === "mark") body = `<div class="af-row">${field(L("ui.range"), select(`${p}.mark.range`, loc("range", RANGES), e.mark.range))}${field(L("ui.dice"), num(`${p}.mark.dice`, e.mark.dice, 1, 10), "af-sm")}${field(L("ui.die"), select(`${p}.mark.die`, DIE.map((d) => [d, `d${d}`]), e.mark.die), "af-sm")}${field(L("ui.dur"), select(`${p}.mark.dur`, Object.keys(DURS).map((k) => [k, L(`dur.${k}`)]), e.mark.dur))}</div><p class="af-muted">${esc(L("ui.markHint"))}</p>`;
    else if (e.kind === "equip") body = `<p class="af-muted">${esc(L("ui.equipHint"))}</p>`;
    else if (e.kind === "guard") body = `<div class="af-row">${field(L("ui.guardCount"), num(`${p}.guard.count`, e.guard.count, 1, 4), "af-sm")}${field(L("ui.guardLen"), num(`${p}.guard.len`, e.guard.len, 5, 120, 5), "af-sm")}${field(L("ui.dur"), select(`${p}.guard.dur`, Object.keys(DURS).map((k) => [k, L(`dur.${k}`)]), e.guard.dur))}</div><p class="af-muted">${esc(L("ui.guardHint"))}</p>`;
    else if (e.kind === "action") body = `<div class="af-row">${this.#dropField(`${p}.action`, e.action, "action,feat", L("ui.useAction"))}</div>`;
    else if (e.kind === "spell") body = `<div class="af-row">${this.#dropField(`${p}.spell`, e.spell, "spell", L("ui.useSpell"))}${field(L("ui.spellRank"), num(`${p}.spell.rank`, e.spell.rank, 0, 10), "af-sm")}</div><p class="af-muted">${esc(L("ui.spellRankHint"))}${game.modules.get("pf2e-spell-forge")?.active ? ` ${esc(L("ui.forgeOn"))}` : ""}</p>`;
    else {
      const c = e.check;
      const row1 = `<div class="af-row">${field(L("ui.who"), select(`${p}.who`, loc("who", WHO_EXT), e.who, true))}${e.who !== "self" && e.who !== "prev" && !(e.kind === "area" && e.area.shape === "emanation") ? field(L("ui.range"), select(`${p}.range`, loc("range", RANGES), e.range)) : ""}
        ${e.kind === "area" ? `${field(L("ui.shape"), select(`${p}.area.shape`, loc("shape", AREA_SHAPES), e.area.shape, true))}${field(L("ui.size"), num(`${p}.area.size`, e.area.size, 5, 500, 5), "af-sm")}${e.area.shape === "line" ? field(L("ui.width"), num(`${p}.area.width`, e.area.width, 5, 100, 5), "af-sm") : ""}${e.area.shape === "cone" || e.area.shape === "line" ? field(L("ui.areaOrigin"), select(`${p}.area.origin`, loc("areaOrigin", AREA_ORIGINS), e.area.origin)) : ""}` : ""}${field(L("ui.req"), select(`${p}.req`, loc("reqPrev", REQ_PREV), e.req))}${e.results.some((r) => r.choice) ? field(L("ui.chooseN"), num(`${p}.choose`, e.choose, 1, 5), "af-sm") : ""}</div>`;
      const row2 = `<div class="af-row">${field(L("ui.check"), select(`${p}.check.kind`, loc("check", CHECK_KINDS), c.kind, true))}
        ${c.kind === "strike" ? field(L("ui.strikeN"), num(`${p}.check.count`, c.count, 1, 4), "af-sm") : ""}
        ${c.kind === "save" ? `${field(L("ui.save"), select(`${p}.check.save`, loc("save", SAVES), c.save))}${field(L("ui.basic"), check(`${p}.check.basic`, c.basic, true), "af-sm")}${field(L("ui.dcMode"), select(`${p}.check.dc.mode`, loc("dcMode", DC_MODES), c.dc.mode, true))}${c.dc.mode === "fixed" ? field("DC", num(`${p}.check.dc.value`, c.dc.value, 1, 60), "af-sm") : ""}` : ""}</div>`;
      const res = e.results.map((r, ri) => this.#resultHTML(e, i, r, ri)).join("");
      const add = `<div class="af-row af-addrow"><select data-new-result="${i}">${opts(RESULT_TYPES.map((t) => [t, L(`resType.${t}`)]), "damage")}</select><button type="button" data-action="addResult:${i}">${esc(L("ui.addResult"))}</button></div>`;
      body = `${row1}${row2}<div class="af-results-list">${res}</div>${add}`;
    }
    return `<div class="af-card af-e-${e.kind}">${head}${body}</div>`;
  }

  #formHTML() {
    const s = this.spec;
    const sec = (key, inner) => `<fieldset class="af-sec"><legend>${esc(L(`ui.${key}`))}</legend>${inner}</fieldset>`;
    const basic = `<div class="af-row">${field(L("ui.name"), text("name", s.name), "af-grow")}
      ${field(L("ui.output"), select("output", loc("output", ["action", "consumable"]), s.output, true))}
      ${s.output === "consumable" ? "" : field(L("bal.kind"), select("evalKind", loc("balKind", ["feat", "item"]), s.evalKind), "af-sm")}${field(L("bal.level"), num("evalLevel", s.evalLevel, 1, 20), "af-sm")}
      <div class="af-field"><span>${esc(L("ui.img"))}</span><span class="af-imgpick"><img class="af-imgprev" src="${esc(s.img)}" width="32" height="32"><button type="button" data-action="pickImg" class="af-arrow" title="${esc(L("ui.browse"))}"><i class="fa-solid fa-folder-open"></i></button><button type="button" data-action="autoIcon" class="af-arrow" title="${esc(L("ui.autoIcon"))}"><i class="fa-solid fa-wand-magic-sparkles"></i></button></span></div></div>`;
    const act = `<div class="af-row">${field(L("ui.actions"), select("actions", loc("act", ACTION_KEYS), s.actions, true))}<span class="af-glyph">${glyph(s.actions)}</span>
      ${field(L("trait.concentrate"), check("concentrate", s.concentrate, true), "af-sm")}${field(L("trait.manipulate"), check("manipulate", s.manipulate, true), "af-sm")}</div>
      <details class="af-more"><summary>${esc(L("ui.extraTraits"))}</summary><div class="af-traits">${EXTRA_TRAITS.map((t) => `<label class="af-chip"><input type="checkbox" data-trait="${t}" ${s.traits.includes(t) ? "checked" : ""}> ${esc(trName(t))}</label>`).join("")}</div></details>`;
    const f = s.frequency;
    const freq = `<div class="af-row">${field(L("ui.freqOn"), check("frequency.on", f.on, true), "af-sm")}${f.on ? `${field(L("ui.freqMax"), num("frequency.max", f.max, 1, 99), "af-sm")}${field(L("ui.freqSpan"), num("frequency.span", f.span, 1, 999), "af-sm")}${field(L("ui.freqUnit"), select("frequency.unit", Object.keys(FREQ_UNITS).map((k) => [k, L(`freq.${k}`)]), f.unit))}` : ""}</div>`;
    const rq = s.requirements;
    const req = `<div class="af-row">${field(L("ui.reqOn"), check("requirements.on", rq.on, true), "af-sm")}</div>${rq.on ? `${rq.items.map((r, i) => this.#reqHTML(r, i)).join("")}<div class="af-row af-addrow"><select data-new-req>${opts(loc("reqKind", REQ_KINDS), "item")}</select><button type="button" data-action="addReq">${esc(L("ui.addReq"))}</button></div><p class="af-muted">${esc(L(s.output === "consumable" ? "ui.reqHintConsumable" : "ui.reqHintAction"))}</p>` : ""}`;
    const trig = `<div class="af-row">${field(L("ui.trigOn"), check("trigger.on", s.trigger.on, true), "af-sm")}</div>${s.trigger.on ? this.#triggerHTML() : ""}`;
    const hasRolls = s.effects.some((e) => e.kind === "attack" || (e.kind === "skill" && e.skill.map));
    const mapRow = hasRolls ? `<div class="af-row">${field(L("ui.mapMode"), select("mapMode", loc("mapMode", MAP_MODES), s.mapMode))}</div><p class="af-muted">${esc(L(`ui.mapHint.${s.mapMode}`))}</p>` : "";
    const eff = `${mapRow}${s.effects.map((e, i) => this.#effectHTML(e, i)).join("")}<div class="af-row af-addrow"><select data-new-effect>${opts(loc("effKind", EFFECT_KINDS), "target")}</select><button type="button" data-action="addEffect">${esc(L("ui.addEffect"))}</button></div>`;
    const vfx = `<div class="af-row">${field(L("ui.vfxAuto"), check("vfx.auto", s.vfx.auto, true), "af-sm")}${s.vfx.auto ? `${field(L("ui.vfxColor"), select("vfx.color", [["auto", L("ui.auto")], ...["Blue", "Green", "Orange", "Purple", "Red", "Yellow", "White", "Pink"].map((c) => [c, c])], s.vfx.color))}<button type="button" data-action="vfxPreview"><i class="fa-solid fa-play"></i> ${esc(L("ui.vfxPreview"))}</button>` : ""}</div>${this.#vfxRolesHTML()}`;
    const author = `<textarea data-path="author.description" rows="3" style="width:100%">${esc(s.author.description)}</textarea>`;
    const footer = `<div class="af-footer"><button type="button" data-action="reset">${esc(L("ui.reset"))}</button><span class="af-grow"></span>${game.user.isGM && s.output === "action" ? `<button type="button" data-action="grantItem"><i class="fa-solid fa-wand-sparkles"></i> ${esc(L("ui.grant"))}</button>` : ""}${game.user.isGM ? `<button type="button" class="af-primary" data-action="gmCreate"><i class="fa-solid fa-hammer"></i> ${esc(L("ui.gmCreate"))}</button>` : ""}<button type="button" data-action="submit">${esc(L(game.user.isGM ? "ui.saveList" : "ui.submit"))}</button></div>`;
    return `${sec("secBasic", basic)}${sec("secActivate", act)}${sec("secFreq", freq)}${sec("secReq", req)}${sec("secTrigger", trig)}${sec("secEffects", eff)}${sec("secVfx", vfx)}${sec("secAuthor", author)}${footer}`;
  }

  #vfxRolesHTML() {
    const s = this.spec;
    if (!s.vfx.auto) return "";
    let plan;
    try { plan = planVfx(toVfxSpec(s)); } catch { return ""; }
    let ch;
    try { ch = roleChoices(toVfxSpec(s), {}); } catch { ch = {}; }
    const rows = Object.keys(plan.roles).map((k) => {
      const cur = s.vfx.over?.[k] ?? "";
      const list = (ch[k] ?? []).map((o) => [o.rel, o.label]);
      return `<div class="af-row">${field(L(`vfxRole.${k}`), select(`vfx.over.${k}`, [["", `${L("ui.auto")} (${plan.roles[k].name})`], ["none", L("ui.none")], ...list], cur))}</div>`;
    });
    return rows.join("");
  }

  #previewHTML() {
    const s = this.spec;
    const warns = [];
    if (!s.name.trim()) warns.push(L("warnB.name"));
    if (s.trigger.on && !["reaction", "free"].includes(s.actions)) warns.push(L("warnB.trigger"));
    if (["reaction"].includes(s.actions) && !s.trigger.on) warns.push(L("warnB.reaction"));
    for (const e of s.effects) {
      if (e.kind === "action" && !e.action.uuid) warns.push(L("warnB.noAction"));
      if (e.kind === "spell" && !e.spell.uuid) warns.push(L("warnB.noSpell"));
    }
    if (s.output === "consumable" && !(s.requirements.on && s.requirements.items.some((r) => r.kind === "item"))) warns.push(L("warnB.anyHost"));
    return `<h3><img src="${esc(s.img)}" width="28" height="28" style="vertical-align:middle"> ${esc(s.name || L("ui.unnamed"))} ${glyph(s.actions)}</h3>
      ${warns.length ? `<div class="af-warnbox"><ul>${warns.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
      ${this.#balanceHTML()}
      <div class="af-desc">${buildDescription(s)}</div>`;
  }

  #balanceHTML() {
    let r;
    try { r = evaluate(this.spec); } catch (err) { console.error(err); return ""; }
    const kindName = L(`bal.k.${r.kind}`);
    const fit = r.fit.none ? L("bal.fitNone") : r.fit.hi - r.fit.lo >= 12 ? F("bal.fitAll", { kind: kindName }) : r.fit.lo === r.fit.hi ? F("bal.fitOne", { kind: kindName, lv: r.fit.lo }) : F("bal.fitRange", { kind: kindName, lo: r.fit.lo, hi: r.fit.hi, best: r.fit.best });
    const bar = Math.max(2, Math.min(100, Math.round(r.ratio * 50)));
    const names = { damage: "damage", support: "support", control: "control", move: "move" };
    const rows = Object.entries(r.groups).filter(([, v]) => Math.abs(v) > 0.05).map(([k, v]) => `<li>${esc(L(`bal.g.${names[k]}`))}: ${v.toFixed(1)}</li>`).join("");
    const lines = r.items.map((it) => `<li>${esc(L(`bal.i.${it.kind}`))} <b>${it.pts.toFixed(1)}</b></li>`).join("");
    const warns = r.warnings.map((w) => `<li>${esc(L(`bal.w.${w.key}`))}</li>`).join("");
    const lv = r.levels.map((x) => `<span class="af-bal-lv af-bal-${x.grade}" title="${esc(F("bal.lvTip", { lv: x.level, ratio: x.ratio.toFixed(2) }))}">${x.level}</span>`).join("");
    return `<div class="af-bal af-bal-${r.grade}">
      <div class="af-bal-head"><span class="af-bal-grade">${esc(L(`bal.grade.${r.grade}`))}</span><span class="af-bal-sub">${esc(F("bal.vs", { kind: kindName, lv: r.level }))} · ${esc(F("bal.score", { n: r.total.toFixed(1), ref: r.ref.toFixed(1) }))}</span></div>
      <div class="af-bal-bar"><i style="width:${bar}%"></i><b></b></div>
      <div class="af-bal-fit">${esc(fit)}</div>
      <div class="af-bal-lvs" title="${esc(L("bal.lvsTip"))}">${lv}</div>
      <details class="af-more"><summary>${esc(L("bal.detail"))}</summary><div class="af-bal-detail"><ul>${rows}</ul><ul>${lines}</ul><div class="af-muted">${esc(F("bal.mod", { a: r.actionF.toFixed(2), f: r.freqF.toFixed(2) }))}</div><div class="af-muted">${esc(F("bal.basis", { n: r.table }))}</div></div></details>
      ${warns ? `<ul class="af-bal-warn">${warns}</ul>` : ""}
    </div>`;
  }
}

export class ListApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "af-list", classes: ["af-app"], tag: "div", window: { title: "AF.listTitle", icon: "fa-solid fa-scroll", resizable: true }, position: { width: 760, height: 520 } };
  async _prepareContext() { return {}; }
  async _renderHTML() {
    const mine = getEntries().filter((e) => game.user.isGM || e.userId === game.user.id);
    const rows = mine.map((e) => `<tr><td><img src="${esc(e.spec.img)}" width="24" height="24"> ${esc(e.spec.name)}</td><td>${esc(e.userName)}</td><td>${esc(L(`output.${e.spec.output}`))}</td><td><span class="af-status af-s-${e.status}">${esc(L(`status.${e.status}`))}</span>${e.gmNote ? `<br><span class="af-muted">${esc(e.gmNote)}</span>` : ""}</td>
      <td class="af-actions">${e.itemUuid ? `<button data-a="open" data-id="${e.id}" title="${esc(L("ui.openItem"))}"><i class="fa-solid fa-up-right-from-square"></i></button>` : ""}
      ${e.spec.output === "action" && (game.user.isGM || e.status === "approved") ? `<button data-a="grant" data-id="${e.id}" title="${esc(L("ui.grant"))}"><i class="fa-solid fa-wand-sparkles"></i></button>` : ""}
      <button data-a="edit" data-id="${e.id}"><i class="fa-solid fa-pen"></i></button>
      ${game.user.isGM && e.status !== "approved" ? `<button data-a="approve" data-id="${e.id}"><i class="fa-solid fa-check"></i></button><button data-a="reject" data-id="${e.id}"><i class="fa-solid fa-xmark"></i></button>` : ""}
      <button data-a="remove" data-id="${e.id}"><i class="fa-solid fa-trash"></i></button></td></tr>`).join("");
    return `<div class="af-listwrap"><div class="af-listbar"><button data-a="new"><i class="fa-solid fa-hammer"></i> ${esc(L("ui.open"))}</button><button data-a="grantManage"><i class="fa-solid fa-link-slash"></i> ${esc(L("ui.grantManage"))}</button>${game.user.isGM ? `<button data-a="samples"><i class="fa-solid fa-flask"></i> ${esc(L("ui.samples"))}</button>` : ""}</div>
      <table class="af-table"><thead><tr><th>${esc(L("ui.name"))}</th><th>${esc(L("list.user"))}</th><th>${esc(L("ui.output"))}</th><th>${esc(L("list.status"))}</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="af-muted">${esc(L("list.empty"))}</td></tr>`}</tbody></table></div>`;
  }
  _replaceHTML(result, content) { content.innerHTML = result; }
  _onRender() {
    if (this._bound) return;
    this._bound = true;
    this.element.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-a]");
      if (!b) return;
      const id = b.dataset.id;
      const e = getEntries().find((x) => x.id === id);
      switch (b.dataset.a) {
        case "new": return new BuilderApp().render(true);
        case "samples": return (await import("./samples.js")).createSamples();
        case "grant": return e && (await import("./grants.js")).openGrantDialog(e.spec);
        case "grantManage": return (await import("./grants.js")).openGrantManagerPicker();
        case "edit": return new BuilderApp({ entry: e }).render(true);
        case "open": return (await fromUuid(e.itemUuid))?.sheet.render(true);
        case "approve": return request("approve", { id });
        case "reject": { const note = await foundry.applications.api.DialogV2.prompt({ window: { title: L("list.rejectTitle") }, content: `<input type="text" name="n" style="width:100%">`, ok: { callback: (_e, btn) => btn.form.elements.n.value }, rejectClose: false }); return request("reject", { id, note: note ?? "" }); }
        case "remove": return request("remove", { id });
      }
    });
  }
}
