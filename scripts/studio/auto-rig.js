/**
 * Criação de esqueleto a partir de pontos clicados no modelo.
 *
 * O usuário marca as juntas de um molde (humanoide, quadrúpede ou corrente livre).
 * O módulo cria os ossos, converte as malhas em SkinnedMesh e calcula os pesos de cada
 * vértice pela distância até os segmentos dos ossos (com restrição de lado esquerdo/direito).
 */
import { THREE } from "../vendor/three-bundle.js";

const v3 = (a) => new THREE.Vector3().copy(a);
const lerp = (a, b, t) => v3(a).lerp(b, t);

/* -------------------------------------------- */
/*  Moldes                                      */
/* -------------------------------------------- */

/**
 * points: juntas que o usuário clica, em ordem. side "L" = lado esquerdo do personagem
 *   (que aparece à direita na vista de frente); com "espelhar" ligado, o lado R é gerado sozinho.
 * optional: pode ser pulado.
 * bones(p): lista de ossos { name, head, tail, parent, side } usando os pontos (já com derivados).
 */
export const RIG_TEMPLATES = {
  humanoid: {
    points: [
      { id: "hips", side: null },
      { id: "chest", side: null },
      { id: "neck", side: null },
      { id: "headTop", side: null },
      { id: "shoulder", side: "L" },
      { id: "elbow", side: "L" },
      { id: "wrist", side: "L" },
      { id: "hip", side: "L" },
      { id: "knee", side: "L" },
      { id: "ankle", side: "L" }
    ],
    bones(p) {
      const spine = lerp(p.hips, p.chest, 0.5);
      const headBase = lerp(p.neck, p.headTop, 0.3);
      const list = [
        { name: "Hips", head: p.hips, tail: spine, parent: null },
        { name: "Spine", head: spine, tail: p.chest, parent: "Hips" },
        { name: "Chest", head: p.chest, tail: p.neck, parent: "Spine" },
        { name: "Neck", head: p.neck, tail: headBase, parent: "Chest" },
        { name: "Head", head: headBase, tail: p.headTop, parent: "Neck" }
      ];
      for ( const s of ["L", "R"] ) {
        const sh = p[`shoulder_${s}`], el = p[`elbow_${s}`], wr = p[`wrist_${s}`];
        const hp = p[`hip_${s}`], kn = p[`knee_${s}`], an = p[`ankle_${s}`];
        if ( sh && el && wr ) {
          const handEnd = v3(wr).add(v3(wr).sub(el).multiplyScalar(0.4));
          const clav = lerp(p.chest, sh, 0.15); clav.y = Math.max(clav.y, p.chest.y);
          list.push(
            { name: `Shoulder_${s}`, head: clav, tail: sh, parent: "Chest", side: s },
            { name: `UpperArm_${s}`, head: sh, tail: el, parent: `Shoulder_${s}`, side: s },
            { name: `ForeArm_${s}`, head: el, tail: wr, parent: `UpperArm_${s}`, side: s },
            { name: `Hand_${s}`, head: wr, tail: handEnd, parent: `ForeArm_${s}`, side: s }
          );
        }
        if ( hp && kn && an ) {
          const legLen = hp.distanceTo(kn);
          const toe = v3(an).add(new THREE.Vector3(0, 0, legLen * 0.35)); toe.y = Math.max(0, an.y - legLen * 0.15);
          list.push(
            { name: `UpLeg_${s}`, head: hp, tail: kn, parent: "Hips", side: s },
            { name: `Leg_${s}`, head: kn, tail: an, parent: `UpLeg_${s}`, side: s },
            { name: `Foot_${s}`, head: an, tail: toe, parent: `Leg_${s}`, side: s }
          );
        }
      }
      return list;
    }
  },

  quadruped: {
    points: [
      { id: "pelvis", side: null },
      { id: "withers", side: null },
      { id: "neck", side: null },
      { id: "head", side: null },
      { id: "snout", side: null },
      { id: "frontShoulder", side: "L" },
      { id: "frontElbow", side: "L" },
      { id: "frontPaw", side: "L" },
      { id: "backHip", side: "L" },
      { id: "backKnee", side: "L" },
      { id: "backPaw", side: "L" },
      { id: "tailBase", side: null, optional: true },
      { id: "tailTip", side: null, optional: true }
    ],
    bones(p) {
      const spine = lerp(p.pelvis, p.withers, 0.5);
      const list = [
        { name: "Pelvis", head: p.pelvis, tail: spine, parent: null },
        { name: "Spine", head: spine, tail: p.withers, parent: "Pelvis" },
        { name: "Chest", head: p.withers, tail: p.neck, parent: "Spine" },
        { name: "Neck", head: p.neck, tail: p.head, parent: "Chest" },
        { name: "Head", head: p.head, tail: p.snout, parent: "Neck" }
      ];
      for ( const s of ["L", "R"] ) {
        const fs = p[`frontShoulder_${s}`], fe = p[`frontElbow_${s}`], fp = p[`frontPaw_${s}`];
        const bh = p[`backHip_${s}`], bk = p[`backKnee_${s}`], bp = p[`backPaw_${s}`];
        if ( fs && fe && fp ) list.push(
          { name: `FrontUpper_${s}`, head: fs, tail: fe, parent: "Chest", side: s },
          { name: `FrontLower_${s}`, head: fe, tail: fp, parent: `FrontUpper_${s}`, side: s }
        );
        if ( bh && bk && bp ) list.push(
          { name: `BackUpper_${s}`, head: bh, tail: bk, parent: "Pelvis", side: s },
          { name: `BackLower_${s}`, head: bk, tail: bp, parent: `BackUpper_${s}`, side: s }
        );
      }
      if ( p.tailBase && p.tailTip ) {
        const mid = lerp(p.tailBase, p.tailTip, 0.5);
        list.push(
          { name: "Tail_1", head: p.tailBase, tail: mid, parent: "Pelvis" },
          { name: "Tail_2", head: mid, tail: p.tailTip, parent: "Tail_1" }
        );
      }
      return list;
    }
  },

  chain: {
    // Corrente livre: o usuário clica quantos pontos quiser (mínimo 2) e conclui.
    points: [],
    free: true,
    bones(p) {
      const pts = p.chain ?? [];
      const list = [];
      for ( let i = 0; i < pts.length - 1; i++ ) {
        list.push({ name: `Bone_${i + 1}`, head: pts[i], tail: pts[i + 1], parent: i ? `Bone_${i}` : null });
      }
      return list;
    }
  }
};

