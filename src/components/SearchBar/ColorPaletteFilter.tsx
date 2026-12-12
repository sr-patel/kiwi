import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pipette, Shuffle, X } from 'lucide-react';
import { useAppStore } from '@/store';
import { getAccentHex } from '@/utils/accentColors';

interface SwatchItem {
  name: string;
  hex: string;
}

interface PaletteMood {
  id: string;
  label: string;
  swatches: SwatchItem[];
}

const PALETTE_MOODS: PaletteMood[] = [
  {
    id: 'vibrant',
    label: 'Vibrant',
    swatches: [
      { name: 'Crimson', hex: '#e11d48' },
      { name: 'Coral', hex: '#f97316' },
      { name: 'Gold', hex: '#eab308' },
      { name: 'Emerald', hex: '#10b981' },
      { name: 'Azure', hex: '#3b82f6' },
      { name: 'Violet', hex: '#8b5cf6' },
    ],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    swatches: [
      { name: 'Blush', hex: '#fda4af' },
      { name: 'Peach', hex: '#fdba74' },
      { name: 'Mint', hex: '#6ee7b7' },
      { name: 'Sky', hex: '#7dd3fc' },
      { name: 'Lavender', hex: '#c4b5fd' },
      { name: 'Cream', hex: '#fef3c7' },
    ],
  },
  {
    id: 'moody',
    label: 'Moody',
    swatches: [
      { name: 'Wine', hex: '#881337' },
      { name: 'Rust', hex: '#9a3412' },
      { name: 'Forest', hex: '#14532d' },
      { name: 'Ocean', hex: '#1e3a8a' },
      { name: 'Plum', hex: '#581c87' },
      { name: 'Charcoal', hex: '#27272a' },
    ],
  },
  {
    id: 'neutrals',
    label: 'Neutral',
    swatches: [
      { name: 'Obsidian', hex: '#18181b' },
      { name: 'Slate', hex: '#64748b' },
      { name: 'Stone', hex: '#a8a29e' },
      { name: 'Sand', hex: '#d6d3d1' },
      { name: 'Ivory', hex: '#f4f4f5' },
      { name: 'Snow', hex: '#ffffff' },
    ],
  },
];

const TOLERANCE_PRESETS: Array<{ label: string; value: number }> = [
  { label: 'Strict', value: 35 },
  { label: 'Balanced', value: 55 },
  { label: 'Broad', value: 85 },
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [59, 130, 246];
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const rr = clamp(Math.round(r), 0, 255);
  const gg = clamp(Math.round(g), 0, 255);
  const bb = clamp(Math.round(b), 0, 255);
  return `#${((1 << 24) + (rr << 16) + (gg << 8) + bb).toString(16).slice(1)}`;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 60) [r1, g1, b1] = [c, x, 0];
  else if (hh < 120) [r1, g1, b1] = [x, c, 0];
  else if (hh < 180) [r1, g1, b1] = [0, c, x];
  else if (hh < 240) [r1, g1, b1] = [0, x, c];
  else if (hh < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
}

function hsvToHex(h: number, s: number, v: number): string {
  const [r, g, b] = hsvToRgb(h, s, v);
  return rgbToHex(r, g, b);
}

interface EyeDropperConstructor {
  new (): { open: () => Promise<{ sRGBHex: string }> };
}

