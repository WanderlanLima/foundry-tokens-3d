/**
 * Renderiza modelos 3D com three.js e entrega o resultado como textura PIXI
 * para o mesh de tokens e tiles. Um único contexto WebGL é compartilhado entre todos
 * os tokens; cada token tem a própria cena, câmera e canvas 2D de saída.
 */
import { THREE } from "./vendor/three-bundle.js";
import { instantiateModel } from "./model-cache.js";
import { boneKeyMap, captureState, applyPose } from "./pose-utils.js";
import { loadImportedClips } from "./retarget.js";

/** Assinatura das animações importadas (se mudar, o modelo é recarregado). */
const animKey = options => JSON.stringify(options.animations ?? {});
import { MODULE_ID, getSetting, getTokenOptions, movementSpeedFor } from "./settings.js";

const DEG = Math.PI / 180;
/** Nomes típicos de animação parada / de locomoção (inglês e português). */
export const IDLE_RE = /idle|stand|breath|parad|respir|ocios|espera/i;
export const MOVE_RE = /walk|run|move|jog|sprint|locomot|andar|anda|caminh|corr|marcha/i;
const MOVE_HOLD_MS = 180;      // tempo que o token continua "andando" depois do último deslocamento
const CROSSFADE = 0.25;        // segundos de transição entre animações