/** Lista de passos (pontos a clicar) de um molde, já considerando o espelhamento. */
export function rigSteps(templateId, mirror) {
  const tpl = RIG_TEMPLATES[templateId];
  const steps = [];
  for ( const pt of tpl.points ) {
    if ( !pt.side ) steps.push({ key: pt.id, id: pt.id, side: null, optional: !!pt.optional });
    else {
      steps.push({ key: `${pt.id}_L`, id: pt.id, side: "L", optional: !!pt.optional });
      if ( !mirror ) steps.push({ key: `${pt.id}_R`, id: pt.id, side: "R", optional: !!pt.optional });
    }
  }
  return steps;
}

/** Completa os pontos do lado direito espelhando o esquerdo no eixo X (centro do modelo). */
export function mirrorPoints(points, centerX = 0) {
  const out = { ...points };
  for ( const [key, p] of Object.entries(points) ) {
    if ( !key.endsWith("_L") || !p ) continue;
    const r = key.slice(0, -2) + "_R";
    if ( !out[r] ) out[r] = new THREE.Vector3(2 * centerX - p.x, p.y, p.z);
  }
  return out;
}

/* -------------------------------------------- */
/*  Ponto dentro do corpo                       */
/* -------------------------------------------- */

/**
 * Converte um clique em um ponto DENTRO do modelo: meio do caminho entre onde o raio
 * entra e onde sai da primeira parte atingida.
 */
export function pickInteriorPoint(raycaster, object) {
  const hits = raycaster.intersectObject(object, true).filter(h => h.object.isMesh);
  if ( !hits.length ) return null;
  const first = hits[0];
  const dir = raycaster.ray.direction;
  const n = new THREE.Vector3();
  // A "saída" é a primeira face virada para longe da câmera depois da entrada (a parte de trás do
  // membro). Isso ignora camadas internas (roupa, cabelo) que confundiam o ponto.
  const exit = hits.find((h, i) => {
    if ( i === 0 || h.distance - first.distance < 1e-4 || !h.face ) return false;
    n.copy(h.face.normal).transformDirection(h.object.matrixWorld);
    return n.dot(dir) > 0;
  }) ?? hits.find((h, i) => i > 0 && h.object === first.object && h.distance - first.distance > 1e-4);
  if ( exit ) return first.point.clone().lerp(exit.point, 0.5);
  // Sem saída (malha aberta): entra um pouco ao longo do raio.
  return first.point.clone().addScaledVector(dir, 0.03);
}

/* -------------------------------------------- */
/*  Geração                                     */
/* -------------------------------------------- */

const _seg = new THREE.Line3();
const _closest = new THREE.Vector3();

