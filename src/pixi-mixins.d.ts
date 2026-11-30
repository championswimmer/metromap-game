import type { ProceduralAudio } from "./engine/audio/ProceduralAudio";
import type { Navigation } from "./engine/navigation/navigation";
import type { Viewport } from "./engine/viewport/Viewport";
import type {
  CreationResizePluginOptions,
  DeepRequired,
} from "./engine/resize/ResizePlugin";

declare global {
  namespace PixiMixins {
    interface Application extends DeepRequired<CreationResizePluginOptions> {
      audio: ProceduralAudio;
      navigation: Navigation;
      viewport: Viewport;
    }
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface ApplicationOptions extends CreationResizePluginOptions {}
  }
}

export {};
