import { sound } from "@pixi/sound";
import type {
  ApplicationOptions,
  DestroyOptions,
  RendererDestroyOptions,
} from "pixi.js";
import {
  Application,
  Assets,
  extensions,
  RendererType,
  ResizePlugin,
} from "pixi.js";
import "pixi.js/app";

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - This is a dynamically generated file by AssetPack
import manifest from "../manifest.json";

import { CreationAudioPlugin } from "./audio/AudioPlugin";
import { CreationNavigationPlugin } from "./navigation/NavigationPlugin";
import { CreationResizePlugin } from "./resize/ResizePlugin";
import { getResolution } from "./utils/getResolution";

extensions.remove(ResizePlugin);
extensions.add(CreationResizePlugin);
extensions.add(CreationAudioPlugin);
extensions.add(CreationNavigationPlugin);

/**
 * The main creation engine class.
 *
 * This is a lightweight wrapper around the PixiJS Application class.
 * It provides a few additional features such as:
 * - Navigation manager
 * - Audio manager
 * - Resize handling
 * - Visibility change handling (pause/resume sounds)
 *
 * It also initializes the PixiJS application and loads any assets in the `preload` bundle.
 */
export class CreationEngine extends Application {
  public get rendererBackend(): "webgpu" | "webgl" {
    return this.renderer.type === RendererType.WEBGPU ? "webgpu" : "webgl";
  }

  /** Initialize the application */
  public async init(opts: Partial<ApplicationOptions>): Promise<void> {
    opts.resizeTo ??= window;
    opts.resolution ??= getResolution();
    opts.autoDensity ??= true;

    try {
      await super.init({ ...opts, preference: "webgpu" });
    } catch (webGpuError) {
      console.warn(
        "WebGPU renderer initialization failed; retrying with WebGL.",
        webGpuError,
      );
      await super.init({ ...opts, preference: "webgl" });
    }

    // Append the application canvas to the document body
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "application");
    this.canvas.setAttribute(
      "aria-label",
      "MetroMap metro network building game",
    );
    this.canvas.setAttribute(
      "aria-description",
      "Use the on-screen controls to generate a map, place stations, draw lines, and run the simulation.",
    );
    document.getElementById("pixi-container")!.appendChild(this.canvas);
    // Add a visibility listener, so the app can pause sounds and screens
    document.addEventListener("visibilitychange", this.visibilityChange);

    // Init PixiJS assets with this asset manifest
    await Assets.init({ manifest, basePath: "assets" });
    await Assets.loadBundle("preload");

    // List all existing bundles names
    const allBundles = manifest.bundles.map(
      (item: { name: string }) => item.name,
    );
    // Start up background loading of all bundles
    Assets.backgroundLoadBundle(allBundles);
  }

  public override destroy(
    rendererDestroyOptions: RendererDestroyOptions = false,
    options: DestroyOptions = false,
  ): void {
    document.removeEventListener("visibilitychange", this.visibilityChange);
    super.destroy(rendererDestroyOptions, options);
  }

  /** Fire when document visibility changes - lose or regain focus */
  protected visibilityChange = () => {
    if (document.hidden) {
      this.audio.pause();
      sound.pauseAll();
      this.navigation.blur();
    } else {
      this.audio.resume();
      sound.resumeAll();
      this.navigation.focus();
    }
  };
}
