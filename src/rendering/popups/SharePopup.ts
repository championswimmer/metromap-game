import { animate } from "motion";
import { Assets, BlurFilter, Container, Sprite, Text, Texture } from "pixi.js";

import { engine } from "@app/getEngine";
import { FlatButton } from "@rendering/components/FlatButton";
import { Label } from "@rendering/components/Label";
import { Panel } from "@rendering/components/Panel";
import { isMobile, UI } from "@rendering/ui/theme";

let currentShareText = "";
let currentBase64Image = "";

export function setShareDataForPopup(
  base64Image: string,
  statsMessage: string,
): void {
  currentBase64Image = base64Image;
  currentShareText = statsMessage;
}

export class SharePopup extends Container {
  private readonly bg = new Sprite(Texture.WHITE);
  private readonly panel = new Container();
  private readonly base = new Panel({ color: UI.surface, radius: 22 });
  private readonly eyebrow = new Label({
    text: "YOUR METRO NETWORK",
    style: { fill: UI.primary, fontSize: 11, fontWeight: "700" },
  });
  private readonly title = new Label({
    text: "Share your city",
    style: { fill: UI.text, fontSize: 32, fontWeight: "700" },
  });
  private readonly stats = new Text({
    text: currentShareText,
    style: {
      fill: UI.textMuted,
      fontSize: 14,
      align: "center",
      fontFamily: "Arial, sans-serif",
      wordWrap: true,
      wordWrapWidth: 520,
    },
  });
  private readonly mapSprite = new Sprite();
  private readonly mapPlaceholder = new Panel({
    color: 0x0b1628,
    radius: 14,
  });
  private readonly close = new FlatButton({
    text: "Close",
    width: 132,
    height: 46,
    backgroundColor: UI.surfaceRaised,
    borderColor: UI.border,
    borderWidth: 1,
  });
  private readonly twitter = new FlatButton({
    text: "Post to X",
    width: 130,
    height: 46,
    backgroundColor: 0x111827,
  });
  private readonly threads = new FlatButton({
    text: "Threads",
    width: 130,
    height: 46,
    backgroundColor: 0x27272a,
  });
  private readonly linkedin = new FlatButton({
    text: "LinkedIn",
    width: 130,
    height: 46,
    backgroundColor: 0x0a66c2,
  });
  private readonly nativeShare = new FlatButton({
    text: "Share image",
    width: 130,
    height: 46,
    backgroundColor: UI.success,
  });
  private shareText = "";
  private base64Image = "";
  private panelWidth = 640;
  private panelHeight = 650;

  constructor() {
    super();
    this.bg.tint = UI.background;
    this.addChild(this.bg, this.panel);
    this.panel.addChild(
      this.base,
      this.eyebrow,
      this.title,
      this.stats,
      this.mapPlaceholder,
      this.mapSprite,
      this.twitter,
      this.threads,
      this.linkedin,
      this.nativeShare,
      this.close,
    );
    this.stats.anchor.set(0.5);
    this.mapSprite.anchor.set(0.5);
    this.twitter.onPress.connect(() => this.shareToX());
    this.threads.onPress.connect(() => this.shareToThreads());
    this.linkedin.onPress.connect(() => this.shareToLinkedIn());
    this.nativeShare.onPress.connect(() => void this.shareNative());
    this.close.onPress.connect(() => engine().navigation.dismissPopup());
    this.setData(currentBase64Image, currentShareText);
  }

  public setData(base64Image: string, statsMessage: string): void {
    this.shareText = statsMessage;
    this.base64Image = base64Image;
    this.stats.text = statsMessage;
    if (base64Image) {
      void Assets.load(base64Image).then((texture: Texture) => {
        this.mapSprite.texture = texture;
        this.layoutContent();
      });
    }
    if (!navigator.canShare) this.nativeShare.text = "Download image";
  }

