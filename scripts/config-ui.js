/**
 * Adiciona a seção "Modelo 3D" na configuração de tokens (na cena e protótipo do ator)
 * e de tiles.
 */
import { MODULE_ID, getTokenOptions, getSetting } from "./settings.js";
import { listAnimations, isSupportedModel, loadModel } from "./model-cache.js";
import { PoseStudio } from "./studio/pose-studio.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

const t = key => game.i18n.localize(`TOKENS3D.Config.${key}`);

function resolveTokenData(app) {
  let doc = app.token ?? app.document ?? app.object;
  if ( doc?.documentName === "Actor" ) doc = doc.prototypeToken;
  return doc;
}

function numberField(name, label, value, { step = 0.05, min, max, placeholder = "", hint } = {}) {
  return `
  <div class="form-group">
    <label>${label}</label>
    <div class="form-fields">
      <input type="number" name="flags.${MODULE_ID}.${name}" value="${value ?? ""}" step="${step}"
        ${min !== undefined ? `min="${min}"` : ""} ${max !== undefined ? `max="${max}"` : ""}
        placeholder="${esc(placeholder)}" data-dtype="Number">
    </div>
    ${hint ? `<p class="hint">${hint}</p>` : ""}
  </div>`;
}

function poseOptions(poses, current) {
  const opts = Object.entries(poses ?? {})
    .map(([id, p]) => `<option value="${esc(id)}" ${id === current ? "selected" : ""}>${esc(p.name)}</option>`);
  return `<option value="">${t("PoseNone")}</option>${opts.join("")}`;
}

function animationSelect(name, label, current) {
  return `
  <div class="form-group">
    <label>${label}</label>
    <div class="form-fields">
      <select name="flags.${MODULE_ID}.${name}" class="tokens3d-anim" data-current="${esc(current)}">
        <option value="">${t("AnimAuto")}</option>
        <option value="-">${t("AnimNone")}</option>
        ${current && current !== "-" ? `<option value="${esc(current)}" selected>${esc(current)}</option>` : ""}
      </select>
    </div>
  </div>`;
}

async function populateAnimations(root, path, extra = root.__t3dImported ?? []) {
  root.__t3dImported = extra; // nomes das animações importadas (Mixamo etc.)
  const selects = root.querySelectorAll("select.tokens3d-anim");
  const status = root.querySelector(".tokens3d-status");
  if ( !path || !isSupportedModel(path) ) {
    if ( status ) status.textContent = path ? t("Unsupported") : "";
    return;
  }
  if ( status ) status.textContent = t("Loading");
  let names = [];
  try {
    names = [...await listAnimations(path), ...extra];
    if ( status ) status.textContent = names.length
      ? game.i18n.format("TOKENS3D.Config.AnimCount", { n: names.length })
      : t("NoAnimations");
    // Arquivo só de animação (sem malha) no campo do modelo: o token ficaria invisível.
    let meshes = 0;
    (await loadModel(path)).scene.traverse(o => { if ( o.isMesh ) meshes++; });
    if ( !meshes && status ) {
      status.innerHTML = `<b class="tokens3d-warn">${t("AnimOnlyFile")}</b>`;
    }
  } catch ( err ) {
    console.warn(`${MODULE_ID} |`, err);
    if ( status ) status.textContent = t("LoadFailed");
    return;
  }
  for ( const select of selects ) {
    const current = select.value || select.dataset.current;
    select.querySelectorAll("option.tokens3d-clip, option[value]:not([value='']):not([value='-'])").forEach(o => o.remove());
    for ( const n of names ) {
      const opt = document.createElement("option");
      opt.value = n;
      opt.textContent = n;
      opt.className = "tokens3d-clip";
      if ( n === current ) opt.selected = true;
      select.append(opt);
    }
    if ( current === "-" ) select.value = "-";
  }
}

/** Imagem padrão do Foundry usada quando um tile 3D não tem imagem própria. */
const TILE_PLACEHOLDER = "icons/svg/cube.svg";

export function injectTokenConfig(app, html) {
  injectConfig(app, html, "token");
}

export function injectTileConfig(app, html) {
  injectConfig(app, html, "tile");
}

