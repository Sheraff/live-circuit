// Runtime assets of the 3D board, bundled by Vite from `./assets/` (content-hashed, nothing under public/):
//   manifest.json            kit spec, board spec, contact decals, the tile list           (JSON: inlined)
//   studio_rig.json          camera, key light, environment gains, post chain             (JSON: inlined)
//   studio_env.hdr           the Cycles-baked softbox studio                              (?url)
//   textures/micro_*.png     shared micro-surfaces; textures/contact_*.png: one contact decal per footprint (?url)
//   <tile>.glb + <tile>.json Draco-compressed tiles (AO atlas embedded) + their anchor / track metadata
// The Draco decoder is three's own glTF build (three/examples/jsm/libs/draco/gltf), emitted as hashed assets.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import dracoJsUrl from "three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url";
import dracoWasmUrl from "three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url";
import { RUNTIME_MANIFEST, STUDIO_RIG, TILE_METAS } from "./assetMeta";
import type { ContactInfo, RuntimeManifest, StudioRig } from "./assetMeta";
import type { MicroFamily, MicroTextures } from "./kit";
import { TILE_ASSET_IDS } from "./types";
import type { TileAssetId, TileMeta } from "./types";

export type { BloomSettings, ContactInfo, GtaoSettings, RuntimeManifest, StudioRig, VignetteSettings } from "./assetMeta";

// Every binary asset under ./assets, as its final (hashed) URL, keyed by its path relative to ./assets.
const URL_MODULES = import.meta.glob("./assets/**/*.{glb,png,hdr}", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const ASSET_URLS: ReadonlyMap<string, string> = new Map(Object.entries(URL_MODULES).map(([path, url]) => [path.replace(/^\.\/assets\//, ""), url]));

/** The bundled URL of an asset, by its path relative to `./assets` (e.g. "textures/micro_board.png"). */
export function assetUrl(name: string): string {
  const url = ASSET_URLS.get(name);
  if (!url) throw new Error(`board3d: missing bundled asset ${name}`);
  return url;
}

export interface TileAsset {
  readonly type: TileAssetId;
  readonly gltf: GLTF;
  readonly meta: TileMeta;
}

export interface ContactAsset {
  readonly key: string;
  readonly info: ContactInfo;
  readonly texture: THREE.Texture;
}

export interface Board3DAssets {
  readonly manifest: RuntimeManifest;
  readonly rig: StudioRig;
  readonly hdr: THREE.DataTexture;
  readonly micro: MicroTextures;
  readonly tiles: readonly TileAsset[];
  readonly contacts: readonly ContactAsset[];
}

const MICRO_FAMILIES: readonly MicroFamily[] = ["ceramic", "board", "slate", "metal"];

export async function loadBoard3DAssets(maxAnisotropy: number): Promise<Board3DAssets> {
  const manifest = RUNTIME_MANIFEST, rig = STUDIO_RIG;
  const draco = new DRACOLoader().setDecoderPath({ js: dracoJsUrl, wasm: dracoWasmUrl });
  const gltfLoader = new GLTFLoader().setDRACOLoader(draco);
  const textureLoader = new THREE.TextureLoader();

  try {
    const [hdr, microList, tiles, contacts] = await Promise.all([
      new HDRLoader().loadAsync(assetUrl(rig.env?.file ?? "studio_env.hdr")),
      // shared micro-surface textures (tools/make_textures.py): RG slope, B satin mask, A albedo clouds + flecks
      Promise.all(
        MICRO_FAMILIES.map(async (family) => {
          const t = await textureLoader.loadAsync(assetUrl(`textures/micro_${family}.png`));
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = THREE.NoColorSpace;
          t.minFilter = THREE.LinearMipmapLinearFilter;
          t.magFilter = THREE.LinearFilter;
          t.anisotropy = Math.min(8, maxAnisotropy);
          return [family, t] as const;
        }),
      ),
      Promise.all(
        TILE_ASSET_IDS.map(async (type): Promise<TileAsset> => {
          const gltf = await gltfLoader.loadAsync(assetUrl(`${type}.glb`));
          return { type, gltf, meta: TILE_METAS[type] as TileMeta };
        }),
      ),
      // contact-shadow decals: ONE per footprint (1x1, 1x2, 1x3), shared by every tile that stands on it
      Promise.all(
        Object.entries(manifest.contact).map(async ([key, info]): Promise<ContactAsset> => {
          const texture = await textureLoader.loadAsync(assetUrl(info.file));
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 4;
          return { key, info, texture };
        }),
      ),
    ]);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const micro: MicroTextures = {};
    for (const [family, t] of microList) micro[family] = t;
    return { manifest, rig, hdr, micro, tiles, contacts };
  } finally {
    draco.dispose(); // (its decoder workers are not needed again)
  }
}
