export const UI = {
  background: 0x08111f,
  surface: 0x14213d,
  surfaceRaised: 0x1c2f52,
  surfaceMuted: 0x101b30,
  border: 0x315078,
  text: 0xf7fbff,
  textMuted: 0xa7b6ca,
  primary: 0x23b5d3,
  primaryDark: 0x0e7490,
  success: 0x22c55e,
  warning: 0xf59e0b,
  danger: 0xef476f,
  violet: 0x8b5cf6,
  residential: 0x34d399,
  office: 0xf472b6,
  mapLand: 0xe8edf2,
  mapWater: 0x38bdf8,
} as const;

export const isCompact = (width: number) => width < 700;
export const isMobile = (width: number) => width < 520;
export const pageMargin = (width: number) => (isMobile(width) ? 12 : 24);
export const controlHeight = (width: number) => (isMobile(width) ? 46 : 42);

export const readableFont =
  '"Avenir Next", "Segoe UI", Arial, Helvetica, sans-serif';
