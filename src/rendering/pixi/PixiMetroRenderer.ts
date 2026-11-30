/**
 * Metro Renderer for MetroMap.io
 * Renders stations, metro lines, and trains.
 * Handles Harry Beck style line rendering and train visualization.
 */

import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { MetroLine } from "@core/game/models/MetroLine";
import { LINE_COLOR_HEX } from "@core/game/models/MetroLine";
import type { Station } from "@core/game/models/Station";
import type { Train } from "@core/game/models/Train";
import {
  calculateSegmentPath,
  calculateSnapAngle,
  createSegmentKey,
  getSegmentOrientation,
  DIRECTION_VECTORS,
  Direction,
  type LineSegment,
  type Waypoint,
} from "@core/game/pathfinding/LinePath";
import { TILE_SIZE } from "@core/game/config";

// Visual constants
export { TILE_SIZE };
export const STATION_RADIUS = TILE_SIZE * 0.5;
export const STATION_COLOR = 0xffffff;
export const STATION_BORDER_COLOR = 0x000000;
export const STATION_BORDER_WIDTH = 2;
export const LINE_WIDTH = 4.5;
export const LINE_OFFSET = 4; // Offset for parallel lines
export const TRAIN_HEIGHT = 8;
export const MAX_PASSENGER_DOTS_PER_STATION = 24;
export const MAX_PASSENGER_DOTS = 480;

/**
 * Information about lines sharing a segment
 */
interface SegmentSharingInfo {
  lineIndices: number[]; // Indices of lines that share this segment
  orientation: "HORIZONTAL" | "VERTICAL" | "DIAGONAL";
}

export class PixiMetroRenderer extends Container {
  public linesLayer: Graphics;
  public trainsLayer: Container;
  public stationsLayer: Graphics;
  public passengerLayer: Graphics;
  public labelsLayer: Container;
  public stationHitAreasLayer: Container;

  private stationPassengerCountCache = new Map<string, Text>();
  private stationNameLabelCache = new Map<string, Text>();
  private stationHitAreaCache = new Map<string, Graphics>();
  private trainGraphicsCache = new Map<
    string,
    { graphic: Graphics; styleSignature: string }
  >();
  private stationGeometrySignature = "";
  private lineGeometrySignature = "";
  private passengerAnimationTime = 0;
  public onStationClick?: (station: Station) => void;

  constructor() {
    super();

    // Layers ordered by z-index
    this.linesLayer = new Graphics();
    this.addChild(this.linesLayer);

    this.trainsLayer = new Container();
    this.addChild(this.trainsLayer);

    this.stationsLayer = new Graphics();
    this.stationsLayer.cacheAsTexture({ resolution: 2, antialias: true });
    this.addChild(this.stationsLayer);

    this.passengerLayer = new Graphics();
    this.addChild(this.passengerLayer);

    this.labelsLayer = new Container();
    this.addChild(this.labelsLayer);

    // Interactive layer on top for station clicks
    this.stationHitAreasLayer = new Container();
    this.addChild(this.stationHitAreasLayer);
    this.linesLayer.cacheAsTexture({ resolution: 2, antialias: true });
  }

  /**
   * Render all stations
   */
  public renderStations(stations: Station[]): void {
    const signature = stations
      .map(
        (station) =>
          `${station.id}:${station.vertexX}:${station.vertexY}:${station.label}`,
      )
      .join("|");

    if (signature !== this.stationGeometrySignature) {
      this.stationGeometrySignature = signature;
      this.stationsLayer.clear();

      for (const station of stations) {
        const px = station.vertexX * TILE_SIZE;
        const py = station.vertexY * TILE_SIZE;

        this.stationsLayer
          .circle(px + 1.25, py + 1.75, STATION_RADIUS + 0.5)
          .fill({ color: 0x233a3d, alpha: 0.18 });
        this.stationsLayer
          .circle(px, py, STATION_RADIUS)
          .fill(STATION_COLOR)
          .stroke({
            width: STATION_BORDER_WIDTH,
            color: STATION_BORDER_COLOR,
          });
        this.stationsLayer
          .circle(px, py, STATION_RADIUS - 3.5)
          .stroke({ width: 1.25, color: 0xd0d8d5, alpha: 0.9 });
      }
      this.stationsLayer.updateCacheTexture();
      this.renderStationNameLabels(stations);
      this.renderStationHitAreas(stations);
    }

    this.renderStationLabels(stations);
    this.renderPassengerDots(stations);
  }

