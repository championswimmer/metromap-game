/**
 * Game Controller for MetroMap.io
 * Central coordinator for all game logic.
 * Pure TypeScript with no renderer dependencies.
 */

import type { GameAction, ActionResult, LineColor } from "../interfaces/types";
import type { IAudioPlayer } from "../interfaces/IAudioPlayer";
import {
  createGameState,
  saveGameState,
  loadGameState,
  clearSavedGame,
  hasSavedGame,
  type GameState,
} from "./models/GameState";
import type { MapGrid } from "./models/MapGrid";
import type { MetroLine } from "./models/MetroLine";
import { StationManager } from "./managers/StationManager";
import { LineManager } from "./managers/LineManager";
import { TrainManager } from "./managers/TrainManager";
import { initializeTrains, updateTrains } from "./simulation/TrainMovement";
import { updatePassengerSpawning } from "./simulation/PassengerSpawner";
import { deductLineCost } from "./simulation/Economics";
import { BASE_GAME_SPEED } from "./config";

/**
 * State change listener type
 */
export type StateChangeListener = (state: Readonly<GameState>) => void;

const AUTOSAVE_INTERVAL_MS = 5_000;

export interface GameControllerOptions {
  audio?: IAudioPlayer;
}

/**
 * Game Controller - central coordinator for all game logic
 */
export class GameController {
  private state: GameState;
  private listeners: Set<StateChangeListener> = new Set();

  // Managers
  private stationManager: StationManager;
  private lineManager: LineManager;
  private trainManager: TrainManager;
  private audio?: IAudioPlayer;
  private timeSinceAutosave = 0;

  constructor(seed: number, map: MapGrid, options: GameControllerOptions = {}) {
    this.state = createGameState(seed, map);
    this.audio = options.audio;
    this.stationManager = new StationManager(this.state);
    this.lineManager = new LineManager(this.state);
    this.trainManager = new TrainManager(this.state);
  }

  // ========================================================================
  // Static Factory Methods
  // ========================================================================

  /**
   * Create a new game
   */
  static createNew(
    seed: number,
    map: MapGrid,
    options: GameControllerOptions = {},
  ): GameController {
    return new GameController(seed, map, options);
  }

  static fromState(
    state: GameState,
    options: GameControllerOptions = {},
  ): GameController {
    const controller = new GameController(state.seed, state.map, options);
    controller.replaceState(state);
    return controller;
  }

  /**
   * Load a saved game
   */
  static loadSaved(options: GameControllerOptions = {}): GameController | null {
    const savedState = loadGameState();
    if (!savedState) return null;

    return GameController.fromState(savedState, options);
  }

  // ========================================================================
  // Main Update Loop
  // ========================================================================

  /**
   * Main update loop - called by renderer
   * @param deltaMs - Delta time in milliseconds
   */
  update(deltaMs: number): void {
    if (this.state.isPaused) return;

    const safeDeltaMs = Math.max(0, deltaMs);
    const realDeltaSeconds = safeDeltaMs / 1000;
    const timeMultiplier = this.state.speed * BASE_GAME_SPEED;

    // Update simulation time
    const gameTimeDelta = realDeltaSeconds * timeMultiplier;
    this.state.simulationTime += gameTimeDelta;

    // Run simulation systems
    updatePassengerSpawning(
      this.state,
      realDeltaSeconds * timeMultiplier,
      this.random,
    );
    updateTrains(this.state, realDeltaSeconds * this.state.speed, {
      audio: this.audio,
    });
    this.audio?.updateMetroHum(this.countMovingTrains(), this.state.speed);
    this.timeSinceAutosave += safeDeltaMs;
    if (this.timeSinceAutosave >= AUTOSAVE_INTERVAL_MS) {
      this.save();
      this.timeSinceAutosave %= AUTOSAVE_INTERVAL_MS;
    }

    // Notify listeners
    this.notifyListeners();
  }

  // ========================================================================
  // Action Dispatch
  // ========================================================================

  /**
   * Dispatch a game action
   */
  dispatch(action: GameAction): ActionResult {
    switch (action.type) {
      case "PLACE_STATION":
        return this.dispatchPlaceStation(action.payload);
      case "REMOVE_STATION":
        return this.dispatchRemoveStation(action.payload);
      case "START_LINE":
        return this.dispatchStartLine(action.payload);
      case "ADD_STATION_TO_LINE":
        return this.dispatchAddStationToLine(action.payload);
      case "COMPLETE_LINE":
        return this.dispatchCompleteLine();
      case "CANCEL_LINE":
        return this.dispatchCancelLine();
      case "ADD_TRAIN":
        return this.dispatchAddTrain(action.payload);
      case "REMOVE_TRAIN":
        return this.dispatchRemoveTrain(action.payload);
      case "REMOVE_LINE":
        return this.dispatchRemoveLine(action.payload);
      case "PAUSE":
        return this.dispatchPause();
      case "RESUME":
        return this.dispatchResume();
      case "SET_SPEED":
        return this.dispatchSetSpeed(action.payload);
      default:
        return { success: false, error: `Unknown action` };
    }
  }

