/**
 * Metro Building Screen for MetroMap.io
 * Allows users to place stations and build metro lines
 */

import { animate } from "motion";
import { Container, Graphics, FederatedPointerEvent } from "pixi.js";

import { PixiRenderer } from "@rendering/pixi/PixiRenderer";
import type { Station } from "@core/game/models/Station";
import { generateStationId } from "@core/game/models/Station";
import type { GameState } from "@core/game/models/GameState";
import type { MetroLine, LineColor } from "@core/game/models/MetroLine";
import {
  LINE_COLORS,
  LINE_COLOR_HEX,
  canAddStationToLine,
} from "@core/game/models/MetroLine";
import { FlatButton } from "@rendering/components/FlatButton";
import { Label } from "@rendering/components/Label";
import { Footer } from "@rendering/components/Footer";
import { formatMoney } from "@core/game/simulation/Economics";
import { GameController } from "@core/game/GameController";
import { Panel } from "@rendering/components/Panel";
import { IconButton } from "@rendering/components/IconButton";
import { isMobile, pageMargin, UI } from "@rendering/ui/theme";

type StationMode = "NONE" | "ADDING" | "REMOVING";
type LineMode = "NONE" | "BUILDING";

export class MetroBuildingScreen extends Container {
  /** Assets bundles required by this screen */
  public static assetBundles = ["main"];

  private titleLabel: Label;
  private instructionLabel: Label;
  private moneyLabel: Label;
  private clockLabel: Label;

  private addStationButton: FlatButton;
  private removeStationButton: FlatButton;
  private addLineButton: FlatButton;
  private completeLineButton: FlatButton;
  private resetButton: FlatButton;
  private startSimulationButton: FlatButton;
  private showResidentialButton: FlatButton;
  private showOfficeButton: FlatButton;
  private showDefaultButton: FlatButton;
  private showBothButton: FlatButton;

  private colorButtons: Map<LineColor, FlatButton> = new Map();

  // Line management UI
  private lineListContainer: Container;
  private lineListBackground: Graphics;
  private lineItemsContainer: Container;
  private lineControls: Map<
    string,
    {
      container: Container;
      label: Label;
      countLabel: Label;
      minusButton: FlatButton;
      plusButton: FlatButton;
    }
  > = new Map();

  private worldRenderer: PixiRenderer;
  private mapContainer: Container;
  private footer: Footer;
  private readonly backdrop = new Graphics();
  private readonly headerPanel = new Panel({ color: UI.surface, alpha: 0.98 });
  private readonly toolsPanel = new Panel({
    color: UI.surfaceMuted,
    alpha: 0.98,
  });
  private viewportWidth = 1440;

  private gameState!: Readonly<GameState>;
  private controller?: GameController;
  private unsubscribeState?: () => void;
  private stationMode: StationMode = "NONE";
  private lineMode: LineMode = "NONE";

  // Line building state
  private currentLine: {
    color: LineColor | null;
    stationIds: string[];
  } = {
    color: null,
    stationIds: [],
  };