  /**
   * Render station name labels (A, B, C, etc.)
   */
  public renderStationNameLabels(stations: Station[]): void {
    const currentStationIds = new Set(stations.map((s) => s.id));
    for (const [id, label] of this.stationNameLabelCache.entries()) {
      if (!currentStationIds.has(id)) {
        this.labelsLayer.removeChild(label);
        label.destroy();
        this.stationNameLabelCache.delete(id);
      }
    }

    for (const station of stations) {
      let label = this.stationNameLabelCache.get(station.id);

      if (!label) {
        label = new Text({
          text: station.label,
          style: new TextStyle({
            fontFamily: "Arial",
            fontSize: 12,
            fill: 0xffffff,
            stroke: { color: 0x000000, width: 3 },
            fontWeight: "bold",
          }),
        });
        label.anchor.set(0.5); // Center anchor
        this.labelsLayer.addChild(label);
        this.stationNameLabelCache.set(station.id, label);
      }

      label.text = station.label;
      label.x = station.vertexX * TILE_SIZE;
      label.y = station.vertexY * TILE_SIZE;
      label.visible = true;
    }
  }

  /**
   * Create interactive hit areas for stations
   */
  public renderStationHitAreas(stations: Station[]): void {
    // Clear old hit areas that are no longer needed
    const currentStationIds = new Set(stations.map((s) => s.id));
    for (const [id, hitArea] of this.stationHitAreaCache.entries()) {
      if (!currentStationIds.has(id)) {
        this.stationHitAreasLayer.removeChild(hitArea);
        hitArea.destroy();
        this.stationHitAreaCache.delete(id);
      }
    }

    // Create or update hit areas
    for (const station of stations) {
      let hitArea = this.stationHitAreaCache.get(station.id);

      if (!hitArea) {
        hitArea = new Graphics();
        hitArea.eventMode = "static";
        hitArea.cursor = "pointer";
        hitArea.on("pointertap", () => {
          if (this.onStationClick) {
            this.onStationClick(station);
          }
        });
        this.stationHitAreasLayer.addChild(hitArea);
        this.stationHitAreaCache.set(station.id, hitArea);
      }

      // Draw larger clickable area
      const px = station.vertexX * TILE_SIZE;
      const py = station.vertexY * TILE_SIZE;
      const hitRadius = STATION_RADIUS * 2; // Larger hit area for easier clicking

      hitArea.clear();
      hitArea.circle(px, py, hitRadius);
      hitArea.fill({ color: 0x000000, alpha: 0 }); // Invisible
    }
  }

  /**
   * Update station passenger count labels
   */
  public renderStationLabels(stations: Station[]): void {
    const currentStationIds = new Set(stations.map((s) => s.id));
    for (const [id, label] of this.stationPassengerCountCache.entries()) {
      if (!currentStationIds.has(id)) {
        this.labelsLayer.removeChild(label);
        label.destroy();
        this.stationPassengerCountCache.delete(id);
      }
    }

    for (const station of stations) {
      const count = station.passengers ? station.passengers.length : 0;
      let label = this.stationPassengerCountCache.get(station.id);

      if (count > 0) {
        if (!label) {
          label = new Text({
            text: count.toString(),
            style: new TextStyle({
              fontFamily: "Arial",
              fontSize: 10,
              fill: 0xffffff,
              stroke: { color: 0x000000, width: 2 },
              fontWeight: "bold",
            }),
          });
          label.anchor.set(0.5, 1); // Bottom center anchor
          this.labelsLayer.addChild(label);
          this.stationPassengerCountCache.set(station.id, label);
        }

        label.text = count.toString();
        label.x = station.vertexX * TILE_SIZE;
        label.y = station.vertexY * TILE_SIZE - STATION_RADIUS - 2;
        label.visible = true;
      } else {
        if (label) {
          label.visible = false;
        }
      }
    }
  }

