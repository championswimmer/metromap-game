import { setEngine } from "./app/getEngine";
import { LoadScreen } from "./rendering/screens/LoadScreen";
import { MapPickerScreen } from "./rendering/screens/MapPickerScreen";
import { MetroBuildingScreen } from "./rendering/screens/MetroBuildingScreen";
import { userSettings } from "./app/utils/userSettings";
import { CreationEngine } from "./engine/engine";
import { GameController } from "./core/game/GameController";

/**
 * Importing these modules will automatically register their plugins with the engine.
 */
import "@pixi/sound";

// Create a new creation engine instance
const engine = new CreationEngine();
setEngine(engine);

(async () => {
  // Initialize the creation engine instance
  await engine.init({
    background: "#1E1E1E",
    resizeOptions: { minWidth: 0, minHeight: 0, letterbox: false },
  });

  // Initialize the user settings
  userSettings.init();

  // Show the load screen
  await engine.navigation.showScreen(LoadScreen);

  // Check if there's a saved game
  if (GameController.hasSavedGame()) {
    console.log("Saved game found, loading...");
    const controller = GameController.loadSaved({ audio: engine.audio });
    if (controller) {
      // Go directly to building screen with saved state
      const createScreen = Object.assign(
        () => {
          const screen = new MetroBuildingScreen();
          screen.setController(controller);
          return screen;
        },
        { assetBundles: MetroBuildingScreen.assetBundles },
      );
      await engine.navigation.showScreen(createScreen);
    } else {
      // Saved game corrupted, go to map picker
      await engine.navigation.showScreen(MapPickerScreen);
    }
  } else {
    // No saved game, show map picker
    await engine.navigation.showScreen(MapPickerScreen);
  }
})();
