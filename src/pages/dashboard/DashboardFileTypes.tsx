import React from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Image, Music, Video } from 'lucide-react';
import { useAppStore } from '@/store';
import type { DashboardStats } from './types';

function getFileTypeIcon(type: string) {
  switch (type.toLowerCase()) {
    case 'image':
      return Image;
    case 'video':
      return Video;
    case 'audio':
      return Music;
    default:
      return FileText;
  }
}

interface DashboardFileTypesProps {
  stats: DashboardStats;
}

export function DashboardFileTypes({ stats }: DashboardFileTypesProps) {
  const navigate = useNavigate();
  const { setCurrentFolder, setCurrentTag, setFilters, setSearchQuery } = useAppStore();
  const fileTypes = stats.fileTypes ? Object.entries(stats.fileTypes).sort((a, b) => b[1] - a[1]) : [];

  if (fileTypes.length === 0) return null;

  const handleOpenType = (type: string) => {
    setCurrentFolder(null);
    setCurrentTag(null);
    setSearchQuery('');
    setFilters({ tags: [], fileTypes: [type.toLowerCase()] });
    navigate('/all');
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm dark:border-border dark:bg-card">
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground">Indexed file types</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Click any category to browse filtered files
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {fileTypes.map(([type, count]) => {
          const Icon = getFileTypeIcon(type);
          const pct = stats.totalPhotos > 0 ? ((count / stats.totalPhotos) * 100).toFixed(1) : '0';
          return (
            <button
              key={type}
              type="button"
              onClick={() => handleOpenType(type)}
              className="flex cursor-pointer items-center gap-3 rounded-lg bg-muted/50 px-3 py-2.5 text-left transition-colors hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted"
            >
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium capitalize text-foreground">{type}</p>
                <p className="text-xs text-muted-foreground">{count.toLocaleString()} files</p>
              </div>
              <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                {pct}%
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
