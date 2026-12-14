/** 굴림판 팝업: 여러 번의 판정/선택을 한 창에서 모두 마친 뒤 한 번에 결과를 돌려준다 */
import { L, F, esc } from "./i18n.js";
import { bestIndex } from "./geometry.js";

/**
 * plan = {
 *   title, img, mode: "single"|"multi"|"best"|"sweep"|"pierce",
 *   rows: [{ id, kind: "attack"|"skill", label, targets:[{id,name,img}], targetId, needs?: rowId }],
 *   roll: async (row, targetId) => ({ total, d20, degree, dc, ok, text, per?: [{id,name,degree,ac}] }) | null,
 *   lineTargets?: async (row) => [{ id, name, enemy, hit, ac }]
 * }
 * 반환: null(취소) | { rows:[{id,targetId,roll,skipped}], chosen, line:[ids] }
 */
export function openBoard(plan) {
  const st = {
    rows: plan.rows.map((r) => ({ ...r, roll: null, skipped: false, targetId: r.targetId ?? r.targets?.[0]?.id ?? null })),
    chosen: null, line: [], lineList: [], busy: false, warn: ""
  };
  const best = plan.mode === "best";
  const nameOf = (r, id) => r.targets?.find((t) => t.id === id)?.name ?? "";
  const degTxt = (d) => (d == null ? "" : L(`degree.${d}`));

  const rowHTML = (r, i) => {
    const sel = (r.targets?.length ?? 0) > 1 || (plan.mode === "multi" && (r.targets?.length ?? 0) > 0)
      ? `<select data-i="${i}" class="af-brow-target" ${r.roll ? "disabled" : ""}><option value="">${esc(L("board.pickTarget"))}</option>${r.targets.map((t) => `<option value="${esc(t.id)}" ${t.id === r.targetId ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>`
      : `<span class="af-brow-tname">${esc(nameOf(r, r.targetId) || (plan.mode === "sweep" ? L("board.allAdjacent") : L("board.noTarget")))}</span>`;
    let res = "";
    if (r.skipped) res = `<span class="af-muted">${esc(L("board.skipped"))}</span>`;
    else if (r.roll) {
      const per = r.roll.per?.length ? `<div class="af-brow-per">${r.roll.per.map((p) => `<span class="af-deg af-deg-${p.degree}">${esc(p.name)} (AC ${p.ac}): ${esc(degTxt(p.degree))}</span>`).join("")}</div>` : "";
      res = `<b class="af-total">${esc(r.roll.total)}</b> <span class="af-muted">(d20 ${esc(r.roll.d20 ?? "?")}${r.roll.dc ? ` / DC ${esc(r.roll.dc)}` : ""})</span> ${r.roll.degree != null ? `<span class="af-deg af-deg-${r.roll.degree}">${esc(degTxt(r.roll.degree))}</span>` : ""}${per}`;
    }
    const locked = r.needs && !st.rows.find((x) => x.id === r.needs)?.roll?.ok && !r.skipped;
    const btn = r.roll || r.skipped ? "" : `<button type="button" class="af-roll" data-i="${i}" ${locked || st.busy ? "disabled" : ""}><i class="fa-solid fa-dice-d20"></i> ${esc(L("board.roll"))}</button>`;
    const cls = ["af-brow", r.roll ? "af-rolled" : "", r.skipped ? "af-skip" : "", best && r.roll ? "af-pickable" : "", st.chosen === r.id ? "af-chosen" : "", best && r.roll && bestIndex(st.rows.map((x) => x.roll?.total ?? null)) === i ? "af-best" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}" data-row="${i}"><span class="af-brow-label">${esc(r.label)}</span>${sel}<span class="af-brow-res">${res}</span>${btn}</div>`;
  };
  const lineHTML = () => {
    if (!st.lineList.length) return "";
    return `<div class="af-line"><b>${esc(L("board.lineTitle"))}</b>${st.lineList.map((t) => `<label class="af-line-row"><input type="checkbox" data-line="${esc(t.id)}" ${st.line.includes(t.id) ? "checked" : ""}> ${esc(t.name)} <span class="af-muted">AC ${esc(t.ac ?? "?")}</span> ${t.hit ? `<span class="af-deg af-deg-2">${esc(L("board.lineHit"))}</span>` : `<span class="af-deg af-deg-1">${esc(L("board.lineMiss"))}</span>`}${t.enemy ? "" : ` <span class="af-deg af-deg-0">${esc(L("board.lineAlly"))}</span>`}</label>`).join("")}</div>`;
  };
  const hint = () => (best ? L("board.hintBest") : plan.mode === "multi" ? L("board.hintMulti") : plan.mode === "sweep" ? L("board.hintSweep") : plan.mode === "pierce" ? L("board.hintPierce") : "");
  const bodyHTML = () => `${hint() ? `<p class="af-muted af-board-hint">${esc(hint())}</p>` : ""}<div class="af-brows">${st.rows.map(rowHTML).join("")}</div>${lineHTML()}${st.warn ? `<p class="af-board-warn">${esc(st.warn)}</p>` : ""}`;

  const ready = () => {
    const live = st.rows.filter((r) => !r.skipped);
    if (!live.length || live.some((r) => !r.roll)) return false;
    if (best && !st.chosen) return false;
    if (plan.mode === "multi") {
      const ids = live.map((r) => r.targetId).filter(Boolean);
      if (new Set(ids).size !== ids.length) return false;
    }
    return true;
  };

  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    foundry.applications.api.DialogV2.wait({
      window: { title: plan.title }, classes: ["af-glow-dialog", "af-board"], position: { width: 560 }, rejectClose: false,
      content: `<h3 class="af-dlg-title">${plan.img ? `<img src="${esc(plan.img)}" width="24" height="24" style="vertical-align:middle"> ` : ""}${esc(plan.title)}</h3><div class="af-board-body">${bodyHTML()}</div>`,
      buttons: [
        { action: "ok", label: L("board.confirm"), default: true, callback: () => ({ rows: st.rows.map((r) => ({ id: r.id, targetId: r.targetId, roll: r.roll, skipped: r.skipped })), chosen: st.chosen, line: st.line }) },
        { action: "cancel", label: L("ui.cancel"), callback: () => null }
      ],
      render: (_e, dlg) => {
        const el = dlg.element ?? dlg;
        const body = el.querySelector(".af-board-body");
        const okBtn = el.querySelector('button[data-action="ok"]');
        const refresh = () => {
          if (!ready() && st.rows.filter((r) => !r.skipped).every((r) => r.roll) && plan.mode === "multi") {
            const ids = st.rows.filter((r) => !r.skipped).map((r) => r.targetId).filter(Boolean);
            st.warn = new Set(ids).size !== ids.length ? L("board.needDistinct") : "";
          } else st.warn = "";
          body.innerHTML = bodyHTML();
          if (okBtn) okBtn.disabled = !ready();
        };
        refresh();
        body.addEventListener("change", (ev) => {
          const t = ev.target;
          if (t.classList.contains("af-brow-target")) { st.rows[Number(t.dataset.i)].targetId = t.value || null; refresh(); }
          else if (t.dataset.line !== undefined) { const id = t.dataset.line; st.line = t.checked ? [...new Set([...st.line, id])] : st.line.filter((x) => x !== id); }
        });
        body.addEventListener("click", async (ev) => {
          const rb = ev.target.closest(".af-roll");
          if (rb && !st.busy) {
            const i = Number(rb.dataset.i), r = st.rows[i];
            if (plan.mode === "multi" && !r.targetId && (r.targets?.length ?? 0)) { st.warn = L("board.pickFirst"); return refresh(); }
            st.busy = true; refresh();
            try {
              const res = await plan.roll(r, r.targetId);
              if (res) {
                r.roll = res;
                for (const x of st.rows) if (x.needs === r.id && !res.ok) x.skipped = true;
                if (plan.mode === "pierce" && plan.lineTargets) { st.lineList = (await plan.lineTargets(r)) ?? []; st.line = st.lineList.filter((t) => t.hit && t.enemy).map((t) => t.id); }
              }
            } catch (e) { console.error("pf2e-action-forge", e); ui.notifications.error(String(e?.message ?? e)); }
            st.busy = false; refresh();
            return;
          }
          const row = ev.target.closest(".af-pickable");
          if (row && best) { st.chosen = st.rows[Number(row.dataset.row)].id; refresh(); }
        });
      }
    }).then((v) => fin(v ?? null), () => fin(null));
  });
}

