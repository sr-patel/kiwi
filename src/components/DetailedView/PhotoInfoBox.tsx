import React, { useMemo, useState } from 'react';
import {
  Camera,
  MapPin,
  Calendar,
  FileText,
  Tag,
  Link2,
  Folder,
  ChevronDown,
  ChevronUp,
  Palette,
  Info,
  Copy,
  Check,
  Search,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { libraryService } from '@/services/libraryService';
import { getAccentColor } from '@/utils/accentColors';
import { shouldUseFileCard, getFileTypeInfo } from '@/utils/fileTypes';
import { findFolderById } from '@/utils/folderUrls';
import { renderClickableUrl, linkifyText } from '@/utils/linkify';
import type { FolderNode, PhotoMetadata } from '@/types';

const COLLAPSED_TAG_COUNT = 10;

function isExternalUrl(value: string | undefined | null) {
  if (!value) return false;
  if (/^https?:\/\//i.test(value)) return true;
  if (value.startsWith('/api/')) return false;
  return false;
}

function getFolderNames(folderTree: FolderNode[] | null, folderIds: string[]): string[] {
  if (!folderTree || !folderIds.length) return [];
  return folderIds
    .map((id) => findFolderById(folderTree, id)?.name)
    .filter((name): name is string => typeof name === 'string');
}

function parseExifEntries(value: unknown): Array<[string, unknown]> {
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    return Object.entries(parsed as Record<string, unknown>);
  } catch {
    return [];
  }
}

function rgbToHex(color: number[]): string {
  const r = Math.max(0, Math.min(255, Math.round(color[0] ?? 0)));
  const g = Math.max(0, Math.min(255, Math.round(color[1] ?? 0)));
  const b = Math.max(0, Math.min(255, Math.round(color[2] ?? 0)));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function SectionHeading({
  icon: Icon,
  label,
  trailing,
}: {
  icon: LucideIcon;
  label: string;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/55">
        <Icon className="h-3.5 w-3.5 text-white/50" />
        <span>{label}</span>
      </div>
      {trailing}
    </div>
  );
}

function DetailRow({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5 text-xs leading-relaxed">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/45" />
      <div className="min-w-0 flex-1">
        <span className="mr-1.5 text-white/50">{label}</span>
        <span className="text-white/90">{children}</span>
      </div>
    </div>
  );
}

interface PhotoInfoBoxProps {
  photo: PhotoMetadata;
  infoBoxSize: number;
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
  tagCounts: Record<string, number>;
  accentColor: string;
  folderTree: FolderNode[] | null;
  onFolderClick: (folderId: string) => void;
  onTagClick: (tag: string) => void;
  onColorClick?: (hex: string) => void;
}

export const PhotoInfoBox: React.FC<PhotoInfoBoxProps> = ({
  photo,
  infoBoxSize,
  visible,
  onVisibleChange,
  tagCounts,
  accentColor,
  folderTree,
  onFolderClick,
  onTagClick,
  onColorClick,
}) => {
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [tagFilter, setTagFilter] = useState('');
  const [copiedName, setCopiedName] = useState(false);

  const tags: string[] = useMemo(() => photo.tags ?? [], [photo.tags]);
  const exifEntries = useMemo(() => parseExifEntries(photo.exif_data), [photo.exif_data]);

  const filteredTags = useMemo(() => {
    const q = tagFilter.trim().toLowerCase();
    if (!q) return tags;
    return tags.filter((tag) => tag.toLowerCase().includes(q));
  }, [tags, tagFilter]);

  const isFilteringTags = tagFilter.trim().length > 0;
  const hiddenTagCount = isFilteringTags ? 0 : Math.max(0, filteredTags.length - COLLAPSED_TAG_COUNT);
  const visibleTags =
    tagsExpanded || isFilteringTags ? filteredTags : filteredTags.slice(0, COLLAPSED_TAG_COUNT);

  const panelWidthPx = Math.round(370 * (infoBoxSize / 100));
  const fileCard = shouldUseFileCard(photo.ext);
  const fileTypeInfo = getFileTypeInfo(photo.ext);

  const handleCopyName = async () => {
    try {
      await navigator.clipboard.writeText(photo.name);
      setCopiedName(true);
      window.setTimeout(() => setCopiedName(false), 1600);
    } catch {
      // Clipboard may be unavailable in insecure contexts
    }
  };

  const hasDetailsSection =
    (!fileCard && Boolean(photo.camera)) ||
    Boolean(photo.dateTime) ||
    Boolean(photo.btime) ||
    isExternalUrl(photo.url) ||
    Boolean(photo.annotation) ||
    (!fileCard && Boolean(photo.gps_latitude) && Boolean(photo.gps_longitude));

  return (
    <>
      {/* Collapsed Inspector Pill */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onVisibleChange(true);
        }}
        className={`absolute bottom-4 left-4 z-10 inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/12 bg-neutral-950/75 px-3 py-2 text-xs font-medium text-white/85 shadow-lg backdrop-blur-xl transition-all duration-250 ease-out hover:bg-neutral-900/90 hover:text-white ${
          visible ? 'pointer-events-none scale-90 opacity-0' : 'pointer-events-auto scale-100 opacity-100'
        }`}
        title="Show info (I)"
        aria-label="Show photo info"
        aria-hidden={visible}
        tabIndex={visible ? -1 : 0}
      >
        <Info className="h-3.5 w-3.5 text-white/75" />
        <span>Inspector</span>
        <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/60">I</kbd>
      </button>

      {/* Redesigned Frosted Inspector Panel */}
      <div
        className={`absolute bottom-4 left-4 z-10 flex max-h-[76vh] flex-col origin-bottom-left overflow-hidden transition-[opacity,transform] duration-250 ease-out ${
          visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        style={{
          width: `min(${panelWidthPx}px, calc(100vw - 2rem))`,
          transform: visible ? 'translateY(0)' : 'translateY(14px)',
          transformOrigin: 'bottom left',
        }}
        aria-hidden={!visible}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="flex min-h-0 max-h-[76vh] w-full flex-1 flex-col rounded-2xl border border-white/12 bg-neutral-950/82 text-white shadow-[0_24px_60px_rgba(0,0,0,0.6)] backdrop-blur-xl">
          {/* Header */}
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-white/10 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center gap-1.5">
                <span className="rounded bg-white/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-white/80">
                  {photo.ext}
                </span>
                <span className="text-[11px] text-white/45">{fileTypeInfo.displayName}</span>
              </div>
              <h3
                className="line-clamp-2 break-words text-sm font-semibold leading-snug text-white"
                title={photo.name}
              >
                {photo.name}
              </h3>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopyName()}
                className="cursor-pointer rounded-lg p-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
                title={copiedName ? 'Copied filename' : 'Copy filename'}
                aria-label="Copy filename"
              >
                {copiedName ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onVisibleChange(false)}
                className="cursor-pointer rounded-lg p-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
                title="Hide info (I)"
                aria-label="Hide photo info"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div data-info-box-scroll className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
            {/* Spec Tiles */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.05] px-2.5 py-2">
                <div className="text-[10px] font-medium uppercase tracking-wider text-white/45">
                  {fileCard ? 'Type' : 'Dimensions'}
                </div>
                <div className="mt-0.5 truncate font-mono text-xs font-medium text-white/95">
                  {fileCard ? fileTypeInfo.displayName : `${photo.width}×${photo.height}`}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-white/[0.05] px-2.5 py-2">
                <div className="text-[10px] font-medium uppercase tracking-wider text-white/45">Size</div>
                <div className="mt-0.5 truncate font-mono text-xs font-medium text-white/95">
                  {libraryService.formatFileSize(photo.size)}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-white/[0.05] px-2.5 py-2">
                <div className="text-[10px] font-medium uppercase tracking-wider text-white/45">
                  {fileTypeInfo.category === 'video' && photo.duration ? 'Duration' : 'Ratio'}
                </div>
                <div className="mt-0.5 truncate font-mono text-xs font-medium text-white/95">
                  {fileTypeInfo.category === 'video' && photo.duration
                    ? `${Math.round(photo.duration)}s`
                    : !fileCard && photo.width && photo.height
                      ? `${(photo.width / photo.height).toFixed(2)}:1`
                      : photo.ext.toUpperCase()}
                </div>
              </div>
            </div>

            {/* Color Palette */}
            {photo.palettes && photo.palettes.length > 0 && (
              <div>
                <SectionHeading
                  icon={Palette}
                  label="Color Palette"
                  trailing={<span className="text-[10px] text-white/40">Click to filter</span>}
                />
                <div className="space-y-2">
                  <div className="flex h-3 w-full overflow-hidden rounded-full border border-white/15 shadow-inner">
                    {photo.palettes.slice(0, 8).map((entry, idx) => {
                      const hex = rgbToHex(entry.color);
                      return (
                        <button
                          key={`bar-${hex}-${idx}`}
                          type="button"
                          onClick={() => onColorClick?.(hex)}
                          className="h-full cursor-pointer transition-opacity hover:opacity-85"
                          style={{
                            backgroundColor: hex,
                            flexGrow: Math.max(entry.ratio, 2),
                          }}
                          title={`Find similar to ${hex.toUpperCase()} (${Math.round(entry.ratio)}%)`}
                          aria-label={`Filter by palette bar color ${hex}`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {photo.palettes.slice(0, 8).map((entry, idx) => {
                      const hex = rgbToHex(entry.color);
                      return (
                        <button
                          key={`swatch-${hex}-${idx}`}
                          type="button"
                          onClick={() => onColorClick?.(hex)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.07] px-2 py-0.5 text-[11px] text-white/90 transition-colors hover:border-white/25 hover:bg-white/15"
                          title={`Find photos with similar color ${hex.toUpperCase()} (${Math.round(entry.ratio)}%)`}
                          aria-label={`Filter by color ${hex}`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full border border-white/30"
                            style={{ backgroundColor: hex }}
                          />
                          <span className="font-mono text-[10px] uppercase">{hex}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Folders */}
            {photo.folders?.length > 0 && (
              <div>
                <SectionHeading icon={Folder} label="Folders" />
                <div className="flex flex-wrap gap-1.5">
                  {getFolderNames(folderTree, photo.folders).map((folderName, index) => {
                    const folderId = photo.folders[index];
                    return (
                      <button
                        key={folderId}
                        type="button"
                        onClick={() => onFolderClick(folderId)}
                        className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90 ${getAccentColor(accentColor)}`}
                        title={`Go to ${folderName}`}
                      >
                        {folderName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tags */}
            {tags.length > 0 && (
              <div>
                <SectionHeading
                  icon={Tag}
                  label={`Tags (${tags.length})`}
                  trailing={
                    tags.length > 12 ? (
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-white/40" />
                        <input
                          type="text"
                          value={tagFilter}
                          onChange={(e) => setTagFilter(e.target.value)}
                          placeholder="Filter…"
                          aria-label="Filter photo tags"
                          className="w-24 rounded-full border border-white/10 bg-white/[0.06] py-0.5 pl-6 pr-2 text-[11px] text-white placeholder:text-white/35 focus:border-white/25 focus:outline-none"
                        />
                      </div>
                    ) : undefined
                  }
                />
                <div
                  className={`flex flex-wrap gap-1.5 transition-all duration-200 ease-out ${
                    tagsExpanded ? 'max-h-48 overflow-y-auto pr-1' : ''
                  }`}
                >
                  {visibleTags.map((tag) => {
                    const tagCount = tagCounts[tag] || 0;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => onTagClick(tag)}
                        className="inline-flex max-w-full cursor-pointer items-center gap-1 truncate rounded-full border border-white/10 bg-white/[0.08] px-2.5 py-1 text-xs text-white/90 transition-colors hover:border-white/25 hover:bg-white/18"
                        title={`View all ${tagCount} files with tag: ${tag}`}
                      >
                        <span className="truncate">{tag}</span>
                        {tagCount > 0 && <span className="text-[10px] text-white/50">{tagCount}</span>}
                      </button>
                    );
                  })}

                  {!tagsExpanded && hiddenTagCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setTagsExpanded(true)}
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-xs text-white/75 transition-colors hover:bg-white/15 hover:text-white"
                      title={`Show ${hiddenTagCount} more tags`}
                    >
                      +{hiddenTagCount} more
                      <ChevronDown className="h-3 w-3" />
                    </button>
                  )}

                  {tagsExpanded && hiddenTagCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setTagsExpanded(false)}
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-xs text-white/60 transition-colors hover:bg-white/15 hover:text-white"
                    >
                      Show less
                      <ChevronUp className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Metadata Details */}
            {hasDetailsSection && (
              <div className="space-y-2 border-t border-white/10 pt-3">
                {!fileCard && photo.camera && (
                  <DetailRow icon={Camera} label="Camera">
                    {photo.camera}
                  </DetailRow>
                )}

                {photo.dateTime && (
                  <DetailRow icon={Calendar} label="Taken">
                    {new Date(photo.dateTime).toLocaleString()}
                  </DetailRow>
                )}

                {photo.btime && (
                  <DetailRow icon={Calendar} label="Imported">
                    {new Date(photo.btime).toLocaleString()}
                  </DetailRow>
                )}

                {isExternalUrl(photo.url) && (
                  <DetailRow icon={Link2} label="Source">
                    {renderClickableUrl(
                      photo.url,
                      undefined,
                      'text-sky-400 hover:text-sky-300 underline break-all',
                    )}
                  </DetailRow>
                )}

                {photo.annotation && (
                  <DetailRow icon={FileText} label="Notes">
                    {linkifyText(photo.annotation, 'text-sky-400 hover:text-sky-300 underline break-words')}
                  </DetailRow>
                )}

                {!fileCard && photo.gps_latitude && photo.gps_longitude && (
                  <DetailRow icon={MapPin} label="Location">
                    {photo.gps_latitude.toFixed(5)}, {photo.gps_longitude.toFixed(5)}
                    {photo.gps_altitude ? ` (${photo.gps_altitude}m)` : ''}
                  </DetailRow>
                )}
              </div>
            )}

            {/* EXIF */}
            {!fileCard && exifEntries.length > 0 && (
              <div className="border-t border-white/10 pt-3">
                <SectionHeading icon={Camera} label="EXIF" />
                <div className="grid grid-cols-2 gap-1.5">
                  {exifEntries.slice(0, 6).map(([key, value]) => (
                    <div
                      key={key}
                      className="rounded-lg border border-white/[0.05] bg-white/[0.04] px-2 py-1.5 text-[11px]"
                    >
                      <div className="truncate text-white/45">{key}</div>
                      <div className="truncate font-mono text-white/85" title={String(value)}>
                        {String(value)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
