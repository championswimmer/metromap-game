/**
 * Simple flat SVG-style button with press animation
 * No sprite dependencies, just simple Graphics rendering
 */

import { Graphics, Text } from "pixi.js";
import { FancyButton } from "@pixi/ui";

import { engine } from "@app/getEngine";

const defaultButtonOptions = {
  text: "",
  width: 100,
  height: 50,
  fontSize: 20,
  backgroundColor: 0x4a90e2,
  textColor: 0xffffff,
  borderRadius: 8,
  borderColor: 0x000000,
  borderWidth: 0,
};

type FlatButtonOptions = typeof defaultButtonOptions;

/**
 * A simple flat button with press animation
 */
export class FlatButton extends FancyButton {
  constructor(options: Partial<FlatButtonOptions> = {}) {
    const opts = { ...defaultButtonOptions, ...options };

    // Create button background graphics
    // Draw from (0, 0) and let FancyButton handle anchoring
    const buttonGraphics = new Graphics();
    buttonGraphics.roundRect(0, 0, opts.width, opts.height, opts.borderRadius);
    buttonGraphics.fill({ color: opts.backgroundColor });
    if (opts.borderWidth > 0) {
      buttonGraphics.stroke({
        color: opts.borderColor,
        width: opts.borderWidth,
      });
    }

    // Create text
    const buttonText = new Text({
      text: opts.text,
      style: {
        fill: opts.textColor,
        fontSize: opts.fontSize,
        fontFamily: '"Avenir Next", "Segoe UI", Arial, sans-serif',
        fontWeight: "600",
      },
    });

    super({
      defaultView: buttonGraphics,
      text: buttonText,
      anchor: 0.5,
      textOffset: { x: 0, y: 0 },
      defaultTextAnchor: 0.5,
    });

    this.onDown.connect(this.handleDown.bind(this));
    this.onHover.connect(this.handleHover.bind(this));
  }

  private handleHover() {
    engine().audio.playUIHover();
  }

  private handleDown() {
    engine().audio.playUIClick();
  }
}
