import { animate } from "motion";
import { Container, Graphics } from "pixi.js";

import { engine } from "@app/getEngine";
import { GameController } from "@core/game/GameController";
import { MapGenerator } from "@core/game/MapGenerator";
import { IconButton } from "@rendering/components/IconButton";
import type { MapGrid } from "@core/game/models/MapGrid";
import { FlatButton } from "@rendering/components/FlatButton";
import { Footer } from "@rendering/components/Footer";
import { Label } from "@rendering/components/Label";
import { Panel } from "@rendering/components/Panel";
import { SettingsPopup } from "@rendering/popups/SettingsPopup";
import { PixiMapRenderer as MapRenderer } from "@rendering/pixi/PixiMapRenderer";
import {
  controlHeight,
  isCompact,
  isMobile,
  pageMargin,
  UI,
} from "@rendering/ui/theme";

import { MetroBuildingScreen } from "./MetroBuildingScreen";

const MAX_SEED = 999;
type VisualizationMode = "DEFAULT" | "RESIDENTIAL" | "OFFICE" | "BOTH";

export class MapPickerScreen extends Container {
  public static assetBundles = ["main"];

  private readonly backdrop = new Graphics();
  private readonly toolbar = new Panel({ color: UI.surface, alpha: 0.98 });
  private readonly title = new Label({
    text: "MetroMap",
    style: { fontSize: 38, fill: UI.text, fontWeight: "700" },
  });
  private readonly subtitle = new Label({
    text: "Generate a city. Build a better way through it.",
    style: { fontSize: 15, fill: UI.textMuted },
  });
  private readonly seedLabel = new Label({
    text: "MAP SEED",
    style: { fontSize: 11, fill: UI.textMuted, fontWeight: "700" },
  });
  private readonly seedValue = new Label({
    text: "000",
    style: {
      fontSize: 25,
      fill: UI.text,
      fontFamily: "monospace",
      fontWeight: "700",
    },
  });
  private readonly mapType = new Label({
    text: "",
    style: { fontSize: 12, fill: UI.primary, fontWeight: "700" },
  });
  private readonly decrement = this.button("−", 44, UI.surfaceRaised, 22);
  private readonly increment = this.button("+", 44, UI.surfaceRaised, 22);
  private readonly random = this.button("Shuffle", 92, UI.violet, 15);
  private readonly generate = this.button("Generate", 106, UI.primaryDark, 15);
  private readonly settings = new IconButton({
    icon: "settings",
    label: "Open settings",
    width: 46,
    height: 46,
    backgroundColor: UI.surfaceRaised,
  });
  private readonly start = this.button("Start building", 190, UI.success, 18);
  private readonly modeButtons = {
    DEFAULT: this.button("City", 76, 0x52647c, 13),
    RESIDENTIAL: this.button("Homes", 86, 0x138a68, 13),
    OFFICE: this.button("Offices", 84, 0xc24176, 13),
    BOTH: this.button("Layers", 76, UI.violet, 13),
  };
  private readonly mapFrame = new Panel({ color: 0x0b1628, alpha: 1 });
  private readonly mapContainer = new Container();
  private readonly mapBackground = new Graphics();
  private readonly mapRenderer = new MapRenderer();
  private readonly footer = new Footer();
  private currentSeed = 0;
  private currentMap: MapGrid | null = null;
  private viewportWidth = 1440;
  private viewportHeight = 900;