  constructor() {
    super();
    this.addChild(this.backdrop, this.headerPanel, this.toolsPanel);

    // Title
    this.titleLabel = new Label({
      text: "Build Your Metro",
      style: {
        fontSize: 30,
        fill: UI.text,
        fontWeight: "700",
      },
    });
    this.addChild(this.titleLabel);

    // Instructions
    this.instructionLabel = new Label({
      text: "Click + Station to add stations at grid vertices",
      style: {
        fontSize: 14,
        fill: UI.textMuted,
      },
    });
    this.addChild(this.instructionLabel);

    // Money display (before clock)
    this.moneyLabel = new Label({
      text: "$10000",
      style: {
        fontSize: 23,
        fill: UI.success,
        fontFamily: "monospace",
        fontWeight: "bold",
      },
    });
    this.addChild(this.moneyLabel);

    // Clock display
    this.clockLabel = new Label({
      text: this.formatDateTime(new Date("2025-01-01T08:00:00")),
      style: {
        fontSize: 16,
        fill: 0x88ccff,
        fontFamily: "monospace",
      },
    });
    this.addChild(this.clockLabel);

    // Map display container
    this.mapContainer = new Container();
    this.addChild(this.mapContainer);

    this.worldRenderer = new PixiRenderer();
    this.mapContainer.addChild(this.worldRenderer);

    // Make map interactive
    this.mapContainer.eventMode = "static";
    this.mapContainer.on("pointerdown", this.onMapClick.bind(this));

    // Line list container (left side panel)
    this.lineListContainer = new Container();
    this.addChild(this.lineListContainer);

    this.lineListBackground = new Graphics();
    this.lineListContainer.addChild(this.lineListBackground);

    this.lineItemsContainer = new Container();
    this.lineListContainer.addChild(this.lineItemsContainer);

    // Add station button
    this.addStationButton = new FlatButton({
      text: "+ Station",
      width: 112,
      height: 44,
      fontSize: 15,
      backgroundColor: UI.primaryDark,
    });
    this.addStationButton.onPress.connect(() =>
      this.toggleStationMode("ADDING"),
    );
    this.addChild(this.addStationButton);

    // Remove station button
    this.removeStationButton = new FlatButton({
      text: "- Station",
      width: 112,
      height: 44,
      fontSize: 15,
      backgroundColor: UI.danger,
    });
    this.removeStationButton.onPress.connect(() =>
      this.toggleStationMode("REMOVING"),
    );
    this.addChild(this.removeStationButton);

    // Add line button
    this.addLineButton = new FlatButton({
      text: "+ Line",
      width: 92,
      height: 44,
      fontSize: 15,
      backgroundColor: UI.violet,
    });
    this.addLineButton.onPress.connect(() => this.startBuildingLine());
    this.addChild(this.addLineButton);

    // Complete line button
    this.completeLineButton = new FlatButton({
      text: "Complete",
      width: 104,
      height: 44,
      fontSize: 15,
      backgroundColor: UI.success,
    });
    this.completeLineButton.onPress.connect(() => this.completeLine());
    this.completeLineButton.visible = false;
    this.addChild(this.completeLineButton);

    // Reset button (top right)
    this.resetButton = new FlatButton({
      text: "Reset",
      width: 84,
      height: 42,
      fontSize: 14,
      backgroundColor: 0x7f1d3a,
    });
    this.resetButton.onPress.connect(() => this.resetGame());
    this.addChild(this.resetButton);

    // Start Simulation button
    this.startSimulationButton = new FlatButton({
      text: "Start Simulation",
      width: 176,
      height: 44,
      fontSize: 16,
      backgroundColor: UI.success,
    });
    this.startSimulationButton.onPress.connect(() => this.startSimulation());
    this.addChild(this.startSimulationButton);

    // Footer
    this.footer = new Footer();
    this.addChild(this.footer);

    // Create color picker buttons
    this.createColorButtons();

    // Visualization mode buttons
    this.showDefaultButton = new FlatButton({
      text: "Default",
      width: 84,
      height: 42,
      fontSize: 13,
      backgroundColor: 0x52647c,
    });
    this.showDefaultButton.onPress.connect(() =>
      this.setVisualizationMode("DEFAULT"),
    );
    this.addChild(this.showDefaultButton);

    this.showResidentialButton = new FlatButton({
      text: "Homes",
      width: 84,
      height: 42,
      fontSize: 13,
      backgroundColor: 0x138a68,
    });
    this.showResidentialButton.onPress.connect(() =>
      this.setVisualizationMode("RESIDENTIAL"),
    );
    this.addChild(this.showResidentialButton);

    this.showOfficeButton = new FlatButton({
      text: "Offices",
      width: 84,
      height: 42,
      fontSize: 13,
      backgroundColor: 0xc24176,
    });
    this.showOfficeButton.onPress.connect(() =>
      this.setVisualizationMode("OFFICE"),
    );
    this.addChild(this.showOfficeButton);

    this.showBothButton = new FlatButton({
      text: "Layers",
      width: 84,
      height: 42,
      fontSize: 13,
      backgroundColor: UI.violet,
    });
    this.showBothButton.onPress.connect(() =>
      this.setVisualizationMode("BOTH"),
    );
    this.addChild(this.showBothButton);
  }

