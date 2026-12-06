// Public surface of the 3D board. Phase 3B wires a SolidJS <Board3DStage /> onto `createBoard3DEngine()`.
// This module pulls in three.js (through the engine). The helpers are pure data and math: a host that
// wants three.js in a lazy chunk imports them from "./boardCoords", "./trackMath" and "./types" directly
// and reaches the engine with `await import("./engine")`.
export { createBoard3DEngine, MARBLE_POOL } from "./engine";
export { assetUrl } from "./assets";
export * from "./types";
export * from "./boardCoords";
export * from "./trackMath";
