export type ReactionPresetKey = 'coral' | 'labyrinth' | 'mitosis' | 'fingerprint' | 'chaos';
export type ReactionPaletteKey = 'biocyber' | 'mechanicus' | 'abyss' | 'porcelain';

export interface ReactionPreset {
  label: string;
  feed: number;
  kill: number;
}

export const REACTION_PRESETS: Record<ReactionPresetKey, ReactionPreset> = {
  coral: { label: '珊瑚生长 (Coral)', feed: 0.0545, kill: 0.062 },
  labyrinth: { label: '迷宫沟壑 (Labyrinth)', feed: 0.029, kill: 0.057 },
  mitosis: { label: '细胞分裂 (Mitosis)', feed: 0.0367, kill: 0.0649 },
  fingerprint: { label: '指纹条带 (Fingerprints)', feed: 0.037, kill: 0.06 },
  chaos: { label: '混沌脉冲 (Chaos)', feed: 0.026, kill: 0.051 },
};

export const PALETTE_INDEX: Record<ReactionPaletteKey, number> = {
  biocyber: 0,
  mechanicus: 1,
  abyss: 2,
  porcelain: 3,
};

export interface ReactionParams {
  preset: ReactionPresetKey;
  feed: number;
  kill: number;
  diffU: number;
  diffV: number;
  stepsPerFrame: number;
  brushRadius: number;
  reliefHeight: number;
  palette: ReactionPaletteKey;
}

export const DEFAULT_REACTION_PARAMS: ReactionParams = {
  preset: 'coral',
  feed: REACTION_PRESETS.coral.feed,
  kill: REACTION_PRESETS.coral.kill,
  diffU: 1.0,
  diffV: 0.5,
  stepsPerFrame: 12,
  brushRadius: 0.038,
  reliefHeight: 6.5,
  palette: 'biocyber',
};
