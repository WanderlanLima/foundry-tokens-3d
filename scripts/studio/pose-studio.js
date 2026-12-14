/**
 * Studio de pose: janela com o modelo em 3D onde se escolhe um osso, gira (ou move, no osso raiz)
 * e salva a pose no token. Também exporta o modelo posado como .glb.
 * Para modelos sem esqueleto, o modo "Criar esqueleto" gera um a partir de pontos clicados.
 */
import { THREE, OrbitControls, TransformControls, GLTFExporter } from "../vendor/three-bundle.js";
import { instantiateModel } from "../model-cache.js";
import { MODULE_ID, getTokenOptions } from "../settings.js";
import {
  boneKeyMap, captureState, restoreState, serializePose, applyPose, newPoseId
} from "../pose-utils.js";
import { updatePlaceableData } from "../doc-utils.js";
import {
  RIG_TEMPLATES, rigSteps, mirrorPoints, pickInteriorPoint, buildRig, hasSkin,
  storeRigMetadata, detectRigTemplate, reconstructRig, unrig
} from "./auto-rig.js";
import { getImportedClip, listSourceClips } from "../retarget.js";
import { IDLE_RE, MOVE_RE } from "../token-renderer.js";

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const DEG = Math.PI / 180;
const UNDO_LIMIT = 60;

const t = (key, data) => data
  ? game.i18n.format(`TOKENS3D.Studio.${key}`, data)
  : game.i18n.localize(`TOKENS3D.Studio.${key}`);

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

/** Nome legível do arquivo (sem %20 e outros códigos de URL). */
function fileLabel(path) {
  const name = String(path ?? "").split("/").pop() ?? "";
  try { return decodeURIComponent(name); } catch { return name; }
}

/** Botão de lixeira de um ponto na lista de passos. */
const trash = key => ` <a class="t3d-del" data-del="${key}" data-tooltip="${game.i18n.localize("TOKENS3D.Studio.Rig.DeleteTip")}"><i class="fas fa-trash"></i></a>`;

export class PoseStudio extends ApplicationV2 {
  /**
   * @param {object} options
   * @param {string} options.modelPath   Caminho do modelo.
   * @param {object} options.tokenData   TokenDocument, TileDocument ou PrototypeToken.
   * @param {Function} [options.onChange] Chamado com (poses, poseId) após salvar.
   * @param {Function} [options.onModelExported] Chamado com o caminho do .glb exportado.
   */
  constructor(options = {}) {
    super(options);
    this.modelPath = options.modelPath;
    this.tokenData = options.tokenData;
    this.onChange = options.onChange;
    this.onModelExported = options.onModelExported;
    this.onAnimationsChanged = options.onAnimationsChanged;
    this.imported = { ...getTokenOptions(options.tokenData).animations };
    this.poses = { ...getTokenOptions(this.tokenData).poses };
    this.currentPoseId = getTokenOptions(this.tokenData).pose || "";
    this.selected = null;
    this.undoStack = [];
    this._closed = false;
  }

  static DEFAULT_OPTIONS = {
    id: "tokens3d-studio-{id}",
    classes: ["tokens3d-studio"],
    tag: "div",
    window: { title: "TOKENS3D.Studio.Title", icon: "fas fa-person-walking", resizable: true },
    position: { width: 1060, height: 700 }
  };

  get title() {
    return `${t("Title")} — ${fileLabel(this.modelPath)}`;
  }

  /* -------------------------------------------- */
  /*  HTML                                        */
  /* -------------------------------------------- */

  async _renderHTML() {
    return `
    <div class="t3d-studio">
      <div class="t3d-viewport">
        <div class="t3d-toolbar">
          <span class="t3d-bone-tools">
            <button type="button" data-action-t3d="rotate" class="active" data-tooltip="${t("RotateTip")}"><i class="fas fa-rotate"></i> ${t("Rotate")}</button>
            <button type="button" data-action-t3d="translate" data-tooltip="${t("MoveTip")}"><i class="fas fa-arrows-up-down-left-right"></i> ${t("Move")}</button>
            <span class="sep"></span>
          </span>
          <button type="button" data-action-t3d="cam-pan" data-tooltip="${t("PanTip")}"><i class="fas fa-hand"></i> ${t("Pan")}</button>
          <button type="button" data-action-t3d="zoom-in" data-tooltip="${t("ZoomIn")}"><i class="fas fa-magnifying-glass-plus"></i></button>
          <button type="button" data-action-t3d="zoom-out" data-tooltip="${t("ZoomOut")}"><i class="fas fa-magnifying-glass-minus"></i></button>
          <span class="sep"></span>
          <button type="button" data-action-t3d="toggle-bones" class="active"><i class="fas fa-bone"></i> ${t("ShowBones")}</button>
          <button type="button" data-action-t3d="undo" data-tooltip="Ctrl+Z"><i class="fas fa-rotate-left"></i> ${t("Undo")}</button>
          <button type="button" data-action-t3d="frame"><i class="fas fa-expand"></i> ${t("Frame")}</button>
          <button type="button" data-action-t3d="view-front"><i class="fas fa-user"></i> ${t("ViewFront")}</button>
          <button type="button" data-action-t3d="view-side"><i class="fas fa-user-large"></i> ${t("ViewSide")}</button>
          <span class="sep"></span>
          <button type="button" data-action-t3d="rig-mode" class="t3d-rig-btn" hidden><i class="fas fa-bone"></i> ${t("Rig.Create")}</button>
          <button type="button" data-action-t3d="rig-edit" class="t3d-rig-edit-btn" hidden><i class="fas fa-bone"></i> ${t("Rig.Edit")}</button>
        </div>
        <div class="t3d-canvas-host"></div>
        <div class="t3d-status">${t("Loading")}</div>
      </div>
      <aside class="t3d-panel">
        <section class="t3d-rig" hidden>
          <h4><i class="fas fa-bone"></i> ${t("Rig.Create")}</h4>
          <div class="t3d-row">
            <select class="t3d-rig-template">
              <option value="humanoid">${t("Rig.Humanoid")}</option>
              <option value="quadruped">${t("Rig.Quadruped")}</option>
              <option value="chain">${t("Rig.Chain")}</option>
            </select>
          </div>
          <label class="t3d-row t3d-check"><input type="checkbox" class="t3d-rig-mirror" checked> ${t("Rig.Mirror")}</label>
          <p class="t3d-rig-current"></p>
          <ol class="t3d-rig-steps"></ol>
          <div class="t3d-row t3d-buttons">
            <button type="button" data-action-t3d="rig-back"><i class="fas fa-arrow-left"></i> ${t("Rig.Back")}</button>
            <button type="button" data-action-t3d="rig-delete" data-tooltip="${t("Rig.DeleteTip")}"><i class="fas fa-trash"></i> ${t("Rig.Delete")}</button>
            <button type="button" data-action-t3d="rig-skip"><i class="fas fa-forward"></i> ${t("Rig.Skip")}</button>
            <button type="button" data-action-t3d="rig-reset"><i class="fas fa-rotate"></i> ${t("Rig.Reset")}</button>
            <button type="button" data-action-t3d="rig-straighten" data-tooltip="${t("Rig.StraightenTip")}"><i class="fas fa-ruler-vertical"></i> ${t("Rig.Straighten")}</button>
          </div>
          <div class="t3d-row t3d-buttons">
            <button type="button" data-action-t3d="rig-cancel">${t("Rig.Cancel")}</button>
            <button type="button" data-action-t3d="rig-build" class="t3d-primary"><i class="fas fa-wand-magic-sparkles"></i> ${t("Rig.Build")}</button>
          </div>
          <p class="hint">${t("Rig.Hint")}</p>
        </section>
        <section class="t3d-rig-done" hidden>
          <h4><i class="fas fa-circle-check"></i> ${t("Rig.DoneTitle")}</h4>
          <p class="hint t3d-rig-done-text"></p>
          <button type="button" data-action-t3d="rig-save" class="t3d-primary"><i class="fas fa-floppy-disk"></i> ${t("Rig.SaveModel")}</button>
        </section>
        <div class="t3d-pose-ui">
        <section>
          <h4>${t("Pose")}</h4>
          <div class="t3d-row">
            <select class="t3d-pose-select"></select>
          </div>
          <div class="t3d-row t3d-buttons">
            <button type="button" data-action-t3d="new-pose"><i class="fas fa-plus"></i> ${t("New")}</button>
            <button type="button" data-action-t3d="rename-pose"><i class="fas fa-pen"></i> ${t("Rename")}</button>
            <button type="button" data-action-t3d="delete-pose"><i class="fas fa-trash"></i> ${t("Delete")}</button>
          </div>
        </section>
        <section class="t3d-base">
          <h4>${t("StartFrom")}</h4>
          <div class="t3d-row">
            <select class="t3d-clip"><option value="">${t("RestPose")}</option></select>
          </div>
          <div class="t3d-row">
            <input type="range" class="t3d-time" min="0" max="1" step="0.01" value="0" disabled>
            <span class="t3d-time-label">0.00s</span>
          </div>
          <p class="hint">${t("StartFromHint")}</p>
        </section>
        <section class="t3d-bone">
          <h4>${t("SelectedBone")}: <span class="t3d-bone-name">—</span></h4>
          ${["x", "y", "z"].map(a => `
          <div class="t3d-row t3d-axis">
            <label>${a.toUpperCase()}</label>
            <input type="range" data-axis="${a}" min="-180" max="180" step="1" value="0" disabled>
            <input type="number" data-axis-num="${a}" min="-180" max="180" step="1" value="0" disabled>
          </div>`).join("")}
          <div class="t3d-row t3d-buttons">
            <button type="button" data-action-t3d="reset-bone"><i class="fas fa-eraser"></i> ${t("ResetBone")}</button>
            <button type="button" data-action-t3d="reset-all"><i class="fas fa-person"></i> ${t("ResetAll")}</button>
          </div>
        </section>
        <section class="t3d-anims">
          <h4>${t("Anim.Title")} <span class="t3d-anim-count"></span></h4>
          <ul class="t3d-anim-list"></ul>
          <label class="t3d-row t3d-check"><input type="checkbox" class="t3d-anim-inplace" checked> ${t("Anim.InPlace")}</label>
          <div class="t3d-row t3d-buttons">
            <button type="button" data-action-t3d="anim-stop" disabled><i class="fas fa-stop"></i> ${t("Anim.Stop")}</button>
            <button type="button" data-action-t3d="anim-import" class="t3d-primary"><i class="fas fa-file-import"></i> ${t("Anim.Import")}</button>
          </div>
          <p class="hint">${t("Anim.Hint")}</p>
        </section>
        <section class="t3d-bones-section">
          <h4>${t("Bones")} <span class="t3d-bone-count"></span></h4>
          <input type="search" class="t3d-filter" placeholder="${t("Filter")}">
          <ul class="t3d-bone-list"></ul>
        </section>
        <footer class="t3d-footer">
          <button type="button" data-action-t3d="save"><i class="fas fa-floppy-disk"></i> ${t("Save")}</button>
          <button type="button" data-action-t3d="save-use" class="t3d-primary"><i class="fas fa-check"></i> ${t("SaveUse")}</button>
          <button type="button" data-action-t3d="export"><i class="fas fa-file-export"></i> ${t("Export")}</button>
        </footer>
        </div>
      </aside>
    </div>`;
  }

