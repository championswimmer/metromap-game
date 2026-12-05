import "./style.css";
import { GameController } from "../core/game/GameController";
import { MapGenerator } from "../core/game/MapGenerator";
import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE } from "../core/game/config";
import type { GameState } from "../core/game/models/GameState";
import type { LineColor } from "../core/game/models/MetroLine";
import { LINE_COLORS, LINE_COLOR_HEX } from "../core/game/models/MetroLine";
import type { Station } from "../core/game/models/Station";
import type {
  GameAction,
  SimulationSpeed,
  Vector2,
  VisualizationMode,
} from "../core/interfaces/types";
import {
  Camera,
  GpuWorldRenderer,
  SceneBuilder,
  type GpuScene,
} from "./renderer";

type AppMode = "BUILD" | "SIMULATION";
type StationTool = "NONE" | "PLACE" | "REMOVE";

interface DraftLine {
  color: LineColor;
  stationIds: string[];
}

const DEFAULT_SEED = 20250101;
const DRAG_THRESHOLD = 5;
const MAX_FRAME_DELTA_MS = 250;

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("MetroMap v2 requires an #app element");

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(
  text: string,
  onClick: () => void,
  className = "v2-button",
): HTMLButtonElement {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function moneyText(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function clockText(value: number): string {
  const date = new Date(value);
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function cssColor(color: LineColor): string {
  return `#${LINE_COLOR_HEX[color].toString(16).padStart(6, "0")}`;
}

const app = element("main", "v2-app");
const canvas = element("canvas", "v2-canvas");
canvas.setAttribute("aria-label", "Interactive metro map");
const worldLayer = element("section", "v2-main");
worldLayer.setAttribute("aria-label", "Metro map tools");
const footer = element("footer", "v2-footer");
app.append(canvas, worldLayer);
root.replaceChildren(app);

const topbar = element("header", "v2-topbar");
const brand = element("div", "v2-brand");
const brandMark = element("div", "v2-brand-mark", "M");
const brandCopy = element("div", "v2-brand-copy");
brandCopy.append(
  element("strong", "", "MetroMap"),
  element("span", "", "Design · Simulate · Optimize"),
);
brand.append(brandMark, brandCopy);

const stats = element("div", "v2-stats");
const statNodes = {
  seed: createStat("Map seed"),
  money: createStat("Balance"),
  stations: createStat("Stations"),
  time: createStat("City time"),
};
Object.values(statNodes).forEach(({ node }) => stats.append(node));

function createStat(label: string): {
  node: HTMLDivElement;
  value: HTMLDivElement;
} {
  const node = element("div", "v2-stat");
  const value = element("div", "v2-stat-value", "—");
  node.append(element("div", "v2-stat-label", label), value);
  return { node, value };
}

const topActions = element("div", "v2-top-actions");
const seedInput = element("input", "v2-seed-input");
seedInput.type = "text";
seedInput.inputMode = "numeric";
seedInput.maxLength = 10;
seedInput.setAttribute("aria-label", "Map seed");
seedInput.value = String(DEFAULT_SEED);

const newMapButton = button("New map", () => createNewMap());
const restoreButton = button("Restore", () => restoreSaved());
restoreButton.disabled = !GameController.hasSavedGame();
topActions.append(seedInput, newMapButton, restoreButton);
topbar.append(brand, stats, topActions);
app.prepend(topbar);
app.append(footer);

const toolbar = element("div", "v2-toolbar v2-panel");
const stationTools = element("div", "v2-tool-group");
const placeButton = button("+ Station", () => setStationTool("PLACE"));
const removeButton = button("− Station", () => setStationTool("REMOVE"));
const lineButton = button("+ Line", () => beginLine());
const completeButton = button("Complete", () => completeLine());
const cancelButton = button("Cancel", () => cancelLine());
completeButton.hidden = true;
cancelButton.hidden = true;
stationTools.append(placeButton, removeButton, lineButton, completeButton);
stationTools.append(cancelButton);

const colorRow = element("div", "v2-color-row");
colorRow.hidden = true;
for (const color of LINE_COLORS) {
  const colorButton = button(
    "",
    () => selectLineColor(color),
    "v2-color-button",
  );
  colorButton.style.backgroundColor = cssColor(color);
  colorButton.title = color;
  colorButton.setAttribute("aria-label", `${color} line`);
  colorButton.dataset.color = color;
  colorRow.append(colorButton);
}

const modeGroup = element("div", "v2-mode-group");
for (const [label, value] of [
  ["Map", "DEFAULT"],
  ["Homes", "RESIDENTIAL"],
  ["Offices", "OFFICE"],
  ["Layers", "BOTH"],
] as const) {
  const modeButton = button(
    label,
    () => setVisualizationMode(value),
    "v2-segment",
  );
  modeButton.dataset.mode = value;
  modeGroup.append(modeButton);
}
toolbar.append(stationTools, colorRow, modeGroup);
worldLayer.append(toolbar);

const sidebar = element("aside", "v2-sidebar v2-panel");
sidebar.append(element("h2", "v2-panel-title", "Your network"));
const lineList = element("div", "v2-line-list");
sidebar.append(lineList);
worldLayer.append(sidebar);

const stationDetail = element("aside", "v2-detail v2-panel");
stationDetail.hidden = true;
worldLayer.append(stationDetail);

const statusText = element("div", "v2-status", "Preparing renderer…");
statusText.setAttribute("role", "status");
statusText.setAttribute("aria-live", "polite");
const backendText = element("div", "v2-backend", "GPU · INITIALIZING");
const simulationControls = element("div", "v2-top-actions");
const phaseButton = button(
  "Start simulation",
  () => togglePhase(),
  "v2-button is-primary",
);
const pauseButton = button("Pause", () => togglePause());
const speedGroup = element("div", "v2-top-actions");
for (const speed of [1, 2, 4] as const) {
  const speedButton = button(`${speed}×`, () => setSpeed(speed), "v2-segment");
  speedButton.dataset.speed = String(speed);
  speedGroup.append(speedButton);
}
pauseButton.hidden = true;
speedGroup.hidden = true;
simulationControls.append(phaseButton, pauseButton, speedGroup);
footer.append(statusText, simulationControls, backendText);

let controller: GameController = GameController.createNew(
  DEFAULT_SEED,
  new MapGenerator(DEFAULT_SEED).generate(),
);
let appMode: AppMode = "BUILD";
let stationTool: StationTool = "NONE";
let visualizationMode: VisualizationMode = "DEFAULT";
let draftLine: DraftLine | null = null;
let selectedStationId: string | null = null;
let detailStationId: string | null = null;
let isPickingColor = false;
let lastTimestamp = performance.now();
let unsubscribe: (() => void) | undefined;
let dragging = false;
let movedWhileDragging = false;
let pointerId: number | null = null;
let dragOrigin = { x: 0, y: 0 };
let lastPointer = { x: 0, y: 0 };

const camera = new Camera();
const sceneBuilder = new SceneBuilder();
let cachedStaticScene: GpuScene | null = null;
let lineListSignature = "";
let activeCanvas = canvas;
const renderer = new GpuWorldRenderer(canvas, { observeResize: false });

function setStatus(message: string, isError = false): void {
  statusText.textContent = message;
  statusText.classList.toggle("is-error", isError);
}

function parseSeed(value: string): number {
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed))
    return Math.floor(Math.random() * 1_000_000_000);
  return Math.abs(parsed) >>> 0;
}

function bindController(next: GameController, restored = false): void {
  unsubscribe?.();
  controller = next;
  cachedStaticScene = null;
  lineListSignature = "";
  appMode = "BUILD";
  stationTool = "NONE";
  draftLine = null;
  isPickingColor = false;
  selectedStationId = null;
  unsubscribe = controller.subscribe(refresh);
  seedInput.value = String(controller.getState().seed);
  resize();
  camera.fit(MAP_WIDTH * TILE_SIZE, MAP_HEIGHT * TILE_SIZE);
  refresh();
  setStatus(
    restored
      ? "Restored saved network."
      : `Generated ${controller.getState().map.mapType.toLowerCase()} map ${controller.getState().seed}.`,
  );
}

function createNewMap(): void {
  cancelLine();
  const seed = parseSeed(seedInput.value);
  const next = GameController.createNew(
    seed,
    new MapGenerator(seed).generate(),
  );
  bindController(next);
  next.save();
}

function restoreSaved(): void {
  const saved = GameController.loadSaved();
  if (!saved) {
    setStatus("No valid saved game was found.", true);
    return;
  }
  bindController(saved, true);
}

function dispatch(action: GameAction): boolean {
  const result = controller.dispatch(action);
  if (!result.success) {
    setStatus(result.error ?? "That action could not be completed.", true);
    return false;
  }
  if (
    action.type === "PLACE_STATION" ||
    action.type === "REMOVE_STATION" ||
    action.type === "COMPLETE_LINE" ||
    action.type === "REMOVE_LINE"
  ) {
    cachedStaticScene = null;
  }
  setStatus("Network updated.");
  return true;
}

function setStationTool(tool: StationTool): void {
  if (draftLine || isPickingColor) cancelLine();
  stationTool = stationTool === tool ? "NONE" : tool;
  refreshControls();
  setStatus(
    stationTool === "PLACE"
      ? "Click a clear grid vertex to place a station."
      : stationTool === "REMOVE"
        ? "Click an unused station to remove it."
        : "Station tool cleared.",
  );
}

function beginLine(): void {
  if (appMode !== "BUILD") {
    setStatus("Return to building mode before creating a line.", true);
    return;
  }
  stationTool = "NONE";
  selectedStationId = null;
  isPickingColor = true;
  colorRow.hidden = false;
  completeButton.hidden = true;
  cancelButton.hidden = false;
  refreshControls();
  setStatus("Choose one of the 12 line colors.");
}

function selectLineColor(color: LineColor): void {
  if (
    !dispatch({
      type: "START_LINE",
      payload: { color },
    })
  )
    return;
  draftLine = { color, stationIds: [] };
  isPickingColor = false;
  colorRow.hidden = true;
  completeButton.hidden = false;
  refreshControls();
  setStatus(`Click stations to add them to the ${color} line.`);
}

function completeLine(): void {
  if (!draftLine) return;
  if (
    !dispatch({
      type: "COMPLETE_LINE",
    })
  )
    return;
  draftLine = null;
  isPickingColor = false;
  refreshControls();
}

function cancelLine(): void {
  if (draftLine) {
    controller.dispatch({ type: "CANCEL_LINE" });
  } else if (isPickingColor) {
    setStatus("Line creation cancelled.");
  }
  draftLine = null;
  isPickingColor = false;
  selectedStationId = null;
  refreshControls();
}

function setVisualizationMode(mode: VisualizationMode): void {
  cachedStaticScene = null;
  visualizationMode = mode;
  for (const node of modeGroup.querySelectorAll<HTMLButtonElement>(
    ".v2-segment",
  )) {
    node.classList.toggle("is-active", node.dataset.mode === mode);
  }
  setStatus(`Visualization: ${mode.toLowerCase()}.`);
}

function togglePhase(): void {
  if (appMode === "BUILD") {
    controller.initializeSimulation();
    controller.dispatch({ type: "RESUME" });
    appMode = "SIMULATION";
    stationTool = "NONE";
    cancelLine();
    selectedStationId = null;
    setStatus("Simulation running.");
  } else {
    controller.dispatch({ type: "PAUSE" });
    controller.save();
    appMode = "BUILD";
    selectedStationId = null;
    setStatus("Back in building mode.");
  }
  refreshControls();
  refresh();
}

function togglePause(): void {
  if (controller.isPaused()) {
    if (dispatch({ type: "RESUME" })) setStatus("Simulation resumed.");
  } else if (dispatch({ type: "PAUSE" })) {
    setStatus("Simulation paused.");
  }
}

function setSpeed(speed: SimulationSpeed): void {
  dispatch({ type: "SET_SPEED", payload: { speed } });
}

function addStationToDraft(station: Station): void {
  if (!draftLine) return;
  if (
    dispatch({
      type: "ADD_STATION_TO_LINE",
      payload: { stationId: station.id },
    })
  ) {
    draftLine.stationIds.push(station.id);
    refreshControls();
    setStatus(
      `${draftLine.color} line: ${draftLine.stationIds.length} station${draftLine.stationIds.length === 1 ? "" : "s"} selected.`,
    );
  }
}

function hitStation(point: Vector2): Station | undefined {
  const state = controller.getState();
  const threshold = 12 / Math.max(camera.getState().zoom * TILE_SIZE, 0.2);
  return state.stations.find(
    (station) =>
      Math.hypot(station.vertexX - point.x, station.vertexY - point.y) <=
      threshold,
  );
}

function handleMapClick(screenPoint: Vector2): void {
  const screenWorld = camera.screenToWorld(screenPoint.x, screenPoint.y);
  const world = {
    x: screenWorld.x / TILE_SIZE,
    y: screenWorld.y / TILE_SIZE,
  };
  const nearest = hitStation(world);
  if (appMode === "SIMULATION") {
    selectedStationId = nearest?.id ?? null;
    renderStationDetail();
    return;
  }

  if (draftLine) {
    if (nearest) addStationToDraft(nearest);
    else setStatus("Choose an existing station for this line.", true);
    return;
  }

  if (stationTool === "REMOVE") {
    if (!nearest) {
      setStatus("No station selected.", true);
      return;
    }
    dispatch({ type: "REMOVE_STATION", payload: { stationId: nearest.id } });
    return;
  }

  if (stationTool === "PLACE") {
    dispatch({
      type: "PLACE_STATION",
      payload: {
        vertexX: Math.round(world.x),
        vertexY: Math.round(world.y),
      },
    });
  }
}

function localPointer(event: PointerEvent | WheelEvent): Vector2 {
  const bounds = activeCanvas.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function onWheel(event: WheelEvent): void {
  event.preventDefault();
  const point = localPointer(event);
  camera.zoomAt(point.x, point.y, event.deltaY < 0 ? 1.12 : 1 / 1.12);
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return;
  const point = localPointer(event);
  pointerId = event.pointerId;
  dragOrigin = point;
  lastPointer = point;
  dragging = true;
  movedWhileDragging = false;
  if (event.isTrusted) activeCanvas.setPointerCapture(event.pointerId);
}

function onPointerMove(event: PointerEvent): void {
  if (!dragging || pointerId !== event.pointerId) return;
  const point = localPointer(event);
  if (
    Math.hypot(point.x - dragOrigin.x, point.y - dragOrigin.y) > DRAG_THRESHOLD
  ) {
    movedWhileDragging = true;
  }
  if (movedWhileDragging) {
    camera.panByScreen(point.x - lastPointer.x, point.y - lastPointer.y);
    activeCanvas.classList.add("is-dragging");
  }
  lastPointer = point;
}

function onPointerUp(event: PointerEvent): void {
  if (!dragging || pointerId !== event.pointerId) return;
  const wasDrag = movedWhileDragging;
  dragging = false;
  pointerId = null;
  activeCanvas.classList.remove("is-dragging");
  if (activeCanvas.hasPointerCapture(event.pointerId)) {
    activeCanvas.releasePointerCapture(event.pointerId);
  }
  if (!wasDrag) handleMapClick(localPointer(event));
}

function onPointerCancel(): void {
  dragging = false;
  pointerId = null;
  movedWhileDragging = false;
  activeCanvas.classList.remove("is-dragging");
}

function bindCanvas(target: HTMLCanvasElement): void {
  target.addEventListener("wheel", onWheel, { passive: false });
  target.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointermove", onPointerMove);
  target.addEventListener("pointerup", onPointerUp);
  target.addEventListener("pointercancel", onPointerCancel);
}

bindCanvas(activeCanvas);
renderer.onCanvasReplaced((replacement, previous) => {
  activeCanvas = replacement;
  activeCanvas.setAttribute("aria-label", "Interactive metro map");
  bindCanvas(activeCanvas);
  observer.unobserve(previous);
  observer.observe(activeCanvas);
  resize();
});

function refreshControls(): void {
  placeButton.classList.toggle("is-active", stationTool === "PLACE");
  removeButton.classList.toggle("is-active", stationTool === "REMOVE");
  lineButton.classList.toggle("is-active", isPickingColor || !!draftLine);
  lineButton.disabled = appMode === "SIMULATION";
  lineButton.hidden = !!draftLine || isPickingColor;
  completeButton.hidden = !draftLine;
  cancelButton.hidden = !draftLine && !isPickingColor;
  colorRow.hidden = !isPickingColor;
  completeButton.disabled = !draftLine || draftLine.stationIds.length < 2;
  phaseButton.textContent =
    appMode === "BUILD" ? "Start simulation" : "Back to building";
  pauseButton.hidden = appMode !== "SIMULATION";
  speedGroup.hidden = appMode !== "SIMULATION";
  stationTools.querySelectorAll<HTMLButtonElement>("button").forEach((node) => {
    if (node !== lineButton && node !== completeButton && node !== cancelButton)
      node.disabled = appMode === "SIMULATION";
  });
  sidebar.hidden = false;
  const state = controller.getState();
  pauseButton.textContent = state.isPaused ? "Resume" : "Pause";
  for (const node of speedGroup.querySelectorAll<HTMLButtonElement>(
    ".v2-segment",
  )) {
    node.classList.toggle(
      "is-active",
      Number(node.dataset.speed) === state.speed,
    );
  }
  renderLineList(state);
}

function renderLineList(state: Readonly<GameState>): void {
  const nextSignature = JSON.stringify([
    appMode,
    state.lines.map((line) => [
      line.id,
      line.color,
      line.stationIds,
      line.isLoop,
      line.trains.length,
    ]),
  ]);
  if (nextSignature === lineListSignature) return;
  lineListSignature = nextSignature;

  if (state.lines.length === 0) {
    lineList.replaceChildren(
      element(
        "div",
        "v2-empty",
        "No lines yet. Place stations, then choose a color to connect them.",
      ),
    );
    return;
  }

  const cards: HTMLDivElement[] = [];
  for (const line of state.lines) {
    const card = element("div", "v2-line-card");
    const heading = element("div", "v2-line-heading");
    const name = element("div", "v2-line-name");
    const swatch = element("span", "v2-line-swatch");
    swatch.style.backgroundColor = cssColor(line.color);
    name.append(
      swatch,
      element(
        "span",
        "",
        `${line.color} · ${line.isLoop ? line.stationIds.length - 1 : line.stationIds.length} stops`,
      ),
    );
    const deleteButton = button(
      "Delete",
      () => dispatch({ type: "REMOVE_LINE", payload: { lineId: line.id } }),
      "v2-icon-button",
    );
    deleteButton.disabled = appMode === "SIMULATION";
    heading.append(name, deleteButton);

    const actions = element("div", "v2-line-actions");
    const trainLabel = element(
      "span",
      "v2-stat-value",
      `${line.trains.length} train${line.trains.length === 1 ? "" : "s"}`,
    );
    const trains = element("div", "v2-line-trains");
    const removeTrain = button(
      "−",
      () => dispatch({ type: "REMOVE_TRAIN", payload: { lineId: line.id } }),
      "v2-icon-button",
    );
    const addTrain = button(
      "+",
      () => dispatch({ type: "ADD_TRAIN", payload: { lineId: line.id } }),
      "v2-icon-button",
    );
    removeTrain.disabled = line.trains.length <= 1;
    addTrain.disabled = line.trains.length >= 5;
    trains.append(removeTrain, addTrain);
    actions.append(trainLabel, trains);
    card.append(heading, actions);
    cards.push(card);
  }
  lineList.replaceChildren(...cards);
}

function renderStationDetail(): void {
  const state = controller.getState();
  const station = state.stations.find(({ id }) => id === selectedStationId);
  if (appMode !== "SIMULATION" || !station) {
    stationDetail.hidden = true;
    stationDetail.replaceChildren();
    detailStationId = null;
    return;
  }

  stationDetail.hidden = false;
  const waiting = String(station.passengers.length);
  const lineCount = String(
    state.lines.filter((line) => line.stationIds.includes(station.id)).length,
  );
  if (detailStationId === station.id) {
    setDetailValue("waiting", waiting);
    setDetailValue("lines", lineCount);
    return;
  }

  detailStationId = station.id;
  const heading = element("div", "v2-detail-header");
  heading.append(element("h3", "v2-detail-title", `Station ${station.label}`));
  const close = button(
    "×",
    () => {
      selectedStationId = null;
      renderStationDetail();
    },
    "v2-icon-button",
  );
  heading.append(close);
  const grid = element("div", "v2-detail-grid");
  grid.append(
    detailCell("Waiting", waiting, "waiting"),
    detailCell("Lines", lineCount, "lines"),
    detailCell("Grid X", String(station.vertexX), "grid-x"),
    detailCell("Grid Y", String(station.vertexY), "grid-y"),
  );
  stationDetail.replaceChildren(heading, grid);
}

function detailCell(label: string, value: string, key: string): HTMLDivElement {
  const cell = element("div", "v2-detail-cell", label);
  cell.append(element("strong", "", value));
  cell.dataset.detail = key;
  return cell;
}

function setDetailValue(key: string, value: string): void {
  const cell = stationDetail.querySelector<HTMLElement>(
    `[data-detail="${key}"] strong`,
  );
  if (cell) cell.textContent = value;
}

function refresh(): void {
  const state = controller.getState();
  statNodes.seed.value.textContent = String(state.seed);
  statNodes.money.value.textContent = moneyText(state.money);
  statNodes.stations.value.textContent = String(state.stations.length);
  statNodes.time.value.textContent = clockText(state.simulationTime);
  refreshControls();
  renderStationDetail();
}

function resize(): void {
  const bounds = activeCanvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(bounds.width));
  const height = Math.max(1, Math.round(bounds.height));
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.resize(width, height, pixelRatio);
  camera.resize(width, height);
  camera.fit(MAP_WIDTH * TILE_SIZE, MAP_HEIGHT * TILE_SIZE);
}

const observer = new ResizeObserver(() => resize());
observer.observe(activeCanvas);

async function start(): Promise<void> {
  await renderer.initialize();
  const restored = GameController.loadSaved();
  if (restored) bindController(restored, true);
  else bindController(controller);
  setVisualizationMode("DEFAULT");
  renderLoop(performance.now());
}

function renderLoop(timestamp: number): void {
  const elapsed = Math.min(
    MAX_FRAME_DELTA_MS,
    Math.max(0, timestamp - lastTimestamp),
  );
  lastTimestamp = timestamp;
  if (appMode === "SIMULATION") controller.update(elapsed);

  try {
    const state = controller.getState();
    const staticScene =
      cachedStaticScene ??
      sceneBuilder.buildStatic(state, {
        visualizationMode,
        draftLine,
      });
    cachedStaticScene = staticScene;
    const scene = sceneBuilder.buildDynamic(staticScene, state, draftLine);
    renderer.render(scene, camera.getState(), timestamp / 1000);
  } catch (error) {
    setStatus(
      `Render error: ${error instanceof Error ? error.message : String(error)}`,
      true,
    );
  }

  const backendName = renderer.backendName?.toUpperCase() ?? "GPU";
  backendText.textContent = `${backendName} · ${renderer.status.toUpperCase()}`;
  requestAnimationFrame(renderLoop);
}

void start().catch((error: unknown) => {
  setStatus(
    `Renderer failed: ${error instanceof Error ? error.message : String(error)}`,
    true,
  );
  backendText.textContent = "GPU · ERROR";
});
