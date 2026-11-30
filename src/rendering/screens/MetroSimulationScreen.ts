/**
 * Metro Simulation Screen for MetroMap.io
 * Runs the metro simulation with time progression and passenger movement
 */

import { Container, Graphics, Ticker } from "pixi.js";
import { animate } from "motion";
import { engine } from "@app/getEngine";

import { PixiRenderer } from "@rendering/pixi/PixiRenderer";
import { GAME_START_TIME_ISO } from "@core/game/config";
import type { GameState } from "@core/game/models/GameState";
import type { Station } from "@core/game/models/Station";
import { FlatButton } from "@rendering/components/FlatButton";
import { Label } from "@rendering/components/Label";
import { Footer } from "@rendering/components/Footer";
import { formatMoney } from "@core/game/simulation/Economics";
import { GameController } from "@core/game/GameController";
import { Panel } from "@rendering/components/Panel";
import { IconButton } from "@rendering/components/IconButton";
import { isMobile, pageMargin, UI } from "@rendering/ui/theme";

type SimulationSpeed = "1x" | "2x" | "4x";

export class MetroSimulationScreen extends Container {
  /** Assets bundles required by this screen */
  public static assetBundles = ["main"];

  private titleLabel: Label;
  private moneyLabel: Label;
  private clockLabel: Label;

  private stopButton: FlatButton;
  private pauseToggleButton: IconButton;
  private speed1xButton: FlatButton;
  private speed2xButton: FlatButton;
  private speed4xButton: FlatButton;
  private shareButton: FlatButton;

  private worldRenderer: PixiRenderer;
  private mapContainer: Container;
  private footer: Footer;
  private readonly backdrop = new Graphics();
  private readonly headerPanel = new Panel({ color: UI.surface, alpha: 0.98 });
  private readonly controlsPanel = new Panel({
    color: UI.surfaceMuted,
    alpha: 0.98,
  });

  private gameState!: Readonly<GameState>;
  private controller?: GameController;
  private isRunning: boolean = false;
  private isPaused: boolean = false;
  private wasPausedBeforePopup: boolean = false;
  private currentSpeed: SimulationSpeed = "1x";

  constructor() {
    super();
    this.addChild(this.backdrop, this.headerPanel, this.controlsPanel);

    // Title
    this.titleLabel = new Label({
      text: "Metro Simulation",
      style: {
        fontSize: 30,
        fill: UI.text,
        fontWeight: "700",
      },
    });
    this.addChild(this.titleLabel);

    // Money display
    this.moneyLabel = new Label({
      text: "$10000",
      style: {
        fontSize: 22,
        fill: UI.success,
        fontFamily: "monospace",
        fontWeight: "bold",
      },
    });
    this.addChild(this.moneyLabel);

    // Clock display
    this.clockLabel = new Label({
      text: this.formatDateTime(new Date(GAME_START_TIME_ISO)),
      style: {
        fontSize: 17,
        fill: 0x88ccff,
        fontFamily: "monospace",
      },
    });
    this.addChild(this.clockLabel);

    // Share button
    this.shareButton = new FlatButton({
      text: "Share",
      width: 94,
      height: 44,
      fontSize: 14,
      backgroundColor: UI.violet,
    });
    this.shareButton.onPress.connect(() => this.openSharePopup());
    this.addChild(this.shareButton);

    // Stop simulation button
    this.stopButton = new FlatButton({
      text: "Back to build",
      width: 150,
      height: 44,
      fontSize: 14,
      backgroundColor: 0x7f1d3a,
    });
    this.stopButton.onPress.connect(() => this.stopSimulation());
    this.addChild(this.stopButton);

    // Pause/Resume simulation button
    this.pauseToggleButton = new IconButton({
      icon: "pause",
      label: "Pause simulation",
      width: 60,
      height: 44,
      backgroundColor: 0xf39c12,
    });
    this.pauseToggleButton.onPress.connect(() => this.togglePause());
    this.addChild(this.pauseToggleButton);

    // Speed control buttons
    this.speed1xButton = new FlatButton({
      text: "1x",
      width: 60,
      height: 44,
      fontSize: 16,
      backgroundColor: UI.primaryDark,
    });
    this.speed1xButton.onPress.connect(() => this.setSpeed("1x"));
    this.addChild(this.speed1xButton);

    this.speed2xButton = new FlatButton({
      text: "2x",
      width: 60,
      height: 44,
      fontSize: 16,
      backgroundColor: 0x555555,
    });
    this.speed2xButton.onPress.connect(() => this.setSpeed("2x"));
    this.addChild(this.speed2xButton);

    this.speed4xButton = new FlatButton({
      text: "4x",
      width: 60,
      height: 44,
      fontSize: 16,
      backgroundColor: 0x555555,
    });
    this.speed4xButton.onPress.connect(() => this.setSpeed("4x"));
    this.addChild(this.speed4xButton);

    // Map display container
    this.mapContainer = new Container();
    this.addChild(this.mapContainer);

    this.worldRenderer = new PixiRenderer();
    this.mapContainer.addChild(this.worldRenderer);

    // Footer
    this.footer = new Footer();
    this.addChild(this.footer);
  }

