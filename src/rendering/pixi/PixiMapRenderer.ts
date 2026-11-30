import { BlurFilter, Container, Graphics } from "pixi.js";

import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE } from "@core/game/config";
import type { GridSquare, MapGrid } from "@core/game/models/MapGrid";
import type { VisualizationMode } from "@core/interfaces/types";

const LAND_COLOR = 0xe9eadf;
const LAND_DETAIL_COLOR = 0xdfe2d5;
const WATER_COLOR = 0x5bb8cb;
const WATER_HIGHLIGHT_COLOR = 0xbcebf0;
const SHORE_COLOR = 0x2e899c;
const RESIDENTIAL_COLOR = 0x2d9c78;
const OFFICE_COLOR = 0xef765d;
const GRID_COLOR = 0x52635f;

export type { VisualizationMode } from "@core/interfaces/types";

export class PixiMapRenderer extends Container {
  private readonly baseLayer = new Graphics();
  private readonly shoreLayer = new Graphics();
  private readonly waterLayer = new Graphics();
  private readonly densityLayer = new Graphics();
  private readonly detailLayer = new Graphics();
  private readonly gridLayer = new Graphics();
  private readonly shoreBlur = new BlurFilter({
    strength: 3.5,
    quality: 3,
    kernelSize: 7,
  });

  private currentMap: MapGrid | null = null;
  private visualizationMode: VisualizationMode = "DEFAULT";

  constructor() {
    super();
    this.addChild(
      this.baseLayer,
      this.shoreLayer,
      this.waterLayer,
      this.densityLayer,
      this.detailLayer,
      this.gridLayer,
    );
    this.shoreLayer.filters = [this.shoreBlur];
    this.cacheAsTexture({
      resolution: 2,
      antialias: true,
    });
  }

  public renderMap(map: MapGrid): void {
    if (this.currentMap === map) return;
    this.currentMap = map;
    this.redraw();
  }

  public setVisualizationMode(mode: VisualizationMode): void {
    if (this.visualizationMode === mode) return;
    this.visualizationMode = mode;
    this.redrawDensity();
    this.drawGridLines();
    this.updateCacheTexture();
  }

  public getVisualizationMode(): VisualizationMode {
    return this.visualizationMode;
  }

  private redraw(): void {
    if (!this.currentMap) return;

    const width = this.currentMap.width * TILE_SIZE;
    const height = this.currentMap.height * TILE_SIZE;

    this.baseLayer.clear().rect(0, 0, width, height).fill(LAND_COLOR);
    this.drawTerrain();
    this.redrawDensity();
    this.drawLandDetails();
    this.drawGridLines();
    this.updateCacheTexture();
  }

