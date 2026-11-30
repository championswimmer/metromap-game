import type { LineColor, VisualizationMode, Vector2 } from "../../core";

export const VERTEX_STRIDE = 7;

export interface DraftLine {
  color: LineColor;
  stationIds: readonly string[];
  alpha?: number;
}

export interface GpuScene {
  staticVertices: Float32Array;
  dynamicVertices: Float32Array;
  staticRevision: string;
  dynamicRevision: string;
  worldWidth: number;
  worldHeight: number;
  visualizationMode: VisualizationMode;
  draftLine: DraftLine | null;
}

export interface CameraState {
  centerX: number;
  centerY: number;
  zoom: number;
  viewportWidth: number;
  viewportHeight: number;
  worldWidth: number;
  worldHeight: number;
}

export interface GpuBackend {
  readonly backendName: string;
  initialize(canvas: HTMLCanvasElement): Promise<void>;
  resize(width: number, height: number, pixelRatio?: number): void;
  setScene(scene: GpuScene): void;
  render(camera: CameraState, timeSeconds?: number): void;
  destroy(): void;
}

export interface SceneBuildOptions {
  visualizationMode?: VisualizationMode;
  draftLine?: DraftLine | null;
}

export interface TrainPosition {
  position: Vector2;
  angleRadians: number;
}
