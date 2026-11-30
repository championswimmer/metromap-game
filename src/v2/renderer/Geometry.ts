import {
  LINE_COLOR_HEX,
  TILE_SIZE,
  calculateSegmentPath,
  calculateSnapAngle,
  type GameState,
  type LineSegment,
  type MapGrid,
  type MetroLine,
  type Station,
  type Train,
  type Vector2,
  type VisualizationMode,
} from "../../core";

import type { DraftLine, TrainPosition } from "./types";

const LAND_COLOR = 0xe9eadf;
const WATER_COLOR = 0x5bb8cb;
const WATER_EDGE_COLOR = 0xbcebf0;
const SHORE_COLOR = 0x2e899c;
const GRID_COLOR = 0x52635f;
const RESIDENTIAL_COLOR = 0x2d9c78;
const OFFICE_COLOR = 0xef765d;
const STATION_RADIUS = TILE_SIZE * 0.5;
const LINE_WIDTH = 5.5;

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function colorFromHex(hex: number, alpha = 1): RgbaColor {
  return {
    r: ((hex >> 16) & 0xff) / 255,
    g: ((hex >> 8) & 0xff) / 255,
    b: (hex & 0xff) / 255,
    a: alpha,
  };
}

function appendTriangle(
  vertices: number[],
  a: Vector2,
  b: Vector2,
  c: Vector2,
  color: RgbaColor,
  kind = 0,
): void {
  vertices.push(
    a.x,
    a.y,
    color.r,
    color.g,
    color.b,
    color.a,
    kind,
    b.x,
    b.y,
    color.r,
    color.g,
    color.b,
    color.a,
    kind,
    c.x,
    c.y,
    color.r,
    color.g,
    color.b,
    color.a,
    kind,
  );
}

export function appendQuad(
  vertices: number[],
  x: number,
  y: number,
  width: number,
  height: number,
  color: RgbaColor,
  kind = 0,
  angle = 0,
  originX = x,
  originY = y,
): void {
  const points: Vector2[] = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  if (angle !== 0) {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    for (const point of points) {
      const dx = point.x - originX;
      const dy = point.y - originY;
      point.x = originX + dx * cos - dy * sin;
      point.y = originY + dx * sin + dy * cos;
    }
  }
  appendTriangle(vertices, points[0], points[1], points[2], color, kind);
  appendTriangle(vertices, points[0], points[2], points[3], color, kind);
}

export function appendCircle(
  vertices: number[],
  x: number,
  y: number,
  radius: number,
  color: RgbaColor,
  segments = 20,
  kind = 0,
): void {
  const count = Math.max(6, segments);
  const center = { x, y };
  for (let index = 0; index < count; index++) {
    const a = (index / count) * Math.PI * 2;
    const b = ((index + 1) / count) * Math.PI * 2;
    appendTriangle(
      vertices,
      center,
      { x: x + Math.cos(a) * radius, y: y + Math.sin(a) * radius },
      { x: x + Math.cos(b) * radius, y: y + Math.sin(b) * radius },
      color,
      kind,
    );
  }
}

export function appendRibbon(
  vertices: number[],
  points: readonly Vector2[],
  width: number,
  color: RgbaColor,
): void {
  if (points.length < 2) return;
  const halfWidth = width / 2;
  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index];
    const end = points[index + 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    const nx = (-dy / length) * halfWidth;
    const ny = (dx / length) * halfWidth;
    const a = { x: start.x + nx, y: start.y + ny };
    const b = { x: end.x + nx, y: end.y + ny };
    const c = { x: end.x - nx, y: end.y - ny };
    const d = { x: start.x - nx, y: start.y - ny };
    appendTriangle(vertices, a, b, c, color);
    appendTriangle(vertices, a, c, d, color);
  }

  for (const point of points.slice(1, -1)) {
    appendCircle(vertices, point.x, point.y, halfWidth, color, 12);
  }
}