  private drawTerrain(): void {
    if (!this.currentMap) return;

    this.shoreLayer.clear();
    this.waterLayer.clear();

    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        if (this.currentMap.squares[y][x].type !== "WATER") continue;

        const px = x * TILE_SIZE;
        const py = y * TILE_SIZE;
        this.shoreLayer
          .roundRect(
            px - 2.25,
            py - 2.25,
            TILE_SIZE + 4.5,
            TILE_SIZE + 4.5,
            4.5,
          )
          .fill({ color: SHORE_COLOR, alpha: 0.58 });

        this.waterLayer
          .roundRect(px - 0.8, py - 0.8, TILE_SIZE + 1.6, TILE_SIZE + 1.6, 2.4)
          .fill(WATER_COLOR);

        if (this.hasLandNeighbor(x, y)) {
          this.drawShorelineSegments(x, y);
        }

        if (this.visualHash(x, y, 3) === 0) {
          this.waterLayer
            .moveTo(px + 4, py + 9)
            .quadraticCurveTo(px + 8, py + 6.5, px + 12, py + 9)
            .stroke({
              width: 0.8,
              color: WATER_HIGHLIGHT_COLOR,
              alpha: 0.42,
            });
        }
      }
    }
  }

  private redrawDensity(): void {
    this.densityLayer.clear();
    if (!this.currentMap || this.visualizationMode === "DEFAULT") return;

    for (const row of this.currentMap.squares) {
      for (const square of row) {
        if (square.type !== "LAND") continue;
        this.drawDensityMarker(square);
      }
    }
  }

  private drawDensityMarker(square: GridSquare): void {
    const cx = square.x * TILE_SIZE + TILE_SIZE / 2;
    const cy = square.y * TILE_SIZE + TILE_SIZE / 2;
    const both = this.visualizationMode === "BOTH";
    const residential = this.visualizationMode === "RESIDENTIAL" || both;
    const office = this.visualizationMode === "OFFICE" || both;

    if (residential && square.homeDensity > 0) {
      const strength = square.homeDensity / 99;
      const radius = 3 + strength * 5.2;
      this.densityLayer
        .circle(cx + (both ? -2.25 : 0), cy + (both ? -2.25 : 0), radius)
        .fill({
          color: RESIDENTIAL_COLOR,
          alpha: 0.13 + strength * 0.56,
        });
    }

    if (office && square.officeDensity > 0) {
      const strength = square.officeDensity / 99;
      const radius = 2.8 + strength * 5;
      this.densityLayer
        .roundRect(
          cx + (both ? 2.25 : 0) - radius,
          cy + (both ? 2.25 : 0) - radius,
          radius * 2,
          radius * 2,
          both ? 1.8 : radius,
        )
        .fill({
          color: OFFICE_COLOR,
          alpha: 0.12 + strength * 0.54,
        });
    }
  }

  private drawLandDetails(): void {
    this.detailLayer.clear();
    if (!this.currentMap) return;

    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const square = this.currentMap.squares[y][x];
        if (square.type !== "LAND" || this.visualHash(x, y, 7) > 1) continue;

        const px = x * TILE_SIZE;
        const py = y * TILE_SIZE;
        const size = this.visualHash(x, y, 2) + 2;
        this.detailLayer
          .roundRect(px + 6, py + 6, size, size, 1)
          .fill({ color: LAND_DETAIL_COLOR, alpha: 0.65 });
      }
    }
  }

  private drawGridLines(): void {
    if (!this.currentMap) return;

    this.gridLayer.clear();
    const width = this.currentMap.width * TILE_SIZE;
    const height = this.currentMap.height * TILE_SIZE;
    this.gridLayer.setStrokeStyle({
      width: 0.65,
      color: GRID_COLOR,
      alpha: this.visualizationMode === "DEFAULT" ? 0.16 : 0.1,
    });

    for (let x = 0; x <= this.currentMap.width; x++) {
      this.gridLayer.moveTo(x * TILE_SIZE, 0).lineTo(x * TILE_SIZE, height);
    }
    for (let y = 0; y <= this.currentMap.height; y++) {
      this.gridLayer.moveTo(0, y * TILE_SIZE).lineTo(width, y * TILE_SIZE);
    }
    this.gridLayer.stroke();
  }

  private drawShorelineSegments(x: number, y: number): void {
    const px = x * TILE_SIZE;
    const py = y * TILE_SIZE;
    const isLand = (nx: number, ny: number): boolean =>
      this.currentMap?.squares[ny]?.[nx]?.type === "LAND";

    this.waterLayer.setStrokeStyle({
      width: 1.1,
      color: WATER_HIGHLIGHT_COLOR,
      alpha: 0.64,
    });
    if (isLand(x, y - 1))
      this.waterLayer.moveTo(px, py).lineTo(px + TILE_SIZE, py);
    if (isLand(x + 1, y))
      this.waterLayer
        .moveTo(px + TILE_SIZE, py)
        .lineTo(px + TILE_SIZE, py + TILE_SIZE);
    if (isLand(x, y + 1))
      this.waterLayer
        .moveTo(px, py + TILE_SIZE)
        .lineTo(px + TILE_SIZE, py + TILE_SIZE);
    if (isLand(x - 1, y))
      this.waterLayer.moveTo(px, py).lineTo(px, py + TILE_SIZE);
    this.waterLayer.stroke();
  }

  private hasLandNeighbor(x: number, y: number): boolean {
    return (
      this.currentMap?.squares[y - 1]?.[x]?.type === "LAND" ||
      this.currentMap?.squares[y + 1]?.[x]?.type === "LAND" ||
      this.currentMap?.squares[y]?.[x - 1]?.type === "LAND" ||
      this.currentMap?.squares[y]?.[x + 1]?.type === "LAND"
    );
  }

  private visualHash(x: number, y: number, modulo: number): number {
    const seed = this.currentMap?.seed ?? 0;
    let value = Math.imul(x + 1, 0x1f123bb5) ^ Math.imul(y + 1, 0x5f356495);
    value ^= seed | 0;
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    return (value >>> 0) % modulo;
  }

  public getMapWidth(): number {
    return MAP_WIDTH * TILE_SIZE;
  }

  public getMapHeight(): number {
    return MAP_HEIGHT * TILE_SIZE;
  }

  public getTileSize(): number {
    return TILE_SIZE;
  }

  public clear(): void {
    for (const layer of [
      this.baseLayer,
      this.shoreLayer,
      this.waterLayer,
      this.densityLayer,
      this.detailLayer,
      this.gridLayer,
    ]) {
      layer.clear();
    }
    this.currentMap = null;
    this.updateCacheTexture();
  }

  public getCurrentMap(): MapGrid | null {
    return this.currentMap;
  }
}