  private renderPassengerDots(stations: Station[]): void {
    this.passengerLayer.clear();

    let remaining = MAX_PASSENGER_DOTS;
    for (const station of stations) {
      const count = Math.min(
        station.passengers.length,
        MAX_PASSENGER_DOTS_PER_STATION,
        remaining,
      );
      const px = station.vertexX * TILE_SIZE;
      const py = station.vertexY * TILE_SIZE;
      const stationHash = this.hashText(station.id);

      for (let index = 0; index < count; index++) {
        const ring = Math.floor(index / 8);
        const angle =
          stationHash * 0.000001 +
          (index % 8) * (Math.PI / 4) +
          ring * 0.29 +
          this.passengerAnimationTime * 0.00042 * (ring % 2 === 0 ? 1 : -1);
        const radius =
          STATION_RADIUS +
          2.8 +
          ring * 2.2 +
          Math.sin(this.passengerAnimationTime * 0.003 + index) * 0.18;
        const x = px + Math.cos(angle) * radius;
        const y = py + Math.sin(angle) * radius;
        this.passengerLayer
          .ellipse(x, y, 1.05, 0.85)
          .fill({ color: 0x101817, alpha: 0.9 });
      }
      remaining -= count;
      if (remaining <= 0) break;
    }
  }

  /**
   * Render metro lines
   * @param lines - List of completed lines
   * @param stations - List of all stations (needed for positioning)
   * @param tempLine - Optional temporary line being built (rendered with transparency)
   */
  public renderLines(
    lines: MetroLine[],
    stations: Station[],
    tempLine?: MetroLine,
  ): void {
    const signature =
      stations
        .map((station) => `${station.id}:${station.vertexX}:${station.vertexY}`)
        .join("|") +
      "#" +
      lines
        .map(
          (line) =>
            `${line.id}:${line.color}:${line.stationIds.join(",")}:${line.isLoop}`,
        )
        .join("|") +
      `#temp:${tempLine?.color ?? ""}:${tempLine?.stationIds.join(",") ?? ""}`;
    if (signature === this.lineGeometrySignature) return;
    this.lineGeometrySignature = signature;
    this.linesLayer.clear();

    // Build the segment sharing map
    const segmentMap = this.buildSegmentSharingMap(lines, stations, tempLine);

    // Draw completed lines
    lines.forEach((line, lineIndex) => {
      this.drawLine(line, stations, lineIndex, segmentMap, false);
    });

    // Draw temp line if provided
    if (tempLine) {
      this.drawLine(tempLine, stations, lines.length, segmentMap, true);
    }
    this.linesLayer.updateCacheTexture();
  }

  /**
   * Render trains
   */
  public renderTrains(lines: MetroLine[], stations: Station[]): void {
    const segmentMap = this.buildSegmentSharingMap(lines, stations);
    const visibleTrainIds = new Set<string>();

    for (const line of lines) {
      if (!line.trains) continue;

      const lineColor = LINE_COLOR_HEX[line.color];
      const lineIndex = lines.indexOf(line);

      for (const train of line.trains) {
        if (!train.currentSegment) continue;

        const pos = this.getTrainPosition(train, lineIndex, segmentMap);
        if (!pos) continue;
        visibleTrainIds.add(train.id);
        const graphic = this.getTrainGraphic(
          train.id,
          lineColor,
          train.passengers.length / Math.max(1, train.capacity),
        );
        graphic.position.set(pos.x, pos.y);
        graphic.rotation = pos.angle;
        graphic.visible = true;
      }
    }
    this.hideUnusedTrains(visibleTrainIds);
  }

  public renderTrainSnapshots(
    trains: {
      id: string;
      lineId: string;
      position: { x: number; y: number };
      passengerCount: number;
      capacity: number;
      direction: 1 | -1;
    }[],
    colors: ReadonlyMap<string, number>,
  ): void {
    const visibleTrainIds = new Set<string>();
    for (const train of trains) {
      visibleTrainIds.add(train.id);
      const graphic = this.getTrainGraphic(
        train.id,
        colors.get(train.lineId) ?? 0xffffff,
        train.passengerCount / Math.max(1, train.capacity),
      );
      graphic.position.set(train.position.x, train.position.y);
      graphic.rotation = train.direction === 1 ? 0 : Math.PI;
      graphic.visible = true;
    }
    this.hideUnusedTrains(visibleTrainIds);
  }

  public advancePassengerAnimation(deltaMs: number): void {
    this.passengerAnimationTime += Math.max(0, deltaMs);
  }

  public clear(): void {
    this.linesLayer.clear();
    this.trainGraphicsCache.forEach(({ graphic }) => graphic.destroy());
    this.trainGraphicsCache.clear();
    this.stationsLayer.clear();
    this.passengerLayer.clear();
    this.stationPassengerCountCache.forEach((label) => label.destroy());
    this.stationNameLabelCache.forEach((label) => label.destroy());
    this.stationHitAreaCache.forEach((hitArea) => hitArea.destroy());
    this.stationPassengerCountCache.clear();
    this.stationNameLabelCache.clear();
    this.stationHitAreaCache.clear();
    this.stationGeometrySignature = "";
    this.lineGeometrySignature = "";
    this.passengerAnimationTime = 0;
  }

