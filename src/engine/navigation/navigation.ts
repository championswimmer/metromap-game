import type { Ticker } from "pixi.js";
import { Assets, Container } from "pixi.js";

import type { CreationEngine } from "../engine";

export interface AppScreen extends Container {
  show?(): Promise<void>;
  hide?(): Promise<void>;
  pause?(): Promise<void>;
  resume?(): Promise<void>;
  prepare?(): Promise<void> | void;
  reset?(): void;
  update?(time: Ticker): void;
  resize?(width: number, height: number): void;
  blur?(): void;
  focus?(): void;
  onLoad?: (progress: number) => void;
}

export interface AppScreenConstructor {
  new (): AppScreen;
  assetBundles?: string[];
}

export type AppScreenFactory = (() => AppScreen) & {
  assetBundles?: string[];
};
export type AppScreenSource = AppScreenConstructor | AppScreenFactory;

export class Navigation {
  public app!: CreationEngine;
  public readonly container = new Container();
  public width = 0;
  public height = 0;
  public background?: AppScreen;
  public currentScreen?: AppScreen;
  public currentPopup?: AppScreen;

  private transitionQueue: Promise<void> = Promise.resolve();

  public init(app: CreationEngine): void {
    this.app = app;
  }

  public setBackground(source: AppScreenSource): Promise<void> {
    return this.enqueue(async () => {
      if (this.background) {
        await this.hideAndRemoveScreen(this.background);
      }
      this.background = this.createScreen(source);
      await this.addAndShowScreen(this.background);
    });
  }

  public showScreen(source: AppScreenSource): Promise<void> {
    return this.enqueue(async () => {
      const bundles = source.assetBundles;
      if (bundles?.length) {
        await Assets.loadBundle(bundles, (progress) => {
          this.currentScreen?.onLoad?.(progress * 100);
        });
      }
      this.currentScreen?.onLoad?.(100);

      const previous = this.currentScreen;
      const next = this.createScreen(source);
      this.currentScreen = next;

      if (previous) {
        await this.hideAndRemoveScreen(previous);
      }
      await this.addAndShowScreen(next);
    });
  }

  public presentPopup(source: AppScreenSource): Promise<void> {
    return this.enqueue(async () => {
      if (this.currentScreen) this.currentScreen.interactiveChildren = false;
      await this.currentScreen?.pause?.();

      if (this.currentPopup) {
        await this.hideAndRemoveScreen(this.currentPopup);
      }

      this.currentPopup = this.createScreen(source);
      await this.addAndShowScreen(this.currentPopup);
    });
  }

  public dismissPopup(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.currentPopup) return;

      const popup = this.currentPopup;
      this.currentPopup = undefined;
      await this.hideAndRemoveScreen(popup);

      if (this.currentScreen) {
        this.currentScreen.interactiveChildren = true;
        await this.currentScreen.resume?.();
      }
    });
  }

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.currentScreen?.resize?.(width, height);
    this.currentPopup?.resize?.(width, height);
    this.background?.resize?.(width, height);
  }

  public blur(): void {
    this.currentScreen?.blur?.();
    this.currentPopup?.blur?.();
    this.background?.blur?.();
  }

  public focus(): void {
    this.currentScreen?.focus?.();
    this.currentPopup?.focus?.();
    this.background?.focus?.();
  }

  public async destroy(): Promise<void> {
    await this.enqueue(async () => {
      if (this.currentPopup) await this.hideAndRemoveScreen(this.currentPopup);
      if (this.currentScreen)
        await this.hideAndRemoveScreen(this.currentScreen);
      if (this.background) await this.hideAndRemoveScreen(this.background);
      this.currentPopup = undefined;
      this.currentScreen = undefined;
      this.background = undefined;
      this.container.destroy({ children: true });
    });
  }

  public dispose(): void {
    const screens = [
      this.currentPopup,
      this.currentScreen,
      this.background,
    ].filter((screen): screen is AppScreen => !!screen);
    for (const screen of new Set(screens)) {
      if (screen.update) this.app.ticker.remove(screen.update, screen);
      screen.removeFromParent();
      screen.reset?.();
      screen.destroy({ children: true });
    }
    this.currentPopup = undefined;
    this.currentScreen = undefined;
    this.background = undefined;
    this.container.destroy({ children: true });
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const queued = this.transitionQueue.catch(() => undefined).then(operation);
    this.transitionQueue = queued;
    return queued;
  }

  private createScreen(source: AppScreenSource): AppScreen {
    if (source.prototype instanceof Container) {
      return new (source as AppScreenConstructor)();
    }
    return (source as AppScreenFactory)();
  }

  private async addAndShowScreen(screen: AppScreen): Promise<void> {
    if (!this.container.parent) {
      this.app.stage.addChild(this.container);
    }
    this.container.addChild(screen);
    await screen.prepare?.();
    screen.resize?.(this.width, this.height);

    if (screen.update) {
      this.app.ticker.add(screen.update, screen);
    }

    if (screen.show) {
      screen.interactiveChildren = false;
      try {
        await screen.show();
      } finally {
        if (!screen.destroyed) screen.interactiveChildren = true;
      }
    }
  }

  private async hideAndRemoveScreen(screen: AppScreen): Promise<void> {
    screen.interactiveChildren = false;
    await screen.hide?.();

    if (screen.update) {
      this.app.ticker.remove(screen.update, screen);
    }
    screen.removeFromParent();
    screen.reset?.();
    screen.destroy({ children: true });
  }
}
