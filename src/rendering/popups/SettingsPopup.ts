import { animate } from "motion";
import { BlurFilter, Container, Sprite, Texture } from "pixi.js";

import { engine } from "@app/getEngine";
import { userSettings } from "@app/utils/userSettings";
import { FlatButton } from "@rendering/components/FlatButton";
import { Label } from "@rendering/components/Label";
import { Panel } from "@rendering/components/Panel";
import { VolumeSlider } from "@rendering/components/VolumeSlider";
import { isMobile, UI } from "@rendering/ui/theme";

export class SettingsPopup extends Container {
  private readonly bg = new Sprite(Texture.WHITE);
  private readonly panel = new Container();
  private readonly base = new Panel({ color: UI.surface, radius: 22 });
  private readonly eyebrow = new Label({
    text: "PREFERENCES",
    style: { fill: UI.primary, fontSize: 11, fontWeight: "700" },
  });
  private readonly title = new Label({
    text: "Settings",
    style: { fill: UI.text, fontSize: 30, fontWeight: "700" },
  });
  private readonly helper = new Label({
    text: "Saved automatically on this device.",
    style: { fill: UI.textMuted, fontSize: 13 },
  });
  private readonly version = new Label({
    text: `VERSION ${APP_VERSION}`,
    style: { fill: UI.textMuted, fontSize: 10 },
  });
  private readonly done = new FlatButton({
    text: "Done",
    width: 286,
    height: 50,
    backgroundColor: UI.primaryDark,
  });
  private readonly slider = new VolumeSlider("Master volume");

  constructor() {
    super();
    this.bg.tint = UI.background;
    this.bg.eventMode = "static";
    this.bg.on("pointertap", () => engine().navigation.dismissPopup());
    this.addChild(this.bg, this.panel);
    this.panel.addChild(
      this.base,
      this.eyebrow,
      this.title,
      this.helper,
      this.slider,
      this.done,
      this.version,
    );
    this.slider.onUpdate.connect((value) =>
      userSettings.setMasterVolume(value / 100),
    );
    this.done.onPress.connect(() => engine().navigation.dismissPopup());
    this.eyebrow.y = -112;
    this.title.y = -78;
    this.helper.y = -44;
    this.slider.position.set(-140, 12);
    this.done.position.set(0, 92);
    this.version.y = 135;
  }

  public prepare(): void {
    this.slider.value = userSettings.getMasterVolume() * 100;
  }

  public resize(width: number, height: number): void {
    const mobile = isMobile(width);
    const panelWidth = Math.min(mobile ? width - 24 : 390, width - 24);
    this.bg.width = width;
    this.bg.height = height;
    this.panel.position.set(width / 2, height / 2);
    this.base.setSize(panelWidth, 330);
    this.base.position.set(-panelWidth / 2, -165);
    this.done.width = panelWidth - 52;
  }

  public async show(): Promise<void> {
    const screen = engine().navigation.currentScreen;
    if (screen) screen.filters = [new BlurFilter({ strength: 7 })];
    this.bg.alpha = 0;
    this.panel.alpha = 0;
    this.panel.scale.set(1);
    animate(this.bg, { alpha: 0.82 }, { duration: 0.18 });
    await animate(
      this.panel,
      { alpha: 1 },
      { duration: 0.24, ease: "easeOut" },
    );
  }

  public async hide(): Promise<void> {
    const screen = engine().navigation.currentScreen;
    if (screen) screen.filters = [];
    animate(this.bg, { alpha: 0 }, { duration: 0.15 });
    await animate(this.panel, { alpha: 0 }, { duration: 0.15 });
  }
}
