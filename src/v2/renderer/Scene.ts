import { TILE_SIZE, type GameState, type VisualizationMode } from "../../core";

import { buildDynamicGeometry, buildStaticGeometry } from "./Geometry";
import type { DraftLine, GpuScene, SceneBuildOptions } from "./types";

function staticRevision(
  state: Readonly<GameState>,
  visualizationMode: GpuScene["visualizationMode"],
): string {
  return JSON.stringify({
    map: [
      state.map.seed,
      state.map.width,
      state.map.height,
      ...state.map.squares.flatMap((row) =>
        row.map((square) => [
          square.type,
          square.homeDensity,
          square.officeDensity,
        ]),
      ),
    ],
    stations: state.stations.map((station) => [
      station.id,
      station.vertexX,
      station.vertexY,
      station.label,
    ]),
    lines: state.lines.map((line) => [
      line.id,
      line.color,
      line.stationIds,
      line.isLoop,
    ]),
    visualizationMode,
  });
}

function dynamicRevision(
  state: Readonly<GameState>,
  draftLine: DraftLine | null,
): string {
  return JSON.stringify({
    passengers: state.stations.map((station) => [
      station.id,
      station.passengers?.length ?? 0,
    ]),
    trains: state.lines.flatMap((line) =>
      (line.trains ?? []).map((train) => [
        train.id,
        train.state,
        train.progress,
        train.direction,
        train.currentSegment?.waypoints.map((waypoint) => [
          waypoint.x,
          waypoint.y,
        ]) ?? null,
        train.passengers?.length ?? 0,
      ]),
    ),
    draft: draftLine
      ? [draftLine.color, draftLine.stationIds, draftLine.alpha ?? 0.55]
      : null,
  });
}

export class SceneBuilder {
  public buildStatic(
    state: Readonly<GameState>,
    modeOrOptions: VisualizationMode | SceneBuildOptions = "DEFAULT",
  ): GpuScene {
    const options =
      typeof modeOrOptions === "string"
        ? { visualizationMode: modeOrOptions }
        : modeOrOptions;
    const visualizationMode = options.visualizationMode ?? "DEFAULT";
    const draftLine = copyDraft(options.draftLine ?? null);
    return {
      staticVertices: buildStaticGeometry(state, visualizationMode),
      dynamicVertices: new Float32Array(),
      staticRevision: staticRevision(state, visualizationMode),
      dynamicRevision: "",
      worldWidth: state.map.width * TILE_SIZE,
      worldHeight: state.map.height * TILE_SIZE,
      visualizationMode,
      draftLine,
    };
  }

  public buildDynamic(
    stateOrScene: Readonly<GameState> | GpuScene,
    stateOrOptions: Readonly<GameState> | SceneBuildOptions = {},
    requestedDraftLine?: DraftLine | null,
  ): GpuScene {
    const base = "staticVertices" in stateOrScene ? stateOrScene : undefined;
    const state =
      "staticVertices" in stateOrScene
        ? (stateOrOptions as Readonly<GameState>)
        : stateOrScene;
    const resolvedOptions =
      base === undefined
        ? (stateOrOptions as SceneBuildOptions)
        : { draftLine: requestedDraftLine };
    const visualizationMode =
      resolvedOptions.visualizationMode ?? base?.visualizationMode ?? "DEFAULT";
    const resolvedDraftLine = copyDraft(
      resolvedOptions.draftLine ?? base?.draftLine ?? null,
    );
    return {
      staticVertices:
        base?.staticVertices ?? buildStaticGeometry(state, visualizationMode),
      dynamicVertices: buildDynamicGeometry(state, resolvedDraftLine),
      staticRevision:
        base?.staticRevision ?? staticRevision(state, visualizationMode),
      dynamicRevision: dynamicRevision(state, resolvedDraftLine),
      worldWidth: state.map.width * TILE_SIZE,
      worldHeight: state.map.height * TILE_SIZE,
      visualizationMode,
      draftLine: resolvedDraftLine,
    };
  }
}

function copyDraft(draftLine: DraftLine | null): DraftLine | null {
  return draftLine
    ? {
        color: draftLine.color,
        stationIds: [...draftLine.stationIds],
        alpha: draftLine.alpha,
      }
    : null;
}
