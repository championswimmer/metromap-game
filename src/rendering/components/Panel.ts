import { Graphics } from "pixi.js";

export interface PanelOptions {
  color?: number;
  borderColor?: number;
  radius?: number;
  alpha?: number;
  borderWidth?: number;
}

export class Panel extends Graphics {
  private panelWidth = 0;
  private panelHeight = 0;
  private readonly options: Required<PanelOptions>;

  constructor(options: PanelOptions = {}) {
    super();
    this.options = {
      color: 0x14213d,
      borderColor: 0x2f466d,
      radius: 16,
      alpha: 0.96,
      borderWidth: 1,
      ...options,
    };
  }

  public setSize(width: number, height: number): void {
    this.panelWidth = Math.max(0, width);
    this.panelHeight = Math.max(0, height);
    this.redraw();
  }

  public setColor(color: number, borderColor?: number): void {
    this.options.color = color;
    if (borderColor !== undefined) this.options.borderColor = borderColor;
    this.redraw();
  }

  private redraw(): void {
    this.clear();
    this.roundRect(
      0,
      0,
      this.panelWidth,
      this.panelHeight,
      this.options.radius,
    );
    this.fill({ color: this.options.color, alpha: this.options.alpha });
    if (this.options.borderWidth > 0) {
      this.stroke({
        color: this.options.borderColor,
        width: this.options.borderWidth,
      });
    }
  }
}
