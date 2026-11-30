import type { Container } from "pixi.js";

import type { Vector2 } from "@core/interfaces/types";
import type { ViewportMetrics } from "./Viewport";

export interface CameraBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class Camera {
  public zoom = 1;
  public x = 0;
  public y = 0;
  public readonly target: Container;

  private viewportWidth = 0;
  private viewportHeight = 0;
  private worldWidth = 0;
  private worldHeight = 0;

  constructor(target: Container) {
    this.target = target;
    this.apply();
  }

  public resize(metrics: Readonly<ViewportMetrics>): void {
    this.viewportWidth = metrics.width;
    this.viewportHeight = metrics.height;
    this.apply();
  }

  public setWorldSize(width: number, height: number): void {
    this.worldWidth = width;
    this.worldHeight = height;
    this.apply();
  }

  public fit(maxZoom = 1, padding = 0): void {
    if (!this.worldWidth || !this.worldHeight) return;

    this.zoom = Math.min(
      maxZoom,
      Math.max(0, this.viewportWidth - padding * 2) / this.worldWidth,
      Math.max(0, this.viewportHeight - padding * 2) / this.worldHeight,
    );
    this.x = (this.viewportWidth - this.worldWidth * this.zoom) / 2;
    this.y = (this.viewportHeight - this.worldHeight * this.zoom) / 2;
    this.apply();
  }

  public moveTo(center: Vector2): void {
    this.x = this.viewportWidth / 2 - center.x * this.zoom;
    this.y = this.viewportHeight / 2 - center.y * this.zoom;
    this.apply();
  }

  public pan(delta: Vector2): void {
    this.x += delta.x;
    this.y += delta.y;
    this.apply();
  }

  public zoomAt(scale: number, screenPosition: Vector2): void {
    const worldPosition = this.screenToWorld(screenPosition);
    this.zoom *= scale;
    this.x = screenPosition.x - worldPosition.x * this.zoom;
    this.y = screenPosition.y - worldPosition.y * this.zoom;
    this.apply();
  }

  public screenToWorld(position: Vector2): Vector2 {
    return {
      x: (position.x - this.x) / this.zoom,
      y: (position.y - this.y) / this.zoom,
    };
  }

  public worldToScreen(position: Vector2): Vector2 {
    return {
      x: position.x * this.zoom + this.x,
      y: position.y * this.zoom + this.y,
    };
  }

  private apply(): void {
    this.target.position.set(this.x, this.y);
    this.target.scale.set(this.zoom);
  }
}
