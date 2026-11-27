// Settings model + presets. Mutations write through to Save and emit
// settings:changed so renderer, quality, audio, etc. can reapply live.

import { Save, type SettingsV1 } from './save';
import { Events } from './events';

export type GraphicsPreset = SettingsV1['graphics']['preset'];

export const PRESETS: Record<Exclude<GraphicsPreset, 'auto'>, SettingsV1['graphics']> = {
  low: {
    preset: 'low', shadowMap: 0, viewChunks: 2, pixelRatio: 1.0,
    bloom: false, windowLights: false, particles: 0.5, reflections: false,
  },
  medium: {
    preset: 'medium', shadowMap: 1024, viewChunks: 3, pixelRatio: 1.25,
    bloom: false, windowLights: true, particles: 0.8, reflections: true,
  },
  high: {
    preset: 'high', shadowMap: 2048, viewChunks: 4, pixelRatio: 1.5,
    bloom: true, windowLights: true, particles: 1.0, reflections: true,
  },
  ultra: {
    preset: 'ultra', shadowMap: 4096, viewChunks: 5, pixelRatio: 2.0,
    bloom: true, windowLights: true, particles: 1.5, reflections: true,
  },
};

export function applyPreset(preset: Exclude<GraphicsPreset, 'auto'>): void {
  Object.assign(Save.settings.graphics, PRESETS[preset]);
  Save.persistSettings();
  Events.emit('settings:changed', { key: 'graphics' });
}

export function setGraphics<K extends keyof SettingsV1['graphics']>(
  key: K, value: SettingsV1['graphics'][K],
): void {
  Save.settings.graphics[key] = value;
  // Manual override drops out of "auto" preset.
  if (key !== 'preset') Save.settings.graphics.preset = 'auto';
  Save.persistSettings();
  Events.emit('settings:changed', { key: 'graphics' });
}

export function setDensity<K extends keyof SettingsV1['density']>(
  key: K, value: number,
): void {
  Save.settings.density[key] = Math.max(0, Math.min(1.5, value));
  Save.persistSettings();
  Events.emit('settings:changed', { key: 'density' });
}

export function setAudio<K extends keyof SettingsV1['audio']>(
  key: K, value: SettingsV1['audio'][K],
): void {
  Save.settings.audio[key] = value;
  Save.persistSettings();
  Events.emit('settings:changed', { key: 'audio' });
}