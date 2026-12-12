import React, { Suspense, lazy, useState } from 'react';
import { Database, RefreshCw, Search, Settings, Shuffle } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store';
import { getAccentHex } from '@/utils/accentColors';
import { useDashboardData } from './useDashboardData';
import { DashboardStatCards } from './DashboardStatCards';
import { DashboardFileTypes } from './DashboardFileTypes';
import { DashboardHighlights } from './DashboardHighlights';

const DashboardCharts = lazy(() =>
  import('./DashboardCharts').then((module) => ({ default: module.DashboardCharts })),
);

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    accentColor,
    theme,
    setCurrentFolder,
    setCurrentTag,
    setSearchQuery,
    setFilters,
    setSortOptions,
  } = useAppStore(
    useShallow((state) => ({
      accentColor: state.accentColor,
      theme: state.theme,
      setCurrentFolder: state.setCurrentFolder,
      setCurrentTag: state.setCurrentTag,
      setSearchQuery: state.setSearchQuery,
      setFilters: state.setFilters,
      setSortOptions: state.setSortOptions,
    })),
  );
  const accentHex = getAccentHex(accentColor);
  const { stats, loading, refreshing, error, lastUpdated, refresh } = useDashboardData();
  const [quickSearch, setQuickSearch] = useState('');

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickSearch.trim();
    if (!trimmed) return;
    setCurrentFolder(null);
    setCurrentTag(null);
    setFilters({ tags: [], fileTypes: [] });
    setSearchQuery(trimmed);
    navigate('/all');
  };

  const handleJumpRandom = () => {
    setCurrentFolder(null);
    setCurrentTag(null);
    setSearchQuery('');
    setFilters({ tags: [], fileTypes: [] });
    setSortOptions({ field: 'random', direction: 'desc', randomSeed: Date.now() });
    navigate('/all');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[50vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2" style={{ borderColor: accentHex }} />
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[50vh] text-muted-foreground">
        <Database className="w-12 h-12 mb-4 opacity-50" />
        <p>Failed to load dashboard statistics.</p>
        <button
          onClick={() => refresh()}
          className="mt-4 px-4 py-2 rounded bg-muted hover:bg-muted dark:hover:bg-muted transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1800px] mx-auto space-y-6 animate-fade-in pb-20">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground mb-1">Dashboard</h1>
          <p className="text-muted-foreground">
            Library overview, highlights, and analytics
            {lastUpdated && (
              <span className="ml-2 text-xs text-muted-foreground">
                · Updated {lastUpdated.toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={handleQuickSearch}
            className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 focus-within:ring-2"
          >
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              type="text"
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              placeholder="Search library…"
              aria-label="Search library"
              className="w-40 sm:w-52 border-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </form>

          <button
            type="button"
            onClick={handleJumpRandom}
            className="inline-flex cursor-pointer items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-card text-sm font-medium text-foreground hover:bg-muted/60 dark:hover:bg-muted transition-colors"
          >
            <Shuffle className="w-4 h-4" />
            Random
          </button>

          <Link
            to="/settings"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-card text-sm font-medium text-foreground hover:bg-muted/60 dark:hover:bg-muted transition-colors"
          >
            <Settings className="w-4 h-4" />
            Settings
          </Link>

          <button
            type="button"
            onClick={() => refresh()}
            disabled={refreshing}
            className="inline-flex cursor-pointer items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-card text-sm font-medium text-foreground hover:bg-muted/60 dark:hover:bg-muted disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <DashboardStatCards stats={stats} accentHex={accentHex} />

      <DashboardHighlights stats={stats} accentHex={accentHex} />

      <DashboardFileTypes stats={stats} />

      <Suspense
        fallback={
          <div className="h-72 animate-pulse rounded-xl bg-muted dark:bg-card" aria-label="Loading charts" />
        }
      >
        <DashboardCharts stats={stats} theme={theme} accentHex={accentHex} />
      </Suspense>
    </div>
  );
};

export default DashboardPage;
