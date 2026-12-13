/**
 * Atualiza flags de um TokenDocument, TileDocument ou do token protótipo de um ator.
 * `changes` usa caminhos como "flags.tokens-3d.pose".
 */
export async function updatePlaceableData(data, changes) {
  if ( typeof data?.update === "function" && data.documentName ) return data.update(changes);
  const actor = data?.actor ?? data?.parent;
  if ( actor?.documentName === "Actor" ) {
    const prefixed = Object.fromEntries(Object.entries(changes).map(([k, v]) => [`prototypeToken.${k}`, v]));
    return actor.update(prefixed);
  }
  throw new Error("Tokens 3D: não sei onde salvar estes dados.");
}
