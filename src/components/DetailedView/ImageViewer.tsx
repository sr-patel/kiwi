import React from 'react';
import {
  ArrowUpDown,
  Loader2,
  Minimize2,
  RotateCcw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { libraryService } from '@/services/libraryService';
import type { DetailScrollBehavior, PhotoMetadata } from '@/types';

interface ImageViewerProps {
  photo: PhotoMetadata;
  imageRef: React.RefObject<HTMLDivElement | null>;
  detailedPhotoRef: React.RefObject<string | null>;
  wrapperClassName: string;
  wrapperStyle: React.CSSProperties;
  layerClassName: string;
  isFullResReady: boolean;
  isLoadingFullRes: boolean;
  thumbnailFailed: boolean;
  onClick: (event: React.MouseEvent<HTMLElement>) => void;
  onDoubleClick?: (event: React.MouseEvent<HTMLElement>) => void;
  onMouseDown: (event: React.MouseEvent) => void;
  onMouseMove: (event: React.MouseEvent) => void;
  onMouseUp: () => void;
  onRenderedDimensions: (dimensions: { width: number; height: number }) => void;
  onFullResReady: () => void;
  onFullResError: () => void;
  onThumbnailError: () => void;
}

export const ImageViewer: React.FC<ImageViewerProps> = ({
  photo,
  imageRef,
  detailedPhotoRef,
  wrapperClassName,
  wrapperStyle,
  layerClassName,
  isFullResReady,
  isLoadingFullRes,
  thumbnailFailed,
  onClick,
  onDoubleClick,
  onMouseDown,
  onMouseMove,
  onMouseUp,
  onRenderedDimensions,
  onFullResReady,
  onFullResError,
  onThumbnailError,
}) => {
  const thumbnailUrl = libraryService.getPhotoThumbnailUrl(photo.id, photo.name);
  const fullUrl = libraryService.getPhotoFileUrl(photo.id, photo.ext, photo.name);
  const showFull = isFullResReady;
  const imageHandlers = { onClick, onDoubleClick, onMouseDown, onMouseMove, onMouseUp };

  const handleFullResLoad = async (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const photoId = photo.id;
    if (detailedPhotoRef.current !== photoId) return;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      onRenderedDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    }
    try {
      await img.decode();
    } catch {
      // decode() can reject for unsupported formats; onLoad is enough
    }
    if (detailedPhotoRef.current !== photoId) return;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    if (detailedPhotoRef.current !== photoId) return;
    img.style.visibility = 'visible';
    onFullResReady();
  };

  return (
    <>
      {isLoadingFullRes && !showFull && (
        <div className="absolute top-3 right-3 z-10 rounded-full bg-black/40 p-1.5 pointer-events-none">
          <Loader2 className="w-4 h-4 animate-spin text-white/80" />
        </div>
      )}
      <div
        ref={imageRef}
        data-testid="detailed-media-frame"
        className={wrapperClassName}
        style={wrapperStyle}
        {...(showFull || thumbnailFailed ? imageHandlers : {})}
      >
        {!thumbnailFailed && (
          <img
            src={thumbnailUrl}
            alt=""
            aria-hidden
            className={layerClassName}
            draggable={false}
            width={photo.width}
            height={photo.height}
            decoding="async"
            loading="eager"
            onLoad={(event) => {
              const image = event.currentTarget;
              if (image.naturalWidth > 0 && image.naturalHeight > 0) {
                onRenderedDimensions({ width: image.naturalWidth, height: image.naturalHeight });
              }
            }}
            onError={onThumbnailError}
            {...(!showFull ? imageHandlers : {})}
          />
        )}
        <img
          src={fullUrl}
          alt={photo.name}
          className={layerClassName}
          draggable={false}
          style={{
            visibility: showFull || thumbnailFailed ? 'visible' : 'hidden',
            opacity: 1,
            zIndex: 1,
            pointerEvents: 'none',
          }}
          width={photo.width}
          height={photo.height}
          decoding="async"
          fetchPriority="high"
          loading="eager"
          sizes="(max-width: 768px) 100vw, 80vw"
          onLoad={handleFullResLoad}
          onError={onFullResError}
        />
      </div>
    </>
  );
};

interface ImageViewControlsProps {
  viewMode: 'fit' | 'vertical' | 'horizontal';
  onSelectViewMode: (mode: 'fit' | 'vertical' | 'horizontal') => void;
  onClose: () => void;
}

