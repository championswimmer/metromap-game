import { animate } from "motion";
import { BlurFilter, Container, Sprite, Texture } from "pixi.js";

import { engine } from "@app/getEngine";
import { FlatButton } from "@rendering/components/FlatButton";
import { Label } from "@rendering/components/Label";
import { Panel } from "@rendering/components/Panel";
import { isMobile, UI } from "@rendering/ui/theme";

import { SettingsPopup } from "./SettingsPopup";

export class PausePopup extends Container {
  private readonly bg = new Sprite(Texture.WHITE);
  private readonly panel = new Container();
  private readonly panelBase = new Panel({
    color: UI.surface,
    borderColor: UI.border,
    radius: 22,
  });
  private readonly title = new Label({
    text: "Taking a breather",
    style: { fill: UI.text, fontSize: 30, fontWeight: "700" },
  });
  private readonly subtitle = new Label({
    text: "The city will be right here when you're ready.",
    style: { fill: UI.textMuted, fontSize: 15 },
  });
  private readonly resumeButton = new FlatButton({
    text: "Resume game",
    width: 280,
    height: 50,
    backgroundColor: UI.success,
  });
  private readonly settings = new FlatButton({
    text: "Settings",
    width: 280,
    height: 48,
    backgroundColor: UI.surfaceRaised,
    borderColor: UI.border,
    borderWidth: 1,
  });

  constructor() {
    super();
    this.bg.tint = UI.background;
    this.bg.eventMode = "static";
    this.bg.on("pointertap", () => engine().navigation.dismissPopup());
    this.addChild(this.bg, this.panel);
    this.panel.addChild(
      this.panelBase,
      this.title,
      this.subtitle,
      this.resumeButton,
    );
    this.panel.addChild(this.settings);
    this.panelBase.position.set(-180, -156);
    this.resumeButton.position.set(0, 62);
    this.settings.position.set(0, 122);
    this.title.y = -70;
    this.subtitle.y = -25;
    this.resumeButton.onPress.connect(() => engine().navigation.dismissPopup());
    this.settings.onPress.connect(() =>
      engine().navigation.presentPopup(SettingsPopup),
    );
  }

  public resize(width: number, height: number): void {
    const mobile = isMobile(width);
    const panelWidth = Math.min(mobile ? width - 24 : 400, width - 24);
    const panelHeight = 320;
    this.bg.width = width;
    this.bg.height = height;
    this.panel.position.set(width / 2, height / 2);
    this.panelBase.setSize(panelWidth, panelHeight);
    this.panelBase.position.set(-panelWidth / 2, -panelHeight / 2);
    this.title.style.fontSize = mobile ? 26 : 30;
    this.resumeButton.width = panelWidth - 48;
    this.settings.width = panelWidth - 48;
  }

  public async show(): Promise<void> {
    const screen = engine().navigation.currentScreen;
    if (screen) screen.filters = [new BlurFilter({ strength: 7 })];
    this.bg.alpha = 0;
    this.panel.alpha = 0;
    this.panel.y -= 24;
    animate(this.bg, { alpha: 0.82 }, { duration: 0.18 });
    await animate(
      this.panel,
      { alpha: 1, y: this.panel.y + 24 },
      { duration: 0.28, ease: "easeOut" },
    );
  }

  public async hide(): Promise<void> {
    const screen = engine().navigation.currentScreen;
    if (screen) screen.filters = [];
    animate(this.bg, { alpha: 0 }, { duration: 0.15 });
    await animate(
      this.panel,
      { alpha: 0, y: this.panel.y - 18 },
      { duration: 0.18 },
    );
  }
}
