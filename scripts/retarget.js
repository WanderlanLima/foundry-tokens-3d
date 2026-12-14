/**
 * Importação de animações de outro arquivo (ex.: Mixamo) para o esqueleto do modelo.
 *
 * Como funciona:
 * 1. Os ossos da animação são ligados aos do modelo pelo nome exato (mesmo rig, ex.: modelo
 *    também da Mixamo) ou, se não bater, por "papel" humanoide (quadril, coluna, braço, perna...).
 * 2. Para cada quadro, mede-se quanto cada osso da origem girou em relação à própria pose de
 *    repouso (em espaço do modelo) e aplica-se o mesmo giro ao osso correspondente do destino.
 *    Antes disso, a direção de repouso do osso do destino é alinhada à da origem, o que corrige
 *    diferenças entre pose em T e pose em A.
 * 3. O deslocamento do quadril é escalado pela altura do quadril de cada um; com "no lugar",
 *    o movimento horizontal é removido (o token anda pelo grid, não pela animação).
 */
import { THREE } from "./vendor/three-bundle.js";
import { instantiateModel } from "./model-cache.js";
import { boneKeyMap } from "./pose-utils.js";

const FPS = 30;

/* -------------------------------------------- */
/*  Mapeamento de ossos                         */
/* -------------------------------------------- */