export function getTrainPosition(train: Readonly<Train>): TrainPosition | null {
  const segment = train.currentSegment;
  if (!segment || segment.waypoints.length === 0) return null;
  if (segment.waypoints.length === 1) {
    return {
      position: {
        x: segment.waypoints[0].x * TILE_SIZE,
        y: segment.waypoints[0].y * TILE_SIZE,
      },
      angleRadians: 0,
    };
  }

  const lengths: number[] = [];
  let total = 0;
  for (let index = 0; index < segment.waypoints.length - 1; index++) {
    const from = segment.waypoints[index];
    const to = segment.waypoints[index + 1];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    lengths.push(length);
    total += length;
  }
  if (total === 0) return null;

  let remaining = Math.min(1, Math.max(0, train.progress)) * total;
  for (let index = 0; index < lengths.length; index++) {
    const length = lengths[index];
    if (remaining <= length || index === lengths.length - 1) {
      const ratio = length === 0 ? 0 : Math.min(1, remaining / length);
      const from = segment.waypoints[index];
      const to = segment.waypoints[index + 1];
      return {
        position: {
          x: (from.x + (to.x - from.x) * ratio) * TILE_SIZE,
          y: (from.y + (to.y - from.y) * ratio) * TILE_SIZE,
        },
        angleRadians: Math.atan2(to.y - from.y, to.x - from.x),
      };
    }
    remaining -= length;
  }
  return null;
}

function isLand(map: MapGrid, x: number, y: number): boolean {
  return map.squares[y]?.[x]?.type === "LAND";
}

function buildTerrain(
  values: number[],
  map: MapGrid,
  visualizationMode: VisualizationMode,
): void {
  const land = colorFromHex(LAND_COLOR);
  const water = colorFromHex(WATER_COLOR);
  const waterEdge = colorFromHex(WATER_EDGE_COLOR, 0.64);
  const shore = colorFromHex(SHORE_COLOR, 0.58);

  appendQuad(values, 0, 0, map.width * TILE_SIZE, map.height * TILE_SIZE, land);

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.squares[y]?.[x];
      if (!tile || tile.type !== "WATER") continue;
      const px = x * TILE_SIZE;
      const py = y * TILE_SIZE;
      const adjacentLand =
        isLand(map, x, y - 1) ||
        isLand(map, x + 1, y) ||
        isLand(map, x, y + 1) ||
        isLand(map, x - 1, y);
      if (adjacentLand) {
        appendQuad(
          values,
          px - 2.25,
          py - 2.25,
          TILE_SIZE + 4.5,
          TILE_SIZE + 4.5,
          shore,
        );
      }
      appendQuad(
        values,
        px - 0.8,
        py - 0.8,
        TILE_SIZE + 1.6,
        TILE_SIZE + 1.6,
        water,
        1,
      );
      if (isLand(map, x, y - 1)) {
        appendQuad(values, px, py - 0.55, TILE_SIZE, 1.1, waterEdge, 1);
      }
      if (isLand(map, x + 1, y)) {
        appendQuad(
          values,
          px + TILE_SIZE - 0.55,
          py,
          1.1,
          TILE_SIZE,
          waterEdge,
          1,
        );
      }
      if (isLand(map, x, y + 1)) {
        appendQuad(
          values,
          px,
          py + TILE_SIZE - 0.55,
          TILE_SIZE,
          1.1,
          waterEdge,
          1,
        );
      }
      if (isLand(map, x - 1, y)) {
        appendQuad(values, px - 0.55, py, 1.1, TILE_SIZE, waterEdge, 1);
      }
    }
  }

  buildDensity(values, map, visualizationMode);
  buildGrid(values, map, visualizationMode);
}

