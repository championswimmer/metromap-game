import type { FederatedPointerEvent, Container } from "pixi.js";

import type {
  IInputHandler,
  InputCallback,
  InputEvent,
} from "@core/interfaces/IInputHandler";

export class PixiInputHandler implements IInputHandler {
  private readonly subscribers = new Set<InputCallback>();
  private enabled = false;

  constructor(private readonly target: Container) {}

  public subscribe(callback: InputCallback): () => void {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  public enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    this.target.eventMode = "static";
    this.target.on("pointerdown", this.onPointerDown);
    this.target.on("pointermove", this.onPointerMove);
    this.target.on("pointerup", this.onPointerUp);
    this.target.on("pointerupoutside", this.onPointerUp);
    this.target.on("pointertap", this.onPointerTap);
  }

  public disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.target.off("pointerdown", this.onPointerDown);
    this.target.off("pointermove", this.onPointerMove);
    this.target.off("pointerup", this.onPointerUp);
    this.target.off("pointerupoutside", this.onPointerUp);
    this.target.off("pointertap", this.onPointerTap);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public clearSubscribers(): void {
    this.subscribers.clear();
  }

  public dispose(): void {
    this.disable();
    this.clearSubscribers();
  }

  private readonly onPointerDown = (event: FederatedPointerEvent): void => {
    this.emit(this.toEvent("pointerdown", event));
  };

  private readonly onPointerMove = (event: FederatedPointerEvent): void => {
    this.emit(this.toEvent("pointermove", event));
  };

  private readonly onPointerUp = (event: FederatedPointerEvent): void => {
    this.emit(this.toEvent("pointerup", event));
  };

  private readonly onPointerTap = (event: FederatedPointerEvent): void => {
    this.emit(this.toEvent("click", event));
  };

  private toEvent(
    type: "click" | "pointerdown" | "pointermove" | "pointerup",
    event: FederatedPointerEvent,
  ): InputEvent {
    return {
      type,
      position: { x: event.globalX, y: event.globalY },
      pointerId: event.pointerId,
      button: event.button,
      primary: event.isPrimary,
      shift: event.shiftKey,
      ctrl: event.ctrlKey,
      alt: event.altKey,
    };
  }

  private emit(event: InputEvent): void {
    for (const subscriber of this.subscribers) {
      subscriber(event);
    }
  }
}