  /**
   * Format date and time for display
   */
  private formatDateTime(date: Date): string {
    // Check if date is valid
    if (!date || isNaN(date.getTime())) {
      const defaultDate = new Date("2025-01-01T08:00:00");
      return this.formatDateTime(defaultDate);
    }

    const day = date.getDate().toString().padStart(2, "0");
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const year = date.getFullYear();
    const hours = date.getHours().toString().padStart(2, "0");
    const minutes = date.getMinutes().toString().padStart(2, "0");
    return `${day}/${month}/${year} ${hours}:${minutes}`;
  }

  /**
   * Update money display with color coding
   */
  private updateMoneyDisplay(): void {
    const money = this.gameState?.money ?? 0;
    const { text, color } = formatMoney(money);
    this.moneyLabel.text = text;
    this.moneyLabel.style.fill = color;
  }

  /**
   * Set simulation speed
   */
  private setSpeed(speed: SimulationSpeed): void {
    this.currentSpeed = speed;
    this.controller?.dispatch({
      type: "SET_SPEED",
      payload: { speed: Number.parseInt(speed, 10) },
    });

    // Update button visual states
    // Use tint to change color (0xffffff = original, darker = inactive)
    if (speed === "1x") {
      this.speed1xButton.alpha = 1.0;
      (this.speed1xButton.defaultView as Graphics).tint = 0x4a90e2; // Blue
      this.speed2xButton.alpha = 0.7;
      (this.speed2xButton.defaultView as Graphics).tint = 0x888888; // Gray
      this.speed4xButton.alpha = 0.7;
      (this.speed4xButton.defaultView as Graphics).tint = 0x888888; // Gray
    } else if (speed === "2x") {
      this.speed1xButton.alpha = 0.7;
      (this.speed1xButton.defaultView as Graphics).tint = 0x888888; // Gray
      this.speed2xButton.alpha = 1.0;
      (this.speed2xButton.defaultView as Graphics).tint = 0x4a90e2; // Blue
      this.speed4xButton.alpha = 0.7;
      (this.speed4xButton.defaultView as Graphics).tint = 0x888888; // Gray
    } else if (speed === "4x") {
      this.speed1xButton.alpha = 0.7;
      (this.speed1xButton.defaultView as Graphics).tint = 0x888888; // Gray
      this.speed2xButton.alpha = 0.7;
      (this.speed2xButton.defaultView as Graphics).tint = 0x888888; // Gray
      this.speed4xButton.alpha = 1.0;
      (this.speed4xButton.defaultView as Graphics).tint = 0x4a90e2; // Blue
    }
  }

  /**
   * Stop simulation and return to building screen
   */
  private async stopSimulation(): Promise<void> {
    this.isRunning = false;
    engine().audio.updateMetroHum(0, 0);

    if (!this.gameState) {
      console.warn(
        "MetroSimulationScreen: gameState is undefined during stopSimulation",
      );
      // If we don't have game state, we probably shouldn't try to save it or pass it back
      // But we should still navigate back to avoid being stuck
      const { MetroBuildingScreen } = await import("./MetroBuildingScreen");
      await engine().navigation.showScreen(MetroBuildingScreen);
      return;
    }

    // Save current state
    this.controller?.save();

    // Import and navigate to building screen
    const { MetroBuildingScreen } = await import("./MetroBuildingScreen");

    const createScreen = Object.assign(
      () => {
        const screen = new MetroBuildingScreen();
        if (this.controller) screen.setController(this.controller);
        return screen;
      },
      { assetBundles: MetroBuildingScreen.assetBundles },
    );
    await engine().navigation.showScreen(createScreen);
  }