/** 단순 목록에서 여러 개 고르기 (체크박스). items: [{id,name,img,note,checked}] → 선택된 id 배열 또는 null */
export function pickMany({ title, intro, items, okLabel }) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const rows = items.map((t) => `<label class="af-line-row"><input type="checkbox" data-id="${esc(t.id)}" ${t.checked ? "checked" : ""}> ${t.img ? `<img src="${esc(t.img)}" width="22" height="22" style="vertical-align:middle">` : ""} ${esc(t.name)} ${t.note ? `<span class="af-muted">${esc(t.note)}</span>` : ""}</label>`).join("");
    foundry.applications.api.DialogV2.wait({
      window: { title }, classes: ["af-glow-dialog"], position: { width: 420 }, rejectClose: false,
      content: `<h3 class="af-dlg-title">${esc(title)}</h3>${intro ? `<p class="af-muted">${esc(intro)}</p>` : ""}<div class="af-line">${rows}</div>`,
      buttons: [
        { action: "ok", label: okLabel ?? L("board.confirm"), default: true, callback: (_e, _b, dlg) => [...(dlg.element ?? dlg).querySelectorAll("input[data-id]:checked")].map((x) => x.dataset.id) },
        { action: "cancel", label: L("ui.cancel"), callback: () => null }
      ]
    }).then((v) => fin(v ?? null), () => fin(null));
  });
}

