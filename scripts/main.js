/**
 * Tokens 3D — usa modelos .glb/.gltf/.fbx/.obj/.stl como tokens e tiles no Foundry VTT.
 */
import { MODULE_ID, registerSettings, movementSpeedFor } from "./settings.js";
import { TokenModelManager } from "./token-renderer.js";
import { injectTokenConfig, injectTileConfig } from "./config-ui.js";
import { clearModelCache, listAnimations, loadModel } from "./model-cache.js";

const manager = new TokenModelManager();

Hooks.once("init", () => {
  registerSettings(() => manager.refreshAll());
  const mod = game.modules.get(MODULE_ID);
  if ( mod ) mod.api = {
    manager,
    loadModel,
    listAnimations,
    /** Limpa o cache e recarrega todos os tokens 3D da cena. */
    reload() {
      manager.releaseAll();
      clearModelCache();
      const all = [...(canvas.tokens?.placeables ?? []), ...(canvas.tiles?.placeables ?? [])];
      for ( const p of all ) p.renderFlags.set({ redraw: true });
    }
  };
});

/* Velocidade do token ao ser arrastado/movido */
Hooks.once("setup", () => {
  const TokenClass = foundry.canvas?.placeables?.Token ?? globalThis.Token;
  const proto = TokenClass?.prototype;
  if ( proto && typeof proto._getAnimationMovementSpeed === "function" ) {
    const original = proto._getAnimationMovementSpeed;
    proto._getAnimationMovementSpeed = function(...args) {
      return movementSpeedFor(this) ?? original.apply(this, args);
    };
  } else {
    // Versões sem esse método: passa a velocidade junto com a atualização da posição.
    Hooks.on("preUpdateToken", (doc, changes, options) => {
      if ( !("x" in changes || "y" in changes) ) return;
      const speed = movementSpeedFor(doc.object);
      if ( !speed ) return;
      options.animation = { ...(options.animation ?? {}) };
      options.animation.movementSpeed ??= speed;
    });
  }
});

/* Ciclo de vida de tokens e tiles no canvas */
for ( const kind of ["Token", "Tile"] ) {
  Hooks.on(`draw${kind}`, obj => { manager.sync(obj); });
  Hooks.on(`refresh${kind}`, (obj, flags) => manager.onRefresh(obj, flags));
  Hooks.on(`destroy${kind}`, obj => manager.release(obj));

  /* Mudanças nas opções 3D ou no tamanho: redesenha */
  Hooks.on(`update${kind}`, (doc, changes) => {
    const touched = JSON.stringify(changes.flags ?? {}).includes(MODULE_ID)
      || ("width" in changes) || ("height" in changes);
    if ( touched && doc.object ) doc.object.renderFlags.set({ redraw: true });
  });
}
Hooks.on("canvasTearDown", () => manager.releaseAll());

/* Interface de configuração */
Hooks.on("renderTokenConfig", injectTokenConfig);
Hooks.on("renderPrototypeTokenConfig", injectTokenConfig);
Hooks.on("renderTileConfig", injectTileConfig);