  /**
   * Toggle simulation pause state
   */
  private togglePause(): void {
    this.isPaused = !this.isPaused;
    this.controller?.dispatch({ type: this.isPaused ? "PAUSE" : "RESUME" });

    if (this.isPaused) {
      engine().audio.updateMetroHum(0, 0);
      this.pauseToggleButton.setIcon("play", "Resume simulation");
      (this.pauseToggleButton.defaultView as Graphics).tint = 0x27ae60; // Green for Resume
    } else {
      this.pauseToggleButton.setIcon("pause", "Pause simulation");
      (this.pauseToggleButton.defaultView as Graphics).tint = 0xf39c12; // Orange for Pause
    }
  }

  /**
   * Update simulation - called every frame
   */
  private updateSimulation = (ticker: Ticker): void => {
    if (!this.isRunning || !this.controller) return;
    if (!this.controller.getState().isPaused) {
      this.worldRenderer.advancePassengerAnimation(ticker.deltaMS);
    }
    this.controller.update(ticker.deltaMS);

    // Update clock display
    const currentDate = new Date(this.gameState.simulationTime);
    this.clockLabel.text = this.formatDateTime(currentDate);

    // Update money display
    this.updateMoneyDisplay();

    this.updateMetroRenderer();
  };

  /**
   * Start the simulation
   */
  public startSimulation(): void {
    if (!this.controller) return;
    this.isRunning = true;
    this.isPaused = false;
    this.pauseToggleButton.setIcon("pause", "Pause simulation");
    (this.pauseToggleButton.defaultView as Graphics).tint = 0xf39c12;

    this.controller.initializeSimulation();
    this.controller.dispatch({ type: "RESUME" });

    // Initialize button states
    this.setSpeed(this.currentSpeed);
  }

  /**
   * Update metro renderer visual state
   * @param trainsOnly If true, only redraw trains (optimization)
   */
  private updateMetroRenderer(): void {
    this.worldRenderer.renderMetro(this.gameState);
  }

  public setController(controller: GameController): void {
    this.controller = controller;
    this.gameState = controller.getState();
    this.currentSpeed = `${controller.getState().speed}x` as SimulationSpeed;

    this.worldRenderer.renderMap({ grid: this.gameState.map });
    this.updateMetroRenderer();

    // Set up station click handler
    this.worldRenderer.onStationClick((stationId) => {
      const station = this.gameState.stations.find(
        (candidate) => candidate.id === stationId,
      );
      if (station) this.showStationDetails(station);
    });

    // Update clock display
    const currentDate = new Date(this.gameState.simulationTime);
    this.clockLabel.text = this.formatDateTime(currentDate);

    // Update money display
    this.updateMoneyDisplay();
  }

  /**
   * Show station details popup
   */
  private async showStationDetails(station: Station): Promise<void> {
    const { StationDetailPopup, setStationForPopup } =
      await import("../popups/StationDetailPopup");
    const { engine } = await import("@app/getEngine");

    setStationForPopup(station, this.gameState.stations);
    engine().navigation.presentPopup(StationDetailPopup);
  }

  /**
   * Open share popup with screenshot and stats
   */
  private async openSharePopup(): Promise<void> {
    if (!this.gameState) return;

    const { engine } = await import("@app/getEngine");
    const renderer = engine().renderer;

    // Generate base64 screenshot from map container
    const base64Image = await renderer.extract.base64(this.mapContainer);

    // Calculate stats
    const days = Math.floor(
      (this.gameState.simulationTime -
        new Date(GAME_START_TIME_ISO).getTime()) /
        (1000 * 60 * 60 * 24),
    );
    const money = Math.floor(this.gameState.money);
    const stations = this.gameState.stations.length;
    const lines = this.gameState.lines.length;
    const trains = this.gameState.lines.reduce(
      (acc, line) => acc + (line.trains?.length || 0),
      0,
    );

    const statsMessage = `I played Metromap and managed the city for ${days} days, made $${money}, built ${stations} stations, ${lines} lines and ${trains} trains.`;

    const { SharePopup, setShareDataForPopup } =
      await import("../popups/SharePopup");
    setShareDataForPopup(base64Image, statsMessage);
    engine().navigation.presentPopup(SharePopup);
  }