export const ImageViewControls: React.FC<ImageViewControlsProps> = ({
  viewMode,
  onSelectViewMode,
  onClose,
}) => (
  <div className="absolute top-4 right-4 flex gap-2 z-10">
    <button
      type="button"
      className={`p-3 rounded-full transition-colors ${
        viewMode === 'vertical' ? 'bg-white/20 text-white' : 'bg-black/50 hover:bg-black/70 text-white'
      }`}
      onClick={(e) => {
        e.stopPropagation();
        onSelectViewMode('vertical');
      }}
      title="Expand to full height (V)"
    >
      <div className="w-6 h-6 flex items-center justify-center">
        <div className="w-3 h-6 border-2 border-current rounded-sm" />
      </div>
    </button>

    <button
      type="button"
      className={`p-3 rounded-full transition-colors ${
        viewMode === 'horizontal' ? 'bg-white/20 text-white' : 'bg-black/50 hover:bg-black/70 text-white'
      }`}
      onClick={(e) => {
        e.stopPropagation();
        onSelectViewMode('horizontal');
      }}
      title="Expand to full width (H)"
    >
      <div className="w-6 h-6 flex items-center justify-center">
        <div className="w-6 h-3 border-2 border-current rounded-sm" />
      </div>
    </button>

    <button
      type="button"
      className={`p-3 rounded-full transition-colors ${
        viewMode === 'fit' ? 'bg-white/20 text-white' : 'bg-black/50 hover:bg-black/70 text-white'
      }`}
      onClick={(e) => {
        e.stopPropagation();
        onSelectViewMode('fit');
      }}
      title="Fit to screen (F)"
    >
      <Minimize2 className="w-6 h-6" />
    </button>

    <button
      type="button"
      className="p-3 rounded-full bg-black/50 hover:bg-black/70 text-white transition-colors"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      title="Exit (Esc)"
    >
      <X className="w-6 h-6" />
    </button>
  </div>
);

interface ImageZoomControlsProps {
  zoom: number;
  pan: { x: number; y: number };
  minZoom: number;
  maxZoom: number;
  scrollBehavior: DetailScrollBehavior;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onZoomChange: (zoom: number) => void;
  onResetZoom: () => void;
  onToggleScrollBehavior: () => void;
}

export const ImageZoomControls: React.FC<ImageZoomControlsProps> = ({
  zoom,
  pan,
  minZoom,
  maxZoom,
  scrollBehavior,
  onZoomOut,
  onZoomIn,
  onZoomChange,
  onResetZoom,
  onToggleScrollBehavior,
}) => {
  const isAtDefault = Math.abs(zoom - 1) < 0.01 && Math.abs(pan.x) < 1 && Math.abs(pan.y) < 1;

  return (
    <div
      className="absolute top-4 left-4 z-10 flex items-center gap-1 rounded-full border border-white/12 bg-neutral-950/78 px-1.5 py-1 text-white shadow-xl backdrop-blur-xl"
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={`rounded-full p-2 transition-colors ${
          zoom <= minZoom
            ? 'cursor-not-allowed text-white/30'
            : 'cursor-pointer text-white/85 hover:bg-white/12 hover:text-white'
        }`}
        onClick={onZoomOut}
        disabled={zoom <= minZoom}
        title="Zoom out (-)"
        aria-label="Zoom out"
      >
        <ZoomOut className="h-4 w-4" />
      </button>

      <input
        type="range"
        min={minZoom}
        max={maxZoom}
        step={0.05}
        value={zoom}
        onChange={(e) => onZoomChange(Number(e.target.value))}
        aria-label="Zoom level"
        className="hidden h-1 w-20 cursor-pointer accent-white sm:block"
      />

      <button
        type="button"
        onClick={() => (isAtDefault ? onZoomChange(2) : onResetZoom())}
        className="min-w-[48px] cursor-pointer rounded-full px-2 py-1 text-center font-mono text-xs font-medium text-white/90 transition-colors hover:bg-white/12"
        title={isAtDefault ? 'Zoom to 200%' : 'Reset to 100% (0)'}
        aria-label={`Current zoom ${Math.round(zoom * 100)}%`}
      >
        {Math.round(zoom * 100)}%
      </button>

      <button
        type="button"
        className={`rounded-full p-2 transition-colors ${
          zoom >= maxZoom
            ? 'cursor-not-allowed text-white/30'
            : 'cursor-pointer text-white/85 hover:bg-white/12 hover:text-white'
        }`}
        onClick={onZoomIn}
        disabled={zoom >= maxZoom}
        title="Zoom in (+)"
        aria-label="Zoom in"
      >
        <ZoomIn className="h-4 w-4" />
      </button>

      {!isAtDefault && (
        <>
          <div className="mx-0.5 h-4 w-px bg-white/12" />
          <button
            type="button"
            className="cursor-pointer rounded-full p-2 text-white/85 transition-colors hover:bg-white/12 hover:text-white"
            onClick={onResetZoom}
            title="Reset zoom (0)"
            aria-label="Reset zoom"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </>
      )}

      <div className="mx-0.5 h-4 w-px bg-white/12" />

      <button
        type="button"
        onClick={onToggleScrollBehavior}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-white/85 transition-colors hover:bg-white/12 hover:text-white"
        title={
          scrollBehavior === 'zoom'
            ? 'Mouse wheel: Zoom (click to switch to Pan vertically)'
            : 'Mouse wheel: Pan vertically (click to switch to Zoom)'
        }
        aria-label={`Scroll wheel mode: ${scrollBehavior === 'zoom' ? 'Zoom' : 'Pan vertically'}`}
      >
        {scrollBehavior === 'zoom' ? (
          <>
            <Search className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Scroll: Zoom</span>
          </>
        ) : (
          <>
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Scroll: Pan</span>
          </>
        )}
      </button>
    </div>
  );
};