  private getTrainGraphic(
    id: string,
    color: number,
    passengerRatio: number,
  ): Graphics {
    const ratioBucket = Math.min(4, Math.ceil(Math.max(0, passengerRatio) * 4));
    const styleSignature = `${color}:${ratioBucket}`;
    let cached = this.trainGraphicsCache.get(id);

    if (!cached) {
      const graphic = new Graphics();
      this.trainsLayer.addChild(graphic);
      cached = { graphic, styleSignature: "" };
      this.trainGraphicsCache.set(id, cached);
    }

    if (cached.styleSignature !== styleSignature) {
      cached.styleSignature = styleSignature;
      this.drawTrainGeometry(cached.graphic, color, ratioBucket / 4);
    }
    return cached.graphic;
  }

  private drawTrainGeometry(
    graphic: Graphics,
    color: number,
    passengerRatio: number,
  ): void {
    graphic.clear();
    graphic
      .roundRect(-9, -5, 15, 10, 2.5)
      .fill({ color: 0x1d3134, alpha: 0.18 });
    graphic
      .poly([-8.5, -4, 5, -4, 8.5, 0, 5, 4, -8.5, 4])
      .fill(color)
      .stroke({ width: 1.15, color: 0x142224 });

    const barWidth = 9.5;
    graphic
      .roundRect(-6.2, -1.6, barWidth, 3.2, 1.1)
      .fill({ color: 0x172324, alpha: 0.28 });
    if (passengerRatio > 0) {
      graphic
        .roundRect(-6.2, -1.6, barWidth * passengerRatio, 3.2, 1.1)
        .fill({ color: 0xf5fbf8, alpha: 0.9 });
    }
  }

  private hideUnusedTrains(visibleTrainIds: ReadonlySet<string>): void {
    for (const [id, { graphic }] of this.trainGraphicsCache) {
      graphic.visible = visibleTrainIds.has(id);
    }
  }

  private hashText(value: string): number {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index++) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  /**
   * Build a map of which segments are shared by which lines
   */
  private buildSegmentSharingMap(
    lines: MetroLine[],
    stations: Station[],
    tempLine?: MetroLine,
  ): Map<string, SegmentSharingInfo> {
    const segmentMap = new Map<string, SegmentSharingInfo>();

    const processLine = (line: MetroLine, lineIndex: number) => {
      for (let i = 0; i < line.stationIds.length - 1; i++) {
        const fromId = line.stationIds[i];
        const toId = line.stationIds[i + 1];
        const key = createSegmentKey(fromId, toId);

        if (!segmentMap.has(key)) {
          // Calculate orientation based on station positions
          const fromStation = stations.find((s) => s.id === fromId);
          const toStation = stations.find((s) => s.id === toId);

          let orientation: "HORIZONTAL" | "VERTICAL" | "DIAGONAL" =
            "HORIZONTAL";
          if (fromStation && toStation) {
            const dx = toStation.vertexX - fromStation.vertexX;
            const dy = toStation.vertexY - fromStation.vertexY;
            orientation = getSegmentOrientation(dx, dy);
          }

          segmentMap.set(key, { lineIndices: [], orientation });
        }

        segmentMap.get(key)!.lineIndices.push(lineIndex);
      }
    };

    // Process all completed lines
    lines.forEach((line, index) => processLine(line, index));

    // Process temp line if provided
    if (tempLine && tempLine.stationIds.length > 1) {
      processLine(tempLine, lines.length);
    }

    return segmentMap;
  }