export const ColorPaletteFilter: React.FC = () => {
  const filters = useAppStore((s) => s.filters);
  const setFilters = useAppStore((s) => s.setFilters);
  const accentColor = useAppStore((s) => s.accentColor);
  const accentHex = getAccentHex(accentColor);

  const [isOpen, setIsOpen] = useState(false);
  const [activeMood, setActiveMood] = useState<string>('vibrant');
  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>({ h: 217, s: 0.76, v: 0.96 });
  const [hexDraft, setHexDraft] = useState<string>('#3b82f6');
  const [localThreshold, setLocalThreshold] = useState<number>(filters.colorThreshold ?? 55);
  const containerRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);

  const activeColor = filters.color ?? null;
  const threshold = localThreshold;

  const supportsEyeDropper =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { EyeDropper?: EyeDropperConstructor }).EyeDropper === 'function';

  useEffect(
    () => () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    },
    [],
  );

  // Keep internal HSV + hex input synced when external color changes (e.g. from detail swatch click)
  useEffect(() => {
    if (!activeColor || isDraggingRef.current) return;
    const [r, g, b] = hexToRgb(activeColor);
    setHsv(rgbToHsv(r, g, b));
    setHexDraft(activeColor.toLowerCase());
  }, [activeColor]);

  useEffect(() => {
    if (filters.colorThreshold !== undefined) {
      setLocalThreshold(filters.colorThreshold);
    }
  }, [filters.colorThreshold]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const commitFilters = useCallback(
    (nextColor: string | null, nextThreshold: number) => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const currentFilters = useAppStore.getState().filters;
      setFilters({
        ...currentFilters,
        color: nextColor ? nextColor.toLowerCase() : null,
        colorThreshold: nextThreshold,
      });
    },
    [setFilters],
  );

  const scheduleCommit = useCallback(
    (nextColor: string | null, nextThreshold: number) => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        const currentFilters = useAppStore.getState().filters;
        setFilters({
          ...currentFilters,
          color: nextColor ? nextColor.toLowerCase() : null,
          colorThreshold: nextThreshold,
        });
      }, 120);
    },
    [setFilters],
  );

  const applyColor = useCallback(
    (hex: string | null) => {
      commitFilters(hex, localThreshold);
    },
    [commitFilters, localThreshold],
  );

  const updateThreshold = (nextThreshold: number, immediate = false) => {
    setLocalThreshold(nextThreshold);
    if (immediate) {
      commitFilters(activeColor, nextThreshold);
    } else {
      scheduleCommit(activeColor, nextThreshold);
    }
  };

  const pickFromPad = useCallback(
    (clientX: number, clientY: number, immediate = false) => {
      const pad = padRef.current;
      if (!pad) return;
      const rect = pad.getBoundingClientRect();
      const s = clamp((clientX - rect.left) / rect.width, 0, 1);
      const v = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
      const nextHsv = { h: hsv.h, s, v };
      setHsv(nextHsv);
      const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
      setHexDraft(nextHex);
      if (immediate) {
        commitFilters(nextHex, localThreshold);
      } else {
        scheduleCommit(nextHex, localThreshold);
      }
    },
    [commitFilters, hsv.h, localThreshold, scheduleCommit],
  );

  const handleHueChange = (nextHue: number) => {
    const nextHsv = { h: nextHue, s: Math.max(hsv.s, 0.25), v: Math.max(hsv.v, 0.25) };
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexDraft(nextHex);
    scheduleCommit(nextHex, localThreshold);
  };

  const handleEyeDropper = async () => {
    const EyeDropperApi = (window as unknown as { EyeDropper?: EyeDropperConstructor }).EyeDropper;
    if (!EyeDropperApi) return;
    try {
      const dropper = new EyeDropperApi();
      const result = await dropper.open();
      if (result?.sRGBHex) {
        applyColor(result.sRGBHex);
      }
    } catch {
      // User cancelled eyedropper
    }
  };

  const handleSurpriseColor = () => {
    const randomHue = Math.floor(Math.random() * 360);
    const randomSat = 0.55 + Math.random() * 0.35;
    const randomVal = 0.65 + Math.random() * 0.3;
    const nextHsv = { h: randomHue, s: randomSat, v: randomVal };
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexDraft(nextHex);
    applyColor(nextHex);
  };

  const handleHexInputChange = (raw: string) => {
    const cleaned = raw.startsWith('#') ? raw : `#${raw}`;
    setHexDraft(cleaned);
    if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
      applyColor(cleaned);
    }
  };

  // Visual match-range preview swatches around the current color
  const tolerancePreview = useMemo(() => {
    const baseHex = activeColor ?? hsvToHex(hsv.h, hsv.s, hsv.v);
    const [r, g, b] = hexToRgb(baseHex);
    const spread = Math.round(threshold * 0.65);
    return [
      rgbToHex(r - spread, g - spread * 0.5, b + spread * 0.4),
      rgbToHex(r - spread * 0.5, g - spread * 0.25, b + spread * 0.2),
      baseHex,
      rgbToHex(r + spread * 0.5, g + spread * 0.25, b - spread * 0.2),
      rgbToHex(r + spread, g + spread * 0.5, b - spread * 0.4),
    ];
  }, [activeColor, hsv, threshold]);

  const currentMood = PALETTE_MOODS.find((m) => m.id === activeMood) ?? PALETTE_MOODS[0];
  const pureHueHex = hsvToHex(hsv.h, 1, 1);
  const previewHex = activeColor ?? hsvToHex(hsv.h, hsv.s, hsv.v);

  return (
    <div className="relative shrink-0" ref={containerRef}>
      {/* Trigger Pill — fixed desktop min-width keeps popover anchored steadily */}
      <div className="inline-flex h-[42px] items-center justify-between rounded-lg border border-gray-300 bg-white dark:border-gray-700 dark:bg-gray-900 md:min-w-[126px]">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          aria-label={activeColor ? `Filter by color ${activeColor}` : 'Filter by color palette'}
          title={activeColor ? `Color filter: ${activeColor}` : 'Filter by color palette'}
          className="inline-flex h-full flex-1 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800"
        >
          {activeColor ? (
            <span
              className="h-4 w-4 rounded-full border border-white/40 transition-transform"
              style={{
                backgroundColor: activeColor,
                boxShadow: `0 0 10px ${activeColor}88`,
              }}
            />
          ) : (
            <span
              aria-hidden="true"
              className="relative inline-flex h-4 w-4 items-center justify-center rounded-full"
              style={{
                background:
                  'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-gray-900" />
            </span>
          )}
          <span className="hidden text-xs font-medium md:inline">
            {activeColor ? activeColor.toUpperCase() : 'Color'}
          </span>
        </button>

        {activeColor && (
          <button
            type="button"
            onClick={() => applyColor(null)}
            aria-label="Clear color filter"
            className="mr-1.5 cursor-pointer rounded p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Studio Color Picker Popover */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Color palette filter"
          className="absolute right-0 top-full z-30 mt-2 max-h-[min(70vh,560px)] w-[300px] overflow-y-auto overflow-x-hidden rounded-2xl border border-gray-200 bg-white/95 p-3.5 shadow-2xl backdrop-blur-md dark:border-gray-700/90 dark:bg-gray-900/95"
        >
          {/* Header */}
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/25"
                style={{ backgroundColor: previewHex }}
              />
              <span className="text-xs font-semibold tracking-wide text-gray-800 dark:text-gray-100">
                Color Studio
              </span>
            </div>
            <div className="flex items-center gap-1">
              {supportsEyeDropper && (
                <button
                  type="button"
                  onClick={() => void handleEyeDropper()}
                  title="Sample color from screen"
                  aria-label="Sample color from screen"
                  className="cursor-pointer rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
                >
                  <Pipette className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleSurpriseColor}
                title="Surprise color"
                aria-label="Pick a random color"
                className="cursor-pointer rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>
              {activeColor && (
                <button
                  type="button"
                  onClick={() => {
                    applyColor(null);
                    setIsOpen(false);
                  }}
                  className="ml-1 cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Interactive 2D Saturation × Brightness Spectrum Pad */}
          <div
            ref={padRef}
            onPointerDown={(e) => {
              isDraggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              pickFromPad(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!isDraggingRef.current) return;
              pickFromPad(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (isDraggingRef.current) {
                isDraggingRef.current = false;
                pickFromPad(e.clientX, e.clientY, true);
              }
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            className="relative h-32 w-full cursor-crosshair select-none overflow-hidden rounded-xl border border-black/10 shadow-inner dark:border-white/10"
            style={{
              backgroundColor: pureHueHex,
              backgroundImage:
                'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
            }}
          >
            {/* Crosshair Loupe */}
            <div
              className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.45)]"
              style={{
                left: `${hsv.s * 100}%`,
                top: `${(1 - hsv.v) * 100}%`,
                backgroundColor: previewHex,
              }}
            />
          </div>

          {/* Rainbow Hue Slider + Editable Hex Field */}
          <div className="mt-2.5 flex items-center gap-2.5">
            <input
              type="range"
              min={0}
              max={359}
              value={Math.round(hsv.h)}
              onChange={(e) => handleHueChange(Number(e.target.value))}
              aria-label="Hue"
              className="h-3 flex-1 cursor-pointer appearance-none rounded-full"
              style={{
                background:
                  'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
                accentColor: pureHueHex,
              }}
            />
            <input
              type="text"
              value={hexDraft.toUpperCase()}
              onChange={(e) => handleHexInputChange(e.target.value)}
              aria-label="Hex color code"
              maxLength={7}
              className="w-[74px] rounded-md border border-gray-300 bg-gray-50 px-1.5 py-1 text-center font-mono text-[11px] font-medium text-gray-800 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
            />
          </div>

          {/* Curated Mood Swatch Fan */}
          <div className="mt-3 border-t border-gray-200 pt-2.5 dark:border-gray-800">
            <div className="mb-2 flex items-center gap-1">
              {PALETTE_MOODS.map((mood) => {
                const isSelectedMood = mood.id === activeMood;
                return (
                  <button
                    key={mood.id}
                    type="button"
                    onClick={() => setActiveMood(mood.id)}
                    className={`flex-1 cursor-pointer rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors ${
                      isSelectedMood
                        ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                        : 'text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200'
                    }`}
                  >
                    {mood.label}
                  </button>
                );
              })}
            </div>

            {/* Expandable Pigment Ribbon */}
            <div className="flex h-8 w-full gap-1">
              {currentMood.swatches.map((swatch) => {
                const isSelected = activeColor?.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => applyColor(isSelected ? null : swatch.hex)}
                    aria-label={`Color ${swatch.name}`}
                    aria-pressed={isSelected}
                    title={`${swatch.name} (${swatch.hex.toUpperCase()})`}
                    className={`relative flex-1 cursor-pointer rounded-lg border transition-all duration-150 hover:flex-[1.6] ${
                      isSelected
                        ? 'flex-[1.5] ring-2 ring-offset-1 ring-offset-white dark:ring-offset-gray-900'
                        : 'border-black/10 dark:border-white/15'
                    }`}
                    style={{
                      backgroundColor: swatch.hex,
                      ...(isSelected ? { ['--tw-ring-color' as string]: accentHex } : undefined),
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* Visual Match Tolerance Range */}
          <div className="mt-3 border-t border-gray-200 pt-2.5 dark:border-gray-800">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Match Range</span>
              <div className="flex items-center gap-1">
                {TOLERANCE_PRESETS.map((preset) => {
                  const isCurrent = Math.abs(threshold - preset.value) <= 10;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => updateThreshold(preset.value, true)}
                      className={`cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                        isCurrent
                          ? 'bg-primary-soft text-primary'
                          : 'text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div
                aria-hidden="true"
                className="flex h-3.5 w-20 shrink-0 overflow-hidden rounded-full border border-black/10 dark:border-white/15"
                title="Approximate shade range matched"
              >
                {tolerancePreview.map((shade, idx) => (
                  <span key={`${shade}-${idx}`} className="flex-1" style={{ backgroundColor: shade }} />
                ))}
              </div>
              <input
                type="range"
                min={25}
                max={110}
                step={5}
                value={threshold}
                onChange={(e) => updateThreshold(Number(e.target.value))}
                aria-label="Color similarity tolerance"
                className="h-1.5 flex-1 cursor-pointer"
                style={{ accentColor: accentHex }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
