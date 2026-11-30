import type { CameraState, GpuBackend, GpuScene } from "./types";
import { WebGl2Backend } from "./webgl/WebGl2Backend";
import { WebGpuBackend } from "./webgpu/WebGpuBackend";

export type GpuBackendName = "webgpu" | "webgl2";

export type GpuRendererStatus =
  | "initializing"
  | "ready"
  | "error"
  | "destroyed";

export interface GpuWorldRendererOptions {
  canvas?: HTMLCanvasElement;
  createCanvas?: (backendName: GpuBackendName) => HTMLCanvasElement;
  replaceCanvas?: (
    oldCanvas: HTMLCanvasElement,
    newCanvas: HTMLCanvasElement,
  ) => void;
  resizeTarget?: Element;
  observeResize?: boolean;
}

export interface GpuRendererInitializationFailure {
  backendName: GpuBackendName;
  error: unknown;
}

export class GpuRendererInitializationError extends Error {
  readonly failures: readonly GpuRendererInitializationFailure[];

  constructor(failures: readonly GpuRendererInitializationFailure[]) {
    const details = failures
      .map(
        ({ backendName, error }) =>
          `${backendName}: ${error instanceof Error ? error.message : String(error)}`,
      )
      .join("; ");

    super(`GPU renderer initialization failed (${details}).`);
    this.name = "GpuRendererInitializationError";
    this.failures = failures;
  }
}

type CanvasReplacementListener = (
  canvas: HTMLCanvasElement,
  oldCanvas: HTMLCanvasElement,
) => void;

type PendingFrame = {
  scene: GpuScene;
  camera: CameraState;
  time: number;
};

const WEBGPU_INITIALIZATION_TIMEOUT_MS = 3_000;

export class GpuWorldRenderer {
  private canvas: HTMLCanvasElement;
  private backend: GpuBackend | null = null;
  private activeBackendName: GpuBackendName | null = null;
  private currentStatus: GpuRendererStatus = "initializing";
  private initialization: Promise<void> | null = null;
  private initializationError: GpuRendererInitializationError | null = null;
  private fallbackInitialization: Promise<void> | null = null;
  private pendingFrame: PendingFrame | null = null;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;
  private size: { cssWidth: number; cssHeight: number; dpr: number } | null =
    null;
  private readonly createCanvas: (
    backendName: GpuBackendName,
  ) => HTMLCanvasElement;
  private readonly replaceCanvas:
    | ((oldCanvas: HTMLCanvasElement, newCanvas: HTMLCanvasElement) => void)
    | undefined;
  private readonly resizeTarget: Element | undefined;
  private readonly observeResize: boolean;
  private readonly replacementListeners = new Set<CanvasReplacementListener>();

  constructor(options?: GpuWorldRendererOptions);
  constructor(canvas: HTMLCanvasElement, options?: GpuWorldRendererOptions);
  constructor(
    canvasOrOptions?: HTMLCanvasElement | GpuWorldRendererOptions,
    additionalOptions?: GpuWorldRendererOptions,
  ) {
    const options =
      canvasOrOptions instanceof HTMLCanvasElement
        ? (additionalOptions ?? {})
        : (canvasOrOptions ?? {});
    const suppliedCanvas =
      canvasOrOptions instanceof HTMLCanvasElement
        ? canvasOrOptions
        : options.canvas;

    this.createCanvas =
      options.createCanvas ?? (() => document.createElement("canvas"));
    this.replaceCanvas = options.replaceCanvas;
    this.resizeTarget = options.resizeTarget;
    this.observeResize = options.observeResize ?? true;
    this.canvas =
      suppliedCanvas ?? this.createCanvasAndValidate("webgpu", null);

    this.updateStatus("initializing", null);
    this.startResizeObserver();
  }

  get backendName(): GpuBackendName | null {
    return this.activeBackendName;
  }

  get status(): GpuRendererStatus {
    return this.currentStatus;
  }

