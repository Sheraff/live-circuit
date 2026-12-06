// The 3D board's JSON metadata, bundled at build time (no runtime fetch, no three.js): the kit / board
// spec and contact decals (`manifest.json`), the studio rig (`studio_rig.json`) and every tile's anchor /
// track metadata (`<tile>.json`). Pure data: the mapping, station and scene-adapter modules (and their unit
// tests) read it without pulling the renderer in.
import { TILE_ASSET_IDS } from "./types";
import type { BoardSpec, KitSpec, TileAssetId, TileMeta } from "./types";
import type { KitLook } from "./kit";

export interface ContactInfo {
  readonly file: string;
  readonly cells: readonly [number, number];
  readonly size: readonly [number, number];
  readonly pad: number;
  readonly z: number;
}

export interface RuntimeManifest {
  readonly spec: KitSpec;
  readonly board: BoardSpec;
  readonly contact: Readonly<Record<string, ContactInfo>>;
  readonly tiles: Readonly<Record<string, { readonly title: string; readonly glb: string; readonly meta: string }>>;
}

interface Softbox {
  readonly name: string;
  readonly dir: readonly [number, number, number];
}

export interface GtaoSettings {
  radius: number;
  thickness: number;
  distanceExponent: number;
  distanceFallOff: number;
  scale: number;
  samples: number;
  intensity: number;
  denoise: { lumaPhi: number; depthPhi: number; normalPhi: number; radius: number; rings: number; samples: number };
}
export interface BloomSettings {
  threshold: number;
  knee: number;
  strength: number;
  radius: number;
}
export interface VignetteSettings {
  inner: number;
  outer: number;
  strength: number;
  tint: readonly [number, number, number];
}

/** `studio_rig.json`. Vectors are Blender space (Z up, +X east, +Y north) and point TOWARD the light. */
export interface StudioRig {
  readonly camera: { readonly elevationDeg: number; readonly azimuthDeg: number; readonly orthoScale: number; readonly target: readonly [number, number, number] };
  readonly key: { readonly dir: readonly [number, number, number]; readonly strength: number; readonly color: readonly [number, number, number]; readonly angleDeg: number };
  readonly look?: KitLook;
  readonly env?: { readonly file?: string; readonly diffuse?: number; readonly metal?: number };
  readonly post?: { readonly exposure?: number; readonly gtao?: Partial<GtaoSettings>; readonly bloom?: Partial<BloomSettings>; readonly vignette?: Partial<VignetteSettings> };
  readonly studio?: { readonly softboxes: readonly Softbox[] };
  readonly tent?: { readonly softboxes: readonly Softbox[] };
}

// Every JSON file under ./assets, keyed by its path relative to ./assets ("manifest.json", "textures/contact_1x1.json").
const JSON_MODULES = import.meta.glob("./assets/**/*.json", { eager: true, import: "default" }) as Record<string, unknown>;

function strip(path: string): string {
  return path.replace(/^\.\/assets\//, "");
}

const JSON_BY_NAME: ReadonlyMap<string, unknown> = new Map(Object.entries(JSON_MODULES).map(([path, data]) => [strip(path), data]));

function json<T>(name: string): T {
  const data = JSON_BY_NAME.get(name);
  if (data === undefined) throw new Error(`board3d: missing bundled asset ${name}`);
  return data as T;
}

export const RUNTIME_MANIFEST: RuntimeManifest = json<RuntimeManifest>("manifest.json");
export const STUDIO_RIG: StudioRig = json<StudioRig>("studio_rig.json");

/** Every tile's metadata (`<tile>.json`), in the tile's own Blender frame. */
export const TILE_METAS: { readonly [K in TileAssetId]: TileMeta<K> } = Object.fromEntries(
  TILE_ASSET_IDS.map((id) => [id, json<TileMeta>(`${id}.json`)]),
) as { readonly [K in TileAssetId]: TileMeta<K> };

export function tileMeta<K extends TileAssetId>(id: K): TileMeta<K> {
  return TILE_METAS[id];
}

/** The kit numbers every tile was modelled on. */
export const KIT_SPEC: KitSpec = RUNTIME_MANIFEST.spec;