function segmentDistance(point, head, tail) {
  _seg.set(head, tail);
  _seg.closestPointToPoint(point, true, _closest);
  return _closest.distanceTo(point);
}

/**
 * Cria o esqueleto e converte as malhas do modelo em SkinnedMesh.
 * @param {THREE.Object3D} wrapper   Modelo normalizado do módulo (o original é wrapper.children[0]).
 * @param {object} points           Pontos em coordenadas de mundo, por chave (ex.: "elbow_L").
 * @param {string} templateId
 * @returns {{bones: THREE.Bone[], meshes: number, vertices: number}}
 */
export function buildRig(wrapper, points, templateId) {
  const tpl = RIG_TEMPLATES[templateId];
  wrapper.updateMatrixWorld(true);
  const root = wrapper.children[0] ?? wrapper;

  // Pontos por id (sem sufixo para os centrais) + pontos de lado.
  const p = {};
  for ( const [k, v] of Object.entries(points) ) if ( v ) p[k] = v instanceof THREE.Vector3 ? v : v3(v);
  const defs = tpl.bones(p).filter(d => d.head && d.tail && d.head.distanceToSquared(d.tail) > 1e-10);
  if ( !defs.length ) throw new Error("Pontos insuficientes para criar o esqueleto.");

  // Ossos: posicionados nas "cabeças", em coordenadas locais do pai.
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byName = new Map();
  const bones = [];
  for ( const d of defs ) {
    const bone = new THREE.Bone();
    bone.name = d.name;
    bone.userData.t3dSide = d.side ?? null;
    byName.set(d.name, bone);
    bones.push(bone);
  }
  for ( const d of defs ) {
    const bone = byName.get(d.name);
    const parent = d.parent ? byName.get(d.parent) : null;
    const local = v3(d.head).applyMatrix4(rootInv);
    if ( parent ) {
      const parentDef = defs.find(x => x.name === d.parent);
      const parentLocal = v3(parentDef.head).applyMatrix4(rootInv);
      bone.position.copy(local.sub(parentLocal));
      parent.add(bone);
    } else {
      bone.position.copy(local);
      root.add(bone);
    }
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  // Segmentos em mundo para o cálculo dos pesos.
  const segs = defs.map(d => ({ head: v3(d.head), tail: v3(d.tail), side: d.side ?? null }));
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const centerX = 0; // o modelo normalizado é centralizado em X = 0
  const sideMargin = size * 0.01;
  const eps = size * 0.002;

  // Converte cada malha em SkinnedMesh.
  const meshes = [];
  root.traverse(o => { if ( o.isMesh && !o.isSkinnedMesh ) meshes.push(o); });
  let vertexCount = 0;
  const wp = new THREE.Vector3();

  for ( const mesh of meshes ) {
    const geo = mesh.geometry.clone(); // a geometria original é compartilhada pelo cache
    const pos = geo.attributes.position;
    const n = pos.count;
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    mesh.updateMatrixWorld(true);

    for ( let i = 0; i < n; i++ ) {
      wp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const side = wp.x > centerX + sideMargin ? "L" : (wp.x < centerX - sideMargin ? "R" : null);
      // 4 ossos mais próximos (com restrição de lado)
      const best = [[-1, 0], [-1, 0], [-1, 0], [-1, 0]];
      for ( let b = 0; b < segs.length; b++ ) {
        const s = segs[b];
        if ( s.side && side && s.side !== side ) continue;
        const d = segmentDistance(wp, s.head, s.tail);
        const w = 1 / Math.pow(d + eps, 4);
        if ( w > best[3][1] ) {
          best[3] = [b, w];
          best.sort((a, c) => c[1] - a[1]);
        }
      }
      // Normaliza e descarta influências muito pequenas.
      let total = best.reduce((a, [, w]) => a + w, 0) || 1;
      for ( const e of best ) if ( e[1] / total < 0.04 ) e[1] = 0;
      total = best.reduce((a, [, w]) => a + w, 0) || 1;
      for ( let k = 0; k < 4; k++ ) {
        skinIndex[i * 4 + k] = Math.max(best[k][0], 0);
        skinWeight[i * 4 + k] = best[k][0] >= 0 ? best[k][1] / total : 0;
      }
    }
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));

    const skinned = new THREE.SkinnedMesh(geo, mesh.material);
    skinned.name = mesh.name;
    skinned.position.copy(mesh.position);
    skinned.quaternion.copy(mesh.quaternion);
    skinned.scale.copy(mesh.scale);
    skinned.frustumCulled = false;
    skinned.castShadow = mesh.castShadow;
    skinned.receiveShadow = mesh.receiveShadow;
    const parent = mesh.parent;
    parent.add(skinned);
    // Mantém os filhos que a malha tinha
    for ( const child of [...mesh.children] ) skinned.add(child);
    parent.remove(mesh);
    skinned.updateMatrixWorld(true);
    skinned.bind(skeleton, skinned.matrixWorld);
    vertexCount += n;
  }

  return { bones, meshes: meshes.length, vertices: vertexCount };
}

