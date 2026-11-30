import {
  Container,
  Point,
  type DestroyOptions,
  type FederatedPointerEvent,
} from "pixi.js";

import type { GameState } from "@core/game/models/GameState";
import type { MetroLine } from "@core/game/models/MetroLine";
import { LINE_COLOR_HEX } from "@core/game/models/MetroLine";
import type { Station } from "@core/game/models/Station";
import type {
  IRenderer,
  MapClickCallback,
  RenderableLine,
  RenderableMap,
  RenderableStation,
  RenderableTrain,
  StationClickCallback,
} from "@core/interfaces/IRenderer";
import type { VisualizationMode, Vector2 } from "@core/interfaces/types";
import { TILE_SIZE } from "@core/game/config";
import { Camera } from "@engine/viewport/Camera";
import { PixiMapRenderer } from "./PixiMapRenderer";
import { PixiMetroRenderer } from "./PixiMetroRenderer";

export class PixiRenderer extends Container implements IRenderer {
  public readonly map: PixiMapRenderer;
  public readonly metro: PixiMetroRenderer;
  public readonly camera: Camera;

  private readonly mapClickCallbacks = new Set<MapClickCallback>();
  private readonly stationClickCallbacks = new Set<StationClickCallback>();
  private stations: Station[] = [];
  private readonly lineColors = new Map<string, number>();

  constructor() {
    super();
    this.map = new PixiMapRenderer();
    this.metro = new PixiMetroRenderer();
    this.camera = new Camera(this);
    this.addChild(this.map, this.metro);

    this.eventMode = "static";
    this.on("pointertap", this.handleMapClick);
    this.metro.onStationClick = (station) => {
      for (const callback of this.stationClickCallbacks) callback(station.id);
    };
  }

  public async initialize(): Promise<void> {}

  public renderMap(map: RenderableMap): void {
    this.map.renderMap(map.grid);
    this.camera.setWorldSize(this.map.getMapWidth(), this.map.getMapHeight());
  }

  public setVisualizationMode(mode: VisualizationMode): void {
    this.map.setVisualizationMode(mode);
  }

  public getVisualizationMode(): VisualizationMode {
    return this.map.getVisualizationMode();
  }

  public renderStations(stations: RenderableStation[]): void {
    this.stations = stations.map((station) => ({
      id: station.id,
      vertexX: station.position.x,
      vertexY: station.position.y,
      label: station.label,
      passengers: Array.from({ length: station.passengerCount }),
    })) as Station[];
    this.metro.renderStations(this.stations);
  }

  public renderLines(
    lines: RenderableLine[],
    tempLine?: RenderableLine | null,
  ): void {
    const stationByPosition = new Map(
      lines.flatMap((line) =>
        line.stations.map((position, index) => [
          `${position.x},${position.y}`,
          {
            id: line.stationIds[index],
            position,
          },
        ]),
      ),
    );
    const toMetroLine = (line: RenderableLine): MetroLine => ({
      id: line.id,
      color: line.color as MetroLine["color"],
      stationIds: line.stationIds,
      isLoop: line.isLoop,
      trains: [],
    });

    if (!this.stations.length) {
      this.stations = Array.from(stationByPosition.values()).map((entry) => ({
        id: entry.id,
        vertexX: entry.position.x,
        vertexY: entry.position.y,
        label: entry.id,
        passengers: [],
      }));
    }
    this.metro.renderLines(
      lines.map(toMetroLine),
      this.stations,
      tempLine ? toMetroLine(tempLine) : undefined,
    );
    lines.forEach((line) => {
      this.lineColors.set(line.id, this.parseColor(line.color));
    });
  }

  public renderTrains(trains: RenderableTrain[]): void {
    this.metro.renderTrainSnapshots(trains, this.lineColors);
  }

  public advancePassengerAnimation(deltaMs: number): void {
    this.metro.advancePassengerAnimation(deltaMs);
  }

  public renderMetro(
    state: Readonly<GameState>,
    tempLine?: MetroLine | null,
  ): void {
    this.map.renderMap(state.map);
    this.camera.setWorldSize(this.map.getMapWidth(), this.map.getMapHeight());
    this.stations = state.stations;
    this.metro.renderStations(state.stations);
    this.metro.renderLines(state.lines, state.stations, tempLine ?? undefined);
    state.lines.forEach((line) =>
      this.lineColors.set(line.id, this.lineColor(line.color)),
    );
    this.metro.renderTrains(state.lines, state.stations);
  }

  public onMapClick(callback: MapClickCallback): void {
    this.mapClickCallbacks.add(callback);
  }

  public onStationClick(callback: StationClickCallback): void {
    this.stationClickCallbacks.add(callback);
  }

  public clearCallbacks(): void {
    this.mapClickCallbacks.clear();
    this.stationClickCallbacks.clear();
  }

  public getMapDimensions(): { width: number; height: number } {
    return { width: this.map.getMapWidth(), height: this.map.getMapHeight() };
  }

  public getTileSize(): number {
    return this.map.getTileSize();
  }

  public screenToVertex(screenX: number, screenY: number): Vector2 {
    const local = this.toLocal(new Point(screenX, screenY));
    return {
      x: Math.round(local.x / TILE_SIZE),
      y: Math.round(local.y / TILE_SIZE),
    };
  }

  public vertexToScreen(vertexX: number, vertexY: number): Vector2 {
    const point = this.toGlobal(
      new Point(vertexX * TILE_SIZE, vertexY * TILE_SIZE),
    );
    return { x: point.x, y: point.y };
  }

  public clear(): void {
    this.map.clear();
    this.metro.clear();
    this.stations = [];
    this.lineColors.clear();
  }

  public resize(width: number, height: number): void {
    this.camera.resize({
      width,
      height,
      cssWidth: width,
      cssHeight: height,
      resolution: 1,
    });
    this.camera.fit(3);
  }

  public override destroy(options: DestroyOptions = { children: true }): void {
    this.off("pointertap", this.handleMapClick);
    this.clearCallbacks();
    this.metro.onStationClick = undefined;
    super.destroy(options);
  }

  private readonly handleMapClick = (event: FederatedPointerEvent): void => {
    const vertex = this.screenToVertex(event.globalX, event.globalY);
    for (const callback of this.mapClickCallbacks) {
      callback(vertex.x, vertex.y);
    }
  };

  private parseColor(color: string): number {
    if (/^#?[0-9a-f]{6}$/i.test(color)) {
      return Number.parseInt(color.replace("#", ""), 16);
    }
    return this.lineColor(color as MetroLine["color"]);
  }

  private lineColor(color: MetroLine["color"]): number {
    return LINE_COLOR_HEX[color] ?? 0xffffff;
  }
}
