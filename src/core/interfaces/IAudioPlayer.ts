export interface IAudioPlayer {
  setVolume(volume: number): void;
  getVolume(): number;
  playCashRegister(): void;
  playStationArrival(): void;
  playDoorChime(): void;
  playUIHover(): void;
  playUIClick(): void;
  updateMetroHum(activeTrainsCount: number, speedFactor: number): void;
  pause(): void;
  resume(): void;
  destroy(): void;
}