/** true se o modelo já tem malhas com esqueleto. */
export function hasSkin(object) {
  let found = false;
  object.traverse(o => { if ( o.isSkinnedMesh ) found = true; });
  return found;
}

/* -------------------------------------------- */
/*  Editar um esqueleto já salvo                */
/* -------------------------------------------- */

const TEMPLATE_SIGNATURES = {
  humanoid: ["Hips", "Chest", "Neck", "Head", "UpperArm_L", "UpLeg_L"],
  quadruped: ["Pelvis", "Chest", "Neck", "Head", "FrontUpper_L", "BackUpper_L"],
  chain: ["Bone_1"]
};

/** Guarda os pontos clicados no próprio modelo (vão para o .glb como "extras"). */
export function storeRigMetadata(wrapper, points, templateId, mirror) {
  const root = wrapper.children[0] ?? wrapper;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const local = p => v3(p).applyMatrix4(inv).toArray().map(n => Math.round(n * 1e5) / 1e5);
  const data = { template: templateId, mirror: !!mirror, points: {}, chain: [] };
  for ( const [k, p] of Object.entries(points) ) {
    if ( k === "chain" ) data.chain = (p ?? []).map(local);
    else if ( p ) data.points[k] = local(p);
  }
  root.userData.t3dRig = data;
}

/** Molde de um esqueleto criado pelo módulo (ou null, se for de outra origem). */
export function detectRigTemplate(model) {
  let meta = null;
  model.traverse(o => { if ( !meta && o.userData?.t3dRig?.template ) meta = o.userData.t3dRig; });
  if ( meta ) return meta.template;
  const names = new Set();
  model.traverse(o => { if ( o.isBone ) names.add(o.name); });
  for ( const [id, sig] of Object.entries(TEMPLATE_SIGNATURES) ) if ( sig.every(n => names.has(n)) ) return id;
  return null;
}

/**
 * Pontos (em coordenadas de mundo) de um esqueleto criado pelo módulo: pelos dados guardados
 * no arquivo ou, em arquivos antigos, reconstruídos a partir da posição dos ossos.
 * O modelo deve estar na pose de repouso.
 */
export function reconstructRig(model) {
  model.updateMatrixWorld(true);
  let holder = null;
  model.traverse(o => { if ( !holder && o.userData?.t3dRig?.template ) holder = o; });
  if ( holder ) {
    const meta = holder.userData.t3dRig;
    const world = a => holder.localToWorld(new THREE.Vector3().fromArray(a));
    const points = {};
    for ( const [k, a] of Object.entries(meta.points ?? {}) ) points[k] = world(a);
    return { template: meta.template, mirror: !!meta.mirror, points, chain: (meta.chain ?? []).map(world) };
  }

  const template = detectRigTemplate(model);
  if ( !template ) return null;
  const bone = name => {
    let b = null;
    model.traverse(o => { if ( !b && o.isBone && o.name === name ) b = o; });
    return b ? b.getWorldPosition(new THREE.Vector3()) : null;
  };
  const extend = (a, b, f) => (a && b) ? v3(b).add(v3(b).sub(a).multiplyScalar(f)) : null;
  const p = {};
  const chain = [];
  if ( template === "humanoid" ) {
    Object.assign(p, { hips: bone("Hips"), chest: bone("Chest"), neck: bone("Neck") });
    const headBase = bone("Head");
    if ( p.neck && headBase ) p.headTop = v3(p.neck).add(v3(headBase).sub(p.neck).multiplyScalar(1 / 0.3));
    for ( const s of ["L", "R"] ) {
      p[`shoulder_${s}`] = bone(`UpperArm_${s}`); p[`elbow_${s}`] = bone(`ForeArm_${s}`); p[`wrist_${s}`] = bone(`Hand_${s}`);
      p[`hip_${s}`] = bone(`UpLeg_${s}`); p[`knee_${s}`] = bone(`Leg_${s}`); p[`ankle_${s}`] = bone(`Foot_${s}`);
    }
  } else if ( template === "quadruped" ) {
    Object.assign(p, { pelvis: bone("Pelvis"), withers: bone("Chest"), neck: bone("Neck"), head: bone("Head") });
    p.snout = extend(p.neck, p.head, 0.6);
    for ( const s of ["L", "R"] ) {
      p[`frontShoulder_${s}`] = bone(`FrontUpper_${s}`); p[`frontElbow_${s}`] = bone(`FrontLower_${s}`);
      p[`frontPaw_${s}`] = extend(p[`frontShoulder_${s}`], p[`frontElbow_${s}`], 1);
      p[`backHip_${s}`] = bone(`BackUpper_${s}`); p[`backKnee_${s}`] = bone(`BackLower_${s}`);
      p[`backPaw_${s}`] = extend(p[`backHip_${s}`], p[`backKnee_${s}`], 1);
    }
    const t1 = bone("Tail_1"), t2 = bone("Tail_2");
    if ( t1 && t2 ) { p.tailBase = t1; p.tailTip = extend(t1, t2, 1); }
  } else {
    for ( let i = 1; ; i++ ) { const b = bone(`Bone_${i}`); if ( !b ) break; chain.push(b); }
    const tip = extend(chain.at(-2), chain.at(-1), 1);
    if ( tip ) chain.push(tip);
  }
  for ( const k of Object.keys(p) ) if ( !p[k] ) delete p[k];
  // Lado direito igual ao esquerdo espelhado? Então dá para editar com espelhamento ligado.
  let mirror = true;
  for ( const [k, v] of Object.entries(p) ) {
    if ( !k.endsWith("_L") ) continue;
    const r = p[k.slice(0, -2) + "_R"];
    if ( !r || r.distanceTo(new THREE.Vector3(-v.x, v.y, v.z)) > 0.01 ) { mirror = false; break; }
  }
  if ( mirror ) for ( const k of Object.keys(p) ) if ( k.endsWith("_R") ) delete p[k];
  return { template, mirror, points: p, chain };
}

