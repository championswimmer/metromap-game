import type { Vector2 } from "@core/interfaces/types";

export interface ViewportMetrics {
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  resolution: number;
}

export type ViewportListener = (metrics: Readonly<ViewportMetrics>) => void;

export class Viewport {
  private metrics: ViewportMetrics = {
    width: 0,
    height: 0,
    cssWidth: 0,
    cssHeight: 0,
    resolution: 1,
  };
  private readonly listeners = new Set<ViewportListener>();

  public resize(metrics: ViewportMetrics): void {
    this.metrics = { ...metrics };
    this.notify();
  }

  public getMetrics(): Readonly<ViewportMetrics> {
    return this.metrics;
  }

  public subscribe(listener: ViewportListener): () => void {
    this.listeners.add(listener);
    listener(this.metrics);
    return () => this.listeners.delete(listener);
  }

  public clear(): void {
    this.listeners.clear();
  }

  public toNormalized(position: Vector2): Vector2 {
    const { width, height } = this.metrics;
    return {
      x: width > 0 ? position.x / width : 0,
      y: height > 0 ? position.y / height : 0,
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.metrics);
    }
  }
}