let _shadowTexture;
function shadowTexture() {
  if ( _shadowTexture ) return _shadowTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(0,0,0,0.55)");
  grad.addColorStop(0.6, "rgba(0,0,0,0.25)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  _shadowTexture = new THREE.CanvasTexture(c);
  return _shadowTexture;
}

/* -------------------------------------------- */

/** Tamanho do objeto em quadrados do grid e proporção largura/altura. */
function placeableSize(placeable) {
  const doc = placeable.document;
  if ( doc.documentName === "Tile" ) {
    const grid = canvas?.grid?.size || canvas?.dimensions?.size || 100;
    const w = Math.max(Math.abs(doc.width) || grid, 1);
    const h = Math.max(Math.abs(doc.height) || grid, 1);
    return { units: Math.max(w, h) / grid, aspect: w / h };
  }
  const w = doc.width || 1, h = doc.height || 1;
  return { units: Math.max(w, h), aspect: w / h };
}

class PlaceableModel {
  constructor(manager, token, options) {
    this.manager = manager;
    this.token = token;      // Token ou Tile
    this.isTile = token.document?.documentName === "Tile";
    this.options = options;
    this.path = options.model;
    this.animKey = animKey(options);
    this.ready = false;
    this.destroyed = false;
    this.dirty = true;

    this.rotation = 0;     // rotação do documento (graus, horário, 0 = sul)
    this.faceYaw = null;   // rotação derivada do movimento (graus)
    this.moving = false;
    this.lastMoveAt = 0;
    this.lastPos = { x: token.x, y: token.y };

    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.texture = null;
  }

  async load() {
    const { object, animations: own } = await instantiateModel(this.path);
    // Animações do próprio arquivo + importadas (Mixamo etc.), já adaptadas ao esqueleto.
    const imported = await loadImportedClips(this.path, this.options.animations);
    const animations = [...own, ...imported];
    if ( this.destroyed ) return;

    this.scene = new THREE.Scene();
    this.pivot = new THREE.Group();
    this.pivot.add(object);
    this.scene.add(this.pivot);
    // Arquivo sem malha (ex.: FBX da Mixamo "Without Skin", que é só animação): nada para desenhar.
    let meshCount = 0;
    object.traverse(o => { if ( o.isMesh ) meshCount++; });
    if ( !meshCount ) {
      const err = new Error(`${this.path} não tem malha (parece ser só uma animação).`);
      err.code = "NO_MESH";
      throw err;
    }
    this.model = object;
    this.height = object.userData.height ?? 1;
    this.radius = object.userData.radius ?? 0.5;
    this.bones = boneKeyMap(object);
    this.rest = captureState(this.bones);

    // Luzes
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444040, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun.position.set(-1.5, 3, 2);
    this.scene.add(this.hemi, this.sun);

    // Sombra de contato
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.002;
    this.scene.add(this.shadow);

    this.camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.01, 100);

    // Animações
    this.mixer = animations.length ? new THREE.AnimationMixer(object) : null;
    this.clips = animations;
    this.currentAction = null;

    this.applyOptions(this.options);
    this.texture = PIXI.Texture.from(this.canvas);
    this.checkFrames = 4; // confere os primeiros quadros: o modelo não pode sumir
    this.ready = true;
  }

  /** Aplica opções do token e globais (escala, câmera, luz, animação). */
  applyOptions(options) {
    this.options = options;
    if ( !this.scene ) return;
    // A escala do modelo é aplicada no sprite do token (applyScale); a cena 3D fica sempre na escala 1.
    this.pivot.scale.setScalar(1);

    // Resolução proporcional ao tamanho (até 4x para tiles grandes), lado maior limitado a 2048.
    const { units, aspect } = placeableSize(this.token);
    const maxFactor = this.isTile ? 4 : 2;
    // A escala do modelo aumenta o token na tela, então pede mais pixels também.
    const sizeFactor = Math.min(Math.max(units * Math.max(options.scale || 1, 1), 1), maxFactor);
    const longSide = Math.min(Math.round(getSetting("resolution") * sizeFactor), 2048);
    const cw = Math.max(1, Math.round(aspect >= 1 ? longSide : longSide * aspect));
    const ch = Math.max(1, Math.round(aspect >= 1 ? longSide / aspect : longSide));
    if ( this.canvas.width !== cw || this.canvas.height !== ch ) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }

    // Câmera ortográfica inclinada; 90° = vista de cima.
    const angle = Number.isFinite(options.cameraAngle) ? options.cameraAngle : getSetting("cameraAngle");
    const theta = Math.min(Math.max(angle, 5), 90) * DEG;
    // Enquadra o "cilindro" que envolve o modelo em qualquer rotação.
    const h = this.height;
    const r = this.radius;
    const sin = Math.sin(theta), cos = Math.cos(theta);
    const vMin = -r * sin;
    const vMax = h * cos + r * sin;
    // Frustum com a mesma proporção do canvas: cabe na largura (r) e na altura (vMax - vMin).
    const halfH = Math.max((vMax - vMin) / 2, r / aspect) * 1.06 / (options.zoom || 1);
    const halfW = halfH * aspect;
    const vMid = (vMax + vMin) / 2;
    Object.assign(this.camera, { left: -halfW, right: halfW, top: vMid + halfH, bottom: vMid - halfH });
    this.camera.updateProjectionMatrix();
    const dist = 10;
    this.camera.position.set(0, dist * sin, dist * cos);
    this.camera.up.set(0, 1, 0);
    if ( theta >= 89.9 * DEG ) this.camera.up.set(0, 0, -1);
    this.camera.lookAt(0, 0, 0);

    this.hemi.intensity = getSetting("ambientLight");
    this.sun.intensity = getSetting("sunLight");
    this.shadow.visible = getSetting("shadow");
    this.shadow.scale.setScalar(1);

    this.playState(this.moving ? "move" : "idle", true);
    this.dirty = true;
  }

  /* ---------- Animação ---------- */

  /** Animação parada no modo "Automática". */
  autoIdle() {
    const byName = this.clips.find(c => IDLE_RE.test(c.name));
    if ( byName ) return byName;
    // Sem nenhuma "idle": usa a primeira animação do próprio arquivo só se ela não for de locomoção
    // (andar, correr...). Animações importadas nunca viram "parado" sozinhas.
    const first = this.clips.find(c => !c.userData?.t3dImported);
    return (first && !MOVE_RE.test(first.name)) ? first : null;
  }

  findClip(name, fallbackRegex) {
    if ( !this.clips?.length ) return null;
    if ( name === "-" ) return null; // "nenhuma"
    if ( name ) return this.clips.find(c => c.name === name) ?? null;
    return fallbackRegex ? (this.clips.find(c => fallbackRegex.test(c.name)) ?? null) : null;
  }

  /** Pose salva no Studio que substitui a animação parada (ou null). */
  get activePose() {
    const id = this.options.pose;
    return (id && this.options.poses?.[id]) || null;
  }

  playState(state, force = false) {
    if ( this.badAnimation ) return; // animação desligada por ter feito o modelo sumir
    const pose = this.activePose;
    if ( pose && (state !== "move" || !this.findClip(this.options.moveAnimation, MOVE_RE)) ) {
      // Parado com pose: congela na pose salva.
      if ( this.mixer ) this.mixer.stopAllAction();
      this.currentAction = null;
      applyPose(this.bones, pose, this.rest);
      this.dirty = true;
      return;
    }
    if ( !this.mixer ) {
      if ( force ) { applyPose(this.bones, null, this.rest); this.dirty = true; }
      return;
    }
    const idle = this.options.idleAnimation ? this.findClip(this.options.idleAnimation) : this.autoIdle();
    const move = this.findClip(this.options.moveAnimation, MOVE_RE);
    const clip = (state === "move" && move) ? move : idle;
    const next = clip ? this.mixer.clipAction(clip) : null;
    if ( next === this.currentAction && !force ) return;

    // Andando: a animação acompanha a velocidade do token (mais devagar = passos mais lentos).
    let scale = this.options.animationSpeed || 1;
    if ( state === "move" && move ) {
      const speed = movementSpeedFor(this.token);
      const base = globalThis.CONFIG?.Token?.movement?.defaultSpeed || 6;
      if ( speed ) scale *= speed / base;
    }
    this.mixer.timeScale = scale;
    if ( next ) {
      next.reset().setEffectiveWeight(1).fadeIn(CROSSFADE).play();
      if ( this.currentAction && this.currentAction !== next ) this.currentAction.fadeOut(CROSSFADE);
    } else if ( this.currentAction ) {
      this.currentAction.fadeOut(CROSSFADE);
    }
    this.currentAction = next;
    this.dirty = true;
  }

  get isAnimating() {
    return !!(this.mixer && this.currentAction && getSetting("animate"));
  }

  /* ---------- Rotação e movimento ---------- */

  setRotation(deg) {
    if ( deg === this.rotation ) return;
    this.rotation = deg;
    this.faceYaw = null; // girar o token manualmente cancela o "olhar para onde anda"
    this.dirty = true;
  }

  trackMovement(now) {
    if ( this.isTile ) return; // tiles não andam: ficam sempre na animação parada
    const { x, y } = this.token;
    const dx = x - this.lastPos.x;
    const dy = y - this.lastPos.y;
    this.lastPos = { x, y };
    if ( Math.hypot(dx, dy) > 0.25 ) {
      this.lastMoveAt = now;
      if ( this.options.autoFace ) {
        this.faceYaw = Math.atan2(-dx, dy) / DEG;
        this.dirty = true;
      }
    }
    const moving = (now - this.lastMoveAt) < MOVE_HOLD_MS;
    if ( moving !== this.moving ) {
      this.moving = moving;
      this.playState(moving ? "move" : "idle");
    }
  }

  /* ---------- Render ---------- */

  update(dtSeconds, now) {
    if ( !this.ready ) return false;
    this.trackMovement(now);
    if ( this.isAnimating ) {
      this.mixer.update(dtSeconds);
      this.dirty = true;
    }
    return this.dirty;
  }

  render(renderer) {
    // Sem contexto WebGL (celular sem memória de vídeo, por exemplo): mantém o último quadro bom
    // em vez de desenhar um quadro vazio (que deixaria o token invisível).
    if ( this.manager.isContextLost() ) { this.dirty = true; return; }
    const deg = this.faceYaw ?? this.rotation;
    this.pivot.rotation.y = (-deg + (this.options.facing || 0)) * DEG;

    const w = this.canvas.width, h = this.canvas.height;
    renderer.setSize(w, h, false);
    // Confere se o modelo aparece: nos primeiros quadros e, durante animações, de tempos em tempos.
    this._renders = (this._renders ?? 0) + 1;
    if ( this.checkFrames > 0 || (this.currentAction && this._renders % 90 === 0) ) {
      if ( this.checkFrames > 0 ) this.checkFrames--;
      if ( !this._modelVisible(renderer, w, h) ) this._fallbackToRest();
    }
    renderer.render(this.scene, this.camera);
    this.ctx.clearRect(0, 0, w, h);
    this.ctx.drawImage(renderer.domElement, 0, 0, w, h);
    const base = this.texture.baseTexture ?? this.texture.source;
    if ( (base?.width !== w || base?.height !== h) && base?.resource?.resize ) base.resource.resize(w, h);
    base?.update?.();
    this.texture.update?.();
    this.dirty = false;
  }

  /** Desenha só o modelo (sem a sombra) e verifica se aparece algum pixel. */
  _modelVisible(renderer, w, h) {
    const shadow = this.shadow.visible;
    this.shadow.visible = false;
    renderer.render(this.scene, this.camera);
    this.shadow.visible = shadow;
    this.ctx.clearRect(0, 0, w, h);
    this.ctx.drawImage(renderer.domElement, 0, 0, w, h);
    const data = this.ctx.getImageData(0, 0, w, h).data;
    const step = Math.max(1, Math.floor(Math.min(w, h) / 128));
    for ( let y = 0; y < h; y += step ) {
      for ( let x = 0; x < w; x += step ) if ( data[(y * w + x) * 4 + 3] > 8 ) return true;
    }
    return false;
  }

  /**
   * Se uma animação ou pose deixar o modelo fora do quadro (ou com valores inválidos), desliga
   * as animações deste token e volta à pose de repouso, em vez de deixar o token invisível.
   */
  _fallbackToRest() {
    if ( !this.currentAction && !this.activePose ) return;
    console.warn(`${MODULE_ID} | O modelo sumiu do quadro com a animação/pose atual; voltando à pose de repouso.`, this.path);
    this.badAnimation = true;
    this.mixer?.stopAllAction();
    this.currentAction = null;
    applyPose(this.bones, null, this.rest);
    this.model.updateMatrixWorld(true);
    if ( !this.manager._warnedInvisible ) {
      this.manager._warnedInvisible = true;
      ui.notifications?.warn(game.i18n.localize("TOKENS3D.AnimationHidden"));
    }
  }

  destroy() {
    this.destroyed = true;
    this.ready = false;
    this.mixer?.stopAllAction();
    this.shadow?.geometry.dispose();
    this.shadow?.material.dispose();
    // Geometrias e materiais do modelo são compartilhados pelo cache: não descartar aqui.
    if ( this.texture && !this.texture.destroyed ) {
      // Se o mesh ainda usa nossa textura, devolve a original antes de destruir.
      const mesh = this.token.mesh;
      if ( mesh && !mesh.destroyed && mesh.texture === this.texture ) {
        // Devolve a imagem 2D original do token (nunca deixa o token sem textura).
        const original = this.originalTexture && !this.originalTexture.destroyed ? this.originalTexture : this.token.texture;
        mesh.texture = original ?? PIXI.Texture.EMPTY;
      }
      this.texture.destroy(true);
    }
    this.canvas.width = this.canvas.height = 0;
  }
}