/**
 * Tira o esqueleto do modelo: troca cada SkinnedMesh por uma malha comum na pose de repouso e
 * remove os ossos. Devolve uma função que desfaz tudo (para o botão Cancelar).
 * O modelo deve estar na pose de repouso.
 */
export function unrig(model) {
  model.updateMatrixWorld(true);
  const swaps = [];
  const skinned = [];
  model.traverse(o => { if ( o.isSkinnedMesh ) skinned.push(o); });
  for ( const sm of skinned ) {
    // Em repouso, todo osso vale boneWorld * boneInverse (igual para todos). Leva a geometria a esse
    // estado e depois para o espaço local da nova malha comum.
    const b0 = sm.skeleton.bones[0];
    const rest = new THREE.Matrix4().multiplyMatrices(b0.matrixWorld, sm.skeleton.boneInverses[0]).multiply(sm.bindMatrix);
    const toLocal = new THREE.Matrix4().copy(sm.matrixWorld).invert().multiply(rest);
    const geo = sm.geometry.clone();
    geo.deleteAttribute("skinIndex");
    geo.deleteAttribute("skinWeight");
    geo.applyMatrix4(toLocal);
    const mesh = new THREE.Mesh(geo, sm.material);
    mesh.name = sm.name;
    mesh.position.copy(sm.position); mesh.quaternion.copy(sm.quaternion); mesh.scale.copy(sm.scale);
    mesh.frustumCulled = false;
    const parent = sm.parent;
    const index = parent.children.indexOf(sm);
    parent.add(mesh);
    for ( const child of [...sm.children] ) mesh.add(child);
    parent.remove(sm);
    swaps.push({ parent, sm, mesh, index });
  }
  // Remove os ossos de topo (o resto da árvore sai junto).
  const tops = [];
  model.traverse(o => { if ( o.isBone && !o.parent?.isBone ) tops.push(o); });
  const removed = tops.map(b => ({ parent: b.parent, bone: b }));
  for ( const { parent, bone } of removed ) parent.remove(bone);
  // Dados antigos dos pontos
  let holder = null;
  model.traverse(o => { if ( !holder && o.userData?.t3dRig ) holder = o; });
  const oldMeta = holder?.userData.t3dRig;
  if ( holder ) delete holder.userData.t3dRig;

  return function restore() {
    for ( const { parent, bone } of removed ) parent.add(bone);
    for ( const { parent, sm, mesh } of swaps ) {
      for ( const child of [...mesh.children] ) sm.add(child);
      parent.remove(mesh);
      parent.add(sm);
      mesh.geometry.dispose();
    }
    if ( holder && oldMeta ) holder.userData.t3dRig = oldMeta;
    model.updateMatrixWorld(true);
  };
}
