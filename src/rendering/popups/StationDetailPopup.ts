import { animate } from "motion";
import { BlurFilter, Container, Graphics, Sprite, Texture } from "pixi.js";

import { engine } from "@app/getEngine";
import type { Station } from "@core/game/models/Station";
import { FlatButton } from "@rendering/components/FlatButton";
import { Label } from "@rendering/components/Label";
import { Panel } from "@rendering/components/Panel";
import { isMobile, UI } from "@rendering/ui/theme";

let currentStation: Station | null = null;
let allStations: Station[] = [];

export function setStationForPopup(
  station: Station,
  stations: Station[],
): void {
  currentStation = station;
  allStations = stations;
}

export class StationDetailPopup extends Container {
  private readonly bg = new Sprite(Texture.WHITE);
  private readonly panel = new Container();
  private readonly base = new Panel({ color: UI.surface, radius: 22 });
  private readonly eyebrow = new Label({
    text: "STATION DETAILS",
    style: { fill: UI.primary, fontSize: 11, fontWeight: "700" },
  });
  private readonly title = new Label({
    text: "",
    style: { fill: UI.text, fontSize: 30, fontWeight: "700" },
  });
  private readonly subtitle = new Label({
    text: "",
    style: { fill: UI.textMuted, fontSize: 14 },
  });
  private readonly rows = new Container();
  private readonly closeButton = new FlatButton({
    text: "Done",
    width: 260,
    height: 48,
    backgroundColor: UI.primaryDark,
  });
  private station: Station;
  private panelWidth = 500;
  private panelHeight = 460;

  constructor() {
    super();
    if (!currentStation) throw new Error("Station not set for popup");
    this.station = currentStation;
    this.bg.tint = UI.background;
    this.bg.eventMode = "static";
    this.bg.on("pointertap", () => this.close());
    this.addChild(this.bg, this.panel);
    this.panel.addChild(
      this.base,
      this.eyebrow,
      this.title,
      this.subtitle,
      this.rows,
      this.closeButton,
    );
    this.title.text = `Station ${this.station.label}`;
    const count = this.station.passengers.length;
    this.subtitle.text = `${count} passenger${count === 1 ? "" : "s"} waiting`;
    this.closeButton.onPress.connect(() => this.close());
    this.layoutContent();
  }

  private layoutContent(): void {
    this.eyebrow.y = -this.panelHeight / 2 + 28;
    this.title.y = -this.panelHeight / 2 + 62;
    this.subtitle.y = -this.panelHeight / 2 + 93;
    this.rows.position.set(0, -this.panelHeight / 2 + 124);
    this.closeButton.position.set(0, this.panelHeight / 2 - 38);
    this.closeButton.width = this.panelWidth - 48;
    this.renderRows();
  }

  private renderRows(): void {
    this.rows.removeChildren().forEach((child) => child.destroy());
    const counts = new Map<string, number>();
    for (const passenger of this.station.passengers) {
      counts.set(
        passenger.destinationStationId,
        (counts.get(passenger.destinationStationId) ?? 0) + 1,
      );
    }
    const destinations = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (destinations.length === 0) {
      const empty = new Label({
        text: "No waiting destinations",
        style: { fill: UI.textMuted, fontSize: 15 },
      });
      empty.y = 54;
      this.rows.addChild(empty);
      return;
    }

    const maxRows = Math.max(3, Math.floor((this.panelHeight - 206) / 48));
    destinations.slice(0, maxRows).forEach(([stationId, count], index) => {
      const station = allStations.find((item) => item.id === stationId);
      const card = new Graphics();
      card.roundRect(
        -this.panelWidth / 2 + 24,
        index * 48,
        this.panelWidth - 48,
        40,
        10,
      );
      card.fill({ color: UI.surfaceRaised, alpha: 0.92 });
      const destination = new Label({
        text: `To ${station?.label ?? stationId}`,
        style: { fill: UI.text, fontSize: 14 },
      });
      destination.anchor.set(0, 0.5);
      destination.position.set(-this.panelWidth / 2 + 40, index * 48 + 20);
      const passengers = new Label({
        text: `${count}`,
        style: { fill: UI.primary, fontSize: 16, fontWeight: "700" },
      });
      passengers.anchor.set(1, 0.5);
      passengers.position.set(this.panelWidth / 2 - 40, index * 48 + 20);
      this.rows.addChild(card, destination, passengers);
    });
    if (destinations.length > maxRows) {
      const more = new Label({
        text: `+ ${destinations.length - maxRows} more destinations`,
        style: { fill: UI.textMuted, fontSize: 12 },
      });
      more.y = maxRows * 48 + 4;
      this.rows.addChild(more);
    }
  }

  private close(): void {
    void engine().navigation.dismissPopup();
  }

  public resize(width: number, height: number): void {
    const mobile = isMobile(width);
    this.panelWidth = Math.min(mobile ? width - 24 : 500, width - 24);
    this.panelHeight = Math.min(mobile ? 520 : 460, height - 32);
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
    animate(this.bg, { alpha: 0.82 }, { duration: 0.18 });
    await animate(this.panel, { alpha: 1 }, { duration: 0.22 });
  }

  public async hide(): Promise<void> {
    const screen = engine().navigation.currentScreen;
    if (screen) screen.filters = [];
    animate(this.bg, { alpha: 0 }, { duration: 0.15 });
    await animate(this.panel, { alpha: 0 }, { duration: 0.15 });
  }
}