  private dispatchPlaceStation(payload: unknown): ActionResult {
    const { vertexX, vertexY } = payload as {
      vertexX: number;
      vertexY: number;
    };
    const result = this.stationManager.placeStation(vertexX, vertexY);
    if (result.success) {
      this.audio?.playCashRegister();
      this.notifyListeners();
    }
    return result;
  }

  private dispatchRemoveStation(payload: unknown): ActionResult {
    const { stationId } = payload as { stationId: string };
    const result = this.stationManager.removeStation(stationId);
    if (result.success) {
      this.notifyListeners();
    }
    return result;
  }

  private dispatchStartLine(payload: unknown): ActionResult {
    const { color } = payload as { color: LineColor };
    const result = this.lineManager.startLine(color);
    if (result.success) {
      this.notifyListeners();
    }
    return result;
  }

  private dispatchAddStationToLine(payload: unknown): ActionResult {
    const { stationId } = payload as { stationId: string };
    const result = this.lineManager.addStationToLine(stationId);
    if (result.success) {
      this.notifyListeners();
    }
    return result;
  }

  private dispatchCompleteLine(): ActionResult {
    const result = this.lineManager.completeLine();
    if (result.success) {
      // Add initial train to the line
      const line = result.data as MetroLine;
      deductLineCost(this.state, line, this.audio);
      this.trainManager.addTrainToLine(line.id);
      this.save();
      this.notifyListeners();
    }
    return result;
  }

  private dispatchCancelLine(): ActionResult {
    this.lineManager.cancelLine();
    this.notifyListeners();
    return { success: true };
  }

  private dispatchAddTrain(payload: unknown): ActionResult {
    const { lineId } = payload as { lineId: string };
    const result = this.trainManager.addTrainToLine(lineId);
    if (result.success) {
      this.notifyListeners();
    }
    return result;
  }

  private dispatchRemoveTrain(payload: unknown): ActionResult {
    const { lineId, trainId } = payload as {
      lineId: string;
      trainId?: string;
    };
    const result = this.trainManager.removeTrainFromLine(lineId, trainId);
    if (result.success) {
      this.notifyListeners();
    }
    return result;
  }

  private dispatchRemoveLine(payload: unknown): ActionResult {
    const { lineId } = payload as { lineId: string };
    const result = this.lineManager.removeLine(lineId);
    if (result.success) {
      this.save();
      this.notifyListeners();
    }
    return result;
  }

  private dispatchPause(): ActionResult {
    this.state.isPaused = true;
    this.save();
    this.notifyListeners();
    return { success: true };
  }

  private dispatchResume(): ActionResult {
    this.state.isPaused = false;
    this.save();
    this.notifyListeners();
    return { success: true };
  }

  private dispatchSetSpeed(payload: unknown): ActionResult {
    const { speed } = payload as { speed: number };
    if (speed !== 1 && speed !== 2 && speed !== 4) {
      return { success: false, error: "Invalid speed value" };
    }
    this.state.speed = speed;
    this.save();
    this.notifyListeners();
    return { success: true };
  }

  // ========================================================================
  // State Access
  // ========================================================================

  /**
   * Get the current game state (read-only)
   */
  getState(): Readonly<GameState> {
    return this.state;
  }

  // ========================================================================
  // Observer Pattern
  // ========================================================================

  /**
   * Subscribe to state changes
   * @returns Unsubscribe function
   */
  subscribe(listener: StateChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Notify all listeners of state change
   */
  private notifyListeners(): void {
    this.listeners.forEach((listener) => listener(this.state));
  }

  // ========================================================================
  // Persistence
  // ========================================================================

  /**
   * Save the current game state
   */
  save(): void {
    saveGameState(this.state);
  }

  /**
   * Clear saved game
   */
  clearSaved(): void {
    clearSavedGame();
  }

  /**
   * Check if a saved game exists
   */
  static hasSavedGame(): boolean {
    return hasSavedGame();
  }

  // ========================================================================
  // Simulation Control
  // ========================================================================

  /**
   * Initialize trains for simulation
   * Called when transitioning to simulation screen
   */
  initializeSimulation(): void {
    initializeTrains(this.state);
  }

  /**
   * Check if simulation is paused
   */
  isPaused(): boolean {
    return this.state.isPaused;
  }

  /**
   * Get current simulation speed
   */
  getSpeed(): number {
    return this.state.speed;
  }

  /**
   * Toggle pause state
   */
  togglePause(): void {
    this.state.isPaused = !this.state.isPaused;
    this.save();
    this.notifyListeners();
  }

  setAudioPlayer(audio: IAudioPlayer | undefined): void {
    this.audio = audio;
  }

  private replaceState(state: GameState): void {
    this.state = state;
    this.stationManager = new StationManager(this.state);
    this.lineManager = new LineManager(this.state);
    this.trainManager = new TrainManager(this.state);
  }

  private countMovingTrains(): number {
    return this.state.lines.reduce(
      (count, line) =>
        count + line.trains.filter((train) => train.state === "MOVING").length,
      0,
    );
  }

  private readonly random = (): number => {
    let state = this.state.randomState ?? this.state.seed >>> 0;
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    this.state.randomState = state;
    return state / 0x100000000;
  };
}
