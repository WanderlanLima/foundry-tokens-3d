/**
 * Tokens 3D — usa modelos .glb/.gltf/.fbx/.obj/.stl como tokens no Foundry VTT.
 */
import { MODULE_ID, registerSettings } from "./settings.js";
import { TokenModelManager } from "./token-renderer.js";
import { injectTokenConfig } from "./config-ui.js";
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
      for ( const t of canvas.tokens?.placeables ?? [] ) t.renderFlags.set({ redraw: true });
    }
  };
});

/* Ciclo de vida dos tokens no canvas */
Hooks.on("drawToken", token => { manager.sync(token); });
Hooks.on("refreshToken", (token, flags) => manager.onRefresh(token, flags));
Hooks.on("destroyToken", token => manager.release(token));
Hooks.on("canvasTearDown", () => manager.releaseAll());

/* Mudanças nas opções 3D, tamanho ou imagem: redesenha o token */
Hooks.on("updateToken", (doc, changes) => {
  const touched = JSON.stringify(changes.flags ?? {}).includes(MODULE_ID)
    || ("width" in changes) || ("height" in changes);
  if ( touched && doc.object ) doc.object.renderFlags.set({ redraw: true });
});

/* Interface de configuração */
Hooks.on("renderTokenConfig", injectTokenConfig);
Hooks.on("renderPrototypeTokenConfig", injectTokenConfig);