/** 대상별 선택지 고르기. rows: [{id,name,img,note, options:[{id,label}] }] → { [rowId]: [optionId...] } 또는 null. max: 대상당 선택 가능 수 */
export function pickPerTarget({ title, intro, rows, max = 1, okLabel }) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const html = rows.map((t) => `<div class="af-pt" data-id="${esc(t.id)}"><div class="af-pt-head">${t.img ? `<img src="${esc(t.img)}" width="22" height="22" style="vertical-align:middle"> ` : ""}<b>${esc(t.name)}</b> <span class="af-muted">${esc(t.note ?? "")}</span></div><div class="af-pt-opts">${t.options.map((o) => `<label class="af-chip"><input type="${max === 1 ? "radio" : "checkbox"}" name="pt-${esc(t.id)}" data-opt="${esc(o.id)}"> ${esc(o.label)}</label>`).join("")}${max === 1 ? `<label class="af-chip"><input type="radio" name="pt-${esc(t.id)}" data-opt="" checked> ${esc(L("board.nothing"))}</label>` : ""}</div></div>`).join("");
    foundry.applications.api.DialogV2.wait({
      window: { title }, classes: ["af-glow-dialog"], position: { width: 520 }, rejectClose: false,
      content: `<h3 class="af-dlg-title">${esc(title)}</h3>${intro ? `<p class="af-muted">${esc(intro)}</p>` : ""}<div class="af-ptlist">${html}</div>`,
      render: (_e, dlg) => {
        const el = dlg.element ?? dlg;
        if (max > 1) el.addEventListener("change", (ev) => {
          const g = ev.target.closest(".af-pt");
          const on = [...g.querySelectorAll("input:checked")];
          if (on.length > max) ev.target.checked = false;
        });
      },
      buttons: [
        { action: "ok", label: okLabel ?? L("board.confirm"), default: true, callback: (_e, _b, dlg) => {
          const out = {};
          for (const g of (dlg.element ?? dlg).querySelectorAll(".af-pt")) out[g.dataset.id] = [...g.querySelectorAll("input:checked")].map((x) => x.dataset.opt).filter(Boolean);
          return out;
        } },
        { action: "cancel", label: L("ui.cancel"), callback: () => null }
      ]
    }).then((v) => fin(v ?? null), () => fin(null));
  });
}

/** 토큰 하나 고르기 (표식 대상 등). tokens: [{id,name,img,note}] */
export function pickOne({ title, intro, items }) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const rows = items.map((t) => `<a class="af-wpn" data-id="${esc(t.id)}"><img src="${esc(t.img)}"><span>${esc(t.name)}</span><em>${esc(t.note ?? "")}</em></a>`).join("");
    foundry.applications.api.DialogV2.wait({
      window: { title }, classes: ["af-glow-dialog"], position: { width: Math.min(560, 120 + items.length * 110) }, rejectClose: false,
      content: `<h3 class="af-dlg-title">${esc(title)}</h3>${intro ? `<p class="af-muted" style="text-align:center">${esc(intro)}</p>` : ""}<div class="af-wpn-grid">${rows}</div>`,
      buttons: [{ action: "cancel", label: L("ui.cancel"), callback: () => null }],
      render: (_e, dlg) => {
        const el = dlg.element ?? dlg;
        el.querySelector(".af-wpn-grid")?.addEventListener("click", (ev) => {
          const a = ev.target.closest(".af-wpn");
          if (!a) return;
          fin(a.dataset.id);
          dlg.close?.();
        });
      }
    }).then(() => fin(null), () => fin(null));
  });
}

/** 확인 대기 팝업(비차단): 이동 등 직접 수행해야 하는 단계 */
export function waitDone({ title, text, okLabel, skipLabel }) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    foundry.applications.api.DialogV2.wait({
      window: { title }, classes: ["af-glow-dialog"], position: { width: 380 }, rejectClose: false,
      content: `<h3 class="af-dlg-title">${esc(title)}</h3><p style="text-align:center">${esc(text)}</p>`,
      buttons: [
        { action: "ok", label: okLabel ?? L("board.moved"), default: true, callback: () => true },
        { action: "skip", label: skipLabel ?? L("board.skip"), callback: () => false }
      ]
    }).then((v) => fin(v === true), () => fin(false));
  });
}