function buildDensity(
  values: number[],
  map: MapGrid,
  visualizationMode: VisualizationMode,
): void {
  if (visualizationMode === "DEFAULT") return;
  const both = visualizationMode === "BOTH";
  const residential = visualizationMode === "RESIDENTIAL" || both;
  const office = visualizationMode === "OFFICE" || both;

  for (const row of map.squares) {
    for (const square of row) {
      if (square.type !== "LAND") continue;
      const cx = square.x * TILE_SIZE + TILE_SIZE / 2;
      const cy = square.y * TILE_SIZE + TILE_SIZE / 2;
      if (residential && square.homeDensity > 0) {
        const strength = square.homeDensity / 99;
        appendCircle(
          values,
          cx + (both ? -2.25 : 0),
          cy + (both ? -2.25 : 0),
          3 + strength * 5.2,
          colorFromHex(RESIDENTIAL_COLOR, 0.13 + strength * 0.56),
          16,
        );
      }
      if (office && square.officeDensity > 0) {
        const strength = square.officeDensity / 99;
        appendCircle(
          values,
          cx + (both ? 2.25 : 0),
          cy + (both ? 2.25 : 0),
          2.8 + strength * 5,
          colorFromHex(OFFICE_COLOR, 0.12 + strength * 0.54),
          16,
        );
      }
    }
  }
}

function buildGrid(
  values: number[],
  map: MapGrid,
  visualizationMode: VisualizationMode,
): void {
  const color = colorFromHex(
    GRID_COLOR,
    visualizationMode === "DEFAULT" ? 0.16 : 0.1,
  );
  const width = visualizationMode === "DEFAULT" ? 0.65 : 0.5;
  const worldWidth = map.width * TILE_SIZE;
  const worldHeight = map.height * TILE_SIZE;
  for (let x = 0; x <= map.width; x++) {
    appendQuad(values, x * TILE_SIZE - width / 2, 0, width, worldHeight, color);
  }
  for (let y = 0; y <= map.height; y++) {
    appendQuad(values, 0, y * TILE_SIZE - width / 2, worldWidth, width, color);
  }
}

function nextAngle(
  line: MetroLine,
  stations: ReadonlyMap<string, Station>,
  segmentIndex: number,
): ReturnType<typeof calculateSnapAngle> | null {
  const to = stations.get(line.stationIds[segmentIndex + 1]);
  let nextId: string | undefined;
  if (segmentIndex + 2 < line.stationIds.length) {
    nextId = line.stationIds[segmentIndex + 2];
  } else if (line.isLoop && line.stationIds.length > 2) {
    nextId = line.stationIds[1];
  }
  const next = nextId === undefined ? undefined : stations.get(nextId);
  return to && next ? calculateSnapAngle(to, next) : null;
}

export function pathPoints(segment: LineSegment): Vector2[] {
  return segment.waypoints.map((waypoint) => ({
    x: waypoint.x * TILE_SIZE,
    y: waypoint.y * TILE_SIZE,
  }));
}

function buildLinePath(
  values: number[],
  line: Pick<MetroLine, "color" | "stationIds" | "isLoop">,
  stations: ReadonlyMap<string, Station>,
  alpha: number,
): void {
  for (let index = 0; index < line.stationIds.length - 1; index++) {
    const from = stations.get(line.stationIds[index]);
    const to = stations.get(line.stationIds[index + 1]);
    if (!from || !to) continue;
    const pseudoLine: MetroLine = {
      id: "",
      color: line.color,
      stationIds: [...line.stationIds],
      isLoop: line.isLoop,
      trains: [],
    };
    const segment = calculateSegmentPath(
      from,
      to,
      nextAngle(pseudoLine, stations, index),
    );
    appendRibbon(
      values,
      pathPoints(segment),
      LINE_WIDTH,
      colorFromHex(LINE_COLOR_HEX[line.color], alpha),
    );
  }
}

function buildLines(
  values: number[],
  lines: readonly MetroLine[],
  stations: ReadonlyMap<string, Station>,
): void {
  for (const line of lines) buildLinePath(values, line, stations, 1);
}

