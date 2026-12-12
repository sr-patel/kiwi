import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, Eye, Moon, Palette, Settings2, Sun, Zap } from 'lucide-react';
import { useAppStore } from '@/store';
import { getAccentHex } from '@/utils/accentColors';
import { SettingsCard, SettingsSlider, SettingsToggle } from '@/pages/settings/SettingsCard';
import { SettingsLibraryAdmin } from '@/pages/settings/SettingsLibraryAdmin';

type SettingsTab = 'general' | 'appearance' | 'view' | 'library';

const TABS: { id: SettingsTab; label: string; icon: React.ElementType; description: string }[] = [
  { id: 'general', label: 'General', icon: Settings2, description: 'Navigation and loading' },
  { id: 'appearance', label: 'Appearance', icon: Palette, description: 'Theme and colors' },
  { id: 'view', label: 'View', icon: Eye, description: 'Grid and detail view' },
  { id: 'library', label: 'Library & Sync', icon: Zap, description: 'Path, watcher, and database' },
];

const ACCENT_OPTIONS = [
  { name: 'Kiwi', value: 'kiwi' },
  { name: 'Orange', value: 'orange' },
  { name: 'Blue', value: 'blue' },
  { name: 'Green', value: 'green' },
  { name: 'Purple', value: 'purple' },
  { name: 'Red', value: 'red' },
  { name: 'Pink', value: 'pink' },
  { name: 'Teal', value: 'teal' },
  { name: 'Indigo', value: 'indigo' },
  { name: 'Cyan', value: 'cyan' },
  { name: 'Lime', value: 'lime' },
  { name: 'Amber', value: 'amber' },
] as const;