  /**
   * Layout UI elements
   */
  public resize(width: number, height: number): void {
    const mobile = isMobile(width);
    const stacked = width < 1100;
    const margin = pageMargin(width);
    const panelWidth = width - margin * 2;
    const headerHeight = mobile ? 68 : 74;
    const controlsY = margin + headerHeight + 12;
    const controlsHeight = stacked ? 116 : 76;

    this.backdrop.clear();
    this.backdrop.rect(0, 0, width, height);
    this.backdrop.fill({ color: UI.background });
    this.headerPanel.position.set(margin, margin);
    this.headerPanel.setSize(panelWidth, headerHeight);
    this.controlsPanel.position.set(margin, controlsY);
    this.controlsPanel.setSize(panelWidth, controlsHeight);

    this.titleLabel.anchor.set(0, 0.5);
    this.titleLabel.position.set(margin + 14, margin + 34);
    this.moneyLabel.anchor.set(1, 0.5);
    this.moneyLabel.position.set(
      width - margin - (mobile ? 14 : 160),
      margin + 34,
    );
    this.clockLabel.visible = !mobile;
    this.clockLabel.anchor.set(1, 0.5);
    this.clockLabel.position.set(width - margin - 14, margin + 54);

    if (stacked) {
      this.stopButton.width = 144;
      this.stopButton.position.set(
        margin + 12 + this.stopButton.width / 2,
        controlsY + 30,
      );
      this.shareButton.position.set(
        width - margin - 12 - this.shareButton.width / 2,
        controlsY + 30,
      );

      const playbackButtons = [
        this.pauseToggleButton,
        this.speed1xButton,
        this.speed2xButton,
        this.speed4xButton,
      ];
      const playbackGap = mobile ? 10 : 14;
      const playbackWidth =
        playbackButtons.reduce((total, button) => total + button.width, 0) +
        playbackGap * (playbackButtons.length - 1);
      let playbackX = width / 2 - playbackWidth / 2;
      for (const button of playbackButtons) {
        button.position.set(playbackX + button.width / 2, controlsY + 88);
        playbackX += button.width + playbackGap;
      }
    } else {
      this.stopButton.width = 150;
      this.stopButton.position.set(margin + 84, controlsY + 38);
      this.shareButton.position.set(margin + 216, controlsY + 38);
      this.pauseToggleButton.position.set(width - margin - 300, controlsY + 38);
      this.speed1xButton.position.set(width - margin - 228, controlsY + 38);
      this.speed2xButton.position.set(width - margin - 158, controlsY + 38);
      this.speed4xButton.position.set(width - margin - 88, controlsY + 38);
    }

    const mapStartY = controlsY + controlsHeight + 12;
    const mapBottomMargin = 28;
    const availableWidth = width - margin * 2;
    const availableHeight = height - mapStartY - mapBottomMargin;

    this.mapContainer.position.set(margin, mapStartY);
    this.worldRenderer.resize(availableWidth, Math.max(120, availableHeight));

    this.footer.resize(width, height);
  }

  /** Show screen with animations */
  public async show(): Promise<void> {
    const elementsToAnimate = [
      this.titleLabel,
      this.moneyLabel,
      this.clockLabel,
      this.shareButton,
      this.stopButton,
      this.pauseToggleButton,
      this.speed1xButton,
      this.speed2xButton,
      this.speed4xButton,
      this.mapContainer,
    ];

    for (const element of elementsToAnimate) {
      element.alpha = 0;
    }

    await animate(
      elementsToAnimate,
      { alpha: 1 },
      { duration: 0.4, ease: "easeOut" },
    );
  }

  /** Called by navigation system every frame */
  public update(ticker: Ticker): void {
    this.updateSimulation(ticker);
  }

  /** Called when screen is removed */
  public onDestroy(): void {
    this.isRunning = false;
    engine().audio.updateMetroHum(0, 0);
  }

  public async pause(): Promise<void> {
    this.wasPausedBeforePopup = this.isPaused;
    if (!this.isPaused) this.togglePause();
  }

  public async resume(): Promise<void> {
    if (!this.wasPausedBeforePopup && this.isPaused) this.togglePause();
  }

  public reset(): void {
    this.isRunning = false;
    this.controller = undefined;
    engine().audio.updateMetroHum(0, 0);
  }
}
