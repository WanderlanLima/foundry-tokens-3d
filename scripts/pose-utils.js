/**
 * Utilitários de pose compartilhados pelo renderizador e pelo Studio.
 *
 * Uma pose é salva assim (em flags.tokens-3d.poses.<id>):
 *   { name: "Atacando", bones: { "<chave>": [qx, qy, qz, qw] }, pos: { "<chave>": [x, y, z] } }
 * A chave de cada osso é o nome dele; nomes repetidos recebem "#2", "#3"... na ordem do modelo.
 */

const round = v => Math.round(v * 1e5) / 1e5;

// O Foundry expande chaves com "." ao salvar flags (ex.: "upper_arm.L" viraria um objeto).
// Por isso as chaves dos ossos são gravadas com o ponto codificado.
export const encodeKey = k => k.replaceAll("%", "%25").replaceAll(".", "%2E");
export const decodeKey = k => k.replaceAll("%2E", ".").replaceAll("%25", "%");

/** Mapa chave → osso, na ordem de travessia (estável entre clones do mesmo arquivo). */
export function boneKeyMap(root) {
  const map = new Map();
  const seen = new Map();
  root.traverse(o => {
    if ( !o.isBone ) return;
    const base = o.name || "osso";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    map.set(n === 1 ? base : `${base}#${n}`, o);
  });
  return map;
}

/** Guarda rotação e posição atuais de todos os ossos. */
export function captureState(bones) {
  const state = new Map();
  for ( const [key, b] of bones ) state.set(key, { q: b.quaternion.clone(), p: b.position.clone() });
  return state;
}

export function restoreState(bones, state) {
  for ( const [key, s] of state ) {
    const b = bones.get(key);
    if ( !b ) continue;
    b.quaternion.copy(s.q);
    b.position.copy(s.p);
  }
}

/** Converte o estado atual em dados de pose (só posições que saíram do repouso). */
export function serializePose(bones, rest, name) {
  const data = { name, bones: {}, pos: {} };
  for ( const [key, b] of bones ) {
    const k = encodeKey(key);
    data.bones[k] = b.quaternion.toArray().map(round);
    const r = rest?.get(key);
    if ( r && b.position.distanceToSquared(r.p) > 1e-10 ) data.pos[k] = b.position.toArray().map(round);
  }
  return data;
}

/** Aplica uma pose. Ossos que a pose não cita voltam ao repouso, se ele for informado. */
export function applyPose(bones, pose, rest) {
  if ( rest ) restoreState(bones, rest);
  if ( !pose?.bones ) return;
  for ( const [key, q] of Object.entries(pose.bones) ) bones.get(decodeKey(key))?.quaternion.fromArray(q);
  for ( const [key, p] of Object.entries(pose.pos ?? {}) ) bones.get(decodeKey(key))?.position.fromArray(p);
}

/** Identificador curto para novas poses. */
export function newPoseId() {
  return globalThis.foundry?.utils?.randomID?.(8) ?? Math.random().toString(36).slice(2, 10);
}
