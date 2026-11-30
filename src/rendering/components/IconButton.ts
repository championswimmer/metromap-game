import { Container, Graphics } from "pixi.js";
import { FancyButton } from "@pixi/ui";

import { engine } from "@app/getEngine";

export type IconName = "delete" | "pause" | "play" | "settings";

const ICON_SVGS: Record<IconName, string> = {
  delete: `
    <path d="M5 7h14M9 3h6M7 7l1 14h8l1-14M10 11v6M14 11v6"
      fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"
      stroke-linejoin="round" />
  `,
  pause: `
    <rect x="5" y="4" width="5" height="16" rx="1.5" fill="#ffffff" />
    <rect x="14" y="4" width="5" height="16" rx="1.5" fill="#ffffff" />
  `,
  play: `
    <path d="M6 4.5v15L19 12z" fill="#ffffff" />
  `,
  settings: `
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"
      stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" fill="none" />
    <circle cx="12" cy="12" r="5.4" stroke="#ffffff" stroke-width="2.2" fill="none" />
    <circle cx="12" cy="12" r="2.2" fill="#ffffff" />
  `,
};

interface IconButtonOptions {
  icon: IconName;
  label: string;
  width: number;
  height: number;
  backgroundColor: number;
}

export class IconButton extends FancyButton {
  private readonly iconGraphic = new Graphics();
  private readonly background = new Graphics();
  private currentIcon: IconName;
  private readonly buttonWidth: number;
  private readonly buttonHeight: number;
  private readonly buttonColor: number;

  constructor(options: IconButtonOptions) {
    const view = new Container();
    const background = new Graphics();
    const iconGraphic = new Graphics();
    view.addChild(background, iconGraphic);

    super({
      defaultView: view,
      anchor: 0.5,
    });

    this.background = background;
    this.iconGraphic = iconGraphic;
    this.buttonWidth = options.width;
    this.buttonHeight = options.height;
    this.buttonColor = options.backgroundColor;
    this.currentIcon = options.icon;

    this.accessible = true;
    this.accessibleType = "button";
    this.accessibleTitle = options.label;
    this.accessibleHint = options.label;
    this.tabIndex = 0;

    this.draw();
    this.onDown.connect(() => engine().audio.playUIClick());
    this.onHover.connect(() => engine().audio.playUIHover());
  }

  public setIcon(icon: IconName, label: string): void {
    this.currentIcon = icon;
    this.accessibleTitle = label;
    this.accessibleHint = label;
    this.draw();
  }

  private draw(): void {
    this.background
      .clear()
      .roundRect(0, 0, this.buttonWidth, this.buttonHeight, 8)
      .fill(this.buttonColor);
    this.iconGraphic.clear();
    this.iconGraphic.svg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${ICON_SVGS[this.currentIcon]}</svg>`,
    );
    this.iconGraphic.position.set(
      this.buttonWidth / 2 - 12,
      this.buttonHeight / 2 - 12,
    );
  }
}
