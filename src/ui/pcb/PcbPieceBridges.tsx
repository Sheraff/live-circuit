import { For, Show } from "solid-js";
import { cellKey } from "../../engine/geometry";
import type { BoardCellRef } from "../../engine/simulation";
import {
  CELL_SIZE,
  cellCenter,
  clamp01,
  easeInOutQuad,
  easeOutBack,
  easeOutCubic,
  lerp,
  PALETTE,
} from "../svgHelpers";
import type { TickAnimationState } from "../uiTypes";
import type { ComponentActionAnim, RenderPieceGroup, ShuttleSlideInfo } from "./pcbTypes";

export interface PcbPieceBridgesProps {
  grp: RenderPieceGroup;
  animNow: TickAnimationState | null;
  cellMap: ReadonlyMap<string, BoardCellRef>;
  componentActionAnim: ComponentActionAnim;
  wrapperEchoPairs: ReadonlyMap<string, number>;
  harmonicResonatingIds: ReadonlySet<string>;
  shuttleSlideByPiece: ReadonlyMap<string, ShuttleSlideInfo>;
}

export function PcbPieceBridges(props: PcbPieceBridgesProps) {
  const grp = () => props.grp;
  const animNow = () => props.animNow;
  const cellMap = () => props.cellMap;
  const componentActionAnim = () => props.componentActionAnim;
  const wrapperEchoPairs = () => props.wrapperEchoPairs;
  const harmonicResonatingIds = () => props.harmonicResonatingIds;
  const shuttleSlideByPiece = () => props.shuttleSlideByPiece;

  const syncBridges = () => {
    const syncCells = grp().cells.filter((c) => c.cellDef.kind === "sync_gate");
    if (syncCells.length < 2) return [];
    const releasing = componentActionAnim().syncReleaseIds.has(grp().instanceId);
    const snapT = releasing ? componentActionAnim().syncSnapT : 0;
    const spineCells = grp().cells.filter((c) => c.cellDef.kind === "resonator");
    const fallbackSpine = spineCells.length > 0 ? spineCells : grp().cells.filter((c) => c.cellDef.kind !== "sync_gate");
    const out: Array<{
      key: string;
      midX: number;
      midY: number;
      dist: number;
      angleDeg: number;
      gapped: boolean;
      archSign: 1 | -1;
      loadedA: boolean;
      loadedB: boolean;
      bothReady: boolean;
      releasing: boolean;
      snapT: number;
    }> = [];
    for (let i = 0; i < syncCells.length - 1; i++) {
      const a = syncCells[i];
      const b = syncCells[i + 1];
      const ca = cellCenter(a.x, a.y);
      const cb = cellCenter(b.x, b.y);
      const midX = (ca.x + cb.x) / 2;
      const midY = (ca.y + cb.y) / 2;
      const dist = Math.hypot(cb.x - ca.x, cb.y - ca.y);
      const gridDist = Math.hypot(b.x - a.x, b.y - a.y);
      const gapped = gridDist > 1.4;
      let archSign: 1 | -1 = -1;
      if (gapped && fallbackSpine.length > 0) {
        let sx = 0;
        let sy = 0;
        for (const sc of fallbackSpine) {
          const p = cellCenter(sc.x, sc.y);
          sx += p.x;
          sy += p.y;
        }
        sx /= fallbackSpine.length;
        sy /= fallbackSpine.length;
        const ux = (cb.x - ca.x) / (dist || 1);
        const uy = (cb.y - ca.y) / (dist || 1);
        const dot = (sx - midX) * -uy + (sy - midY) * ux;
        archSign = dot >= 0 ? 1 : -1;
      }
      const loadedA = Boolean(a.state.orb);
      const loadedB = Boolean(b.state.orb);
      const bothReady = loadedA && loadedB && a.state.frozenTurns === 0 && b.state.frozenTurns === 0;
      out.push({
        key: `sb-${grp().instanceId}-${i}`,
        midX,
        midY,
        dist,
        angleDeg: (Math.atan2(cb.y - ca.y, cb.x - ca.x) * 180) / Math.PI,
        gapped,
        archSign,
        loadedA,
        loadedB,
        bothReady,
        releasing,
        snapT,
      });
    }
    return out;
  };

  const wrapperBridges = () => {
    const wIn = grp().cells.find((c) => c.cellDef.kind === "wrapper_in");
    const wOut = grp().cells.find((c) => c.cellDef.kind === "wrapper_out");
    if (!wIn || !wOut) return [];
    const ca = cellCenter(wIn.x, wIn.y);
    const cb = cellCenter(wOut.x, wOut.y);
    const echoKey = `${wOut.x},${wOut.y}->${wIn.x},${wIn.y}`;
    const echoT = wrapperEchoPairs().get(echoKey) ?? null;
    const midCellX = Math.round((wIn.x + wOut.x) / 2);
    const midCellY = Math.round((wIn.y + wOut.y) / 2);
    const socketOccupied = cellMap().has(cellKey(midCellX, midCellY));
    return [
      {
        key: `wb-${grp().instanceId}`,
        midX: (ca.x + cb.x) / 2,
        midY: (ca.y + cb.y) / 2,
        dist: Math.hypot(cb.x - ca.x, cb.y - ca.y),
        angleDeg: (Math.atan2(cb.y - ca.y, cb.x - ca.x) * 180) / Math.PI,
        echoT,
        socketOccupied,
      },
    ];
  };

  const harmonicBridges = () => {
    const hCells = grp().cells.filter((c) => c.cellDef.kind === "harmonic");
    if (hCells.length < 2) return [];
    const resonating = harmonicResonatingIds().has(grp().instanceId);
    const anim = animNow();
    const resT = resonating && anim && anim.phase === "machine" ? clamp01(anim.phaseProgress) : 0;
    const out: Array<{
      key: string;
      midX: number;
      midY: number;
      dist: number;
      angleDeg: number;
      resonating: boolean;
      resT: number;
      syncedIdle: boolean;
    }> = [];
    for (let i = 0; i < hCells.length - 1; i++) {
      const a = hCells[i];
      const b = hCells[i + 1];
      const ca = cellCenter(a.x, a.y);
      const cb = cellCenter(b.x, b.y);
      const syncedIdle =
        a.state.orb !== null && b.state.orb !== null && a.state.orb.value === b.state.orb.value;
      out.push({
        key: `hb-${grp().instanceId}-${i}`,
        midX: (ca.x + cb.x) / 2,
        midY: (ca.y + cb.y) / 2,
        dist: Math.hypot(cb.x - ca.x, cb.y - ca.y),
        angleDeg: (Math.atan2(cb.y - ca.y, cb.x - ca.x) * 180) / Math.PI,
        resonating,
        resT,
        syncedIdle,
      });
    }
    return out;
  };

  const shuttleBridges = () => {
    const sCells = grp().cells.filter((c) => c.cellDef.kind === "shuttle_doubler");
    if (sCells.length < 2) return [];
    const c0 = cellCenter(sCells[0].x, sCells[0].y);
    const c1 = cellCenter(sCells[1].x, sCells[1].y);
    const slide = shuttleSlideByPiece().get(grp().instanceId);
    const activeLane: 0 | 1 = grp().piece.cellStates[0]?.altIndex ?? 0;
    // Slide smoothly from fromLane → toLane during machine beat (starts at 0.25 after orb doubles!)
    let pos = activeLane === 0 ? 0 : 1;
    let sliding = false;
    let slideProgress = 0;
    if (slide) {
      const raw = clamp01((slide.t - 0.18) / 0.72);
      const eased = easeOutBack(raw, 1.35);
      pos = lerp(slide.fromLane, slide.toLane, eased);
      sliding = slide.t > 0 && slide.t < 1;
      slideProgress = raw;
    }
    return [
      {
        key: `sh-${grp().instanceId}`,
        x0: c0.x,
        y0: c0.y,
        x1: c1.x,
        y1: c1.y,
        midX: (c0.x + c1.x) / 2,
        midY: (c0.y + c1.y) / 2,
        dist: Math.hypot(c1.x - c0.x, c1.y - c0.y),
        angleDeg: (Math.atan2(c1.y - c0.y, c1.x - c0.x) * 180) / Math.PI,
        headX: lerp(c0.x, c1.x, pos),
        headY: lerp(c0.y, c1.y, pos),
        sliding,
        slideProgress,
      },
    ];
  };

  return (
    <>
      {/* Sync Gate Physical Horizontal Machined Steel Latch Bar spanning internal gutter! */}
      <Show when={syncBridges().length > 0}>
        <g pointer-events="none">
          <For each={syncBridges()} keyed={(sb) => sb.key}>
            {(sb) => {
              const halfSpan = () => sb().dist * 0.34;
              const waitingTension = () => !sb().releasing && sb().loadedA !== sb().loadedB;
              // Full-flow [0.0..1.0] hydraulic release:
              // [0..0.30]: slam wide apart (0 → 20px) + readable molten gold surge & lock-pop [0..0.58]
              // [0.30..0.68]: hold wide open (20px)
              // [0.68..1.0]: smooth pneumatic re-close (20 → 0px) — ZERO jump cut!
              const rt = () => sb().snapT;
              const popT = () => clamp01(rt() / 0.58);
              const splitGap = () => {
                if (!sb().releasing) return 0;
                const t = rt();
                if (t < 0.3) return lerp(0, 20, easeOutBack(clamp01(t / 0.3), 1.45));
                if (t < 0.68) return 20;
                return lerp(20, 0, easeInOutQuad(clamp01((t - 0.68) / 0.32)));
              };
              const recloseClaspOp = () =>
                sb().releasing ? easeInOutQuad(clamp01((rt() - 0.78) / 0.22)) : 0;
              const pinColorA = () =>
                sb().releasing
                  ? rt() < 0.72
                    ? "#F59E0B"
                    : PALETTE.slab
                  : sb().bothReady
                    ? PALETTE.mult
                    : sb().loadedA
                      ? "#F59E0B"
                      : PALETTE.slab;
              const pinColorB = () =>
                sb().releasing
                  ? rt() < 0.72
                    ? "#F59E0B"
                    : PALETTE.slab
                  : sb().bothReady
                    ? PALETTE.mult
                    : sb().loadedB
                      ? "#F59E0B"
                      : PALETTE.slab;
              const lockDia = () => lerp(7, 28, easeOutCubic(popT()));
              const shockRingR = () => lerp(8, 34, easeOutCubic(popT()));
              const archEdgeX = CELL_SIZE / 2 + 12;
              const archY = () => sb().archSign * (CELL_SIZE / 2 + 10);
              const archCr = 10;
              const fullArchPath = () => {
                const s = sb().archSign;
                const ay = archY();
                return `M ${-archEdgeX},0 L ${-archEdgeX},${ay - s * archCr} Q ${-archEdgeX},${ay} ${-archEdgeX + archCr},${ay} L ${archEdgeX - archCr},${ay} Q ${archEdgeX},${ay} ${archEdgeX},${ay - s * archCr} L ${archEdgeX},0`;
              };
              const leftArchHalfPath = () => {
                const s = sb().archSign;
                const ay = archY();
                const gap = Math.min(archEdgeX - archCr - 4, splitGap() * 0.9);
                return `M ${-archEdgeX},0 L ${-archEdgeX},${ay - s * archCr} Q ${-archEdgeX},${ay} ${-archEdgeX + archCr},${ay} L ${(-gap).toFixed(1)},${ay}`;
              };
              const rightArchHalfPath = () => {
                const s = sb().archSign;
                const ay = archY();
                const gap = Math.min(archEdgeX - archCr - 4, splitGap() * 0.9);
                return `M ${archEdgeX},0 L ${archEdgeX},${ay - s * archCr} Q ${archEdgeX},${ay} ${archEdgeX - archCr},${ay} L ${gap.toFixed(1)},${ay}`;
              };
              return (
                <g transform={`translate(${sb().midX.toFixed(1)}, ${sb().midY.toFixed(1)}) rotate(${sb().angleDeg.toFixed(1)})`}>
                  <Show
                    when={sb().gapped}
                    fallback={
                      <>
                        <Show
                          when={sb().releasing}
                          fallback={
                            /* Solidly closed horizontal machined steel latch bar (taut pulsing amber tension wire when 1 orb waiting!) */
                            <g>
                              <rect
                                x={-halfSpan()}
                                y={-5.8}
                                width={halfSpan() * 2}
                                height={11.6}
                                rx={3.2}
                                fill={waitingTension() ? "#334155" : PALETTE.sync}
                                stroke={waitingTension() ? "#F59E0B" : sb().bothReady ? PALETTE.mult : PALETTE.slab}
                                stroke-width={waitingTension() || sb().bothReady ? 1.8 : 1.4}
                              />
                              {/* Taut pulsing amber tension wire stretching across the bridge toward waiting twin */}
                              <Show
                                when={waitingTension()}
                                fallback={
                                  <line
                                    x1={-halfSpan() + 7}
                                    y1={0}
                                    x2={halfSpan() - 7}
                                    y2={0}
                                    stroke={sb().bothReady ? "#6EE7B7" : PALETTE.slab}
                                    stroke-width={sb().bothReady ? 2.4 : 1.9}
                                    stroke-linecap="round"
                                    opacity={sb().bothReady ? 0.95 : 0.82}
                                  />
                                }
                              >
                                <line
                                  x1={-halfSpan() + 6}
                                  y1={0}
                                  x2={halfSpan() - 6}
                                  y2={0}
                                  stroke="#F59E0B"
                                  stroke-width={3.6}
                                  stroke-opacity={0.35}
                                  stroke-linecap="round"
                                />
                                <line
                                  x1={-halfSpan() + 6}
                                  y1={0}
                                  x2={halfSpan() - 6}
                                  y2={0}
                                  stroke="#FDE68A"
                                  stroke-width={2.2}
                                  stroke-dasharray="6 4"
                                  stroke-linecap="round"
                                  class="pcb-sync-tension"
                                />
                              </Show>
                              {/* Center lock clasp */}
                              <rect
                                x={-6}
                                y={-7.5}
                                width={12}
                                height={15}
                                rx={2.5}
                                fill={sb().bothReady ? PALETTE.mult : waitingTension() ? PALETTE.momentum : "#334155"}
                                stroke={PALETTE.slab}
                                stroke-width={1.2}
                              />
                              <Show when={waitingTension() || sb().bothReady}>
                                <circle cx={0} cy={0} r={2.4} fill={sb().bothReady ? "#D1FAE5" : "#FEF3C7"} />
                              </Show>
                            </g>
                          }
                        >
                          {/* Big hydraulic unclamp [0..0.30] → hold wide open [0.30..0.68] → smooth pneumatic re-close [0.68..1.0]! */}
                          <g>
                            {/* Molten gold bridge surge + expanding central lock-pop diamond & shock ring [0..0.58] (~200ms readable!) */}
                            <Show when={popT() < 1}>
                              <line
                                x1={-halfSpan() - 8}
                                y1={0}
                                x2={halfSpan() + 8}
                                y2={0}
                                stroke="#F59E0B"
                                stroke-width={lerp(18, 4, easeOutCubic(popT()))}
                                stroke-opacity={(1 - popT()) * 0.62}
                                stroke-linecap="round"
                              />
                              <line
                                x1={-halfSpan() - 2}
                                y1={0}
                                x2={halfSpan() + 2}
                                y2={0}
                                stroke="#FEF3C7"
                                stroke-width={lerp(7, 1.5, easeOutCubic(popT()))}
                                stroke-opacity={1 - popT()}
                                stroke-linecap="round"
                              />
                              <circle
                                cx={0}
                                cy={0}
                                r={shockRingR()}
                                fill="none"
                                stroke="#F59E0B"
                                stroke-width={lerp(3.2, 1, popT())}
                                stroke-opacity={(1 - popT()) * 0.85}
                              />
                              <polygon
                                points={`0,${-lockDia()} ${lockDia() * 0.92},0 0,${lockDia()} ${-lockDia() * 0.92},0`}
                                fill="#FEF3C7"
                                fill-opacity={(1 - popT()) * 0.78}
                                stroke="#F59E0B"
                                stroke-width={lerp(3.4, 1.2, popT())}
                                stroke-linejoin="round"
                                opacity={1 - popT()}
                              />
                            </Show>
                            {/* Retracting & smoothly re-closing twin steel latch halves (symmetric around center!) */}
                            <rect
                              x={-halfSpan() - splitGap() * 0.35}
                              y={-5.8}
                              width={Math.max(11, halfSpan() - splitGap() * 0.65)}
                              height={11.6}
                              rx={3}
                              fill={popT() < 0.72 ? "#D97706" : PALETTE.sync}
                              stroke={PALETTE.slab}
                              stroke-width={1.3}
                            />
                            <rect
                              x={splitGap()}
                              y={-5.8}
                              width={Math.max(11, halfSpan() - splitGap() * 0.65)}
                              height={11.6}
                              rx={3}
                              fill={popT() < 0.72 ? "#D97706" : PALETTE.sync}
                              stroke={PALETTE.slab}
                              stroke-width={1.3}
                            />
                            {/* Center lock clasp smoothly fades back in as the halves re-seat [0.78..1.0] */}
                            <Show when={recloseClaspOp() > 0.01}>
                              <rect
                                x={-6}
                                y={-7.5}
                                width={12}
                                height={15}
                                rx={2.5}
                                fill="#334155"
                                stroke={PALETTE.slab}
                                stroke-width={1.2}
                                opacity={recloseClaspOp()}
                              />
                            </Show>
                          </g>
                        </Show>
                        {/* Left & Right Chamber Lock Pins */}
                        <circle
                          cx={-halfSpan() + 5}
                          cy={0}
                          r={4.2}
                          fill={pinColorA()}
                          stroke={waitingTension() && !sb().loadedA ? "#F59E0B" : PALETTE.sync}
                          stroke-width={1.5}
                        />
                        <circle
                          cx={halfSpan() - 5}
                          cy={0}
                          r={4.2}
                          fill={pinColorB()}
                          stroke={waitingTension() && !sb().loadedB ? "#F59E0B" : PALETTE.sync}
                          stroke-width={1.5}
                        />
                      </>
                    }
                  >
                    {/* Gapped Sync Gate U-Arch Yoke (e.g. Tuning Fork): hugs inner ceramic rim around the open center notch! */}
                    <Show
                      when={sb().releasing}
                      fallback={
                        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
                          {/* Bone-white ceramic halo */}
                          <path d={fullArchPath()} stroke={PALETTE.slab} stroke-width={11.2} />
                          {/* Outer status rim when waiting or armed */}
                          <Show when={waitingTension() || sb().bothReady}>
                            <path
                              d={fullArchPath()}
                              stroke={waitingTension() ? "#F59E0B" : PALETTE.mult}
                              stroke-width={10.2}
                              opacity={0.9}
                            />
                          </Show>
                          {/* Machined steel arch body */}
                          <path
                            d={fullArchPath()}
                            stroke={waitingTension() ? "#334155" : PALETTE.sync}
                            stroke-width={7.4}
                          />
                          {/* Inner tension wire / alignment filament along the U-arch */}
                          <Show
                            when={waitingTension()}
                            fallback={
                              <path
                                d={fullArchPath()}
                                stroke={sb().bothReady ? "#6EE7B7" : PALETTE.slab}
                                stroke-width={sb().bothReady ? 2.2 : 1.7}
                                opacity={sb().bothReady ? 0.95 : 0.8}
                              />
                            }
                          >
                            <path
                              d={fullArchPath()}
                              stroke="#F59E0B"
                              stroke-width={3.4}
                              stroke-opacity={0.35}
                            />
                            <path
                              d={fullArchPath()}
                              stroke="#FDE68A"
                              stroke-width={2}
                              stroke-dasharray="6 4"
                              class="pcb-sync-tension"
                            />
                          </Show>
                          {/* Center lock clasp seated cleanly on the resonator spine bezel */}
                          <rect
                            x={-6}
                            y={archY() - 6.5}
                            width={12}
                            height={13}
                            rx={2.5}
                            fill={sb().bothReady ? PALETTE.mult : waitingTension() ? PALETTE.momentum : "#334155"}
                            stroke={PALETTE.slab}
                            stroke-width={1.2}
                          />
                          <Show when={waitingTension() || sb().bothReady}>
                            <circle cx={0} cy={archY()} r={2.3} fill={sb().bothReady ? "#D1FAE5" : "#FEF3C7"} />
                          </Show>
                        </g>
                      }
                    >
                      <g fill="none" stroke-linecap="round" stroke-linejoin="round">
                        {/* Molten gold arch surge & clasp pop centered at (0, archY) — clear of the open notch */}
                        <Show when={popT() < 1}>
                          <path
                            d={fullArchPath()}
                            stroke="#F59E0B"
                            stroke-width={lerp(14, 3.5, easeOutCubic(popT()))}
                            stroke-opacity={(1 - popT()) * 0.58}
                          />
                          <circle
                            cx={0}
                            cy={archY()}
                            r={lerp(6, 22, easeOutCubic(popT()))}
                            stroke="#F59E0B"
                            stroke-width={lerp(2.8, 1, popT())}
                            stroke-opacity={(1 - popT()) * 0.85}
                          />
                          <polygon
                            points={`0,${archY() - lerp(5, 18, easeOutCubic(popT()))} ${lerp(5, 16, easeOutCubic(popT()))},${archY()} 0,${archY() + lerp(5, 18, easeOutCubic(popT()))} ${-lerp(5, 16, easeOutCubic(popT()))},${archY()}`}
                            fill="#FEF3C7"
                            fill-opacity={(1 - popT()) * 0.78}
                            stroke="#F59E0B"
                            stroke-width={lerp(2.8, 1, popT())}
                            opacity={1 - popT()}
                          />
                        </Show>
                        {/* Retracting & re-closing left/right steel U-arch halves */}
                        <path d={leftArchHalfPath()} stroke={PALETTE.slab} stroke-width={10.8} />
                        <path d={rightArchHalfPath()} stroke={PALETTE.slab} stroke-width={10.8} />
                        <path
                          d={leftArchHalfPath()}
                          stroke={popT() < 0.72 ? "#D97706" : PALETTE.sync}
                          stroke-width={7.4}
                        />
                        <path
                          d={rightArchHalfPath()}
                          stroke={popT() < 0.72 ? "#D97706" : PALETTE.sync}
                          stroke-width={7.4}
                        />
                        <Show when={recloseClaspOp() > 0.01}>
                          <rect
                            x={-6}
                            y={archY() - 6.5}
                            width={12}
                            height={13}
                            rx={2.5}
                            fill="#334155"
                            stroke={PALETTE.slab}
                            stroke-width={1.2}
                            opacity={recloseClaspOp()}
                          />
                        </Show>
                      </g>
                    </Show>
                    {/* Twin Tine Collar Anchor Pins seated cleanly inside each tine's inner ceramic bezel */}
                    <circle
                      cx={-archEdgeX}
                      cy={0}
                      r={4.8}
                      fill={pinColorA()}
                      stroke={waitingTension() && !sb().loadedA ? "#F59E0B" : PALETTE.sync}
                      stroke-width={1.7}
                    />
                    <circle
                      cx={archEdgeX}
                      cy={0}
                      r={4.8}
                      fill={pinColorB()}
                      stroke={waitingTension() && !sb().loadedB ? "#F59E0B" : PALETTE.sync}
                      stroke-width={1.7}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Echo Frame Empty-Socket Corner Brackets + Live Jump-Back Launch/Catch Rings (ZERO cluttered cables!) */}
      <Show when={wrapperBridges().length > 0}>
        <g pointer-events="none">
          <For each={wrapperBridges()} keyed={(wb) => wb.key}>
            {(wb) => {
              const half = () => wb().dist / 2;
              const echoing = () => wb().echoT !== null;
              const et = () => wb().echoT ?? 0;
              const u = () => easeInOutQuad(et());
              const inv = () => 1 - u();
              const landT = () => clamp01((et() - 0.65) / 0.35);
              const sock = CELL_SIZE / 2 - 8;
              const tick = 14;
              return (
                <g transform={`translate(${wb().midX.toFixed(1)}, ${wb().midY.toFixed(1)}) rotate(${wb().angleDeg.toFixed(1)})`}>
                  {/* Empty-socket corner brackets ONLY when the middle cell is vacant */}
                  <Show when={!wb().socketOccupied}>
                    <g stroke={PALETTE.wrapper} stroke-width={2} stroke-linecap="round" fill="none" opacity={0.68}>
                      <path d={`M ${-sock} ${-sock + tick} L ${-sock} ${-sock} L ${-sock + tick} ${-sock}`} />
                      <path d={`M ${sock - tick} ${-sock} L ${sock} ${-sock} L ${sock} ${-sock + tick}`} />
                      <path d={`M ${-sock} ${sock - tick} L ${-sock} ${sock} L ${-sock + tick} ${sock}`} />
                      <path d={`M ${sock - tick} ${sock} L ${sock} ${sock} L ${sock} ${sock - tick}`} />
                    </g>
                  </Show>

                  {/* Launch ring on Exit [0..0.45] and catch ring on Entry [0.65..1.0] during jump-back */}
                  <Show when={echoing() && et() < 0.45}>
                    <circle
                      cx={half()}
                      cy={0}
                      r={lerp(16, 36, easeOutCubic(clamp01(et() / 0.45)))}
                      fill="none"
                      stroke="#0EA5E9"
                      stroke-width={2.6}
                      stroke-opacity={(1 - clamp01(et() / 0.45)) * 0.85}
                    />
                  </Show>
                  <Show when={echoing() && landT() > 0}>
                    <circle
                      cx={-half()}
                      cy={0}
                      r={lerp(34, 18, easeOutCubic(landT()))}
                      fill="none"
                      stroke="#0EA5E9"
                      stroke-width={3}
                      stroke-opacity={(1 - landT() * 0.7) * 0.9}
                    />
                  </Show>
                  {/* Subtle soft shadow dot sliding under the jumping orb */}
                  <Show when={echoing()}>
                    <ellipse
                      cx={inv() * inv() * half() + u() * u() * -half()}
                      cy={6}
                      rx={lerp(10, 16, Math.sin(Math.PI * u()))}
                      ry={lerp(4, 6, Math.sin(Math.PI * u()))}
                      fill={PALETTE.ink}
                      fill-opacity={0.14 * Math.sin(Math.PI * u())}
                    />
                  </Show>
                </g>
              );
            }}
          </For>
        </g>
      </Show>

      {/* Shuttle 2× Machined Steel Slider Rail + Physical Sliding Emerald 2× Cartridge */}
      <Show when={shuttleBridges().length > 0}>
        <g pointer-events="none">
          <For each={shuttleBridges()} keyed={(sh) => sh.key}>
            {(sh) => (
              <g>
                {/* Machined horizontal guide rail bridging both tracks across the gutter */}
                <g transform={`translate(${sh().midX.toFixed(1)}, ${sh().midY.toFixed(1)}) rotate(${sh().angleDeg.toFixed(1)})`}>
                  <rect
                    x={-sh().dist * 0.5}
                    y={-5}
                    width={sh().dist}
                    height={10}
                    rx={5}
                    fill="#334155"
                    stroke={PALETTE.slab}
                    stroke-width={1.6}
                  />
                  <line
                    x1={-sh().dist * 0.42}
                    y1={0}
                    x2={sh().dist * 0.42}
                    y2={0}
                    stroke="#CBD5E1"
                    stroke-width={2}
                    stroke-linecap="round"
                    opacity={0.78}
                  />
                  {/* Rail end-stops */}
                  <circle cx={-sh().dist * 0.44} cy={0} r={3} fill="#94A3B8" />
                  <circle cx={sh().dist * 0.44} cy={0} r={3} fill="#94A3B8" />
                </g>

                {/* Physical sliding emerald 2× cartridge (stays upright & crisp regardless of board rotation!) */}
                <g transform={`translate(${sh().headX.toFixed(1)}, ${sh().headY.toFixed(1)})`}>
                  {/* Crisp emerald housing frame */}
                  <rect
                    x={-28}
                    y={-28}
                    width={56}
                    height={56}
                    rx={10}
                    fill={PALETTE.mult}
                    fill-opacity={sh().sliding ? 0.96 : 0.9}
                    stroke={PALETTE.slab}
                    stroke-width={2.4}
                  />
                  {/* Inner machined bevel ring */}
                  <rect
                    x={-22}
                    y={-22}
                    width={44}
                    height={44}
                    rx={7}
                    fill="none"
                    stroke="#A7F3D0"
                    stroke-width={1.4}
                    stroke-opacity={sh().sliding ? 0.9 : 0.55}
                  />
                  {/* Bold 2× badge */}
                  <text
                    x={0}
                    y={1}
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill={PALETTE.slab}
                    font-family="var(--font-mono)"
                    font-size="18"
                    font-weight={800}
                    letter-spacing="-0.03em"
                  >
                    2×
                  </text>
                </g>
              </g>
            )}
          </For>
        </g>
      </Show>

      {/* Harmonic Resonator Tuning-Fork Wave Bridge spanning its twin cells */}
      <Show when={harmonicBridges().length > 0}>
        <g pointer-events="none">
          <For each={harmonicBridges()} keyed={(hb) => hb.key}>
            {(hb) => {
              const halfSpan = () => hb().dist * 0.34;
              const active = () => hb().resonating;
              const rt = () => hb().resT;
              return (
                <g transform={`translate(${hb().midX.toFixed(1)}, ${hb().midY.toFixed(1)}) rotate(${hb().angleDeg.toFixed(1)})`}>
                  <Show when={active()}>
                    <line
                      x1={-halfSpan() - 12}
                      y1={0}
                      x2={halfSpan() + 12}
                      y2={0}
                      stroke="#F472B6"
                      stroke-width={lerp(24, 6, easeOutCubic(rt()))}
                      stroke-opacity={(1 - rt()) * 0.7}
                      stroke-linecap="round"
                    />
                    <circle
                      cx={0}
                      cy={0}
                      r={lerp(10, 42, easeOutCubic(rt()))}
                      fill="none"
                      stroke={PALETTE.harmonic}
                      stroke-width={lerp(3.5, 1, rt())}
                      stroke-opacity={(1 - rt()) * 0.85}
                    />
                  </Show>
                  <rect
                    x={-halfSpan()}
                    y={-6.5}
                    width={halfSpan() * 2}
                    height={13}
                    rx={6.5}
                    fill={active() ? "#F472B6" : hb().syncedIdle ? PALETTE.harmonic : "#9D174D"}
                    stroke={active() ? "#FCE7F3" : PALETTE.slab}
                    stroke-width={active() ? 2 : 1.5}
                  />
                  <path
                    d="M -20,0 Q -10,-5.5 0,0 T 20,0"
                    fill="none"
                    stroke={PALETTE.slab}
                    stroke-width={2.1}
                    stroke-linecap="round"
                  />
                  <circle cx={-halfSpan() + 6} cy={0} r={3.6} fill={active() || hb().syncedIdle ? "#FCE7F3" : PALETTE.slab} stroke={PALETTE.harmonic} stroke-width={1.2} />
                  <circle cx={halfSpan() - 6} cy={0} r={3.6} fill={active() || hb().syncedIdle ? "#FCE7F3" : PALETTE.slab} stroke={PALETTE.harmonic} stroke-width={1.2} />
                </g>
              );
            }}
          </For>
        </g>
      </Show>

    </>
  );
}