const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  const {
    theme,
    toggleTheme,
    accentColor,
    setAccentColor,
    useFolderThumbnails,
    setUseFolderThumbnails,
    useTagThumbnails,
    setUseTagThumbnails,
    showTagHoverPreview,
    setShowTagHoverPreview,
    enablePodcastMode,
    setEnablePodcastMode,
    requestPageSize,
    setRequestPageSize,
    infoBoxSize,
    setInfoBoxSize,
    autoplayGifsInGrid,
    setAutoplayGifsInGrid,
    transitionEffect,
    setTransitionEffect,
    detailScrollBehavior,
    setDetailScrollBehavior,
    defaultLandingPage,
    setDefaultLandingPage,
  } = useAppStore();

  const accentHex = getAccentHex(accentColor);
  const activeMeta = TABS.find((t) => t.id === activeTab)!;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-8 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-white hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Settings</h1>
            <p className="text-sm text-muted-foreground">Customize Kiwi and manage your library</p>
          </div>
        </div>

        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          {/* Sidebar nav */}
          <nav className="flex shrink-0 gap-2 overflow-x-auto pb-1 lg:w-56 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0">
            {TABS.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-card text-foreground shadow-sm dark:bg-card dark:text-foreground'
                      : 'text-muted-foreground hover:bg-white/60 dark:text-muted-foreground dark:hover:bg-muted/60'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" style={isActive ? { color: accentHex } : undefined} />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Content */}
          <div className="min-w-0 flex-1">
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-foreground">{activeMeta.label}</h2>
              <p className="text-sm text-muted-foreground">{activeMeta.description}</p>
            </div>

            {activeTab === 'general' && (
              <div className="space-y-4">
                <SettingsCard title="Default page">
                  <SettingsToggle
                    label="Start on Dashboard"
                    description="Open the statistics dashboard instead of the photo grid when launching Kiwi"
                    checked={defaultLandingPage !== 'all'}
                    onChange={(checked) => setDefaultLandingPage(checked ? 'dashboard' : 'all')}
                    accentHex={accentHex}
                  />
                </SettingsCard>

                <SettingsCard
                  title="Items per request"
                  description="How many items load per page when browsing folders and tags"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      aria-label="Items per request"
                      min={10}
                      max={500}
                      step={10}
                      value={requestPageSize}
                      onChange={(e) => setRequestPageSize(parseInt(e.target.value || '50', 10))}
                      className="w-28 rounded-lg border border-border bg-muted/50 px-3 py-2 text-foreground dark:border-border dark:bg-background dark:text-foreground"
                    />
                    <span className="text-sm text-muted-foreground">items (10–500)</span>
                  </div>
                </SettingsCard>

                <SettingsCard title="Folders">
                  <SettingsToggle
                    label="Folder thumbnails"
                    description="Use the first A–Z thumbnail as each folder's icon"
                    checked={!!useFolderThumbnails}
                    onChange={setUseFolderThumbnails}
                    accentHex={accentHex}
                  />
                </SettingsCard>

                <SettingsCard title="Tags">
                  <div className="space-y-4">
                    <SettingsToggle
                      label="Tag thumbnails"
                      description="Show a thumbnail of a random image from each tag on the Tags page"
                      checked={!!useTagThumbnails}
                      onChange={setUseTagThumbnails}
                      accentHex={accentHex}
                    />
                    <SettingsToggle
                      label="Tag hover preview button"
                      description="Show an info button on each tag that previews a random image when hovered"
                      checked={!!showTagHoverPreview}
                      onChange={setShowTagHoverPreview}
                      accentHex={accentHex}
                    />
                  </div>
                </SettingsCard>

                <SettingsCard title="Audio">
                  <SettingsToggle
                    label="Podcast mode"
                    description="Remember playback position for audio files"
                    checked={!!enablePodcastMode}
                    onChange={setEnablePodcastMode}
                    accentHex={accentHex}
                  />
                </SettingsCard>
              </div>
            )}

            {activeTab === 'appearance' && (
              <div className="space-y-4">
                <SettingsCard title="Theme">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted dark:border-border dark:bg-background dark:text-foreground dark:hover:bg-muted"
                  >
                    {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    Switch to {theme === 'dark' ? 'light' : 'dark'} mode
                  </button>
                </SettingsCard>

                <SettingsCard
                  title="Accent color"
                  description="Used for highlights, buttons, and chart accents"
                >
                  <div className="flex flex-wrap gap-4">
                    {ACCENT_OPTIONS.map(({ name, value }) => {
                      const isSelected = accentColor === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setAccentColor(value)}
                          aria-pressed={isSelected}
                          title={name}
                          className="group flex w-14 flex-col items-center gap-1.5 rounded-lg py-1 focus-visible:outline-none"
                        >
                          <span
                            className="grid size-9 place-items-center rounded-full transition-transform duration-200 ease-out-soft group-hover:scale-110 group-focus-visible:scale-110"
                            style={{
                              backgroundColor: getAccentHex(value),
                              boxShadow: isSelected
                                ? `0 0 0 2px var(--background), 0 0 0 4px ${getAccentHex(value)}`
                                : undefined,
                            }}
                          >
                            {isSelected && (
                              <Check className="size-4 text-white drop-shadow-sm" strokeWidth={3} />
                            )}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              isSelected ? 'text-foreground' : 'text-muted-foreground'
                            }`}
                          >
                            {name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </SettingsCard>
              </div>
            )}

            {activeTab === 'view' && (
              <div className="space-y-4">
                <SettingsCard title="Photo grid">
                  <SettingsToggle
                    label="Autoplay GIFs in grid"
                    description="Animate GIFs and WebPs in the grid instead of showing a static first frame"
                    checked={!!autoplayGifsInGrid}
                    onChange={setAutoplayGifsInGrid}
                    accentHex={accentHex}
                  />
                </SettingsCard>

                <SettingsCard title="Detail view">
                  <SettingsSlider
                    label="Info box size"
                    description="Width of the information panel in detailed view"
                    value={infoBoxSize}
                    min={50}
                    max={150}
                    step={10}
                    onChange={setInfoBoxSize}
                    formatValue={(v) => `${v}%`}
                    accentHex={accentHex}
                  />

                  <div className="mt-4 border-t border-border/60 pt-4 dark:border-border">
                    <div className="mb-1 font-medium text-foreground">Scroll wheel behavior</div>
                    <p className="mb-3 text-sm text-muted-foreground">
                      Choose what scrolling on an image does in detailed view. Hold Ctrl to zoom or Shift to
                      pan as an override.
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'zoom',
                            label: 'Zoom in / out',
                            hint: 'Zooms smoothly toward your cursor',
                          },
                          {
                            id: 'pan',
                            label: 'Pan vertically',
                            hint: 'Scrolls up & down when zoomed or overflowing',
                          },
                        ] as const
                      ).map((option) => {
                        const isSelected = (detailScrollBehavior ?? 'zoom') === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setDetailScrollBehavior(option.id)}
                            className={`flex flex-col items-start rounded-lg px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'text-white'
                                : 'bg-muted text-foreground hover:bg-muted/80'
                            }`}
                            style={isSelected ? { backgroundColor: accentHex } : undefined}
                          >
                            <span className="text-sm font-medium">{option.label}</span>
                            <span
                              className={`text-xs ${isSelected ? 'text-white/80' : 'text-muted-foreground'}`}
                            >
                              {option.hint}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-4 border-t border-border/60 pt-4 dark:border-border">
                    <div className="mb-3 font-medium text-foreground">Image transition</div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(['none', 'slide', 'fade', 'zoom'] as const).map((effect) => (
                        <button
                          key={effect}
                          type="button"
                          onClick={() => setTransitionEffect(effect)}
                          className={`rounded-lg px-3 py-2 text-sm font-medium capitalize transition-colors ${
                            transitionEffect === effect
                              ? 'text-white'
                              : 'bg-muted text-foreground hover:bg-muted dark:bg-muted dark:text-foreground dark:hover:bg-muted'
                          }`}
                          style={transitionEffect === effect ? { backgroundColor: accentHex } : undefined}
                        >
                          {effect}
                        </button>
                      ))}
                    </div>
                  </div>
                </SettingsCard>
              </div>
            )}

            {activeTab === 'library' && <SettingsLibraryAdmin />}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
