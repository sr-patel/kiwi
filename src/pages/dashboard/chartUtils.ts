import { formatBytes } from '@/utils/formatBytes';
import type { DashboardStats } from './types';

export const GROUP_COLORS: Record<string, string> = {
  Image: '#3b82f6',
  Video: '#ef4444',
  Audio: '#10b981',
  Ebook: '#f97316',
  Document: '#f59e0b',
  Other: '#6b7280',
};

export const ORIENTATION_COLORS = ['#3b82f6', '#8b5cf6', '#06b6d4'];

function formatMonthLabel(month: string) {
  const [year, mon] = month.split('-');
  const date = new Date(Number(year), Number(mon) - 1, 1);
  return date.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
}

export function buildChartColors(accentHex: string) {
  return [
    accentHex,
    '#3b82f6',
    '#ef4444',
    '#10b981',
    '#f59e0b',
    '#8b5cf6',
    '#ec4899',
    '#06b6d4',
    '#6366f1',
    '#84cc16',
  ];
}

export function getAxisColor(theme: string) {
  return theme === 'dark' ? '#a1a1aa' : '#52525b';
}

export function getGridColor(theme: string) {
  return theme === 'dark' ? '#3f3f46' : '#e4e4e7';
}

export function buildExtensionPieData(stats: DashboardStats) {
  let extensionsData: { name: string; value: number }[] = [];
  if (stats.extensionStats) {
    extensionsData = stats.extensionStats
      .map((item) => ({ name: (item.ext || 'unknown').toUpperCase(), value: item.count }))
      .sort((a, b) => b.value - a.value);
  } else if (stats.fileTypes) {
    extensionsData = Object.entries(stats.fileTypes)
      .map(([name, value]) => ({ name: name.toUpperCase(), value }))
      .sort((a, b) => b.value - a.value);
  }

  const topExtensions = extensionsData.slice(0, 8);
  const otherCount = extensionsData.slice(8).reduce((acc, curr) => acc + curr.value, 0);
  if (otherCount > 0) {
    topExtensions.push({ name: 'OTHER', value: otherCount });
  }
  return topExtensions;
}

export function buildAvgSizeData(stats: DashboardStats) {
  if (!stats.extensionStats?.length) return [];
  return stats.extensionStats
    .map((item) => ({
      name: (item.ext || 'unknown').toUpperCase(),
      size: Number(item.avgSize) || 0,
      count: Number(item.count) || 0,
    }))
    .filter((item) => item.size > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .map((item) => ({
      ...item,
      prettySize: formatBytes(item.size),
    }));
}

export function buildOrientationData(analytics: DashboardStats['analytics']) {
  if (!analytics?.orientationStats) return [];
  const { landscape, portrait, square } = analytics.orientationStats;
  return [
    { name: 'Landscape', value: landscape },
    { name: 'Portrait', value: portrait },
    { name: 'Square', value: square },
  ].filter((item) => item.value > 0);
}

export function buildTimelineData(analytics: DashboardStats['analytics']) {
  if (!analytics?.timelineByMonth?.length) return [];
  return analytics.timelineByMonth.map((row) => ({
    month: row.month,
    label: formatMonthLabel(row.month),
    count: row.count,
  }));
}

export function buildStorageByGroupData(analytics: DashboardStats['analytics']) {
  if (!analytics?.storageByGroup?.length) return [];
  return analytics.storageByGroup.map((row) => ({
    name: row.group,
    totalSize: row.totalSize,
    count: row.count,
    prettySize: formatBytes(row.totalSize),
  }));
}

export function buildCountByGroupData(analytics: DashboardStats['analytics']) {
  if (!analytics?.storageByGroup?.length) return [];
  return analytics.storageByGroup.map((row) => ({
    name: row.group,
    count: row.count,
  }));
}

export function buildStorageByExtensionData(stats: DashboardStats) {
  if (!stats.extensionStats) return [];
  return [...stats.extensionStats]
    .sort((a, b) => b.totalSize - a.totalSize)
    .slice(0, 10)
    .map((item) => ({
      name: (item.ext || 'unknown').toUpperCase(),
      totalSize: item.totalSize,
      count: item.count,
      prettySize: formatBytes(item.totalSize),
    }));
}

export function buildResolutionData(analytics: DashboardStats['analytics']) {
  if (!analytics?.resolutionBuckets?.length) return [];
  return analytics.resolutionBuckets.map((row) => ({
    name: row.bucket,
    count: row.count,
  }));
}

export function buildCumulativeTimelineData(analytics: DashboardStats['analytics']) {
  if (!analytics?.timelineByMonth?.length) return [];
  let cumulative = 0;
  return analytics.timelineByMonth.map((row) => {
    cumulative += row.count;
    return {
      month: row.month,
      label: formatMonthLabel(row.month),
      count: row.count,
      cumulative,
    };
  });
}

export function getTotalFromPieData(data: { value: number }[]) {
  return data.reduce((sum, item) => sum + item.value, 0);
}