  constructor() {
    super();
    this.addChild(this.backdrop, this.mapFrame, this.mapContainer);
    this.mapContainer.addChild(this.mapBackground, this.mapRenderer);
    this.addChild(this.toolbar);
    this.addChild(
      this.title,
      this.subtitle,
      this.seedLabel,
      this.seedValue,
      this.mapType,
      this.decrement,
      this.increment,
      this.random,
      this.generate,
      this.settings,
      this.start,
      this.modeButtons.DEFAULT,
      this.modeButtons.RESIDENTIAL,
      this.modeButtons.OFFICE,
      this.modeButtons.BOTH,
      this.footer,
    );

    this.decrement.onPress.connect(() => this.adjustSeed(-1));
    this.increment.onPress.connect(() => this.adjustSeed(1));
    this.random.onPress.connect(() => this.randomizeSeed());
    this.generate.onPress.connect(() => this.generateMap());
    this.settings.onPress.connect(() =>
      engine().navigation.presentPopup(SettingsPopup),
    );
    this.start.onPress.connect(() => void this.startMetroBuilding());
    for (const [mode, button] of Object.entries(this.modeButtons)) {
      button.onPress.connect(() =>
        this.setVisualizationMode(mode as VisualizationMode),
      );
    }
    this.generateMap();
    this.setVisualizationMode("DEFAULT");
  }

  private button(text: string, width: number, color: number, fontSize: number) {
    return new FlatButton({
      text,
      width,
      height: 44,
      fontSize,
      backgroundColor: color,
      borderRadius: 12,
      borderColor: 0xffffff,
      borderWidth: 1,
    });
  }

  private adjustSeed(delta: number): void {
    this.currentSeed =
      (this.currentSeed + delta + MAX_SEED + 1) % (MAX_SEED + 1);
    this.seedValue.text = this.formatSeed(this.currentSeed);
  }

  private randomizeSeed(): void {
    this.currentSeed = Math.floor(Math.random() * (MAX_SEED + 1));
    this.seedValue.text = this.formatSeed(this.currentSeed);
    this.generateMap();
  }

  private generateMap(): void {
    this.currentMap = new MapGenerator(this.currentSeed).generate();
    this.mapRenderer.renderMap(this.currentMap);
    this.mapType.text = `${this.currentMap.mapType.toUpperCase()} · ${this.currentMap.width}×${this.currentMap.height}`;
    this.drawMapBackground();
    this.layoutMap();
  }

  private setVisualizationMode(mode: VisualizationMode): void {
    this.mapRenderer.setVisualizationMode(mode);
    for (const [key, button] of Object.entries(this.modeButtons)) {
      const active = key === mode;
      button.alpha = active ? 1 : 0.52;
    }
  }

  private async startMetroBuilding(): Promise<void> {
    if (!this.currentMap) return;
    const controller = GameController.createNew(
      this.currentSeed,
      this.currentMap,
      {
        audio: engine().audio,
      },
    );
    const factory = Object.assign(
      () => {
        const screen = new MetroBuildingScreen();
        screen.setController(controller);
        return screen;
      },
      { assetBundles: MetroBuildingScreen.assetBundles },
    );
    await engine().navigation.showScreen(factory);
  }

  private drawMapBackground(): void {
    const width = this.mapRenderer.getMapWidth();
    const height = this.mapRenderer.getMapHeight();
    this.mapBackground.clear();
    this.mapBackground.roundRect(-6, -6, width + 12, height + 12, 10);
    this.mapBackground.fill({ color: 0x050b14 });
  }

  private layoutMap(): void {
    if (!this.viewportWidth) return;
    const compact = isCompact(this.viewportWidth);
    const margin = pageMargin(this.viewportWidth);
    const top = compact ? 264 : 202;
    const bottom = compact ? 176 : 58;
    const availableWidth = this.viewportWidth - margin * 2 - 20;
    const availableHeight = Math.max(150, this.viewportHeight - top - bottom);
    const scale = Math.min(
      availableWidth / this.mapRenderer.getMapWidth(),
      availableHeight / this.mapRenderer.getMapHeight(),
      compact ? 1 : 1.45,
    );
    this.mapContainer.scale.set(scale);
    this.mapContainer.position.set(
      this.viewportWidth / 2 - (this.mapRenderer.getMapWidth() * scale) / 2,
      top + (availableHeight - this.mapRenderer.getMapHeight() * scale) / 2,
    );
    this.mapFrame.setSize(
      this.mapRenderer.getMapWidth() * scale + 20,
      this.mapRenderer.getMapHeight() * scale + 20,
    );
    this.mapFrame.position.set(
      this.mapContainer.x - 10,
      this.mapContainer.y - 10,
    );
  }