  /**
   * Draw a single metro line
   */
  private drawLine(
    line: MetroLine,
    stations: Station[],
    lineIndex: number,
    segmentMap: Map<string, SegmentSharingInfo>,
    isTemp: boolean,
  ): void {
    if (line.stationIds.length < 2) return;

    const color = LINE_COLOR_HEX[line.color];

    // Get station objects (filter out any missing ones)
    const lineStations = line.stationIds
      .map((id) => stations.find((s) => s.id === id))
      .filter((s): s is Station => s !== undefined);

    if (lineStations.length < 2) return;

    const segments: LineSegment[] = [];
    const segmentOffsets: { offsetX: number; offsetY: number }[] = [];

    for (let i = 0; i < lineStations.length - 1; i++) {
      const from = lineStations[i];
      const to = lineStations[i + 1];

      // Look ahead to the next segment to optimize angles at intermediate stations
      let nextAngle: Direction | null = null;
      if (i < lineStations.length - 2) {
        const nextStation = lineStations[i + 2];
        nextAngle = calculateSnapAngle(to, nextStation);
      }

      const segment = calculateSegmentPath(from, to, nextAngle);
      segments.push(segment);

      // Calculate offset for this segment based on sharing info
      const segmentKey = createSegmentKey(from.id, to.id);
      const sharingInfo = segmentMap.get(segmentKey);

      let offsetX = 0;
      let offsetY = 0;

      if (sharingInfo && sharingInfo.lineIndices.length > 1) {
        const totalLines = sharingInfo.lineIndices.length;
        const positionInList = sharingInfo.lineIndices.indexOf(lineIndex);

        // Center the lines: positions range from -(n-1)/2 to +(n-1)/2
        const centerOffset = (totalLines - 1) / 2;
        const normalizedPosition = positionInList - centerOffset;

        // Apply offset based on segment orientation
        const offsetAmount = (normalizedPosition * LINE_OFFSET) / TILE_SIZE;

        if (sharingInfo.orientation === "HORIZONTAL") {
          offsetY = offsetAmount;
        } else if (sharingInfo.orientation === "VERTICAL") {
          offsetX = offsetAmount;
        } else {
          // Diagonal
          const dx = to.vertexX - from.vertexX;
          const dy = to.vertexY - from.vertexY;
          const length = Math.sqrt(dx * dx + dy * dy);
          if (length > 0) {
            offsetX = (-dy / length) * offsetAmount;
            offsetY = (dx / length) * offsetAmount;
          }
        }
      }

      segmentOffsets.push({ offsetX, offsetY });
    }

    this.renderSegmentsToCanvas(segments, segmentOffsets, color, isTemp);
  }

  /**
   * Render line segments to canvas with bezier curves at bends
   */
  private renderSegmentsToCanvas(
    segments: LineSegment[],
    segmentOffsets: { offsetX: number; offsetY: number }[],
    color: number,
    isTemp: boolean,
  ): void {
    if (segments.length === 0) return;

    const cornerRadius = LINE_WIDTH * 2;
    const tightness = 0.5;
    this.traceSegments(segments, segmentOffsets, cornerRadius, tightness);
    this.linesLayer.stroke({
      width: LINE_WIDTH + 2.5,
      color: 0x17272a,
      alpha: isTemp ? 0.22 : 0.56,
    });
    this.traceSegments(segments, segmentOffsets, cornerRadius, tightness);
    this.linesLayer.stroke({
      width: LINE_WIDTH,
      color,
      alpha: isTemp ? 0.58 : 1,
    });
  }