/** Nome simplificado: sem prefixos comuns, minúsculo, só letras e números. */
function simplify(name) {
  return String(name ?? "").toLowerCase()
    .replace(/^(mixamorig\d*|mixamo|armature|bip\d*|def|org|j_bip_c_|j_bip_l_|j_bip_r_|cc_base_)[\s_:.\-]*/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** Lado do osso pelo nome: "L", "R" ou null. */
function sideOf(name) {
  const n = String(name ?? "");
  if ( /left|(^|[^a-z])l([^a-z]|$)|_l$|\.l$|lft/i.test(n) || /^j_bip_l_/i.test(n) ) return "L";
  if ( /right|(^|[^a-z])r([^a-z]|$)|_r$|\.r$|rgt/i.test(n) || /^j_bip_r_/i.test(n) ) return "R";
  return null;
}

/** Papel humanoide do osso (sem lado), ou null. A ordem importa: termos mais específicos primeiro. */
const ROLE_RULES = [
  ["toe", /toe|ball/],
  ["forearm", /forearm|lowerarm|elbow|armlow|lowarm/],
  ["upperarm", /upperarm|uparm|armup|^(left|right|l|r)?arm(l|r|left|right)?$/],
  ["shoulder", /shoulder|clavicle|collar/],
  ["hand", /hand|wrist|palm/],
  ["upleg", /upleg|upperleg|thigh|legup/],
  ["leg", /lowerleg|calf|shin|knee|leglow|^(left|right|l|r)?leg(l|r|left|right)?$/],
  ["foot", /foot|ankle/],
  ["hips", /hips|pelvis|hip$|^root$/],
  ["neck", /neck/],
  ["head", /^head|head$/],
  ["spine", /spine|chest|torso|abdomen|waist/]
];

/** Nome sem indicação de lado (left/right, _L/_R, L_/R_). */
function baseName(raw) {
  let s = simplify(raw).replace(/^(left|right)/, "").replace(/(left|right)$/, "");
  if ( /[_.\- ][lr]$/i.test(raw) ) s = s.replace(/[lr]$/, "");
  if ( /^[lr][_.\- ]/i.test(raw) ) s = s.replace(/^[lr]/, "");
  return s;
}

function roleOf(bone) {
  const s = baseName(bone.name);
  for ( const [role, re] of ROLE_RULES ) if ( re.test(s) ) return role;
  return null;
}

/**
 * Atribui papéis aos ossos de um esqueleto: hips, spine, chest, neck, head,
 * shoulder_L, upperarm_L, forearm_L, hand_L, upleg_L, leg_L, foot_L, toe_L (e _R).
 */
export function humanoidRoles(bones) {
  const roles = new Map();
  const spines = [];
  for ( const bone of bones ) {
    const role = roleOf(bone);
    if ( !role ) continue;
    if ( role === "spine" ) { spines.push(bone); continue; }
    const side = ["hips", "neck", "head"].includes(role) ? null : sideOf(bone.name);
    if ( ["hips", "neck", "head"].includes(role) || side ) {
      const key = side ? `${role}_${side}` : role;
      if ( !roles.has(key) ) roles.set(key, bone); // o primeiro (mais perto da raiz) vence
    }
  }
  // Coluna: o primeiro segmento vira "spine" e o último (antes do pescoço) vira "chest".
  if ( spines.length ) {
    roles.set("spine", spines[0]);
    roles.set("chest", spines[spines.length - 1]);
  }
  return roles;
}

/**
 * Pares [ossoOrigem, ossoDestino]. Usa nomes iguais se a maioria bater (mesmo rig);
 * senão, papéis humanoides.
 */
export function mapSkeletons(sourceBones, targetBones) {
  const tByName = new Map(targetBones.map(b => [simplify(b.name) + "|" + (sideOf(b.name) ?? ""), b]));
  const exact = [];
  for ( const s of sourceBones ) {
    const t = tByName.get(simplify(s.name) + "|" + (sideOf(s.name) ?? ""));
    if ( t ) exact.push([s, t]);
  }
  if ( exact.length >= Math.max(6, sourceBones.length * 0.6) ) return { pairs: exact, mode: "names" };

  const sr = humanoidRoles(sourceBones);
  const tr = humanoidRoles(targetBones);
  const pairs = [];
  for ( const [role, t] of tr ) {
    const s = sr.get(role);
    if ( s ) pairs.push([s, t]);
  }
  return { pairs, mode: "humanoid", roles: [...tr.keys()].filter(r => sr.has(r)) };
}

/* -------------------------------------------- */
/*  Retarget                                    */
/* -------------------------------------------- */

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** Rotação de um objeto relativa a uma raiz (sem a rotação/escala da raiz). */
function relQuat(obj, rootInvQ, out = new THREE.Quaternion()) {
  return obj.getWorldQuaternion(out).premultiply(rootInvQ);
}
function relPos(obj, root, out = new THREE.Vector3()) {
  return root.worldToLocal(obj.getWorldPosition(out));
}

/** Direção de repouso do osso (até o primeiro filho que também é junta), relativa à raiz. */
function restDirection(bone, root, joints) {
  const child = bone.children.find(c => joints.has(c));
  if ( !child ) return null;
  const a = relPos(bone, root), b = relPos(child, root);
  const d = b.sub(a);
  return d.lengthSq() > 1e-12 ? d.normalize() : null;
}

/**
 * Gera um AnimationClip para o modelo `targetRoot` a partir de `clip` tocado em `sourceRoot`.
 * Os dois objetos devem estar na pose de repouso quando a função é chamada.
 */
export function retargetClipTo(targetRoot, sourceRoot, clip, { inPlace = true, name } = {}) {
  targetRoot.updateMatrixWorld(true);
  sourceRoot.updateMatrixWorld(true);
  const tBones = [...boneKeyMap(targetRoot).values()];
  let sBones = [...boneKeyMap(sourceRoot).values()];
  if ( sBones.length < 4 ) {
    // Arquivos só de animação convertidos (sem malha) podem trazer as juntas como nós comuns:
    // usa os nós que as trilhas da animação movem.
    // A partir do nó mais alto que a animação move (o quadril), todos os nós abaixo dele contam.
    const names = new Set(clip.tracks.map(tr => THREE.PropertyBinding.parseTrackName(tr.name).nodeName));
    let top = null;
    sourceRoot.traverse(o => { if ( !top && o !== sourceRoot && names.has(o.name) ) top = o; });
    sBones = [];
    top?.traverse(o => { if ( !o.isMesh && !o.isLight && !o.isCamera && o.name ) sBones.push(o); });
  }
  const sJoints = new Set(sBones), tJoints = new Set(tBones);
  const { pairs, mode } = mapSkeletons(sBones, tBones);
  if ( pairs.length < 4 ) throw new Error("Não foi possível ligar os ossos da animação aos do modelo.");
  const srcOf = new Map(pairs.map(([s, t]) => [t, s]));

  const tRootInv = targetRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
  const sRootInv = sourceRoot.getWorldQuaternion(new THREE.Quaternion()).invert();

  // Repouso do destino
  const tRestRel = new Map(), tRestLocal = new Map(), align = new Map();
  for ( const b of tBones ) {
    tRestRel.set(b, relQuat(b, tRootInv));
    tRestLocal.set(b, b.quaternion.clone());
  }
  // Repouso da origem
  const sRestRel = new Map();
  for ( const s of sBones ) sRestRel.set(s, relQuat(s, sRootInv));

  // Alinhamento de direção (pose em T x pose em A), só em braços e pernas. Coluna, pescoço e cabeça
  // mantêm a postura do próprio personagem: alinhá-los à da animação entortava o tronco (corcunda).
  const LIMB = /^(shoulder|upperarm|forearm|hand|upleg|leg|foot|toe)_/;
  const limbBones = new Set([...humanoidRoles(tBones)].filter(([role]) => LIMB.test(role)).map(([, b]) => b));
  for ( const t of tBones ) {
    const s = srcOf.get(t);
    let q = null;
    if ( s && limbBones.has(t) ) {
      // Também no modo "nomes": o mesmo rig pode estar em pose de repouso diferente (T x A).
      const dt = restDirection(t, targetRoot, tJoints), ds = restDirection(s, sourceRoot, sJoints);
      if ( dt && ds ) q = new THREE.Quaternion().setFromUnitVectors(dt, ds);
    }
    if ( !q ) q = (t.parent?.isBone && align.get(t.parent)) ? align.get(t.parent).clone() : new THREE.Quaternion();
    align.set(t, q);
  }
  // Rotação fixa (relativa à raiz) dos pais que não são ossos
  const parentRest = new Map();
  for ( const t of tBones ) if ( !t.parent?.isBone ) parentRest.set(t, relQuat(t.parent, tRootInv));

  // Quadril: raiz do movimento
  const tHips = tBones.find(b => srcOf.has(b) && !(b.parent?.isBone && srcOf.has(b.parent))) ?? tBones[0];
  const sHips = srcOf.get(tHips);
  const tHipsRest = relPos(tHips, targetRoot);
  const sHipsRest = sHips ? relPos(sHips, sourceRoot) : null;
  // Escala do deslocamento do quadril: pela altura do quadril; se não der, pelo tamanho da perna.
  let ratio = (sHipsRest && Math.abs(sHipsRest.y) > 1e-6) ? (tHipsRest.y / sHipsRest.y) : NaN;
  if ( !Number.isFinite(ratio) || ratio <= 0 ) {
    const leg = (root, bones, map) => {
      const up = bones.find(b => /upleg|thigh|upperleg/i.test(b.name)), foot = bones.find(b => /foot|ankle/i.test(b.name));
      return (up && foot) ? relPos(up, root).distanceTo(relPos(foot, root)) : 0;
    };
    const tl = leg(targetRoot, tBones), sl = leg(sourceRoot, sBones);
    ratio = (tl > 0 && sl > 0) ? tl / sl : 0; // sem referência: não mexe no quadril
  }
  const tHipsRestLocal = tHips.position.clone();

  // Amostragem
  const mixer = new THREE.AnimationMixer(sourceRoot);
  const action = mixer.clipAction(clip);
  action.play();
  const frames = Math.max(2, Math.round(clip.duration * FPS) + 1);
  const times = new Float32Array(frames);
  const qValues = new Map(tBones.map(b => [b, new Float32Array(frames * 4)]));
  const hipValues = new Float32Array(frames * 3);
  const worldR = new Map();
  const tmpQ = new THREE.Quaternion(), delta = new THREE.Quaternion(), parentInv = new THREE.Quaternion();

  for ( let f = 0; f < frames; f++ ) {
    const time = Math.min(clip.duration, f / FPS);
    times[f] = time;
    mixer.setTime(time);
    sourceRoot.updateMatrixWorld(true);

    for ( const t of tBones ) {
      const parentR = t.parent?.isBone ? worldR.get(t.parent) : parentRest.get(t);
      const s = srcOf.get(t);
      let R;
      if ( s ) {
        relQuat(s, sRootInv, tmpQ);
        delta.copy(tmpQ).multiply(_q.copy(sRestRel.get(s)).invert());       // giro da origem desde o repouso
        R = delta.clone().multiply(align.get(t)).multiply(tRestRel.get(t));  // aplicado ao repouso (alinhado) do destino
        parentInv.copy(parentR).invert();
        const local = parentInv.multiply(R);
        qValues.get(t).set([local.x, local.y, local.z, local.w], f * 4);
      } else {
        R = parentR.clone().multiply(tRestLocal.get(t));
        const r = tRestLocal.get(t);
        qValues.get(t).set([r.x, r.y, r.z, r.w], f * 4);
      }
      worldR.set(t, R);
    }

    // Posição do quadril
    let p = tHipsRestLocal;
    if ( sHips ) {
      const d = relPos(sHips, sourceRoot, _v).sub(sHipsRest).multiplyScalar(ratio);
      if ( inPlace ) { d.x = 0; d.z = 0; }
      const desired = tHipsRest.clone().add(d);
      // Converte de "relativo à raiz do destino" para o espaço local do pai do quadril (em repouso).
      const world = targetRoot.localToWorld(desired);
      p = tHips.parent.worldToLocal(world);
    }
    hipValues.set([p.x, p.y, p.z], f * 3);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(sourceRoot);

  // Trilhas (só ossos ligados + quadril; o resto fica em repouso)
  const tracks = [];
  for ( const t of tBones ) {
    if ( !srcOf.has(t) ) continue;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${t.name}.quaternion`, times, qValues.get(t)));
  }
  if ( sHips ) tracks.push(new THREE.VectorKeyframeTrack(`${tHips.name}.position`, times, hipValues));
  // Segurança: valores inválidos (NaN/infinito) fariam o modelo sumir. Troca pelo repouso.
  for ( const tr of tracks ) {
    const isPos = tr.name.endsWith(".position");
    const bone = isPos ? tHips : tBones.find(b => tr.name === `${b.name}.quaternion`);
    const fallback = isPos ? tHipsRestLocal.toArray() : (tRestLocal.get(bone)?.toArray() ?? [0, 0, 0, 1]);
    const n = fallback.length;
    for ( let i = 0; i < tr.values.length; i++ ) {
      if ( !Number.isFinite(tr.values[i]) ) tr.values[i] = fallback[i % n];
    }
  }
  const out = new THREE.AnimationClip(name || clip.name, clip.duration, tracks);
  out.userData = { t3dImported: true, mode, bones: pairs.length };
  return out;
}

/* -------------------------------------------- */
/*  Com cache, por caminho                      */
/* -------------------------------------------- */

const cache = new Map();

/** Nomes das animações contidas num arquivo (para escolher qual importar). */
export async function listSourceClips(path) {
  const { animations } = await instantiateModel(path);
  return animations.map(a => a.name);
}

/**
 * Animação importada pronta para o modelo.
 * @param {string} modelPath
 * @param {{path: string, clip?: string, inPlace?: boolean, name: string}} entry
 */
export function getImportedClip(modelPath, entry) {
  const key = JSON.stringify([modelPath, entry.path, entry.clip ?? "", !!entry.inPlace, entry.name]);
  if ( !cache.has(key) ) {
    const p = (async () => {
      const [target, source] = await Promise.all([instantiateModel(modelPath), instantiateModel(entry.path)]);
      const clip = (entry.clip && source.animations.find(c => c.name === entry.clip)) ?? source.animations[0];
      if ( !clip ) throw new Error(`Nenhuma animação em ${entry.path}`);
      return retargetClipTo(target.object, source.object, clip, { inPlace: entry.inPlace !== false, name: entry.name });
    })();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key);
}

/** Carrega todas as animações importadas de um token, ignorando (com aviso) as que falharem. */
export async function loadImportedClips(modelPath, animations = {}) {
  const out = [];
  for ( const entry of Object.values(animations) ) {
    if ( !entry?.path ) continue;
    try { out.push(await getImportedClip(modelPath, entry)); }
    catch ( err ) { console.warn("tokens-3d | animação importada ignorada:", entry.path, err); }
  }
  return out;
}