function injectConfig(app, html, kind) {
  const isTile = kind === "tile";
  // Protótipo de token (configuração do ator), e não um token que está no mapa.
  const protoData = resolveTokenData(app);
  const isPrototype = !isTile && protoData?.documentName !== "Token" && !!(protoData?.actor ?? protoData?.parent);
  const root = html instanceof HTMLElement ? html : (html?.[0] ?? app.element?.[0] ?? app.element);
  if ( !root || root.querySelector(".tokens3d-config") ) return;

  const data = resolveTokenData(app);
  const o = getTokenOptions(data);

  const fieldset = document.createElement("fieldset");
  fieldset.className = "tokens3d-config";
  fieldset.innerHTML = `
    <legend><i class="fas fa-cube"></i> ${t("Legend")}</legend>
    <div class="form-group">
      <label>${t("Model")}</label>
      <div class="form-fields">
        <input type="text" name="flags.${MODULE_ID}.model" value="${esc(o.model)}" placeholder="modelos/heroi.glb">
        <button type="button" class="tokens3d-browse" data-tooltip="${t("Browse")}"><i class="fas fa-file-import"></i></button>
      </div>
      <p class="hint">${t("ModelHint")} <span class="tokens3d-status"></span></p>
    </div>
    ${numberField("scale", t("Scale"), o.scale, { min: 0.05, hint: t("ScaleHint") })}
    ${numberField("zoom", t("Zoom"), o.zoom, { min: 0.1, hint: t("ZoomHint") })}
    ${numberField("facing", t("Facing"), o.facing, { step: 1, hint: t("FacingHint") })}
    ${numberField("cameraAngle", t("CameraAngle"), o.cameraAngle, {
      step: 1, min: 5, max: 90,
      placeholder: `${getSetting("cameraAngle")}° (${t("Global")})`, hint: t("CameraAngleHint")
    })}
    <div class="form-group">
      <label>${t("Pose")}</label>
      <div class="form-fields">
        <select name="flags.${MODULE_ID}.pose" class="tokens3d-pose">${poseOptions(o.poses, o.pose)}</select>
        <button type="button" class="tokens3d-studio-btn"><i class="fas fa-person-walking"></i> ${t("OpenStudio")}</button>
      </div>
      <p class="hint">${t("PoseHint")}</p>
    </div>
    ${animationSelect("idleAnimation", t("IdleAnimation"), o.idleAnimation)}
    ${isTile ? "" : animationSelect("moveAnimation", t("MoveAnimation"), o.moveAnimation)}
    ${numberField("animationSpeed", t("AnimationSpeed"), o.animationSpeed, { min: 0, step: 0.1 })}
    ${isTile ? "" : numberField("moveSpeed", t("MoveSpeed"), o.moveSpeed, {
      step: 0.5, min: 0, placeholder: getSetting("moveSpeed") > 0 ? `${getSetting("moveSpeed")} (${t("Global")})` : t("FoundryDefault"),
      hint: t("MoveSpeedHint")
    })}
    ${isTile ? `<p class="hint">${t("TileHint")}</p>` : `
    <div class="form-group">
      <label>${t("AutoFace")}</label>
      <div class="form-fields">
        <input type="checkbox" name="flags.${MODULE_ID}.autoFace" ${o.autoFace ? "checked" : ""}>
      </div>
      <p class="hint">${t("AutoFaceHint")}</p>
    </div>`}
    ${isPrototype ? `
    <div class="form-group tokens3d-apply">
      <button type="button" class="tokens3d-apply-btn"><i class="fas fa-users-gear"></i> ${t("ApplyToScene")}</button>
      <p class="hint">${t("ApplyToSceneHint")}</p>
    </div>` : ""}`;

  const target = root.querySelector('.tab[data-tab="appearance"]')
    ?? (isTile ? root.querySelector('.tab[data-tab="basic"]') : null)
    ?? root.querySelector(".tab")
    ?? root.querySelector("form")
    ?? root;
  target.append(fieldset);

  const input = fieldset.querySelector(`input[name="flags.${MODULE_ID}.model"]`);
  fieldset.querySelector(".tokens3d-browse").addEventListener("click", ev => {
    ev.preventDefault();
    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    new FP({
      type: "graphics",
      current: input.value,
      callback: path => {
        input.value = path;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        populateAnimations(fieldset, path);
        if ( isTile ) ensureTilePlaceholder(root);
      }
    }).render(true);
  });
  input.addEventListener("change", () => {
    populateAnimations(fieldset, input.value.trim());
    if ( isTile && input.value.trim() ) ensureTilePlaceholder(root);
  });

  fieldset.querySelector(".tokens3d-studio-btn").addEventListener("click", ev => {
    ev.preventDefault();
    const path = input.value.trim();
    if ( !path ) return ui.notifications.warn(t("ChooseModelFirst"));
    const live = () => app.element?.querySelector?.(".tokens3d-config") ?? fieldset;
    new PoseStudio({
      modelPath: path,
      tokenData: data,
      onAnimationsChanged: async (names, roles = {}) => {
        const fs = live();
        const field = fs.querySelector(`input[name="flags.${MODULE_ID}.model"]`);
        // Atualiza o valor escolhido antes de repovoar, para o formulário não salvar o valor antigo por cima.
        if ( roles.idle ) fs.querySelector(`select[name="flags.${MODULE_ID}.idleAnimation"]`)?.setAttribute("data-current", roles.idle);
        if ( roles.move ) fs.querySelector(`select[name="flags.${MODULE_ID}.moveAnimation"]`)?.setAttribute("data-current", roles.move);
        for ( const [k, v] of [["idleAnimation", roles.idle], ["moveAnimation", roles.move]] ) {
          const sel = fs.querySelector(`select[name="flags.${MODULE_ID}.${k}"]`);
          if ( v && sel ) sel.value = "";
        }
        await populateAnimations(fs, field?.value.trim() || path, names);
      },
      onChange: (poses, useId) => {
        const sel = live().querySelector("select.tokens3d-pose");
        if ( !sel ) return;
        const current = useId ?? sel.value;
        sel.innerHTML = poseOptions(poses, current);
      },
      onModelExported: (exported, { use } = {}) => {
        const field = live().querySelector(`input[name="flags.${MODULE_ID}.model"]`);
        if ( use && field ) {
          // Esqueleto novo salvo: o token passa a usar o arquivo novo.
          field.value = exported;
          field.dispatchEvent(new Event("change", { bubbles: true }));
        } else {
          ui.notifications.info(game.i18n.format("TOKENS3D.Config.ExportedHint", { path: exported }));
        }
      }
    }).render(true);
  });

  if ( isPrototype ) {
    fieldset.querySelector(".tokens3d-apply-btn").addEventListener("click", ev => {
      ev.preventDefault();
      applyPrototypeToScene(app, root, data);
    });
  }

  if ( o.model ) populateAnimations(fieldset, o.model, Object.values(o.animations).map(a => a.name));
  app.setPosition?.({ height: "auto" });
}

