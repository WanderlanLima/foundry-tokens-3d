/**
 * Carregamento e cache de modelos 3D.
 * Cada arquivo é baixado e processado uma única vez; cada token recebe um clone.
 */
import {
  THREE, GLTFLoader, FBXLoader, OBJLoader, MTLLoader, STLLoader,
  DRACOLoader, MeshoptDecoder, SkeletonUtils
} from "./vendor/three-bundle.js";

export const SUPPORTED_EXTENSIONS = ["glb", "gltf", "fbx", "obj", "stl"];

const DRACO_PATH = new URL("./vendor/draco/", import.meta.url).href;

/** @type {Map<string, Promise<{scene: THREE.Object3D, animations: THREE.AnimationClip[]}>>} */
const cache = new Map();

let _gltfLoader;
function gltfLoader() {
  if ( _gltfLoader ) return _gltfLoader;
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_PATH);
  _gltfLoader = new GLTFLoader();
  _gltfLoader.setDRACOLoader(draco);
  _gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  return _gltfLoader;
}

export function getExtension(path) {
  const clean = String(path ?? "").split(/[?#]/)[0];
  return clean.slice(clean.lastIndexOf(".") + 1).toLowerCase();
}

export function isSupportedModel(path) {
  return SUPPORTED_EXTENSIONS.includes(getExtension(path));
}

/** Resolve caminhos relativos do Foundry (ex.: "modelos/orc.glb") para URL absoluta. */
function resolveUrl(path) {
  if ( /^(https?:|blob:|data:)/i.test(path) ) return path;
  const route = globalThis.foundry?.utils?.getRoute?.(path.replace(/^\//, "")) ?? path;
  return new URL(route, window.location.origin + "/").href;
}

async function loadRaw(path) {
  const url = resolveUrl(path);
  const ext = getExtension(path);
  switch ( ext ) {
    case "glb":
    case "gltf": {
      const gltf = await gltfLoader().loadAsync(url);
      return { scene: gltf.scene, animations: gltf.animations ?? [] };
    }
    case "fbx": {
      const obj = await new FBXLoader().loadAsync(url);
      return { scene: obj, animations: obj.animations ?? [] };
    }
    case "obj": {
      const loader = new OBJLoader();
      // Se existir um .mtl com o mesmo nome, usa os materiais dele.
      try {
        const mtlUrl = url.replace(/\.obj(\?.*)?$/i, ".mtl$1");
        const head = await fetch(mtlUrl, { method: "HEAD" });
        if ( head.ok ) {
          const materials = await new MTLLoader().loadAsync(mtlUrl);
          materials.preload();
          loader.setMaterials(materials);
        }
      } catch ( err ) { /* sem .mtl — segue com material padrão */ }
      const obj = await loader.loadAsync(url);
      return { scene: obj, animations: [] };
    }
    case "stl": {
      const geometry = await new STLLoader().loadAsync(url);
      geometry.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({
        color: geometry.hasColors ? 0xffffff : 0xb8b0a0,
        vertexColors: !!geometry.hasColors,
        roughness: 0.6, metalness: 0.1
      });
      const mesh = new THREE.Mesh(geometry, material);
      // STL costuma vir com Z para cima (impressão 3D); converte para Y para cima.
      mesh.rotation.x = -Math.PI / 2;
      const group = new THREE.Group();
      group.add(mesh);
      return { scene: group, animations: [] };
    }
    default:
      throw new Error(`Formato não suportado: .${ext}`);
  }
}

/**
 * Normaliza o modelo: centraliza na origem, apoia a base em y = 0
 * e escala para que a maior dimensão horizontal (pegada) seja 1 unidade.
 */
function normalize(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  if ( box.isEmpty() ) return root;
  const size = box.getSize(new THREE.Vector3());
  const footprint = Math.max(size.x, size.z) || size.y || 1;
  const center = box.getCenter(new THREE.Vector3());

  const wrapper = new THREE.Group();
  wrapper.name = "tokens3d-normalized";
  root.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
  wrapper.add(root);
  wrapper.scale.setScalar(1 / footprint);
  wrapper.userData.height = size.y / footprint;
  wrapper.userData.radius = Math.hypot(size.x / 2, size.z / 2) / footprint;

  root.traverse(o => {
    if ( !o.isMesh ) return;
    o.frustumCulled = false; // modelos com skin podem sumir com o culling padrão
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for ( const m of mats ) if ( m?.map ) m.map.colorSpace = THREE.SRGBColorSpace;
  });
  return wrapper;
}

/** Carrega (com cache) o modelo base. */
export function loadModel(path) {
  if ( !cache.has(path) ) {
    const p = loadRaw(path).then(({ scene, animations }) => ({ scene: normalize(scene), animations }));
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path);
}

/** Retorna uma instância independente (com esqueleto próprio) para um token. */
export async function instantiateModel(path) {
  const base = await loadModel(path);
  const object = SkeletonUtils.clone(base.scene);
  object.userData.height = base.scene.userData.height;
  return { object, animations: base.animations };
}

/** Lista os nomes das animações de um arquivo (usado na tela de configuração). */
export async function listAnimations(path) {
  const { animations } = await loadModel(path);
  return animations.map(a => a.name).filter(Boolean);
}

export function clearModelCache() {
  cache.clear();
}
