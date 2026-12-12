import React from 'react';
import { useNavigate } from 'react-router-dom';
import { HardDrive, Image, Folder, Tag, Database, Clock } from 'lucide-react';
import { useAppStore } from '@/store';
import { formatBytes } from '@/utils/formatBytes';
import type { DashboardStats } from './types';

interface StatCardProps {
  icon: React.ElementType;
  label: string;
  value: string | number;
  subtext?: string;
  accentHex: string;
  onClick?: () => void;
  title?: string;
}

function StatCard({ icon: Icon, label, value, subtext, accentHex, onClick, title }: StatCardProps) {
  const interactiveClasses = onClick
    ? 'cursor-pointer text-left transition-all hover:border-foreground/25 hover:shadow-md focus-visible:outline-none focus-visible:ring-2'
    : '';

  const content = (
    <>
      <div className="min-w-0">
        <p className="text-sm font-medium text-muted-foreground mb-1">{label}</p>
        <h3 className="text-2xl font-bold text-foreground tabular-nums">{value}</h3>
        {subtext && <p className="text-xs text-muted-foreground mt-1 truncate">{subtext}</p>}
      </div>
      <div className="p-3 rounded-lg shrink-0" style={{ backgroundColor: `${accentHex}20` }}>
        <Icon className="w-5 h-5" style={{ color: accentHex }} />
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className={`w-full bg-card p-5 rounded-xl border border-border shadow-sm flex items-start justify-between gap-2 ${interactiveClasses}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="bg-card p-5 rounded-xl border border-border shadow-sm flex items-start justify-between gap-2">
      {content}
    </div>
  );
}

interface DashboardStatCardsProps {
  stats: DashboardStats;
  accentHex: string;
}

export function DashboardStatCards({ stats, accentHex }: DashboardStatCardsProps) {
  const navigate = useNavigate();
  const { setCurrentFolder, setCurrentTag, setFilters, setSortOptions } = useAppStore();
  const summary = stats.analytics?.summary;

  const openAllFiles = () => {
    setCurrentFolder(null);
    setCurrentTag(null);
    setFilters({ tags: [], fileTypes: [] });
    navigate('/all');
  };

  const openLargestFiles = () => {
    setCurrentFolder(null);
    setCurrentTag(null);
    setFilters({ tags: [], fileTypes: [] });
    setSortOptions({ field: 'size', direction: 'desc' });
    navigate('/all');
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
      <StatCard
        icon={Image}
        label="Total Items"
        value={stats.totalPhotos.toLocaleString()}
        subtext={summary ? `${summary.imageCount.toLocaleString()} images` : undefined}
        accentHex={accentHex}
        onClick={openAllFiles}
        title="Browse all files"
      />
      <StatCard
        icon={HardDrive}
        label="Library Storage"
        value={formatBytes(stats.totalSize)}
        subtext={summary ? `Avg ${formatBytes(summary.avgFileSize)} per file` : undefined}
        accentHex={accentHex}
        onClick={openLargestFiles}
        title="Browse files sorted by largest size"
      />
      <StatCard
        icon={Folder}
        label="Folders"
        value={stats.totalFolders.toLocaleString()}
        accentHex={accentHex}
        onClick={openAllFiles}
        title="Browse folders in All Files"
      />
      <StatCard
        icon={Tag}
        label="Tags"
        value={stats.totalTags.toLocaleString()}
        subtext={summary ? `${summary.taggedPhotos.toLocaleString()} tagged items` : undefined}
        accentHex={accentHex}
        onClick={() => navigate('/tags')}
        title="Open Tags page"
      />
      <StatCard
        icon={Database}
        label="Database Size"
        value={formatBytes(stats.dbSize)}
        accentHex={accentHex}
        onClick={() => navigate('/settings')}
        title="Open Settings"
      />
      <StatCard
        icon={Clock}
        label="Last Refresh"
        value={stats.lastRefresh ? new Date(stats.lastRefresh).toLocaleDateString() : 'Never'}
        subtext={stats.lastRefresh ? new Date(stats.lastRefresh).toLocaleTimeString() : undefined}
        accentHex={accentHex}
        onClick={() => navigate('/settings')}
        title="Open Settings"
      />
    </div>
  );
}