/** Tiles precisam de uma imagem para existir no canvas; preenche com o cubo do Foundry se estiver vazia. */
function ensureTilePlaceholder(root) {
  const field = root.querySelector('[name="texture.src"]');
  if ( !field || field.value ) return;
  field.value = TILE_PLACEHOLDER;
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Copia as opções 3D do protótipo (incluindo o que ainda não foi salvo no formulário, as poses e as
 * animações importadas) para os tokens desse ator que já estão na cena atual.
 */
async function applyPrototypeToScene(app, root, data) {
  const actor = data?.actor ?? data?.parent;
  const scene = canvas?.scene;
  if ( !actor || !scene ) return;
  const tokens = scene.tokens.filter(t => t.actorId === actor.id);
  if ( !tokens.length ) return ui.notifications.info(t("ApplyNone"));

  // Valores atuais do formulário (mesmo sem salvar) só da seção do módulo.
  const form = app.form ?? root.querySelector("form") ?? root.closest?.("form");
  const FDE = foundry.applications?.ux?.FormDataExtended ?? globalThis.FormDataExtended;
  let fromForm = {};
  try {
    const flat = new FDE(form).object;
    const mine = Object.fromEntries(Object.entries(flat).filter(([k]) => k.startsWith(`flags.${MODULE_ID}.`)));
    fromForm = foundry.utils.expandObject(mine).flags?.[MODULE_ID] ?? {};
  } catch ( err ) {
    console.warn(`${MODULE_ID} | não foi possível ler o formulário; usando o protótipo salvo`, err);
  }
  const saved = foundry.utils.deepClone(data.flags?.[MODULE_ID] ?? {});
  const flags = foundry.utils.mergeObject(saved, fromForm, { inplace: false });

  const updates = tokens.filter(t => t.canUserModify?.(game.user, "update") ?? true)
    .map(t => ({ _id: t.id, [`flags.${MODULE_ID}`]: flags }));
  if ( !updates.length ) return ui.notifications.warn(t("ApplyNoPermission"));
  await scene.updateEmbeddedDocuments("Token", updates);
  ui.notifications.info(game.i18n.format("TOKENS3D.Config.Applied", { n: updates.length }));
}
