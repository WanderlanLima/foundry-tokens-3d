export const MODULE_ID = "tokens-3d";

/** Valores padrão das opções de cada token (salvas em flags.tokens-3d). */
export const TOKEN_DEFAULTS = {
  model: "",
  scale: 1,
  zoom: 1,
  facing: 0,
  cameraAngle: null,
  idleAnimation: "",
  moveAnimation: "",
  animationSpeed: 1,
  autoFace: true,
  moveSpeed: null,
  pose: "",
  poses: {},
  animations: {}
};

export function getSetting(key) {
  return game.settings.get(MODULE_ID, key);
}

const num = (v, fallback) => {
  if ( v === "" || v === null || v === undefined ) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Lê as opções 3D de um TokenDocument (ou PrototypeToken). */
export function getTokenOptions(doc) {
  const f = doc?.flags?.[MODULE_ID] ?? {};
  return {
    model: (f.model ?? "").trim(),
    scale: num(f.scale, 1),
    zoom: num(f.zoom, 1),
    facing: num(f.facing, 0),
    cameraAngle: num(f.cameraAngle, null),
    idleAnimation: f.idleAnimation ?? "",
    moveAnimation: f.moveAnimation ?? "",
    animationSpeed: num(f.animationSpeed, 1),
    autoFace: f.autoFace ?? TOKEN_DEFAULTS.autoFace,
    moveSpeed: num(f.moveSpeed, null),
    pose: f.pose ?? "",
    poses: Object.fromEntries(Object.entries(f.poses ?? {}).filter(([, v]) => v?.bones)),
    // Animações importadas: { id: { name, path, clip, inPlace } } (apagadas ficam null)
    animations: Object.fromEntries(Object.entries(f.animations ?? {}).filter(([, v]) => v?.path))
  };
}

export function registerSettings(onChange) {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, {
    name: `TOKENS3D.Settings.${key}.Name`,
    hint: `TOKENS3D.Settings.${key}.Hint`,
    config: true,
    onChange,
    ...data
  });

  reg("cameraAngle", {
    scope: "world", type: Number, default: 55,
    range: { min: 5, max: 90, step: 5 }
  });
  reg("shadow", { scope: "world", type: Boolean, default: true });
  reg("ambientLight", {
    scope: "world", type: Number, default: 1.2,
    range: { min: 0, max: 4, step: 0.1 }
  });
  reg("sunLight", {
    scope: "world", type: Number, default: 1.6,
    range: { min: 0, max: 5, step: 0.1 }
  });
  reg("moveSpeed", {
    scope: "world", type: Number, default: 0,
    range: { min: 0, max: 15, step: 0.5 }
  });
  reg("moveSpeedAll", { scope: "world", type: Boolean, default: false });
  reg("resolution", {
    scope: "client", type: Number, default: 512,
    choices: { 256: "256 px", 384: "384 px", 512: "512 px", 768: "768 px", 1024: "1024 px" }
  });
  reg("fps", {
    scope: "client", type: Number, default: 30,
    range: { min: 5, max: 60, step: 5 }
  });
  reg("animate", { scope: "client", type: Boolean, default: true });
}

/**
 * Velocidade da animação de movimento (quadrados por segundo) para um token, ou null para deixar o
 * Foundry decidir. Ordem: valor do próprio token > valor global (tokens 3D, ou todos se marcado).
 */
export function movementSpeedFor(token) {
  const doc = token?.document;
  if ( !doc ) return null;
  const o = getTokenOptions(doc);
  if ( o.moveSpeed > 0 ) return o.moveSpeed;
  const global = Number(getSetting("moveSpeed")) || 0;
  if ( global > 0 && (o.model || getSetting("moveSpeedAll")) ) return global;
  return null;
}