  _replaceHTML(result, content) {
    // A janela é montada uma única vez; o restante é atualizado direto no DOM.
    if ( !this._built ) {
      content.innerHTML = result;
      this._built = true;
    }
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender?.(context, options);
    this.root = this.element.querySelector(".t3d-studio");
    this._bindUI();
    try {
      await this._initScene();
      this._setStatus(this.bones.size ? t("Hint") : t("NoSkeleton"));
    } catch ( err ) {
      console.error(`${MODULE_ID} |`, err);
      this._setStatus(t("LoadFailed"));
    }
  }

  /* -------------------------------------------- */
  /*  Cena 3D                                     */
  /* -------------------------------------------- */

  async _initScene() {
    const host = this.root.querySelector(".t3d-canvas-host");
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x2b2d31, 1);
    host.append(renderer.domElement);

    const scene = this.scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.3));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(-2, 4, 3);
    scene.add(sun);
    const grid = new THREE.GridHelper(4, 16, 0x666666, 0x3c3c3c);
    scene.add(grid);

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    this.orbit = new OrbitControls(this.camera, renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.zoomToCursor = true; // zoom (roda ou pinça) aproxima de onde o cursor/dedos estão
    this._setCameraPan(false);

    const { object, animations } = await instantiateModel(this.modelPath);
    if ( this._closed ) return;
    this.model = object;
    this.fileClips = animations;
    this.importedClips = new Map();
    this.clips = [...animations];
    this.height = object.userData.height ?? 1;
    scene.add(object);
    object.updateMatrixWorld(true);

    this.mixer = new THREE.AnimationMixer(object);
    this.handles = new THREE.Group();
    scene.add(this.handles);
    this.rigGroup = new THREE.Group();
    scene.add(this.rigGroup);
    this._setupBones();

    this.gizmo = new TransformControls(this.camera, renderer.domElement);
    this.gizmo.setMode("rotate");
    this.gizmo.setSpace("local");
    this.gizmo.setSize(0.75);
    this.gizmo.addEventListener("dragging-changed", ev => {
      this.orbit.enabled = !ev.value;
      if ( ev.value ) this._pushUndo();
    });
    this.gizmo.addEventListener("objectChange", () => {
      if ( this.rigMode ) return this._onMarkerMoved();
      this._syncBoneFields();
    });
    scene.add(this.gizmo.getHelper?.() ?? this.gizmo);

    await this._loadImported();
    this._fillClipList();
    this._fillAnimList();
    this._fillPoseList();
    this._updateRigButtons();

    // Abre na pose ativa do token, se houver.
    if ( this.currentPoseId && this.poses[this.currentPoseId] ) applyPose(this.bones, this.poses[this.currentPoseId], this.rest);

    this._frame();
    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(host);
    this._resize();

    renderer.domElement.addEventListener("pointerdown", ev => this._onPointerDown(ev));
    renderer.domElement.addEventListener("pointerup", ev => this._onPointerUp(ev));
    renderer.domElement.addEventListener("pointercancel", ev => { this._pointers?.delete(ev.pointerId); this._down = null; });
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  /** (Re)cria o mapa de ossos, o estado de repouso, as juntas clicáveis e a lista. */
  _setupBones() {
    const object = this.model;
    this.bones = boneKeyMap(object);
    this.rest = captureState(this.bones);

    if ( this.skeletonHelper ) {
      this.scene.remove(this.skeletonHelper);
      this.skeletonHelper.dispose?.();
    }
    this.skeletonHelper = new THREE.SkeletonHelper(object);
    this.skeletonHelper.material.depthTest = false;
    this.skeletonHelper.material.transparent = true;
    this.skeletonHelper.renderOrder = 998;
    this.skeletonHelper.visible = this.handles.visible;
    this.scene.add(this.skeletonHelper);

    this.handles.clear();
    const r = 0.014 * Math.max(1, this.height);
    const geo = new THREE.SphereGeometry(r, 12, 8);
    for ( const [key, bone] of this.bones ) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x7fd3ff, depthTest: false, transparent: true, opacity: 0.9 });
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 999;
      m.userData.boneKey = key;
      m.userData.bone = bone;
      this.handles.add(m);
    }
    this._fillBoneList();
  }

  /**
   * Liga/desliga o modo "Arrastar tela": a câmera não gira, arrastar (mouse ou um dedo)
   * só desloca a vista em 2D, e a roda/pinça dá zoom. Ideal para marcar pontos com precisão.
   */
  _setCameraPan(on) {
    this.cameraPan = !!on;
    const o = this.orbit;
    if ( !o ) return;
    o.enableRotate = !on;
    o.mouseButtons = on
      ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    o.touches = on
      ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
      : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.root?.querySelector('[data-action-t3d="cam-pan"]')?.classList.toggle("active", this.cameraPan);
  }

  /** Aproxima (<1) ou afasta (>1) a câmera do alvo. */
  _zoom(factor) {
    const offset = this.camera.position.clone().sub(this.orbit.target);
    const len = THREE.MathUtils.clamp(offset.length() * factor, 0.05, 50);
    this.camera.position.copy(this.orbit.target).add(offset.setLength(len));
    this.orbit.update();
  }

  _resize() {
    const host = this.root?.querySelector(".t3d-canvas-host");
    if ( !host || !this.renderer ) return;
    const w = Math.max(host.clientWidth, 50), h = Math.max(host.clientHeight, 50);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _frame(view = "angle") {
    const h = this.height;
    this.orbit.target.set(0, h / 2, 0);
    const dist = Math.max(h, 1) * 2.4;
    if ( view === "front" ) this.camera.position.set(0, h / 2, dist);
    else if ( view === "side" ) this.camera.position.set(dist, h / 2, 0);
    else this.camera.position.set(dist * 0.35, h * 0.75, dist);
    this.orbit.update();
  }

  _loop(now) {
    if ( this._closed ) return;
    requestAnimationFrame(this._loop);
    const dt = Math.min(((now ?? 0) - (this._lastNow ?? now ?? 0)) / 1000, 0.1);
    this._lastNow = now;
    if ( this.playing ) this.mixer.update(dt > 0 ? dt : 0);
    const tmp = new THREE.Vector3();
    for ( const m of this.handles.children ) {
      m.userData.bone.getWorldPosition(tmp);
      m.position.copy(tmp);
      const sel = m.userData.boneKey === this.selected;
      m.material.color.setHex(sel ? 0xffb02e : 0x7fd3ff);
      m.scale.setScalar(sel ? 1.5 : 1);
    }
    this.orbit.update();
    this.renderer.render(this.scene, this.camera);
  }

  /* -------------------------------------------- */
  /*  Seleção                                     */
  /* -------------------------------------------- */

  _onPointerDown(ev) {
    this._pointers ??= new Set();
    this._pointers.add(ev.pointerId);
    // Dois dedos (pinça) nunca contam como toque de seleção.
    if ( this._pointers.size > 1 ) this._multiTouch = true;
    this._down = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  }

  _onPointerUp(ev) {
    this._pointers?.delete(ev.pointerId);
    if ( this._multiTouch ) {
      if ( !this._pointers?.size ) this._multiTouch = false;
      this._down = null;
      return;
    }
    // Clique/toque (sem arrastar) seleciona; arrastar move a câmera.
    if ( !this._down || this._down.id !== ev.pointerId || this.gizmo.dragging ) return;
    const moved = Math.hypot(ev.clientX - this._down.x, ev.clientY - this._down.y);
    this._down = null;
    const tolerance = ev.pointerType === "touch" ? 10 : 4;
    if ( moved > tolerance || ev.button !== 0 ) return;
    if ( this.gizmo.axis ) return; // clique no próprio gizmo

    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);

    if ( this.rigMode ) return this._onRigClick(ray);

    if ( this.handles.visible ) {
      const hit = ray.intersectObjects(this.handles.children, false)[0];
      if ( hit ) return this.select(hit.object.userData.boneKey);
    }
    const meshHit = ray.intersectObject(this.model, true).find(h => h.object.isMesh);
    if ( meshHit ) {
      const key = this._nearestBone(meshHit.point);
      if ( key ) return this.select(key);
    }
    this.select(null);
  }

  /** Osso cujo segmento (osso → filho) passa mais perto do ponto clicado. */
  _nearestBone(point) {
    let best = null, bestD = Infinity;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), seg = new THREE.Line3(), c = new THREE.Vector3();
    for ( const [key, bone] of this.bones ) {
      bone.getWorldPosition(a);
      const kids = bone.children.filter(k => k.isBone);
      const ends = kids.length ? kids : [null];
      for ( const kid of ends ) {
        if ( kid ) kid.getWorldPosition(b); else b.copy(a);
        seg.set(a, b);
        seg.closestPointToPoint(point, true, c);
        const d = c.distanceToSquared(point);
        if ( d < bestD ) { bestD = d; best = key; }
      }
    }
    return best;
  }

  select(key) {
    if ( key && this.playing ) this._stopClip();
    this.selected = key;
    const bone = key ? this.bones.get(key) : null;
    if ( bone ) this.gizmo.attach(bone); else this.gizmo.detach();
    const isRoot = bone && !bone.parent?.isBone;
    const moveBtn = this.root.querySelector('[data-action-t3d="translate"]');
    moveBtn.disabled = !isRoot;
    if ( !isRoot && this.gizmo.getMode() === "translate" ) this._setMode("rotate");
    this.root.querySelector(".t3d-bone-name").textContent = key ?? "—";
    for ( const li of this.root.querySelectorAll(".t3d-bone-list li") ) {
      li.classList.toggle("selected", li.dataset.key === key);
      if ( li.dataset.key === key ) li.scrollIntoView({ block: "nearest" });
    }
    this._syncBoneFields();
  }

  _setMode(mode) {
    this.gizmo.setMode(mode);
    for ( const m of ["rotate", "translate"] ) {
      this.root.querySelector(`[data-action-t3d="${m}"]`).classList.toggle("active", m === mode);
    }
  }

  /* -------------------------------------------- */
  /*  Painel                                      */
  /* -------------------------------------------- */

  _bindUI() {
    this.root.addEventListener("click", ev => {
      const btn = ev.target.closest("[data-action-t3d]");
      if ( !btn || btn.disabled ) return;
      ev.preventDefault();
      this._onAction(btn.dataset.actionT3d, btn);
    });

    // Sliders de rotação
    for ( const input of this.root.querySelectorAll("[data-axis], [data-axis-num]") ) {
      input.addEventListener("pointerdown", () => this._pushUndo());
      input.addEventListener("focus", () => { if ( input.type === "number" ) this._pushUndo(); });
      input.addEventListener("input", () => this._onAxisInput(input));
    }

    // Ponto de partida (animação + tempo)
    const clipSel = this.root.querySelector(".t3d-clip");
    const time = this.root.querySelector(".t3d-time");
    clipSel.addEventListener("change", () => {
      this._pushUndo();
      const clip = this.clips?.find(c => c.name === clipSel.value);
      time.disabled = !clip;
      time.max = clip ? clip.duration.toFixed(3) : 1;
      time.value = 0;
      this._applyBase();
    });
    time.addEventListener("pointerdown", () => this._pushUndo());
    time.addEventListener("input", () => this._applyBase());

    // Lista de poses
    this.root.querySelector(".t3d-pose-select").addEventListener("change", ev => {
      const id = ev.target.value;
      this._pushUndo();
      this.currentPoseId = id;
      if ( id && this.poses[id] ) applyPose(this.bones, this.poses[id], this.rest);
      this._syncBoneFields();
    });

    // Filtro de ossos
    this.root.querySelector(".t3d-filter").addEventListener("input", ev => {
      const q = ev.target.value.toLowerCase();
      for ( const li of this.root.querySelectorAll(".t3d-bone-list li") ) {
        li.hidden = q && !li.dataset.key.toLowerCase().includes(q);
      }
    });
    this.root.querySelector(".t3d-bone-list").addEventListener("click", ev => {
      const li = ev.target.closest("li[data-key]");
      if ( li ) this.select(li.dataset.key);
    });

    // Lista de animações: tocar / apagar
    this.root.querySelector(".t3d-anim-list").addEventListener("click", ev => {
      const play = ev.target.closest("[data-anim-play]");
      const del = ev.target.closest("[data-anim-del]");
      if ( del ) return this._deleteAnimation(del.dataset.animDel);
      if ( !play ) return;
      const [kind, ref] = play.dataset.animPlay.split(":");
      const clip = kind === "file" ? this.fileClips[Number(ref)] : this.importedClips.get(ref);
      if ( this.playing === clip ) this._stopClip(); else this._playClip(clip);
    });

    // Criação de esqueleto
    this.root.querySelector(".t3d-rig-template").addEventListener("change", () => this._rigReset());
    this.root.querySelector(".t3d-rig-mirror").addEventListener("change", () => this._rigReset(true));
    this.root.querySelector(".t3d-rig-steps").addEventListener("click", ev => {
      const del = ev.target.closest("[data-del]");
      if ( del ) { ev.preventDefault(); ev.stopPropagation(); return this._rigDelete(del.dataset.del); }
      const li = ev.target.closest("li[data-index]");
      if ( li ) { this.rig.index = Number(li.dataset.index); this._renderRigSteps(); }
    });

    // Atalhos
    this.element.addEventListener("keydown", ev => {
      if ( ev.target.matches("input[type=text], input[type=search], input[type=number]") ) return;
      if ( (ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" ) { ev.preventDefault(); this.undo(); }
      else if ( ev.key.toLowerCase() === "h" ) this._setCameraPan(!this.cameraPan);
      else if ( ev.key.toLowerCase() === "r" ) this._setMode("rotate");
      else if ( ev.key.toLowerCase() === "g" && !this.root.querySelector('[data-action-t3d="translate"]').disabled ) this._setMode("translate");
      else if ( this.rigMode && (ev.key === "Delete" || ev.key === "Backspace") ) { ev.preventDefault(); this._rigDelete(); }
      else if ( ev.key === "Escape" && this.selected ) { ev.stopPropagation(); this.select(null); }
    });
    this.element.tabIndex = -1;
  }

  async _onAction(action, btn) {
    switch ( action ) {
      case "rotate": return this._setMode("rotate");
      case "translate": return this._setMode("translate");
      case "toggle-bones": {
        const on = !this.handles.visible;
        this.handles.visible = this.skeletonHelper.visible = on;
        btn.classList.toggle("active", on);
        return;
      }
      case "undo": return this.undo();
      case "frame": return this._frame();
      case "cam-pan": return this._setCameraPan(!this.cameraPan);
      case "zoom-in": return this._zoom(0.7);
      case "zoom-out": return this._zoom(1 / 0.7);
      case "view-front": return this._frame("front");
      case "view-side": return this._frame("side");
      case "rig-mode": return this._enterRigMode();
      case "rig-edit": return this._enterRigMode({ edit: true });
      case "rig-straighten": return this._rigStraighten();
      case "anim-import": return this._importAnimation();
      case "anim-stop": return this._stopClip();
      case "rig-back": return this._rigBack();
      case "rig-delete": return this._rigDelete();
      case "rig-skip": return this._rigAdvance(true);
      case "rig-reset": return this._rigReset();
      case "rig-cancel": return this._exitRigMode();
      case "rig-build": return this._rigBuild();
      case "rig-save": return this._rigSave();
      case "reset-bone": {
        if ( !this.selected ) return;
        this._pushUndo();
        const r = this.rest.get(this.selected);
        const b = this.bones.get(this.selected);
        b.quaternion.copy(r.q);
        b.position.copy(r.p);
        return this._syncBoneFields();
      }
      case "reset-all":
        this._pushUndo();
        restoreState(this.bones, this.rest);
        return this._syncBoneFields();
      case "new-pose":
        this.currentPoseId = "";
        this._fillPoseList();
        return ui.notifications.info(t("NewPoseInfo"));
      case "rename-pose": return this._renamePose();
      case "delete-pose": return this._deletePose();
      case "save": return this.savePose(false);
      case "save-use": return this.savePose(true);
      case "export": return this.exportGLB();
    }
  }

  _fillClipList() {
    const sel = this.root.querySelector(".t3d-clip");
    const current = sel.value;
    sel.querySelectorAll("option:not([value=''])").forEach(o => o.remove());
    for ( const c of this.clips ?? [] ) {
      const o = document.createElement("option");
      o.value = c.name;
      o.textContent = c.name || "(sem nome)";
      sel.append(o);
    }
    sel.disabled = !this.clips?.length;
    if ( [...sel.options].some(o => o.value === current) ) sel.value = current;
  }

  /* -------------------------------------------- */
  /*  Animações (do arquivo e importadas)         */
  /* -------------------------------------------- */

  async _loadImported() {
    for ( const [id, entry] of Object.entries(this.imported) ) {
      try {
        this.importedClips.set(id, await getImportedClip(this.modelPath, entry));
      } catch ( err ) {
        console.warn(`${MODULE_ID} |`, err);
      }
    }
    this._rebuildClips();
  }

  _rebuildClips() {
    this.clips = [...this.fileClips, ...this.importedClips.values()];
  }

  _fillAnimList() {
    const list = this.root.querySelector(".t3d-anim-list");
    const rows = [];
    this.fileClips.forEach((c, i) => rows.push(`
      <li><span class="t3d-anim-name">${esc(c.name || "(sem nome)")}</span>
        <em class="t3d-tag">${t("Anim.FromFile")}</em>
        <a data-anim-play="file:${i}" data-tooltip="${t("Anim.Play")}"><i class="fas fa-play"></i></a></li>`));
    for ( const [id, entry] of Object.entries(this.imported) ) {
      const ok = this.importedClips.has(id);
      rows.push(`
      <li class="${ok ? "" : "t3d-broken"}"><span class="t3d-anim-name">${esc(entry.name)}</span>
        <em class="t3d-tag">${ok ? t("Anim.Imported") : t("Anim.Broken")}</em>
        ${ok ? `<a data-anim-play="imp:${id}" data-tooltip="${t("Anim.Play")}"><i class="fas fa-play"></i></a>` : ""}
        <a class="t3d-del" data-anim-del="${id}" data-tooltip="${t("Anim.Delete")}"><i class="fas fa-trash"></i></a></li>`);
    }
    list.innerHTML = rows.join("") || `<li class="t3d-empty">${t("Anim.None")}</li>`;
    this.root.querySelector(".t3d-anim-count").textContent = `(${this.fileClips.length + this.importedClips.size})`;
  }

  _playClip(clip) {
    if ( !clip ) return;
    if ( !this.playing ) this._prePlay = captureState(this.bones);
    this.select(null);
    this.mixer.stopAllAction();
    this.mixer.clipAction(clip).reset().play();
    this.playing = clip;
    this.root.querySelector('[data-action-t3d="anim-stop"]').disabled = false;
    this._setStatus(t("Anim.Playing", { name: clip.name }));
  }

  _stopClip() {
    if ( !this.playing ) return;
    this.mixer.stopAllAction();
    this.playing = null;
    if ( this._prePlay ) restoreState(this.bones, this._prePlay);
    this._prePlay = null;
    this.root.querySelector('[data-action-t3d="anim-stop"]').disabled = true;
    this._setStatus(t("Hint"));
  }

  _uniqueAnimName(name) {
    const used = new Set(this.clips.map(c => c.name));
    if ( !used.has(name) ) return name;
    let n = 2;
    while ( used.has(`${name} (${n})`) ) n++;
    return `${name} (${n})`;
  }

  async _importAnimation() {
    if ( !this.bones?.size ) return ui.notifications.warn(t("Anim.NeedSkeleton"));
    if ( this.rigUnsaved ) return ui.notifications.warn(t("Anim.SaveRigFirst"));
    const FP = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    const path = await new Promise(resolve => {
      const fp = new FP({ type: "graphics", callback: p => resolve(p) });
      fp.render(true);
      // Se a janela for fechada sem escolher, não fica esperando para sempre.
      const close = fp.close.bind(fp);
      fp.close = async (...args) => { setTimeout(() => resolve(null), 50); return close(...args); };
    });
    if ( !path ) return;
    await this._importFromPath(path);
  }

  /** Importa uma animação de um arquivo já enviado (separado para poder ser testado). */
  async _importFromPath(path, { clipName, name, role } = {}) {
    this._setStatus(t("Anim.Importing"));
    let clips;
    try {
      clips = await listSourceClips(path);
    } catch ( err ) {
      console.error(`${MODULE_ID} |`, err);
      this._setStatus(t("Anim.ReadFailed"));
      return ui.notifications.error(t("Anim.ReadFailed"));
    }
    if ( !clips.length ) {
      this._setStatus(t("Anim.NoClips"));
      return ui.notifications.warn(t("Anim.NoClips"));
    }
    // Arquivo com várias animações: pergunta qual.
    let clip = clipName ?? clips[0];
    if ( !clipName && clips.length > 1 ) {
      clip = await DialogV2.prompt({
        window: { title: t("Anim.Which") },
        content: `<div class="form-group"><select name="clip">${clips.map(c => `<option>${esc(c)}</option>`).join("")}</select></div>`,
        ok: { label: t("Ok"), callback: (event, button) => button.form.elements.clip.value },
        rejectClose: false
      });
      if ( !clip ) return this._setStatus(t("Hint"));
    }
    // Nome: o da animação, ou o do arquivo quando a Mixamo chama tudo de "mixamo.com".
    const fileBase = fileLabel(path).replace(/\.[^.]+$/, "");
    const suggested = (!clip || /mixamo\.com|^take\s*0*1$|^animation$/i.test(clip)) ? fileBase : clip;
    if ( !name ) {
      // Nome + para que serve (parado / ao andar / só guardar), já sugerido pelo nome.
      const guess = MOVE_RE.test(suggested) ? "move" : (IDLE_RE.test(suggested) ? "idle" : "none");
      const opt = (v, label) => `<option value="${v}" ${v === guess ? "selected" : ""}>${label}</option>`;
      const answer = await DialogV2.prompt({
        window: { title: t("Anim.NameTitle") },
        content: `
          <div class="form-group"><label>${t("Anim.NameTitle")}</label>
            <input type="text" name="animName" value="${esc(suggested)}" autofocus></div>
          <div class="form-group"><label>${t("Anim.UseAs")}</label>
            <select name="animRole">${opt("idle", t("Anim.UseIdle"))}${opt("move", t("Anim.UseMove"))}${opt("none", t("Anim.UseNone"))}</select></div>`,
        ok: {
          label: t("Ok"),
          callback: (event, button) => ({
            name: button.form.elements.animName.value.trim(),
            role: button.form.elements.animRole.value
          })
        },
        rejectClose: false
      });
      if ( !answer?.name ) return this._setStatus(t("Hint"));
      name = answer.name;
      role = answer.role;
    }
    name = this._uniqueAnimName(name);

    const entry = { name, path, clip, inPlace: this.root.querySelector(".t3d-anim-inplace").checked };
    let result;
    try {
      result = await getImportedClip(this.modelPath, entry);
    } catch ( err ) {
      console.error(`${MODULE_ID} |`, err);
      this._setStatus(t("Anim.MapFailed"));
      return ui.notifications.error(t("Anim.MapFailed"));
    }
    const id = newPoseId();
    const changes = { [`flags.${MODULE_ID}.animations.${id}`]: entry };
    if ( role === "idle" ) changes[`flags.${MODULE_ID}.idleAnimation`] = name;
    if ( role === "move" ) {
      changes[`flags.${MODULE_ID}.moveAnimation`] = name;
      // Se o "parado" estava no automático, garante que a animação de andar não vire parada.
      if ( !getTokenOptions(this.tokenData).idleAnimation ) changes[`flags.${MODULE_ID}.idleAnimation`] = "";
    }
    await updatePlaceableData(this.tokenData, changes);
    this.imported[id] = entry;
    this.importedClips.set(id, result);
    this._rebuildClips();
    this._fillClipList();
    this._fillAnimList();
    this.onAnimationsChanged?.(this._importedNames(), {
      idle: role === "idle" ? name : undefined,
      move: role === "move" ? name : undefined
    });
    ui.notifications.info(t("Anim.Imported_", { name, bones: result.userData?.bones ?? "?" }));
    this._playClip(result);
    return id;
  }

  async _deleteAnimation(id) {
    const entry = this.imported[id];
    if ( !entry ) return;
    const ok = await DialogV2.confirm({
      window: { title: t("Anim.Delete") },
      content: `<p>${t("Anim.ConfirmDelete", { name: esc(entry.name) })}</p>`,
      rejectClose: false
    });
    if ( !ok ) return;
    if ( this.playing === this.importedClips.get(id) ) this._stopClip();
    await updatePlaceableData(this.tokenData, { [`flags.${MODULE_ID}.animations.${id}`]: null });
    delete this.imported[id];
    this.importedClips.delete(id);
    this._rebuildClips();
    this._fillClipList();
    this._fillAnimList();
    this.onAnimationsChanged?.(this._importedNames());
  }

  _importedNames() {
    return Object.values(this.imported).map(e => e.name);
  }

  _fillPoseList() {
    const sel = this.root.querySelector(".t3d-pose-select");
    sel.innerHTML = `<option value="">${t("UnsavedPose")}</option>` + Object.entries(this.poses)
      .map(([id, p]) => `<option value="${id}" ${id === this.currentPoseId ? "selected" : ""}>${esc(p.name)}</option>`)
      .join("");
    sel.value = this.poses[this.currentPoseId] ? this.currentPoseId : "";
  }

  _fillBoneList() {
    const list = this.root.querySelector(".t3d-bone-list");
    const depth = b => { let d = 0, p = b.parent; while ( p?.isBone ) { d++; p = p.parent; } return d; };
    list.innerHTML = [...this.bones].map(([key, b]) =>
      `<li data-key="${esc(key)}" style="padding-left:${4 + Math.min(depth(b), 12) * 10}px">${esc(key)}</li>`).join("");
    this.root.querySelector(".t3d-bone-count").textContent = `(${this.bones.size})`;
  }

  _syncBoneFields() {
    const bone = this.selected ? this.bones.get(this.selected) : null;
    for ( const a of ["x", "y", "z"] ) {
      const v = bone ? Math.round(THREE.MathUtils.radToDeg(bone.rotation[a])) : 0;
      for ( const sel of [`[data-axis="${a}"]`, `[data-axis-num="${a}"]`] ) {
        const el = this.root.querySelector(sel);
        el.disabled = !bone;
        if ( document.activeElement !== el ) el.value = v;
      }
    }
  }

  _onAxisInput(input) {
    const bone = this.selected ? this.bones.get(this.selected) : null;
    if ( !bone ) return;
    const axis = input.dataset.axis ?? input.dataset.axisNum;
    const v = Number(input.value);
    if ( !Number.isFinite(v) ) return;
    bone.rotation[axis] = v * DEG;
    const twin = this.root.querySelector(input.dataset.axis ? `[data-axis-num="${axis}"]` : `[data-axis="${axis}"]`);
    twin.value = v;
  }

  _applyBase() {
    const name = this.root.querySelector(".t3d-clip").value;
    const time = Number(this.root.querySelector(".t3d-time").value);
    this.root.querySelector(".t3d-time-label").textContent = `${time.toFixed(2)}s`;
    restoreState(this.bones, this.rest);
    const clip = this.clips?.find(c => c.name === name);
    if ( clip && this.mixer ) {
      const action = this.mixer.clipAction(clip);
      action.reset().play();
      this.mixer.setTime(time);
      const snap = captureState(this.bones);
      this.mixer.stopAllAction();
      restoreState(this.bones, snap);
    }
    this._syncBoneFields();
  }

  /* -------------------------------------------- */
  /*  Criar esqueleto                             */
  /* -------------------------------------------- */

  /** Mostra "Criar esqueleto" (sem esqueleto) ou "Editar esqueleto" (esqueleto feito pelo módulo). */
  _updateRigButtons() {
    const skinned = hasSkin(this.model);
    this.root.querySelector(".t3d-rig-btn").hidden = skinned;
    this.root.querySelector(".t3d-rig-edit-btn").hidden = !(skinned && detectRigTemplate(this.model));
  }

  _enterRigMode({ edit = false } = {}) {
    this._stopClip?.();
    let recon = null;
    if ( edit ) {
      // Volta ao repouso, lê os pontos do esqueleto atual e tira o esqueleto (Cancelar desfaz).
      restoreState(this.bones, this.rest);
      recon = reconstructRig(this.model);
      if ( !recon ) return ui.notifications.warn(t("Rig.CantEdit"));
      this.gizmo.detach();
      this._unrigRestore = unrig(this.model);
      this._setupBones();
    }
    this.rigMode = true;
    this.select(null);
    this.root.querySelector(".t3d-rig").hidden = false;
    this.root.querySelector(".t3d-pose-ui").hidden = true;
    this.root.querySelector(".t3d-rig-done").hidden = true;
    this.root.querySelector(".t3d-rig-btn").classList.add("active");
    if ( recon ) {
      this.root.querySelector(".t3d-rig-template").value = recon.template;
      this.root.querySelector(".t3d-rig-mirror").checked = recon.mirror;
    }
    this._rigReset();
    if ( recon ) {
      for ( const step of this.rig.steps ) if ( recon.points[step.key] ) this.rig.points[step.key] = recon.points[step.key];
      this.rig.chain = recon.chain ?? [];
      this._rigAdvance(false, true);
      ui.notifications.info(t("Rig.EditInfo"));
    }
    this._frame("front");
    this.root.querySelector(".t3d-bone-tools").hidden = true;
    this._panBeforeRig = this.cameraPan;
    this._setCameraPan(true); // marcar pontos é mais fácil com a câmera travada
    ui.notifications.info(t("PanOnInfo"));
  }

  _exitRigMode({ cancelled = true } = {}) {
    if ( cancelled && this._unrigRestore ) {
      // Cancelou a edição: devolve o esqueleto que o modelo tinha.
      this._unrigRestore();
      this._setupBones();
    }
    this._unrigRestore = null;
    this.rigMode = false;
    this.gizmo.detach();
    this._editingKey = null;
    this.gizmo.setSpace("local");
    this._setMode("rotate");
    this.rigGroup.clear();
    this.root.querySelector(".t3d-rig").hidden = true;
    this.root.querySelector(".t3d-pose-ui").hidden = false;
    this.root.querySelector(".t3d-rig-btn").classList.remove("active");
    this.root.querySelector(".t3d-bone-tools").hidden = false;
    this._setCameraPan(this._panBeforeRig ?? false);
    this._setStatus(this.bones.size ? t("Hint") : t("NoSkeleton"));
  }

  _rigReset(keepPoints = false) {
    const template = this.root.querySelector(".t3d-rig-template").value;
    const mirror = this.root.querySelector(".t3d-rig-mirror").checked;
    const old = keepPoints ? this.rig?.points : null;
    this.rig = { template, mirror, steps: rigSteps(template, mirror), index: 0, points: {}, chain: [] };
    if ( old ) for ( const s of this.rig.steps ) if ( old[s.key] ) this.rig.points[s.key] = old[s.key];
    this.gizmo.detach();
    this._rigAdvance(false, true);
  }

  /** Vai para o próximo ponto ainda não marcado. */
  _rigAdvance(skip = false, fromStart = false) {
    const { steps } = this.rig;
    if ( skip ) {
      const cur = steps[this.rig.index];
      if ( cur && !cur.optional ) return ui.notifications.warn(t("Rig.NotOptional"));
      if ( cur ) this.rig.points[cur.key] = null;
    }
    // Próximo passo vazio para frente; se não houver, volta ao início (pontos apagados antes).
    const empty = j => this.rig.points[steps[j].key] === undefined;
    let i = fromStart ? 0 : this.rig.index + 1;
    while ( i < steps.length && !empty(i) ) i++;
    if ( i >= steps.length ) {
      i = 0;
      while ( i < steps.length && !empty(i) ) i++;
    }
    this.rig.index = Math.min(i, steps.length);
    this._renderRigSteps();
  }

  _rigBack() {
    if ( RIG_TEMPLATES[this.rig.template].free ) {
      this.rig.chain.pop();
    } else {
      let i = Math.min(this.rig.index, this.rig.steps.length) - 1;
      while ( i >= 0 && this.rig.points[this.rig.steps[i].key] === undefined ) i--;
      if ( i < 0 ) return;
      delete this.rig.points[this.rig.steps[i].key];
      this.rig.index = i;
    }
    this.gizmo.detach();
    this._renderRigSteps();
  }

  /**
   * Apaga um ponto marcado. Sem chave: apaga o ponto selecionado (sendo ajustado)
   * ou, se não houver, o do passo destacado na lista. O passo volta a ser o próximo a marcar.
   */
  _rigDelete(key) {
    key ??= this._editingKey;
    if ( !key ) {
      const step = this.rig.steps[this.rig.index];
      if ( step && this.rig.points[step.key] !== undefined ) key = step.key;
    }
    if ( !key ) return ui.notifications.info(t("Rig.DeleteNothing"));
    // Ponto espelhado (lado direito automático): apagar o esquerdo que o gera.
    if ( this.rig.mirror && key.endsWith("_R") && this.rig.points[key] === undefined ) key = key.slice(0, -2) + "_L";

    if ( key.startsWith("chain:") ) {
      this.rig.chain.splice(Number(key.slice(6)), 1);
    } else {
      delete this.rig.points[key];
      const idx = this.rig.steps.findIndex(s => s.key === key);
      if ( idx >= 0 ) this.rig.index = idx;
    }
    if ( this._editingKey ) { this._editingKey = null; this.gizmo.detach(); }
    this._renderRigSteps();
  }

  _stepLabel(step) {
    const name = t(`Rig.Points.${step.id}`);
    return step.side ? `${name} (${t(step.side === "L" ? "Rig.Left" : "Rig.Right")})` : name;
  }

  _renderRigSteps() {
    const { steps, index, points, template } = this.rig;
    const free = RIG_TEMPLATES[template].free;
    const list = this.root.querySelector(".t3d-rig-steps");
    const current = this.root.querySelector(".t3d-rig-current");
    if ( free ) {
      list.innerHTML = this.rig.chain.map((_, i) => `<li class="done" data-chain="${i}">${t("Rig.ChainPoint", { n: i + 1 })}${trash(`chain:${i}`)}</li>`).join("");
      current.innerHTML = t("Rig.ChainCurrent", { n: this.rig.chain.length + 1 });
    } else {
      list.innerHTML = steps.map((s, i) => {
        const state = points[s.key] === null ? "skipped" : (points[s.key] ? "done" : "");
        return `<li data-index="${i}" class="${state} ${i === index ? "current" : ""}">${this._stepLabel(s)}${s.optional ? ` <em>(${t("Rig.Optional")})</em>` : ""}${points[s.key] ? trash(s.key) : ""}</li>`;
      }).join("");
      current.innerHTML = index < steps.length
        ? t("Rig.ClickOn", { name: `<b>${this._stepLabel(steps[index])}</b>` })
        : t("Rig.AllDone");
      this._setStatus(index < steps.length ? t("Rig.ClickOn", { name: this._stepLabel(steps[index]) }) : t("Rig.AllDone"));
    }
    if ( free ) this._setStatus(t("Rig.ChainCurrent", { n: this.rig.chain.length + 1 }).replace(/<[^>]+>/g, ""));
    this._drawRigPreview();
  }

  /** Pontos efetivos (com espelhamento e corrente) em coordenadas de mundo. */
  _rigPoints() {
    let pts = {};
    for ( const [k, v] of Object.entries(this.rig.points) ) if ( v ) pts[k] = v;
    if ( this.rig.mirror ) pts = mirrorPoints(pts, 0);
    // Pontos centrais também ficam acessíveis pelo id simples; os de lado como "<id>_L/_R".
    if ( RIG_TEMPLATES[this.rig.template].free ) pts.chain = this.rig.chain;
    return pts;
  }

  _drawRigPreview({ linesOnly = false } = {}) {
    const pts = this._rigPoints();
    if ( linesOnly ) {
      // Durante o arraste: só move os marcadores espelhados e refaz as linhas.
      for ( const m of this.rigGroup.children ) {
        const key = m.userData.rigKey;
        if ( key && !key.startsWith("chain:") && pts[key] && m !== this.gizmo.object ) m.position.copy(pts[key]);
      }
      const old = this.rigGroup.children.find(c => c.isLineSegments);
      if ( old ) { this.rigGroup.remove(old); old.geometry.dispose(); }
      return this._addRigLines(pts);
    }
    this.rigGroup.clear();
    const r = 0.018 * Math.max(1, this.height);
    const geo = new THREE.SphereGeometry(r, 12, 8);
    const color = key => key.endsWith("_L") ? 0x5bd96b : (key.endsWith("_R") ? 0xff6fae : 0xffd24a);
    const addMarker = (key, p, editable) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: color(key), depthTest: false, transparent: true, opacity: editable ? 0.95 : 0.5
      }));
      m.position.copy(p);
      m.renderOrder = 1000;
      m.userData.rigKey = key;
      m.userData.editable = editable;
      this.rigGroup.add(m);
      return m;
    };
    if ( RIG_TEMPLATES[this.rig.template].free ) {
      this.rig.chain.forEach((p, i) => addMarker(`chain:${i}`, p, true));
    } else {
      for ( const [key, p] of Object.entries(pts) ) {
        if ( key === "chain" || !p ) continue;
        addMarker(key, p, !!this.rig.points[key]);
      }
    }
    this._addRigLines(pts);
    // Reanexa o gizmo ao marcador que estava sendo ajustado
    if ( this._editingKey ) {
      const m = this.rigGroup.children.find(c => c.userData.rigKey === this._editingKey);
      if ( m ) this.gizmo.attach(m); else { this.gizmo.detach(); this._editingKey = null; }
    }
  }

  _addRigLines(pts) {
    // Linhas dos ossos que já dá para montar
    let defs = [];
    try { defs = RIG_TEMPLATES[this.rig.template].bones(pts).filter(d => d.head && d.tail); } catch { defs = []; }
    if ( defs.length ) {
      const arr = [];
      for ( const d of defs ) arr.push(d.head.x, d.head.y, d.head.z, d.tail.x, d.tail.y, d.tail.z);
      const lg = new THREE.BufferGeometry();
      lg.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
      const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
      lines.renderOrder = 999;
      this.rigGroup.add(lines);
    }
  }

  _onRigClick(ray) {
    // Clique num marcador: ajustar a posição com o gizmo.
    this.rigGroup.updateMatrixWorld(true); // marcadores recém-criados ainda sem matriz
    const markers = this.rigGroup.children.filter(c => c.isMesh && c.userData.rigKey);
    let hit = ray.intersectObjects(markers, false)[0];
    if ( hit && !hit.object.userData.editable ) {
      // Ponto espelhado: seleciona o ponto do lado esquerdo que o gera.
      const src = hit.object.userData.rigKey.replace(/_R$/, "_L");
      const m = markers.find(c => c.userData.rigKey === src);
      hit = m ? { object: m } : null;
    }
    if ( hit ) {
      this._editingKey = hit.object.userData.rigKey;
      this.gizmo.setMode("translate");
      this.gizmo.setSpace("world");
      this.gizmo.attach(hit.object);
      return this._setStatus(t("Rig.Adjusting"));
    }
    if ( this._editingKey ) {
      this._editingKey = null;
      this.gizmo.detach();
      return this._renderRigSteps();
    }
    const point = pickInteriorPoint(ray, this.model);
    if ( !point ) return;
    if ( RIG_TEMPLATES[this.rig.template].free ) {
      this.rig.chain.push(point);
      return this._renderRigSteps();
    }
    const step = this.rig.steps[this.rig.index];
    if ( !step ) return ui.notifications.info(t("Rig.AllDone"));
    // Pontos do meio do corpo ficam no plano de simetria quando o lado direito é espelhado.
    if ( !step.side && this.rig.mirror ) point.x = 0;
    this.rig.points[step.key] = point;
    this._rigAdvance();
  }

  _onMarkerMoved() {
    const m = this.gizmo.object;
    const key = m?.userData.rigKey;
    if ( !key ) return;
    if ( key.startsWith("chain:") ) this.rig.chain[Number(key.slice(6))] = m.position.clone();
    else this.rig.points[key] = m.position.clone();
    this._drawRigPreview({ linesOnly: true });
  }

  /**
   * Endireita a coluna: pontos do meio do corpo no centro (x = 0) e pescoço/cabeça na mesma
   * profundidade do peito. Corrige o "corcunda" quando o clique pega cabelo, cachecol ou queixo.
   */
  _rigStraighten() {
    const p = this.rig.points;
    const central = { humanoid: ["hips", "chest", "neck", "headTop"], quadruped: ["pelvis", "withers", "neck", "head", "snout", "tailBase", "tailTip"] }[this.rig.template] ?? [];
    for ( const k of central ) if ( p[k] ) p[k].x = 0;
    if ( this.rig.template === "humanoid" && p.chest ) {
      const z = p.hips ? (p.hips.z + p.chest.z) / 2 : p.chest.z;
      for ( const k of ["chest", "neck", "headTop"] ) if ( p[k] ) p[k].z = z;
    }
    this._editingKey = null;
    this.gizmo.detach();
    this._renderRigSteps();
    ui.notifications.info(t("Rig.Straightened"));
  }

  async _rigBuild() {
    const tpl = RIG_TEMPLATES[this.rig.template];
    if ( tpl.free ) {
      if ( this.rig.chain.length < 2 ) return ui.notifications.warn(t("Rig.NeedTwo"));
    } else {
      const missing = this.rig.steps.find(s => !s.optional && !this.rig.points[s.key]);
      if ( missing ) return ui.notifications.warn(t("Rig.Missing", { name: this._stepLabel(missing) }));
    }
    this._setStatus(t("Rig.Building"));
    await new Promise(r => setTimeout(r, 30)); // deixa a mensagem aparecer
    try {
      this.gizmo.detach();
      this._editingKey = null;
      const pts = this._rigPoints();
      const result = buildRig(this.model, pts, this.rig.template);
      storeRigMetadata(this.model, pts, this.rig.template, this.rig.mirror);
      this._exitRigMode({ cancelled: false });
      this._setupBones();
      // Ossos novos: mixer novo (o antigo apontava para os ossos removidos).
      this.mixer?.stopAllAction();
      this.mixer = new THREE.AnimationMixer(this.model);
      this._updateRigButtons();
      const done = this.root.querySelector(".t3d-rig-done");
      done.hidden = false;
      done.querySelector(".t3d-rig-done-text").textContent = t("Rig.DoneText", { bones: result.bones.length, meshes: result.meshes });
      this.rigBuilt = true;
      this.rigUnsaved = true;
      this._setStatus(t("Rig.DoneStatus"));
    } catch ( err ) {
      console.error(`${MODULE_ID} |`, err);
      ui.notifications.error(t("Rig.Failed"));
      this._setStatus(t("Rig.Failed"));
    }
  }

  /** Exporta o modelo com o novo esqueleto (em repouso) e passa o token a usar o arquivo novo. */
  async _rigSave() {
    const posed = captureState(this.bones);
    restoreState(this.bones, this.rest);
    this.model.updateMatrixWorld(true);
    // Só as animações do próprio arquivo: as importadas continuam no token (e são refeitas
    // para o esqueleto novo). Editar um "-rig" grava por cima do mesmo arquivo.
    const exported = await this.exportGLB({ suffix: "rig", quiet: true, animations: this.fileClips });
    restoreState(this.bones, posed);
    if ( !exported ) return;
    // "?v=" faz todos os navegadores recarregarem o arquivo, mesmo com o mesmo nome.
    const path = `${exported.split("?")[0]}?v=${Date.now().toString(36)}`;
    await updatePlaceableData(this.tokenData, { [`flags.${MODULE_ID}.model`]: path });
    this.modelPath = path;
    this.rigUnsaved = false;
    this.importedClips.clear();
    await this._loadImported();
    this._fillClipList();
    this._fillAnimList();
    this.onModelExported?.(path, { use: true });
    this.root.querySelector(".t3d-rig-done").hidden = true;
    ui.notifications.info(t("Rig.Saved", { path }));
  }

  /* -------------------------------------------- */
  /*  Desfazer                                    */
  /* -------------------------------------------- */

  _pushUndo() {
    if ( !this.bones ) return;
    this.undoStack.push(captureState(this.bones));
    if ( this.undoStack.length > UNDO_LIMIT ) this.undoStack.shift();
  }

  undo() {
    const state = this.undoStack.pop();
    if ( !state ) return;
    restoreState(this.bones, state);
    this._syncBoneFields();
  }

  /* -------------------------------------------- */
  /*  Salvar / exportar                           */
  /* -------------------------------------------- */

  async _askName(title, value = "") {
    const name = await DialogV2.prompt({
      window: { title },
      content: `<div class="form-group"><input type="text" name="poseName" value="${esc(value)}" autofocus></div>`,
      ok: { label: t("Ok"), callback: (event, button) => button.form.elements.poseName.value.trim() },
      rejectClose: false
    });
    return name || null;
  }

  async savePose(use) {
    if ( !this.bones?.size ) return ui.notifications.warn(t("NoSkeleton"));
    let id = this.currentPoseId;
    let name = this.poses[id]?.name;
    if ( !id || !this.poses[id] ) {
      name = await this._askName(t("NamePose"), t("DefaultPoseName", { n: Object.keys(this.poses).length + 1 }));
      if ( !name ) return;
      id = newPoseId();
    }
    const data = serializePose(this.bones, this.rest, name);
    const changes = { [`flags.${MODULE_ID}.poses.${id}`]: data };
    if ( use ) changes[`flags.${MODULE_ID}.pose`] = id;
    await updatePlaceableData(this.tokenData, changes);
    this.poses[id] = data;
    this.currentPoseId = id;
    this._fillPoseList();
    this.onChange?.(this.poses, use ? id : undefined);
    ui.notifications.info(t(use ? "SavedUsed" : "Saved", { name }));
  }

  async _renamePose() {
    const id = this.currentPoseId;
    if ( !this.poses[id] ) return ui.notifications.warn(t("PickPoseFirst"));
    const name = await this._askName(t("Rename"), this.poses[id].name);
    if ( !name ) return;
    await updatePlaceableData(this.tokenData, { [`flags.${MODULE_ID}.poses.${id}.name`]: name });
    this.poses[id].name = name;
    this._fillPoseList();
    this.onChange?.(this.poses);
  }

  async _deletePose() {
    const id = this.currentPoseId;
    const pose = this.poses[id];
    if ( !pose ) return ui.notifications.warn(t("PickPoseFirst"));
    const ok = await DialogV2.confirm({
      window: { title: t("Delete") },
      content: `<p>${t("ConfirmDelete", { name: esc(pose.name) })}</p>`,
      rejectClose: false
    });
    if ( !ok ) return;
    // Apaga gravando null (funciona igual no v13 e no v14); quem lê ignora poses nulas.
    const changes = { [`flags.${MODULE_ID}.poses.${id}`]: null };
    if ( getTokenOptions(this.tokenData).pose === id ) changes[`flags.${MODULE_ID}.pose`] = "";
    await updatePlaceableData(this.tokenData, changes);
    delete this.poses[id];
    this.currentPoseId = "";
    this._fillPoseList();
    this.onChange?.(this.poses, "");
  }

  /** Exporta o modelo (com a pose atual, esqueleto e animações) como .glb na mesma pasta do original. */
  async exportGLB({ suffix, object, quiet = false, animations } = {}) {
    const FP = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    const poseName = this.poses[this.currentPoseId]?.name ?? t("UnsavedPose");
    const slug = String(suffix ?? poseName).normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "pose";
    const parts = this.modelPath.split("?")[0].split("/");
    let file = fileLabel(parts.pop()).replace(/\.[^.]+$/, "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "_");
    // Já é "<nome>-rig": não vira "<nome>-rig-rig".
    if ( slug === "rig" ) file = file.replace(/-rig$/, "");
    // O caminho pode vir com %20 etc.; o envio precisa da pasta "de verdade".
    const dir = parts.map(fileLabel).join("/") || ".";
    const fileName = `${file}-${slug}.glb`;

    this._setStatus(t("Exporting"));
    try {
      // Exporta o conteúdo original (sem o invólucro de normalização do módulo).
      const target = object ?? this.model.children[0] ?? this.model;
      const glb = await new GLTFExporter().parseAsync(target, {
        binary: true, animations: animations ?? this.clips ?? [], onlyVisible: true
      });
      const blob = new File([glb], fileName, { type: "model/gltf-binary" });
      const res = await FP.upload("data", dir, blob, {}, { notify: false });
      const path = res?.path ?? `${dir}/${fileName}`;
      this._setStatus(t("Exported", { path }));
      if ( !quiet ) ui.notifications.info(t("Exported", { path }));
      if ( !quiet ) this.onModelExported?.(path);
      return path;
    } catch ( err ) {
      console.error(`${MODULE_ID} |`, err);
      this._setStatus(t("ExportFailed"));
      ui.notifications.error(t("ExportFailed"));
    }
  }

  _setStatus(text) {
    const el = this.root?.querySelector(".t3d-status");
    if ( el ) el.textContent = text;
  }

  /* -------------------------------------------- */

  async close(options) {
    this._closed = true;
    this._resizeObserver?.disconnect();
    this.gizmo?.detach();
    this.gizmo?.dispose?.();
    this.orbit?.dispose();
    this.mixer?.stopAllAction();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss?.();
    return super.close(options);
  }
}