/* -------------------------------------------- */

export class TokenModelManager {
  constructor() {
    /** @type {Map<Token|Tile, PlaceableModel>} */
    this.entries = new Map();
    this.renderer = null;
    this._accum = 0;
    this._tick = this._tick.bind(this);
    this._tickerAttached = false;
  }

  ensureRenderer() {
    if ( this.renderer ) return this.renderer;
    const canvasEl = document.createElement("canvas");
    this.renderer = new THREE.WebGLRenderer({
      canvas: canvasEl, alpha: true, antialias: true,
      premultipliedAlpha: false, preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.contextLost = false;
    canvasEl.addEventListener("webglcontextlost", () => {
      console.warn(`${MODULE_ID} | Contexto WebGL perdido (pouca memória de vídeo?). Os tokens 3D mantêm o último quadro.`);
      this.contextLost = true;
      // Se o navegador não devolver o contexto logo, cria outro renderizador.
      clearTimeout(this._recreateTimer);
      this._recreateTimer = setTimeout(() => this._recreateRenderer(), 1500);
    });
    canvasEl.addEventListener("webglcontextrestored", () => {
      clearTimeout(this._recreateTimer);
      this.contextLost = false;
      this._markAllDirty();
    });
    return this.renderer;
  }

  isContextLost() {
    if ( !this.renderer ) return false;
    if ( this.contextLost ) return true;
    try { return this.renderer.getContext().isContextLost(); } catch { return true; }
  }

  _recreateRenderer() {
    if ( !this.contextLost ) return;
    console.warn(`${MODULE_ID} | Recriando o renderizador 3D.`);
    try { this.renderer?.dispose(); } catch { /* contexto já perdido */ }
    this.renderer = null;
    this.ensureRenderer();
    this._markAllDirty();
  }

  _markAllDirty() {
    for ( const entry of this.entries.values() ) {
      entry.dirty = true;
      entry.checkFrames = Math.max(entry.checkFrames ?? 0, 2);
    }
  }

  /** Um token deu erro ao animar/desenhar: para de atualizá-lo e devolve a imagem 2D. */
  _fail(token, entry, err) {
    if ( entry.failed ) return;
    entry.failed = true;
    console.error(`${MODULE_ID} | Erro ao desenhar o modelo 3D de "${token.name ?? token.id}"; voltando à imagem 2D.`, err);
    const mesh = token.mesh;
    if ( mesh && !mesh.destroyed && mesh.texture === entry.texture ) {
      const original = entry.originalTexture && !entry.originalTexture.destroyed ? entry.originalTexture : token.texture;
      if ( original ) mesh.texture = original;
    }
    if ( !this._warnedFail ) {
      this._warnedFail = true;
      ui.notifications?.warn(game.i18n.localize("TOKENS3D.RenderError"));
    }
  }

  attachTicker() {
    if ( this._tickerAttached || !canvas?.app?.ticker ) return;
    canvas.app.ticker.add(this._tick);
    this._tickerAttached = true;
  }

  detachTicker() {
    if ( !this._tickerAttached ) return;
    canvas.app?.ticker?.remove(this._tick);
    this._tickerAttached = false;
  }

  /** Chamado em drawToken/drawTile: cria, reaproveita ou remove o modelo. */
  async sync(token) {
    const options = getTokenOptions(token.document);
    let entry = this.entries.get(token);

    if ( !options.model ) {
      if ( entry ) this.release(token);
      return;
    }

    if ( entry && (entry.path !== options.model || entry.animKey !== animKey(options)) ) {
      this.release(token);
      entry = null;
    }

    if ( !entry ) {
      entry = new PlaceableModel(this, token, options);
      this.entries.set(token, entry);
      this.ensureRenderer();
      this.attachTicker();
      try {
        await entry.load();
      } catch ( err ) {
        console.error(`${MODULE_ID} | Falha ao carregar ${options.model}`, err);
        const key = err?.code === "NO_MESH" ? "TOKENS3D.NoMesh" : "TOKENS3D.LoadError";
        ui.notifications?.warn(game.i18n.format(key, { path: options.model }));
        this.entries.delete(token);
        entry.destroy();
        return;
      }
      if ( entry.destroyed || this.entries.get(token) !== entry ) return;
    } else {
      // Ainda carregando (outro redesenho chegou antes): o carregamento em andamento termina o serviço.
      if ( !entry.ready ) return;
      entry.applyOptions(options);
    }

    entry.rotation = token.document.lockRotation ? 0 : (token.document.rotation ?? 0);
    entry.lastPos = { x: token.x, y: token.y };
    try {
      entry.failed = false;
      entry.render(this.ensureRenderer());
      this.applyTexture(token);
      this.applyScale(token);
    } catch ( err ) {
      this._fail(token, entry, err);
    }
  }

  /** Troca a textura do mesh pela textura 3D. */
  applyTexture(token) {
    const entry = this.entries.get(token);
    const mesh = token.mesh;
    if ( !entry?.ready || entry.failed || !mesh || mesh.destroyed ) return;
    if ( mesh.texture !== entry.texture ) {
      if ( mesh.texture && mesh.texture !== PIXI.Texture.EMPTY ) entry.originalTexture = mesh.texture;
      mesh.texture = entry.texture;
      const flag = entry.isTile ? { refreshMesh: true, refreshTransform: true } : { refreshSize: true };
      token.renderFlags?.set(flag);
    }
  }

  /**
   * "Escala do modelo": aumenta o sprite do token (como a escala de imagem do Foundry), deixando o
   * modelo passar do quadrado. O enquadramento da câmera fica o mesmo, então o modelo cresce de fato.
   * O Foundry recalcula a escala do sprite em alguns redesenhos; nesses casos reaplicamos o fator.
   */
  applyScale(token) {
    const entry = this.entries.get(token);
    const mesh = token.mesh;
    if ( !entry?.ready || entry.failed || !mesh?.scale ) return;
    const factor = entry.options.scale || 1;
    const cur = { x: mesh.scale.x, y: mesh.scale.y };
    const applied = entry._appliedScale;
    // Escala diferente da que deixamos = o Foundry recalculou: essa passa a ser a base.
    if ( !applied || Math.abs(cur.x - applied.x) > 1e-6 || Math.abs(cur.y - applied.y) > 1e-6 ) {
      entry._baseScale = cur;
    }
    const base = entry._baseScale;
    mesh.scale.set(base.x * factor, base.y * factor);
    entry._appliedScale = { x: mesh.scale.x, y: mesh.scale.y };
  }

  /** Chamado em refreshToken: captura a rotação exibida e trava o sprite em 0°. */
  onRefresh(token, flags = {}) {
    const entry = this.entries.get(token);
    if ( !entry?.ready || !token.mesh ) return;
    this.applyTexture(token);
    this.applyScale(token);
    const angle = token.mesh.angle;
    if ( angle !== 0 ) {
      entry.setRotation(angle);
      token.mesh.angle = 0;
    } else if ( flags.refreshRotation || flags.refreshTransform ) {
      entry.setRotation(token.document.lockRotation ? 0 : (token.document.rotation ?? 0));
    }
  }

  release(token) {
    const entry = this.entries.get(token);
    if ( !entry ) return;
    this.entries.delete(token);
    entry.destroy();
    if ( !this.entries.size ) this.detachTicker();
  }

  releaseAll() {
    for ( const token of [...this.entries.keys()] ) this.release(token);
    this.detachTicker();
  }

  /** Reaplica configurações globais (luz, resolução, câmera) em todos os tokens. */
  refreshAll() {
    for ( const [token, entry] of this.entries ) {
      if ( !entry.ready ) continue;
      entry.applyOptions(getTokenOptions(token.document));
    }
  }

  _tick() {
    if ( !this.entries.size ) return;
    const ticker = canvas.app.ticker;
    const fps = getSetting("fps");
    this._accum += ticker.deltaMS;
    const frameMs = 1000 / fps;
    if ( this._accum < frameMs ) {
      // Mesmo sem renderizar, acompanha o movimento para não perder deslocamentos curtos.
      return;
    }
    const dt = Math.min(this._accum, 250) / 1000;
    this._accum = 0;
    const now = performance.now();
    const renderer = this.ensureRenderer();

    for ( const [token, entry] of this.entries ) {
      if ( token.destroyed ) { this.release(token); continue; }
      if ( entry.failed || !entry.ready ) continue;
      // Um erro aqui não pode travar o ticker do Foundry nem os outros tokens.
      try {
        const needs = entry.update(dt, now);
        if ( !needs ) continue;
        const visible = token.visible && token.mesh?.visible !== false && token.mesh?.worldVisible !== false;
        if ( !visible ) continue;
        entry.render(renderer);
      } catch ( err ) {
        this._fail(token, entry, err);
      }
    }
  }
}
