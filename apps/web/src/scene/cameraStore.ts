import { create } from 'zustand';

/** 3D camera presets (CLAUDE.md R7); the user can still orbit, pan and zoom from any of them. */
export type CameraPreset = 'side' | 'top' | 'blueEnd' | 'yellowEnd' | 'ball' | 'robot';

export const CAMERA_PRESETS: { id: CameraPreset; label: string; title: string }[] = [
  { id: 'side', label: 'Side', title: 'Broadcast view from the side of the field' },
  { id: 'top', label: 'Top', title: 'Straight down onto the field' },
  { id: 'blueEnd', label: 'Blue end', title: 'From behind the blue goal' },
  { id: 'yellowEnd', label: 'Yellow end', title: 'From behind the yellow goal' },
  { id: 'ball', label: 'Ball', title: 'Follow the ball' },
  { id: 'robot', label: 'Robot', title: 'Follow the selected robot' },
];

interface CameraState {
  preset: CameraPreset;
  /** Bumped on every selection, so choosing the same preset again re-frames the view. */
  nonce: number;
  setPreset(preset: CameraPreset): void;
}

export const useCamera = create<CameraState>()((set, get) => ({
  preset: 'side',
  nonce: 0,
  setPreset: (preset) => set({ preset, nonce: get().nonce + 1 }),
}));
