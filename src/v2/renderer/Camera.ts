import type { Vector2 } from "../../core";

import type { CameraState } from "./types";

export class Camera {
  private state: CameraState = {
    centerX: 0,
    centerY: 0,
    zoom: 1,
    viewportWidth: 1,
    viewportHeight: 1,
    worldWidth: 1,
    worldHeight: 1,
  };

  public fit(
    worldWidth: number,
    worldHeight: number,
    viewportWidth = this.state.viewportWidth,
    viewportHeight = this.state.viewportHeight,
    padding = 0,
  ): CameraState {
    const width = Math.max(1, viewportWidth);
    const height = Math.max(1, viewportHeight);
    const availableWidth = Math.max(1, width - padding * 2);
    const availableHeight = Math.max(1, height - padding * 2);
    this.state = {
      centerX: Math.max(1, worldWidth) / 2,
      centerY: Math.max(1, worldHeight) / 2,
      zoom: Math.min(
        availableWidth / Math.max(1, worldWidth),
        availableHeight / Math.max(1, worldHeight),
      ),
      viewportWidth: width,
      viewportHeight: height,
      worldWidth: Math.max(1, worldWidth),
      worldHeight: Math.max(1, worldHeight),
    };
    return this.getState();
  }

  public resize(viewportWidth: number, viewportHeight: number): CameraState {
    this.state = {
      ...this.state,
      viewportWidth: Math.max(1, viewportWidth),
      viewportHeight: Math.max(1, viewportHeight),
    };
    return this.getState();
  }

  public setWorldSize(worldWidth: number, worldHeight: number): CameraState {
    return this.fit(
      worldWidth,
      worldHeight,
      this.state.viewportWidth,
      this.state.viewportHeight,
    );
  }

  public screenToWorld(screen: Vector2): Vector2;
  public screenToWorld(screenX: number, screenY: number): Vector2;
  public screenToWorld(screenOrX: Vector2 | number, screenY?: number): Vector2 {
    const screenX = typeof screenOrX === "number" ? screenOrX : screenOrX.x;
    const y = typeof screenOrX === "number" ? (screenY ?? 0) : screenOrX.y;
    return {
      x:
        this.state.centerX +
        (screenX - this.state.viewportWidth / 2) / this.state.zoom,
      y:
        this.state.centerY +
        (y - this.state.viewportHeight / 2) / this.state.zoom,
    };
  }

  public worldToScreen(world: Vector2): Vector2;
  public worldToScreen(worldX: number, worldY: number): Vector2;
  public worldToScreen(worldOrX: Vector2 | number, worldY?: number): Vector2 {
    const x = typeof worldOrX === "number" ? worldOrX : worldOrX.x;
    const y = typeof worldOrX === "number" ? (worldY ?? 0) : worldOrX.y;
    return {
      x:
        (x - this.state.centerX) * this.state.zoom +
        this.state.viewportWidth / 2,
      y:
        (y - this.state.centerY) * this.state.zoom +
        this.state.viewportHeight / 2,
    };
  }

  public panBy(delta: Vector2): CameraState;
  public panBy(deltaX: number, deltaY: number): CameraState;
  public panBy(deltaOrX: Vector2 | number, deltaY?: number): CameraState {
    const deltaX = typeof deltaOrX === "number" ? deltaOrX : deltaOrX.x;
    const y = typeof deltaOrX === "number" ? (deltaY ?? 0) : deltaOrX.y;
    this.state.centerX -= deltaX / this.state.zoom;
    this.state.centerY -= y / this.state.zoom;
    return this.getState();
  }

  public panByScreen(deltaX: number, deltaY: number): CameraState {
    return this.panBy(deltaX, deltaY);
  }

  public zoomAt(screen: Vector2, factor: number): CameraState;
  public zoomAt(screenX: number, screenY: number, factor: number): CameraState;
  public zoomAt(
    screenOrX: Vector2 | number,
    screenYOrFactor: number,
    factor?: number,
  ): CameraState {
    const point =
      typeof screenOrX === "number"
        ? { x: screenOrX, y: screenYOrFactor }
        : screenOrX;
    const zoomFactor =
      typeof screenOrX === "number" ? (factor ?? 1) : screenYOrFactor;
    const before = this.screenToWorld(point);
    this.state.zoom = Math.max(
      0.05,
      Math.min(20, this.state.zoom * zoomFactor),
    );
    const after = this.screenToWorld(point);
    this.state.centerX += before.x - after.x;
    this.state.centerY += before.y - after.y;
    return this.getState();
  }

  public getState(): CameraState {
    return { ...this.state };
  }
}