  /**
   * Create color picker buttons for line creation
   */
  private createColorButtons(): void {
    LINE_COLORS.forEach((color) => {
      const button = new FlatButton({
        text: color.charAt(0).toUpperCase() + color.slice(1),
        width: 80,
        height: 35,
        fontSize: 14,
        backgroundColor: LINE_COLOR_HEX[color],
      });
      button.onPress.connect(() => this.selectLineColor(color));
      button.visible = false; // Hidden until line building starts
      this.addChild(button);
      this.colorButtons.set(color, button);
    });
  }

  /**
   * Start building a new line
   */
  private startBuildingLine(): void {
    if (this.lineMode === "BUILDING") return;

    // Reset station modes
    this.stationMode = "NONE";
    this.lineMode = "BUILDING";
    this.addStationButton.textView = "+ Station";
    this.removeStationButton.textView = "- Station";

    // Reset current line
    this.currentLine = {
      color: null,
      stationIds: [],
    };

    // Show color picker
    this.showColorPicker();

    // Update UI
    this.addLineButton.alpha = 0.6;
    this.addStationButton.alpha = 0.6;
    this.removeStationButton.alpha = 0.6;
    this.instructionLabel.text = "Select a color for your new line";
  }

  /**
   * Show color picker buttons
   */
  private showColorPicker(): void {
    const usedColors = new Set(this.gameState.lines.map((l) => l.color));

    this.colorButtons.forEach((button, color) => {
      const isUsed = usedColors.has(color);
      button.visible = true;
      button.alpha = isUsed ? 0.3 : 1.0;
      button.eventMode = isUsed ? "none" : "static";
    });
  }

  /**
   * Hide color picker buttons
   */
  private hideColorPicker(): void {
    this.colorButtons.forEach((button) => {
      button.visible = false;
    });
  }

  /**
   * Select a color for the current line
   */
  private selectLineColor(color: LineColor): void {
    const result = this.controller?.dispatch({
      type: "START_LINE",
      payload: { color },
    });
    if (!result?.success) {
      this.instructionLabel.text = `Error: ${result?.error ?? "Cannot start line"}`;
      return;
    }
    this.currentLine.color = color;
    this.hideColorPicker();
    this.completeLineButton.visible = true;
    this.instructionLabel.text =
      "Click stations to build your line, then click Complete";
  }

  /**
   * Complete the current line
   */
  private completeLine(): void {
    if (!this.currentLine.color || this.currentLine.stationIds.length < 2) {
      console.log("Need at least 2 stations to complete a line");
      return;
    }

    const result = this.controller?.dispatch({ type: "COMPLETE_LINE" });
    if (!result?.success) {
      this.instructionLabel.text = `Error: ${result?.error ?? "Cannot complete line"}`;
      return;
    }
    const line = result.data as MetroLine;

    console.log(
      `Created ${line.color} line with ${line.stationIds.length} stations`,
    );

    // Update money display
    this.updateMoneyDisplay();

    // Reset state
    this.lineMode = "NONE";
    this.currentLine = { color: null, stationIds: [] };
    this.completeLineButton.visible = false;
    this.addLineButton.alpha = 1.0;
    this.addStationButton.alpha = 0.8;
    this.removeStationButton.alpha = 0.8;
    this.instructionLabel.text = "Click + or - to add or remove stations";

    // Redraw
    this.updateMetroRenderer();
  }