  private layoutContent(): void {
    this.eyebrow.y = -this.panelHeight / 2 + 28;
    this.title.y = -this.panelHeight / 2 + 62;
    this.stats.y = -this.panelHeight / 2 + 105;
    this.stats.style.wordWrapWidth = this.panelWidth - 54;
    this.mapPlaceholder.setSize(
      this.panelWidth - 48,
      Math.min(270, this.panelHeight - 330),
    );
    this.mapPlaceholder.position.set(
      -this.panelWidth / 2 + 24,
      -this.panelHeight / 2 + 154,
    );
    if (this.mapSprite.texture !== Texture.EMPTY) {
      const maxWidth = this.panelWidth - 72;
      const maxHeight = Math.min(246, this.panelHeight - 354);
      this.mapSprite.scale.set(
        Math.min(
          maxWidth / this.mapSprite.texture.width,
          maxHeight / this.mapSprite.texture.height,
          1,
        ),
      );
      this.mapSprite.position.set(
        0,
        this.mapPlaceholder.y + this.mapPlaceholder.height / 2,
      );
    }
    const compact = this.panelWidth < 500;
    const buttons = [
      this.twitter,
      this.threads,
      this.linkedin,
      this.nativeShare,
    ];
    const buttonWidth = compact ? (this.panelWidth - 60) / 2 : 130;
    const actionsY = this.mapPlaceholder.y + this.mapPlaceholder.height + 26;
    buttons.forEach((button, index) => {
      button.width = buttonWidth;
      const column = compact ? index % 2 : index;
      const row = compact ? Math.floor(index / 2) : 0;
      button.position.set(
        compact
          ? -buttonWidth / 2 - 6 + column * (buttonWidth + 12)
          : -210 + index * 140,
        actionsY + row * 54,
      );
    });
    this.close.position.set(0, actionsY + (compact ? 114 : 64));
  }

  private shareToX(): void {
    window.open(
      `https://x.com/intent/tweet?text=${encodeURIComponent(this.shareText)}`,
      "_blank",
    );
  }

  private shareToThreads(): void {
    window.open(
      `https://www.threads.net/intent/post?text=${encodeURIComponent(this.shareText)}`,
      "_blank",
    );
  }

  private shareToLinkedIn(): void {
    window.open(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(window.location.href)}`,
      "_blank",
    );
  }

  private async shareNative(): Promise<void> {
    if (!this.base64Image) return;
    try {
      const response = await fetch(this.base64Image);
      const blob = await response.blob();
      const file = new File([blob], "metromap-city.png", {
        type: "image/png",
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: "MetroMap.io City",
          text: this.shareText,
          files: [file],
        });
      } else {
        const link = document.createElement("a");
        link.href = this.base64Image;
        link.download = "metromap-city.png";
        link.click();
      }
    } catch (error) {
      console.error("Failed to share", error);
    }
  }

  public resize(width: number, height: number): void {
    const mobile = isMobile(width);
    this.panelWidth = Math.min(mobile ? width - 24 : 640, width - 24);
    this.panelHeight = Math.min(mobile ? 700 : 610, height - 28);
    this.bg.width = width;
    this.bg.height = height;
    this.panel.position.set(width / 2, height / 2);
    this.base.setSize(this.panelWidth, this.panelHeight);
    this.base.position.set(-this.panelWidth / 2, -this.panelHeight / 2);
    this.layoutContent();
  }

  public async show(): Promise<void> {
    const screen = engine().navigation.currentScreen;
    if (screen) screen.filters = [new BlurFilter({ strength: 7 })];
    this.bg.alpha = 0;
    this.panel.alpha = 0;
    animate(this.bg, { alpha: 0.84 }, { duration: 0.18 });
    await animate(this.panel, { alpha: 1 }, { duration: 0.24 });
  }

  public async hide(): Promise<void> {
    const screen = engine().navigation.currentScreen;
    if (screen) screen.filters = [];
    animate(this.bg, { alpha: 0 }, { duration: 0.15 });
    await animate(this.panel, { alpha: 0 }, { duration: 0.15 });
  }
}