  getStatus(): {
    backendName: GpuBackendName | null;
    initialized: boolean;
    status: GpuRendererStatus;
  } {
    return {
      backendName: this.activeBackendName,
      initialized: this.backend !== null,
      status: this.currentStatus,
    };
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  onCanvasReplaced(listener: CanvasReplacementListener): () => void {
    this.replacementListeners.add(listener);
    return () => {
      this.replacementListeners.delete(listener);
    };
  }

  async initialize(canvas?: HTMLCanvasElement): Promise<void> {
    if (this.destroyed) {
      throw new Error("Cannot initialize a destroyed GPU renderer.");
    }
    if (
      canvas !== undefined &&
      canvas !== this.canvas &&
      this.backend === null &&
      this.initialization === null
    ) {
      this.setCanvas(canvas, this.canvas);
    }
    if (this.backend !== null) {
      return;
    }
    if (this.initializationError !== null) {
      throw this.initializationError;
    }
    if (this.initialization !== null) {
      return this.initialization;
    }

    this.initialization = this.initializeBackend();
    try {
      await this.initialization;
    } catch (error) {
      this.initialization = null;
      throw error;
    }
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (this.destroyed) {
      return;
    }

    this.size = {
      cssWidth: Math.max(0, cssWidth),
      cssHeight: Math.max(0, cssHeight),
      dpr: Math.max(1, dpr),
    };
    this.backend?.resize(
      this.size.cssWidth,
      this.size.cssHeight,
      this.size.dpr,
    );
  }

  render(scene: GpuScene, camera: CameraState, time: number): void {
    if (this.destroyed) {
      throw new Error("Cannot render with a destroyed GPU renderer.");
    }
    if (this.backend === null) {
      if (this.fallbackInitialization !== null) {
        return;
      }
      if (this.initializationError !== null) {
        throw this.initializationError;
      }
      throw new Error("GPU renderer must be initialized before rendering.");
    }

    this.pendingFrame = { scene, camera, time };
    if (this.rafId !== null) {
      return;
    }

    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = null;
      const frame = this.pendingFrame;
      this.pendingFrame = null;
      if (frame === null || this.backend === null || this.destroyed) {
        return;
      }

      try {
        this.backend.setScene(frame.scene);
        this.backend.render(frame.camera, frame.time);
      } catch (error) {
        this.handleRuntimeFailure(error);
      }
    });
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.pendingFrame = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.safeDestroyBackend(this.backend);
    this.backend = null;
    this.updateStatus("destroyed", this.activeBackendName);
    this.activeBackendName = null;
    this.replacementListeners.clear();
  }

  private async initializeBackend(): Promise<void> {
    const failures: GpuRendererInitializationFailure[] = [];
    let webGpu: GpuBackend | null = null;

    try {
      webGpu = this.createBackend("webgpu");
      await this.initializeWithTimeout(webGpu, this.canvas);
      this.activateBackend(webGpu, "webgpu");
      return;
    } catch (error) {
      failures.push({ backendName: "webgpu", error });
      this.safeDestroyBackend(webGpu);
    }

    let fallbackCanvas: HTMLCanvasElement;
    try {
      const oldCanvas = this.canvas;
      fallbackCanvas = this.createCanvasAndValidate("webgl2", oldCanvas);
      this.setCanvas(fallbackCanvas, oldCanvas);
    } catch (error) {
      failures.push({ backendName: "webgl2", error });
      this.initializationError = new GpuRendererInitializationError(failures);
      this.updateStatus("error", "webgl2");
      throw this.initializationError;
    }

    let webGl2: GpuBackend | null = null;
    try {
      webGl2 = this.createBackend("webgl2");
      await webGl2.initialize(fallbackCanvas);
      this.activateBackend(webGl2, "webgl2");
    } catch (error) {
      failures.push({ backendName: "webgl2", error });
      this.safeDestroyBackend(webGl2);
      this.initializationError = new GpuRendererInitializationError(failures);
      this.updateStatus("error", "webgl2");
      throw this.initializationError;
    }
  }

  private createBackend(name: GpuBackendName): GpuBackend {
    return name === "webgpu" ? new WebGpuBackend() : new WebGl2Backend();
  }

  private handleRuntimeFailure(error: unknown): void {
    const backendName = this.activeBackendName;
    this.updateStatus("error", backendName);
    if (backendName === "webgpu") {
      this.startWebGlFallback(error);
      return;
    }

    const failedBackend = this.backend;
    this.backend = null;
    this.safeDestroyBackend(failedBackend);
    this.activeBackendName = null;
    this.initializationError = new GpuRendererInitializationError([
      { backendName: "webgl2", error },
    ]);
  }

  private startWebGlFallback(webGpuError: unknown): void {
    if (
      this.destroyed ||
      this.fallbackInitialization !== null ||
      this.backend === null
    ) {
      return;
    }

    const failedBackend = this.backend;
    this.backend = null;
    this.activeBackendName = null;
    this.safeDestroyBackend(failedBackend);
    this.fallbackInitialization = this.initializeWebGlFallback(
      webGpuError,
    ).finally(() => {
      this.fallbackInitialization = null;
    });
  }

  private async initializeWebGlFallback(webGpuError: unknown): Promise<void> {
    let webGl2: GpuBackend | null = null;

    try {
      const oldCanvas = this.canvas;
      const replacement = this.createCanvasAndValidate("webgl2", oldCanvas);
      this.setCanvas(replacement, oldCanvas);
      webGl2 = this.createBackend("webgl2");
      await webGl2.initialize(replacement);
      this.activateBackend(webGl2, "webgl2");
    } catch (error) {
      this.safeDestroyBackend(webGl2);
      if (this.destroyed) {
        return;
      }
      this.initializationError = new GpuRendererInitializationError([
        { backendName: "webgpu", error: webGpuError },
        { backendName: "webgl2", error },
      ]);
      this.updateStatus("error", "webgl2");
    }
  }

  private async initializeWithTimeout(
    backend: GpuBackend,
    canvas: HTMLCanvasElement,
  ): Promise<void> {
    let timeoutId: number | null = null;
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(() => {
        reject(
          new Error(
            `WebGPU initialization exceeded ${WEBGPU_INITIALIZATION_TIMEOUT_MS}ms`,
          ),
        );
      }, WEBGPU_INITIALIZATION_TIMEOUT_MS);
    });

    try {
      await Promise.race([backend.initialize(canvas), timeout]);
    } finally {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    }
  }

  private activateBackend(backend: GpuBackend, name: GpuBackendName): void {
    if (this.destroyed) {
      this.safeDestroyBackend(backend);
      throw new Error("GPU renderer was destroyed during initialization.");
    }

    this.backend = backend;
    this.activeBackendName = name;
    if (this.size !== null) {
      backend.resize(this.size.cssWidth, this.size.cssHeight, this.size.dpr);
    }
    this.updateStatus("ready", name);
  }

  private createCanvasAndValidate(
    backendName: GpuBackendName,
    oldCanvas: HTMLCanvasElement | null,
  ): HTMLCanvasElement {
    const canvas = this.createCanvas(backendName);
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError(
        `createCanvas must return an HTMLCanvasElement for ${backendName}.`,
      );
    }

    if (oldCanvas !== null) {
      canvas.className = oldCanvas.className;
      canvas.setAttribute("style", oldCanvas.getAttribute("style") ?? "");
    }
    return canvas;
  }

  private setCanvas(
    canvas: HTMLCanvasElement,
    oldCanvas: HTMLCanvasElement,
  ): void {
    if (canvas === oldCanvas) {
      throw new Error("The WebGL2 fallback requires a fresh canvas.");
    }

    if (this.replaceCanvas !== undefined) {
      this.replaceCanvas(oldCanvas, canvas);
    } else {
      oldCanvas.replaceWith(canvas);
    }
    this.canvas = canvas;
    this.updateStatus("initializing", "webgl2");

    for (const listener of this.replacementListeners) {
      listener(canvas, oldCanvas);
    }

    delete oldCanvas.dataset.rendererStatus;
    delete oldCanvas.dataset.rendererBackend;
    this.startResizeObserver();
  }

  private startResizeObserver(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (!this.observeResize || this.destroyed) {
      return;
    }

    const target = this.resizeTarget ?? this.canvas;
    if (target === undefined || typeof ResizeObserver === "undefined") {
      return;
    }

    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry === undefined) {
        return;
      }
      const { width, height } = entry.contentRect;
      this.resize(width, height, window.devicePixelRatio || 1);
    });
    this.resizeObserver.observe(target);
  }

  private updateStatus(
    status: GpuRendererStatus,
    backendName: GpuBackendName | null,
  ): void {
    this.currentStatus = status;
    this.canvas.dataset.rendererStatus = status;
    if (backendName === null) {
      delete this.canvas.dataset.rendererBackend;
    } else {
      this.canvas.dataset.rendererBackend = backendName;
    }
  }

  private safeDestroyBackend(backend: GpuBackend | null): void {
    try {
      backend?.destroy();
    } catch {
      // Cleanup after a failed initialization must not hide the GPU error.
    }
  }
}