  private formatSeed(seed: number): string {
    return seed.toString().padStart(3, "0");
  }

  public prepare(): void {
    this.seedValue.text = this.formatSeed(this.currentSeed);
  }

  public resize(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
    const compact = isCompact(width);
    const mobile = isMobile(width);
    const margin = pageMargin(width);
    const buttonH = controlHeight(width);

    this.backdrop.clear();
    this.backdrop.rect(0, 0, width, height);
    this.backdrop.fill({ color: UI.background });
    this.backdrop.circle(width * 0.86, 0, Math.max(width, height) * 0.52);
    this.backdrop.fill({ color: 0x18345a, alpha: 0.23 });

    this.title.position.set(margin, margin + 3);
    this.title.anchor.set(0, 0);
    this.title.style.fontSize = mobile ? 29 : 38;
    this.settings.position.set(
      width - margin - 24,
      margin + (mobile ? 22 : 24),
    );
    this.subtitle.position.set(margin, margin + (mobile ? 36 : 45));
    this.subtitle.anchor.set(0, 0);
    this.subtitle.visible = !mobile;

    this.toolbar.position.set(margin, compact ? 72 : 94);
    this.toolbar.setSize(width - margin * 2, compact ? 168 : 84);

    if (compact) {
      this.seedLabel.anchor.set(0, 0.5);
      this.seedLabel.position.set(margin + 14, 91);
      this.seedValue.position.set(margin + 98, 91);
      this.seedValue.anchor.set(0.5);
      this.decrement.position.set(margin + 158, 91);
      this.increment.position.set(margin + 210, 91);
      this.random.position.set(width - margin - 111, 91);
      this.generate.position.set(width - margin - 59, 141);
      this.random.width = 104;
      this.generate.width = 118;
      this.random.position.x = width - margin - 59;
      this.random.position.y = 141;
      this.generate.position.x = margin + 59;

      const modeWidth = (width - margin * 2 - 20) / 4;
      const modes = Object.values(this.modeButtons);
      modes.forEach((button, index) => {
        button.height = buttonH;
        button.width = modeWidth;
        button.position.set(margin + modeWidth / 2 + index * modeWidth, 191);
      });
      this.mapType.position.set(width / 2, 240);
      this.start.position.set(width / 2, height - 72);
      this.start.width = width - margin * 2;
    } else {
      this.seedLabel.anchor.set(0, 0.5);
      this.seedLabel.position.set(margin + 18, 136);
      this.seedValue.anchor.set(0.5);
      this.seedValue.position.set(margin + 124, 136);
      this.decrement.position.set(margin + 192, 136);
      this.increment.position.set(margin + 244, 136);
      this.random.position.set(margin + 330, 136);
      this.generate.position.set(margin + 438, 136);

      let modeX = margin + 610;
      Object.values(this.modeButtons).forEach((button) => {
        button.height = buttonH;
        button.position.set(modeX, 136);
        modeX += button.width + 8;
      });
      this.mapType.position.set(width / 2, 190);
      this.start.position.set(width - margin - 100, height - 24);
      this.start.width = 190;
      this.start.height = 44;
      this.start.position.y = height - 36;
    }
    this.layoutMap();
    this.footer.resize(width, height);
  }

  public async show(): Promise<void> {
    const content = [
      this.title,
      this.subtitle,
      this.toolbar,
      this.mapFrame,
      this.mapContainer,
    ];
    for (const element of content) element.alpha = 0;
    await animate(content, { alpha: 1 }, { duration: 0.35, ease: "easeOut" });
  }

  public async hide(): Promise<void> {
    this.alpha = 0;
  }

  public getCurrentMap(): MapGrid | null {
    return this.currentMap;
  }

  public getSeed(): number {
    return this.currentSeed;
  }
}
