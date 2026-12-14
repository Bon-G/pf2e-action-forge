/** 아이콘 선택기: 지정한 경로의 폴더·하위 폴더·이미지를 목록으로 표시 */
import { MODULE_ID } from "./constants.js";
import { L, esc } from "./i18n.js";

const IMG = /\.(webp|png|jpg|jpeg|svg|gif|avif)$/i;
const FP = () => foundry.applications.apps?.FilePicker?.implementation ?? FilePicker;
const getRoot = () => { try { return game.settings.get(MODULE_ID, "iconRoot") || "icons"; } catch { return "icons"; } };

export function pickIcon(current = "") {
  return new Promise((resolve) => {
    let path = getRoot();
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    foundry.applications.api.DialogV2.wait({
      window: { title: L("picker.title") }, position: { width: 640, height: 600 }, rejectClose: false,
      content: `<div class="af-picker"><div class="af-pk-bar"><input type="text" class="af-pk-path" value="${esc(path)}"><button type="button" data-pk="go">${esc(L("picker.go"))}</button><button type="button" data-pk="root">${esc(L("picker.setRoot"))}</button></div><div class="af-pk-crumb"></div><input type="search" class="af-pk-filter" placeholder="${esc(L("picker.filter"))}"><div class="af-pk-list"></div></div>`,
      buttons: [{ action: "close", label: L("picker.close"), default: true, callback: () => null }],
      render: (_e, dlg) => {
        const el = dlg.element ?? dlg;
        const inp = el.querySelector(".af-pk-path"), list = el.querySelector(".af-pk-list"), crumb = el.querySelector(".af-pk-crumb"), filter = el.querySelector(".af-pk-filter");
        let data = { dirs: [], files: [] };
        const draw = () => {
          const q = filter.value.trim().toLowerCase();
          const name = (p) => decodeURIComponent(p.split("/").pop());
          const up = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
          const dirs = data.dirs.filter((d) => !q || name(d).toLowerCase().includes(q));
          const files = data.files.filter((f) => IMG.test(f) && (!q || name(f).toLowerCase().includes(q))).slice(0, 400);
          crumb.textContent = `/${path}  —  ${F2(data.dirs.length, files.length)}`;
          list.innerHTML = `${path ? `<a class="af-pk-dir" data-path="${esc(up)}"><i class="fa-solid fa-turn-up"></i> ..</a>` : ""}${dirs.map((d) => `<a class="af-pk-dir" data-path="${esc(d)}"><i class="fa-solid fa-folder"></i> ${esc(name(d))}</a>`).join("")}<div class="af-pk-grid">${files.map((f) => `<a class="af-pk-img${f === current ? " on" : ""}" data-src="${esc(f)}" title="${esc(name(f))}"><img loading="lazy" src="${esc(f)}"><span>${esc(name(f))}</span></a>`).join("")}</div>`;
        };
        const F2 = (d, f) => L("picker.count").replace("{d}", d).replace("{f}", f);
        const load = async (p) => {
          path = String(p ?? "").replace(/^\/+|\/+$/g, "");
          inp.value = path;
          list.textContent = "…";
          try { const r = await FP().browse("data", path, { extensions: [".webp", ".png", ".jpg", ".jpeg", ".svg", ".gif", ".avif"] }); data = { dirs: r.dirs ?? [], files: r.files ?? [] }; }
          catch (e) { data = { dirs: [], files: [] }; ui.notifications.warn(L("picker.fail")); }
          draw();
        };
        list.addEventListener("click", (ev) => {
          const d = ev.target.closest(".af-pk-dir"), i = ev.target.closest(".af-pk-img");
          if (d) return load(d.dataset.path);
          if (i) { finish(i.dataset.src); dlg.close?.(); }
        });
        el.querySelector('[data-pk="go"]').addEventListener("click", () => load(inp.value));
        inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); load(inp.value); } });
        el.querySelector('[data-pk="root"]').addEventListener("click", async () => { await game.settings.set(MODULE_ID, "iconRoot", inp.value.trim() || "icons"); ui.notifications.info(L("picker.rootSaved")); });
        filter.addEventListener("input", draw);
        load(path);
      }
    }).then(() => finish(null), () => finish(null));
  });
}