function buildStations(values: number[], stations: readonly Station[]): void {
  const shadow = colorFromHex(0x233a3d, 0.18);
  const white = colorFromHex(0xffffff);
  const black = colorFromHex(0x000000);
  const inner = colorFromHex(0xd0d8d5, 0.9);
  for (const station of stations) {
    const x = station.vertexX * TILE_SIZE;
    const y = station.vertexY * TILE_SIZE;
    appendCircle(values, x + 1.25, y + 1.75, STATION_RADIUS + 0.5, shadow, 20);
    appendCircle(values, x, y, STATION_RADIUS + 0.25, black, 20);
    appendCircle(values, x, y, STATION_RADIUS - 1.75, white, 20);
    appendCircle(values, x, y, STATION_RADIUS - 3.5, inner, 20);
  }
}

export function buildStaticGeometry(
  state: Readonly<GameState>,
  visualizationMode: VisualizationMode,
): Float32Array {
  const values: number[] = [];
  const stations = new Map(
    state.stations.map((station) => [station.id, station]),
  );
  buildTerrain(values, state.map, visualizationMode);
  buildLines(values, state.lines, stations);
  buildStations(values, state.stations);
  return new Float32Array(values);
}

export function buildDynamicGeometry(
  state: Readonly<GameState>,
  draftLine: DraftLine | null,
): Float32Array {
  const values: number[] = [];
  const stations = new Map(
    state.stations.map((station) => [station.id, station]),
  );
  if (draftLine && draftLine.stationIds.length > 1) {
    buildLinePath(
      values,
      {
        color: draftLine.color,
        stationIds: [...draftLine.stationIds],
        isLoop:
          draftLine.stationIds.length > 2 &&
          draftLine.stationIds[0] ===
            draftLine.stationIds[draftLine.stationIds.length - 1],
      },
      stations,
      draftLine.alpha ?? 0.55,
    );
  }

  for (const line of state.lines) {
    const color = colorFromHex(LINE_COLOR_HEX[line.color], 1);
    for (const train of line.trains ?? []) {
      const placement = getTrainPosition(train);
      if (!placement) continue;
      const width = TILE_SIZE * 0.9;
      const height = 8;
      appendQuad(
        values,
        placement.position.x - width / 2,
        placement.position.y - height / 2,
        width,
        height,
        color,
        0,
        placement.angleRadians,
        placement.position.x,
        placement.position.y,
      );
      appendQuad(
        values,
        placement.position.x - width * 0.27,
        placement.position.y - 1.5,
        width * 0.54,
        3,
        colorFromHex(0xffffff, 0.9),
        0,
        placement.angleRadians,
        placement.position.x,
        placement.position.y,
      );
    }
  }

  const passengerColor = colorFromHex(0x101817, 0.9);
  for (const station of state.stations) {
    const count = Math.min(24, station.passengers?.length ?? 0);
    const x = station.vertexX * TILE_SIZE;
    const y = station.vertexY * TILE_SIZE;
    for (let index = 0; index < count; index++) {
      const ring = Math.floor(index / 8);
      const angle = (index % 8) * (Math.PI / 4) + ring * 0.29;
      const radius = STATION_RADIUS + 2.8 + ring * 2.2;
      appendCircle(
        values,
        x + Math.cos(angle) * radius,
        y + Math.sin(angle) * radius,
        1.05,
        passengerColor,
        8,
      );
    }
  }
  return new Float32Array(values);
}

export function buildDraftGeometry(
  state: Readonly<GameState>,
  draftLine: DraftLine | null,
): Float32Array {
  if (!draftLine) return new Float32Array();
  const values: number[] = [];
  const stations = new Map(
    state.stations.map((station) => [station.id, station]),
  );
  buildLinePath(
    values,
    {
      color: draftLine.color,
      stationIds: [...draftLine.stationIds],
      isLoop:
        draftLine.stationIds.length > 2 &&
        draftLine.stationIds[0] ===
          draftLine.stationIds[draftLine.stationIds.length - 1],
    },
    stations,
    draftLine.alpha ?? 0.55,
  );
  return new Float32Array(values);
}

export const Geometry = {
  appendCircle,
  appendQuad,
  appendRibbon,
  getTrainPosition,
} as const;