  private traceSegments(
    segments: LineSegment[],
    segmentOffsets: { offsetX: number; offsetY: number }[],
    cornerRadius: number,
    tightness: number,
  ): void {
    const firstOffset = segmentOffsets[0] || { offsetX: 0, offsetY: 0 };
    this.linesLayer.moveTo(
      (segments[0].waypoints[0].x + firstOffset.offsetX) * TILE_SIZE,
      (segments[0].waypoints[0].y + firstOffset.offsetY) * TILE_SIZE,
    );

    for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
      const segment = segments[segmentIndex];
      const offset = segmentOffsets[segmentIndex] || { offsetX: 0, offsetY: 0 };
      const waypoints = segment.waypoints;

      for (let j = 0; j < waypoints.length - 1; j++) {
        const next = waypoints[j + 1];

        // Convert to pixel coordinates with offset
        const nextX = (next.x + offset.offsetX) * TILE_SIZE;
        const nextY = (next.y + offset.offsetY) * TILE_SIZE;

        if (next.type === "BEND") {
          const bendWaypoint = next;
          const incomingAngle = bendWaypoint.incomingAngle ?? Direction.EAST;
          const outgoingAngle = bendWaypoint.outgoingAngle ?? Direction.EAST;

          const curve = this.createBendCurve(
            bendWaypoint,
            incomingAngle,
            outgoingAngle,
            cornerRadius,
            tightness,
          );

          this.linesLayer.lineTo(
            (curve.start.x + offset.offsetX) * TILE_SIZE,
            (curve.start.y + offset.offsetY) * TILE_SIZE,
          );

          this.linesLayer.bezierCurveTo(
            (curve.control1.x + offset.offsetX) * TILE_SIZE,
            (curve.control1.y + offset.offsetY) * TILE_SIZE,
            (curve.control2.x + offset.offsetX) * TILE_SIZE,
            (curve.control2.y + offset.offsetY) * TILE_SIZE,
            (curve.end.x + offset.offsetX) * TILE_SIZE,
            (curve.end.y + offset.offsetY) * TILE_SIZE,
          );
        } else {
          this.linesLayer.lineTo(nextX, nextY);
        }
      }
    }
  }

  /**
   * Create bezier curve for a bend
   */
  private createBendCurve(
    waypoint: Waypoint,
    incomingAngle: Direction,
    outgoingAngle: Direction,
    cornerRadius: number,
    tightness: number,
  ): {
    start: { x: number; y: number };
    control1: { x: number; y: number };
    control2: { x: number; y: number };
    end: { x: number; y: number };
  } {
    const radius = cornerRadius / TILE_SIZE;
    const inDir = DIRECTION_VECTORS[incomingAngle];
    const curveStart = {
      x: waypoint.x - radius * inDir.dx,
      y: waypoint.y - radius * inDir.dy,
    };
    const outDir = DIRECTION_VECTORS[outgoingAngle];
    const curveEnd = {
      x: waypoint.x + radius * outDir.dx,
      y: waypoint.y + radius * outDir.dy,
    };
    const controlDistance = radius * tightness;
    const control1 = {
      x: curveStart.x + controlDistance * inDir.dx,
      y: curveStart.y + controlDistance * inDir.dy,
    };
    const control2 = {
      x: curveEnd.x - controlDistance * outDir.dx,
      y: curveEnd.y - controlDistance * outDir.dy,
    };
    return { start: curveStart, control1, control2, end: curveEnd };
  }

  /**
   * Get exact pixel position and angle of a train
   */
  private getTrainPosition(
    train: Train,
    lineIndex: number,
    segmentMap: Map<string, SegmentSharingInfo>,
  ): { x: number; y: number; angle: number } | null {
    if (!train.currentSegment) return null;

    const waypoints = train.currentSegment.waypoints;

    // Calculate line offset
    const segmentKey = createSegmentKey(
      train.currentSegment.fromStation.id,
      train.currentSegment.toStation.id,
    );
    const sharingInfo = segmentMap.get(segmentKey);
    let offsetX = 0;
    let offsetY = 0;

    if (sharingInfo && sharingInfo.lineIndices.length > 1) {
      const totalLines = sharingInfo.lineIndices.length;
      const positionInList = sharingInfo.lineIndices.indexOf(lineIndex);
      const centerOffset = (totalLines - 1) / 2;
      const normalizedPosition = positionInList - centerOffset;
      const offsetAmount = (normalizedPosition * LINE_OFFSET) / TILE_SIZE;

      if (sharingInfo.orientation === "HORIZONTAL") {
        offsetY = offsetAmount;
      } else if (sharingInfo.orientation === "VERTICAL") {
        offsetX = offsetAmount;
      } else {
        const dx =
          train.currentSegment.toStation.vertexX -
          train.currentSegment.fromStation.vertexX;
        const dy =
          train.currentSegment.toStation.vertexY -
          train.currentSegment.fromStation.vertexY;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length > 0) {
          offsetX = (-dy / length) * offsetAmount;
          offsetY = (dx / length) * offsetAmount;
        }
      }
    }

    // Traverse waypoints
    const totalDist = train.totalLength * train.progress;
    let currentDist = 0;

    for (let i = 0; i < waypoints.length - 1; i++) {
      const p1 = waypoints[i];
      const p2 = waypoints[i + 1];

      const p1x = p1.x + offsetX;
      const p1y = p1.y + offsetY;
      const p2x = p2.x + offsetX;
      const p2y = p2.y + offsetY;

      const dist = Math.sqrt(Math.pow(p2x - p1x, 2) + Math.pow(p2y - p1y, 2));

      if (currentDist + dist >= totalDist) {
        const segmentProgress = (totalDist - currentDist) / dist;
        const x = p1x + (p2x - p1x) * segmentProgress;
        const y = p1y + (p2y - p1y) * segmentProgress;
        const angle = Math.atan2(p2y - p1y, p2x - p1x);

        return { x: x * TILE_SIZE, y: y * TILE_SIZE, angle };
      }
      currentDist += dist;
    }

    // Fallback to end
    const last = waypoints[waypoints.length - 1];
    return {
      x: (last.x + offsetX) * TILE_SIZE,
      y: (last.y + offsetY) * TILE_SIZE,
      angle: 0,
    };
  }
}