  /**
   * Reset the game - clear save and return to map picker
   */
  private async resetGame(): Promise<void> {
    // Clear saved game
    this.controller?.clearSaved();
    console.log("Game reset - saved data cleared");

    // Import MapPickerScreen dynamically to avoid circular dependency
    const { MapPickerScreen } = await import("./MapPickerScreen");
    const { engine } = await import("@app/getEngine");

    // Navigate back to map picker
    await engine().navigation.showScreen(MapPickerScreen);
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
   * Start the simulation
   */
  private async startSimulation(): Promise<void> {
    if (!this.controller) return;
    // Save current state
    this.controller.save();

    // Import and navigate to simulation screen
    const { MetroSimulationScreen } = await import("./MetroSimulationScreen");
    const { engine } = await import("@app/getEngine");

    const createScreen = Object.assign(
      () => {
        const screen = new MetroSimulationScreen();
        screen.setController(this.controller!);
        screen.startSimulation();
        return screen;
      },
      { assetBundles: MetroSimulationScreen.assetBundles },
    );
    await engine().navigation.showScreen(createScreen);
  }

  public setController(controller: GameController): void {
    this.unsubscribeState?.();
    this.controller = controller;
    this.gameState = controller.getState();
    this.unsubscribeState = controller.subscribe(() => {
      this.updateMoneyDisplay();
      this.updateMetroRenderer();
    });

    this.worldRenderer.renderMap({ grid: this.gameState.map });
    this.updateMetroRenderer();

    // Update clock display
    const currentDate = new Date(this.gameState.simulationTime);
    this.clockLabel.text = this.formatDateTime(currentDate);

    // Update money display
    this.updateMoneyDisplay();
  }

  /**
   * Toggle station mode (adding/removing)
   */
  private toggleStationMode(mode: "ADDING" | "REMOVING"): void {
    // If clicking the same mode, turn it off
    if (this.stationMode === mode) {
      this.stationMode = "NONE";
      this.addStationButton.alpha = 0.8;
      this.removeStationButton.alpha = 0.8;
      this.addStationButton.textView = "+ Station";
      this.removeStationButton.textView = "- Station";
      this.instructionLabel.text = "Click + or - to add or remove stations";
    } else {
      this.stationMode = mode;

      if (mode === "ADDING") {
        this.addStationButton.alpha = 1.0;
        this.removeStationButton.alpha = 0.8;
        this.addStationButton.textView = "Adding...";
        this.removeStationButton.textView = "- Station";
        this.instructionLabel.text = "Click on grid vertices to place stations";
      } else {
        this.addStationButton.alpha = 0.8;
        this.removeStationButton.alpha = 1.0;
        this.addStationButton.textView = "+ Station";
        this.removeStationButton.textView = "Removing...";
        this.instructionLabel.text =
          "Click on existing stations to remove them";
      }
    }
  }

  /**
   * Handle map click to add/remove stations or build lines
   */
  private onMapClick(event: FederatedPointerEvent): void {
    // Get click position relative to map renderer
    const { x: vertexX, y: vertexY } = this.worldRenderer.screenToVertex(
      event.globalX,
      event.globalY,
    );

    // Validate vertex is within bounds
    if (
      vertexX < 0 ||
      vertexX > this.gameState.map.width ||
      vertexY < 0 ||
      vertexY > this.gameState.map.height
    ) {
      return;
    }

    // Handle line building mode
    if (this.lineMode === "BUILDING" && this.currentLine.color) {
      this.handleLineStationClick(vertexX, vertexY);
      return;
    }

    // Handle station modes
    if (this.stationMode === "NONE") return;

    if (this.stationMode === "ADDING") {
      this.handleAddStation(vertexX, vertexY);
    } else if (this.stationMode === "REMOVING") {
      this.handleRemoveStation(vertexX, vertexY);
    }
  }

  /**
   * Handle clicking a station while building a line
   */
  private handleLineStationClick(vertexX: number, vertexY: number): void {
    const stationId = generateStationId(vertexX, vertexY);

    // Check if this vertex has a station
    if (!this.hasStationAt(vertexX, vertexY)) {
      console.log("No station at this vertex");
      return;
    }

    const result = this.controller?.dispatch({
      type: "ADD_STATION_TO_LINE",
      payload: { stationId },
    });
    if (
      !result?.success ||
      !canAddStationToLine(this.currentLine.stationIds, stationId)
    ) {
      console.log("Station already in line (or would create invalid path)");
      return;
    }

    // Add station to line
    this.currentLine.stationIds.push(stationId);
    console.log(`Added station ${stationId} to line`);

    // Check if we closed a loop
    if (
      this.currentLine.stationIds.length > 2 &&
      stationId === this.currentLine.stationIds[0]
    ) {
      console.log("Loop closed!");
    }

    // Redraw to show progress
    this.updateMetroRenderer();
  }

  /**
   * Handle adding a station
   */
  private handleAddStation(vertexX: number, vertexY: number): void {
    // Check if station already exists at this vertex
    if (this.hasStationAt(vertexX, vertexY)) {
      console.log("Station already exists at this vertex");
      return;
    }

    // Check if any adjacent vertex has a station (minimum spacing rule)
    if (this.hasAdjacentStation(vertexX, vertexY)) {
      console.log("Cannot place station adjacent to another station");
      return;
    }

    // Add the station
    this.addStationAtVertex(vertexX, vertexY);
  }

  /**
   * Handle removing a station
   */
  private handleRemoveStation(vertexX: number, vertexY: number): void {
    const stationId = generateStationId(vertexX, vertexY);
    const result = this.controller?.dispatch({
      type: "REMOVE_STATION",
      payload: { stationId },
    });
    if (!result?.success) {
      console.log("No station at this vertex");
      return;
    }
    console.log(`Removed station at vertex (${vertexX}, ${vertexY})`);

    // Update money display
    this.updateMoneyDisplay();

    // Redraw stations
    this.updateMetroRenderer();
  }

  /**
   * Check if a station exists at given vertex
   */
  private hasStationAt(vertexX: number, vertexY: number): boolean {
    const stationId = generateStationId(vertexX, vertexY);
    return this.gameState.stations.some((s) => s.id === stationId);
  }

  /**
   * Check if any adjacent vertex (4-connected) has a station
   */
  private hasAdjacentStation(vertexX: number, vertexY: number): boolean {
    const adjacentVertices = [
      { x: vertexX - 1, y: vertexY }, // left
      { x: vertexX + 1, y: vertexY }, // right
      { x: vertexX, y: vertexY - 1 }, // up
      { x: vertexX, y: vertexY + 1 }, // down
    ];

    return adjacentVertices.some((v) => this.hasStationAt(v.x, v.y));
  }

  /**
   * Add a station at the given vertex
   */
  private addStationAtVertex(vertexX: number, vertexY: number): void {
    const result = this.controller?.dispatch({
      type: "PLACE_STATION",
      payload: { vertexX, vertexY },
    });
    if (!result?.success) return;
    const station = result.data as Station;
    console.log(
      `Added station ${station.id} (${station.label}) at vertex (${vertexX}, ${vertexY})`,
    );

    // Update money display
    this.updateMoneyDisplay();

    // Redraw stations
    this.updateMetroRenderer();
  }

  /**
   * Update all metro visual elements
   */
  private updateMetroRenderer(): void {
    let tempLine: MetroLine | undefined;
    if (
      this.lineMode === "BUILDING" &&
      this.currentLine.color &&
      this.currentLine.stationIds.length > 0
    ) {
      tempLine = {
        id: "temp",
        color: this.currentLine.color,
        stationIds: this.currentLine.stationIds,
        isLoop: false,
        trains: [],
      };
    }

    this.worldRenderer.renderMetro(this.gameState, tempLine);

    // Update line list UI
    this.updateLineList();
  }

  /**
   * Update the line list panel showing built lines with train controls
   */
  private updateLineList(): void {
    // Clear existing line items
    this.lineItemsContainer.removeChildren();
    this.lineControls.clear();
    this.lineListContainer.visible = this.gameState.lines.length > 0;

    const itemHeight = 66;
    const itemSpacing = 8;
    const panelWidth = isMobile(this.viewportWidth)
      ? this.viewportWidth - pageMargin(this.viewportWidth) * 2 - 20
      : 250;
    let yOffset = 10;

    for (const line of this.gameState.lines) {
      const trainCount = line.trains.length;

      // Create container for this line item
      const itemContainer = new Container();
      itemContainer.y = yOffset;

      // Background
      const bg = new Graphics();
      bg.roundRect(0, 0, panelWidth, itemHeight - 5, 12);
      bg.fill(LINE_COLOR_HEX[line.color]);
      bg.alpha = 0.3;
      itemContainer.addChild(bg);

      // Line label (e.g., "Red Line")
      const lineLabel = new Label({
        text: `${line.color.charAt(0).toUpperCase() + line.color.slice(1)} Line`,
        style: {
          fontSize: 16,
          fill: 0xffffff,
          fontWeight: "bold",
        },
      });
      lineLabel.anchor.set(0, 0.5);
      lineLabel.x = 10;
      lineLabel.y = (itemHeight - 5) / 2 - 10;
      itemContainer.addChild(lineLabel);

      // Train count label
      const countLabel = new Label({
        text: `Trains: ${trainCount}`,
        style: {
          fontSize: 14,
          fill: 0xcccccc,
        },
      });
      countLabel.anchor.set(0, 0.5);
      countLabel.x = 10;
      countLabel.y = (itemHeight - 5) / 2 + 10;
      itemContainer.addChild(countLabel);

      // Delete button
      const deleteButton = new IconButton({
        icon: "delete",
        label: `Delete ${line.color} line`,
        width: 40,
        height: 42,
        backgroundColor: 0x555555,
      });
      deleteButton.x = panelWidth - 130;
      deleteButton.y = (itemHeight - 5) / 2;
      deleteButton.onPress.connect(() => this.deleteLine(line.id));
      itemContainer.addChild(deleteButton);

      // Minus button
      const minusButton = new FlatButton({
        text: "-",
        width: 40,
        height: 42,
        fontSize: 20,
        backgroundColor: 0xe74c3c,
      });
      minusButton.x = panelWidth - 86;
      minusButton.y = (itemHeight - 5) / 2;
      minusButton.onPress.connect(() => this.decreaseTrainCount(line.id));
      minusButton.alpha = trainCount > 1 ? 1.0 : 0.3;
      minusButton.eventMode = trainCount > 1 ? "static" : "none";
      itemContainer.addChild(minusButton);

      // Plus button
      const plusButton = new FlatButton({
        text: "+",
        width: 40,
        height: 42,
        fontSize: 20,
        backgroundColor: 0x27ae60,
      });
      plusButton.x = panelWidth - 42;
      plusButton.y = (itemHeight - 5) / 2;
      plusButton.onPress.connect(() => this.increaseTrainCount(line.id));
      plusButton.alpha = trainCount < 5 ? 1.0 : 0.3;
      plusButton.eventMode = trainCount < 5 ? "static" : "none";
      itemContainer.addChild(plusButton);

      this.lineItemsContainer.addChild(itemContainer);

      // Store references for updates
      this.lineControls.set(line.id, {
        container: itemContainer,
        label: lineLabel,
        countLabel,
        minusButton,
        plusButton,
      });

      yOffset += itemHeight + itemSpacing;
    }
  }

  /**
   * Delete a line and refund its build cost
   */
  private deleteLine(lineId: string): void {
    this.controller?.dispatch({ type: "REMOVE_LINE", payload: { lineId } });
  }

  /**
   * Increase train count for a line
   */
  private increaseTrainCount(lineId: string): void {
    this.controller?.dispatch({ type: "ADD_TRAIN", payload: { lineId } });
  }

  /**
   * Decrease train count for a line
   */
  private decreaseTrainCount(lineId: string): void {
    this.controller?.dispatch({ type: "REMOVE_TRAIN", payload: { lineId } });
  }

  /**
   * Set visualization mode
   */
  private setVisualizationMode(
    mode: "DEFAULT" | "RESIDENTIAL" | "OFFICE" | "BOTH",
  ): void {
    this.worldRenderer.setVisualizationMode(mode);

    // Update button styles to show active state
    const activeOpacity = 1.0;
    const inactiveOpacity = 0.6;

    this.showDefaultButton.alpha =
      mode === "DEFAULT" ? activeOpacity : inactiveOpacity;
    this.showResidentialButton.alpha =
      mode === "RESIDENTIAL" ? activeOpacity : inactiveOpacity;
    this.showOfficeButton.alpha =
      mode === "OFFICE" ? activeOpacity : inactiveOpacity;
    this.showBothButton.alpha =
      mode === "BOTH" ? activeOpacity : inactiveOpacity;
  }

  /**
   * Draw background/border for the map
   */
  /** Prepare the screen just before showing */
  public prepare() {
    // Reset to initial state if needed
  }

  /** Update the screen */
  public update() {
    // No per-frame updates needed for this screen
  }

  /** Pause gameplay */
  public async pause() {}

  /** Resume gameplay */
  public async resume() {}

  /** Fully reset */
  public reset() {
    this.unsubscribeState?.();
    this.unsubscribeState = undefined;
  }

  /** Resize the screen */
  public resize(width: number, height: number) {
    this.viewportWidth = width;
    const mobile = isMobile(width);
    const stacked = width < 1100;
    const margin = pageMargin(width);
    const panelWidth = width - margin * 2;
    const headerHeight = mobile ? 88 : 74;
    const toolsY = margin + headerHeight + 12;
    const toolsHeight = stacked ? 266 : 132;

    this.backdrop.clear();
    this.backdrop.rect(0, 0, width, height);
    this.backdrop.fill({ color: UI.background });
    this.headerPanel.position.set(margin, margin);
    this.headerPanel.setSize(panelWidth, headerHeight);
    this.toolsPanel.position.set(margin, toolsY);
    this.toolsPanel.setSize(panelWidth, toolsHeight);

    this.titleLabel.anchor.set(0, 0.5);
    this.titleLabel.position.set(margin + 14, margin + (mobile ? 25 : 23));
    this.instructionLabel.anchor.set(0, 0.5);
    this.instructionLabel.position.set(
      margin + 14,
      margin + (mobile ? 65 : 51),
    );
    this.moneyLabel.anchor.set(1, 0.5);
    this.moneyLabel.position.set(
      width - margin - (mobile ? 14 : 300),
      margin + (mobile ? 26 : 25),
    );
    this.clockLabel.visible = !mobile;
    this.clockLabel.anchor.set(1, 0.5);
    this.clockLabel.position.set(width - margin - 108, margin + 25);

    if (stacked) {
      const contentLeft = margin + 12;
      const contentWidth = panelWidth - 24;
      const commandGap = 8;
      const commandWidth = mobile ? (contentWidth - commandGap * 2) / 3 : 150;
      const commandWidths = mobile
        ? [commandWidth, commandWidth, commandWidth]
        : [112, 112, 92];
      const commandGroupWidth =
        commandWidths.reduce((total, item) => total + item, 0) + commandGap * 2;
      let commandX = margin + (panelWidth - commandGroupWidth) / 2;
      [
        this.addStationButton,
        this.removeStationButton,
        this.addLineButton,
      ].forEach((button, index) => {
        button.width = commandWidths[index];
        button.position.set(commandX + button.width / 2, toolsY + 28);
        commandX += button.width + commandGap;
      });

      const modes = [
        this.showDefaultButton,
        this.showResidentialButton,
        this.showOfficeButton,
        this.showBothButton,
      ];
      const modeGap = 6;
      const modeWidths = mobile
        ? Array(4).fill((contentWidth - modeGap * 3) / 4)
        : [84, 84, 84, 84];
      const modeGroupWidth =
        modeWidths.reduce((total: number, item) => total + item, 0) +
        modeGap * 3;
      let modeX = margin + (panelWidth - modeGroupWidth) / 2;
      modes.forEach((button, index) => {
        button.width = modeWidths[index];
        button.position.set(modeX + button.width / 2, toolsY + 78);
        modeX += button.width + modeGap;
      });

      const colorGap = mobile ? 4 : 8;
      const colorWidth = (contentWidth - colorGap * 5) / 6;
      let column = 0;
      let row = 0;
      for (const button of this.colorButtons.values()) {
        button.width = colorWidth;
        button.height = 38;
        button.position.set(
          contentLeft + colorWidth / 2 + column * (colorWidth + colorGap),
          toolsY + 126 + row * 44,
        );
        column++;
        if (column === 6) {
          column = 0;
          row++;
        }
      }

      const actionGap = mobile ? 6 : 10;
      this.resetButton.width = mobile ? 72 : 84;
      this.completeLineButton.width = mobile ? 90 : 104;
      this.startSimulationButton.width = mobile ? 156 : 176;
      const actionsWidth =
        this.resetButton.width +
        this.completeLineButton.width +
        this.startSimulationButton.width +
        actionGap * 2;
      let actionX = margin + (panelWidth - actionsWidth) / 2;
      for (const button of [
        this.resetButton,
        this.completeLineButton,
        this.startSimulationButton,
      ]) {
        button.position.set(actionX + button.width / 2, toolsY + 238);
        actionX += button.width + actionGap;
      }
    } else {
      this.addStationButton.width = 112;
      this.removeStationButton.width = 112;
      this.addLineButton.width = 92;
      this.completeLineButton.width = 104;
      this.addStationButton.position.set(margin + 68, toolsY + 28);
      this.removeStationButton.position.set(margin + 190, toolsY + 28);
      this.addLineButton.position.set(margin + 304, toolsY + 28);
      this.completeLineButton.position.set(margin + 412, toolsY + 28);

      const modes = [
        this.showDefaultButton,
        this.showResidentialButton,
        this.showOfficeButton,
        this.showBothButton,
      ];
      modes.forEach((button) => {
        button.width = 84;
      });
      let modeX = width - margin - 42;
      for (const button of [...modes].reverse()) {
        button.position.set(modeX, toolsY + 28);
        modeX -= button.width + 8;
      }

      const colorGap = 5;
      const colorAreaWidth = panelWidth - this.startSimulationButton.width - 34;
      const colorWidth = Math.min(80, (colorAreaWidth - colorGap * 11) / 12);
      let colorX = margin + 12 + colorWidth / 2;
      this.colorButtons.forEach((button) => {
        button.width = colorWidth;
        button.height = 35;
        button.position.set(colorX, toolsY + 92);
        colorX += colorWidth + colorGap;
      });
      this.startSimulationButton.position.set(
        width - margin - this.startSimulationButton.width / 2,
        toolsY + 92,
      );
      this.resetButton.position.set(
        width - margin - this.resetButton.width / 2 - 10,
        margin + 37,
      );
      this.startSimulationButton.width = 176;
    }
    this.resetButton.visible = true;

    const lineListVisible = !!this.gameState?.lines.length;
    const lineListX = margin;
    const lineListY = mobile ? height - 176 : toolsY + toolsHeight + 12;
    const lineListWidth = mobile ? width - margin * 2 : 270;
    const lineListHeight = mobile
      ? 146
      : Math.min(height - lineListY - 28, 380);
    this.lineListContainer.position.set(lineListX, lineListY);
    this.lineListContainer.visible = lineListVisible;
    this.lineListBackground.clear();
    if (lineListVisible) {
      this.lineListBackground.roundRect(
        0,
        0,
        lineListWidth,
        lineListHeight,
        16,
      );
      this.lineListBackground.fill({ color: UI.surface, alpha: 0.96 });
      this.lineListBackground.stroke({ color: UI.border, width: 1 });
    }

    const mapTop = toolsY + toolsHeight + 12;
    const mapBottom = mobile && lineListVisible ? lineListHeight + 42 : 28;
    const availableWidth =
      width - margin * 2 - (mobile || !lineListVisible ? 0 : 290);
    const availableHeight = Math.max(120, height - mapTop - mapBottom);
    const mapLeft = mobile || !lineListVisible ? margin : margin + 290;
    this.mapContainer.position.set(mapLeft, mapTop);
    this.worldRenderer.resize(availableWidth, availableHeight);
    this.updateLineList();
    this.footer.resize(width, height);
  }

  /** Show screen with animations */
  public async show(): Promise<void> {
    // Fade in all elements
    const elementsToAnimate = [
      this.titleLabel,
      this.instructionLabel,
      this.moneyLabel,
      this.clockLabel,
      this.addStationButton,
      this.removeStationButton,
      this.addLineButton,
      this.resetButton,
      this.startSimulationButton,
      this.showDefaultButton,
      this.showResidentialButton,
      this.showOfficeButton,
      this.showBothButton,
      this.mapContainer,
      this.lineListContainer,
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

  /** Hide screen with animations */
  public async hide() {
    // Navigation handles cleanup
  }

  /** Handle window blur */
  public blur() {}

  /** Handle window focus */
  public focus() {}
}
