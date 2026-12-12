import React from 'react';
import { FastForward, Pause, Play, Repeat, Rewind, Volume2, VolumeX } from 'lucide-react';
import { libraryService } from '@/services/libraryService';
import type { PhotoMetadata } from '@/types';

interface VideoViewerProps {
  photo: PhotoMetadata;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  className: string;
  style: React.CSSProperties;
  isMuted: boolean;
  isLoop: boolean;
  isSeeking: boolean;
  onClick: (event: React.MouseEvent<HTMLVideoElement>) => void;
  onMouseDown: (event: React.MouseEvent) => void;
  onMouseMove: (event: React.MouseEvent) => void;
  onMouseUp: () => void;
  onLoadedMetadata: (dimensions: { width: number; height: number }, duration: number) => void;
  onTimeUpdate: (currentTime: number) => void;
  onEnded: () => void;
}

export const VideoViewer: React.FC<VideoViewerProps> = ({
  photo,
  videoRef,
  className,
  style,
  isMuted,
  isLoop,
  isSeeking,
  onClick,
  onMouseDown,
  onMouseMove,
  onMouseUp,
  onLoadedMetadata,
  onTimeUpdate,
  onEnded,
}) => (
  <video
    ref={videoRef}
    src={libraryService.getPhotoFileUrl(photo.id, photo.ext, photo.name)}
    className={className}
    autoPlay
    muted={isMuted}
    loop={isLoop}
    playsInline
    draggable={false}
    style={style}
    onClick={onClick}
    onMouseDown={onMouseDown}
    onMouseMove={onMouseMove}
    onMouseUp={onMouseUp}
    onLoadedMetadata={() => {
      if (videoRef.current) {
        onLoadedMetadata(
          { width: videoRef.current.videoWidth, height: videoRef.current.videoHeight },
          videoRef.current.duration,
        );
      }
    }}
    onTimeUpdate={() => {
      if (videoRef.current && !isSeeking) {
        onTimeUpdate(videoRef.current.currentTime);
      }
    }}
    onEnded={onEnded}
  />
);

interface VideoControlsOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  progress: number;
  duration: number;
  isMuted: boolean;
  isLoop: boolean;
  volume: number;
  playbackRate: number;
  formatTime: (seconds: number) => string;
  onSeekBarClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  onSeekBy: (deltaSeconds: number) => void;
  onTogglePlayPause: () => void;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleLoop: () => void;
  onCycleSpeed: () => void;
}

export const VideoControlsOverlay: React.FC<VideoControlsOverlayProps> = ({
  videoRef,
  progress,
  duration,
  isMuted,
  isLoop,
  volume,
  playbackRate,
  formatTime,
  onSeekBarClick,
  onSeekBy,
  onTogglePlayPause,
  onToggleMute,
  onVolumeChange,
  onToggleLoop,
  onCycleSpeed,
}) => (
  <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2 bg-black/30 backdrop-blur-lg text-white px-3 py-2 rounded-lg">
    <div className="flex items-center gap-2 w-full max-w-sm">
      <span className="text-xs text-gray-300 min-w-[30px]">{formatTime(progress)}</span>
      <div
        className="flex-1 h-1.5 bg-white/20 rounded-full cursor-pointer relative"
        onClick={(e) => {
          e.stopPropagation();
          onSeekBarClick(e);
        }}
      >
        <div
          className="h-full bg-white rounded-full transition-all duration-100"
          style={{ width: duration ? `${(progress / duration) * 100}%` : '0%' }}
        />
      </div>
      <span className="text-xs text-gray-300 min-w-[30px]">{formatTime(duration)}</span>
    </div>

    <div className="flex items-center gap-1.5">
      <button
        type="button"
        className="p-1.5 hover:bg-white/10 rounded-full"
        onClick={(e) => {
          e.stopPropagation();
          onSeekBy(-5);
        }}
        title="Rewind 5s"
      >
        <Rewind className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="p-1.5 hover:bg-white/10 rounded-full"
        onClick={(e) => {
          e.stopPropagation();
          onTogglePlayPause();
        }}
        title="Play/Pause"
      >
        {videoRef.current && videoRef.current.paused ? (
          <Play className="w-4 h-4" />
        ) : (
          <Pause className="w-4 h-4" />
        )}
      </button>
      <button
        type="button"
        className="p-1.5 hover:bg-white/10 rounded-full"
        onClick={(e) => {
          e.stopPropagation();
          onSeekBy(5);
        }}
        title="Forward 5s"
      >
        <FastForward className="w-4 h-4" />
      </button>

      <div className="w-px h-4 bg-white/30 mx-0.5" />

      <button
        type="button"
        className={`p-1.5 rounded-full ${isMuted ? 'bg-white/10' : 'hover:bg-white/10'}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleMute();
        }}
        title={isMuted ? 'Unmute' : 'Mute'}
      >
        {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </button>

      <div className="flex items-center gap-1 min-w-[60px]">
        <input
          type="range"
          min="0"
          max="1"
          step="0.1"
          value={volume}
          onChange={(e) => {
            e.stopPropagation();
            onVolumeChange(parseFloat(e.target.value));
          }}
          className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer slider"
          style={{
            background: `linear-gradient(to right, #ffffff 0%, #ffffff ${volume * 100}%, rgba(255,255,255,0.2) ${volume * 100}%, rgba(255,255,255,0.2) 100%)`,
          }}
          title={`Volume: ${Math.round(volume * 100)}%`}
        />
        <span className="text-xs text-gray-300 min-w-[25px] text-center">
          {Math.round(volume * 100)}%
        </span>
      </div>

      <button
        type="button"
        className={`p-1.5 rounded-full ${isLoop ? 'bg-white/10' : 'hover:bg-white/10'}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleLoop();
        }}
        title={isLoop ? 'Loop: On' : 'Loop: Off'}
      >
        <Repeat className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="px-2 py-1 text-xs bg-white/10 hover:bg-white/15 rounded-full"
        onClick={(e) => {
          e.stopPropagation();
          onCycleSpeed();
        }}
        title="Playback speed"
      >
        {playbackRate}x
      </button>
    </div>
  </div>
);
