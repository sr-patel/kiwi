import React from 'react';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  AreaChart,
  Area,
  Line,
  ComposedChart,
} from 'recharts';
import { BarChart3, Clock, HardDrive, LayoutGrid, Tag } from 'lucide-react';
import { formatBytes } from '@/utils/formatBytes';
import { useAppStore } from '@/store';
import type { DashboardAnalyticsTab } from '@/types';
import type { DashboardStats } from './types';
import {
  buildAvgSizeData,
  buildChartColors,
  buildCountByGroupData,
  buildCumulativeTimelineData,
  buildExtensionPieData,
  buildOrientationData,
  buildResolutionData,
  buildStorageByExtensionData,
  buildStorageByGroupData,
  buildTimelineData,
  getAxisColor,
  getGridColor,
  getTotalFromPieData,
  GROUP_COLORS,
  ORIENTATION_COLORS,
} from './chartUtils';
import {
  CHART_ANIMATION,
  CHART_MARGINS,
  ChartTooltip,
  BAR_HOVER,
  createPieLabelRenderer,
  formatPercent,
} from './ChartTooltip';
import { TagCloud } from './TagCloud';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
  tall?: boolean;
  variant?: 'chart' | 'flex';
}

function ChartCard({
  title,
  subtitle,
  children,
  className = '',
  tall = false,
  variant = 'chart',
}: ChartCardProps) {
  const chartHeight = tall ? 280 : 240;
  const isFlex = variant === 'flex';

  return (
    <div className={`bg-card p-5 rounded-xl border border-border shadow-sm flex flex-col ${className}`}>
      <div className="mb-3 shrink-0">
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      {isFlex ? (
        <div className="min-h-0 flex-1">{children}</div>
      ) : (
        <div className="w-full" style={{ width: '100%', height: chartHeight, minHeight: chartHeight }}>
          {children}
        </div>
      )}
    </div>
  );
}

function EmptyChart({ message = 'No data yet' }: { message?: string }) {
  return (
    <div className="flex items-center justify-center h-full min-h-[200px] text-sm text-muted-foreground">
      {message}
    </div>
  );
}

interface DashboardChartsProps {
  stats: DashboardStats;
  theme: string;
  accentHex: string;
}

const ANALYTICS_TABS: Array<{ id: DashboardAnalyticsTab; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'timeline', label: 'Timeline', icon: Clock },
  { id: 'tags', label: 'Tags', icon: Tag },
  { id: 'all', label: 'All Charts', icon: LayoutGrid },
];

export function DashboardCharts({ stats, theme, accentHex }: DashboardChartsProps) {
  const activeTab = useAppStore((s) => s.dashboardAnalyticsTab ?? 'overview');
  const setActiveTab = useAppStore((s) => s.setDashboardAnalyticsTab);
  const colors = buildChartColors(accentHex);
  const axisColor = getAxisColor(theme);
  const gridColor = getGridColor(theme);

  const timelineData = buildTimelineData(stats.analytics);
  const cumulativeData = buildCumulativeTimelineData(stats.analytics);
  const storageData = buildStorageByGroupData(stats.analytics);
  const countByGroup = buildCountByGroupData(stats.analytics);
  const extensionPie = buildExtensionPieData(stats);
  const orientationData = buildOrientationData(stats.analytics);
  const storageByExt = buildStorageByExtensionData(stats);
  const resolutionData = buildResolutionData(stats.analytics);
  const avgSizeData = buildAvgSizeData(stats);

  const pieTotal = getTotalFromPieData(extensionPie);
  const pieLabel = createPieLabelRenderer(theme);

  const legendStyle = { color: axisColor, fontSize: 11, paddingTop: 8 };

  const showOverview = activeTab === 'overview' || activeTab === 'all';
  const showStorage = activeTab === 'storage' || activeTab === 'all';
  const showTimeline = activeTab === 'timeline' || activeTab === 'all';
  const showTags = activeTab === 'tags' || activeTab === 'all';

  return (
    <div className="space-y-5">
      {/* Analytics section header & tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Analytics</h2>
          <p className="text-xs text-muted-foreground">
            Explore distribution, storage usage, growth timeline, and tag frequency
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Analytics sections"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1"
        >
          {ANALYTICS_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'text-white shadow-sm'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }`}
                style={isActive ? { backgroundColor: accentHex } : undefined}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Overview: Distribution donuts + Media & Resolution */}
      {showOverview && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <ChartCard title="File Extensions" subtitle="Count by format">
              {extensionPie.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={extensionPie}
                      cx="50%"
                      cy="44%"
                      innerRadius="36%"
                      outerRadius="56%"
                      paddingAngle={3}
                      minAngle={6}
                      dataKey="value"
                      animationDuration={CHART_ANIMATION.duration}
                      label={pieLabel}
                      labelLine={{ stroke: theme === 'dark' ? '#52525b' : '#a1a1aa', strokeWidth: 1 }}
                    >
                      {extensionPie.map((_, index) => (
                        <Cell
                          key={`ext-${index}`}
                          fill={colors[index % colors.length]}
                          stroke="transparent"
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => (
                        <ChartTooltip
                          active={active}
                          payload={payload}
                          theme={theme}
                          valueFormatter={(v) => `${v.toLocaleString()} (${formatPercent(v, pieTotal)})`}
                        />
                      )}
                    />
                    <Legend verticalAlign="bottom" wrapperStyle={legendStyle} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard title="Image Orientation" subtitle="Landscape, portrait, square">
              {orientationData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={orientationData}
                      cx="50%"
                      cy="44%"
                      innerRadius="36%"
                      outerRadius="56%"
                      paddingAngle={3}
                      minAngle={6}
                      dataKey="value"
                      animationDuration={CHART_ANIMATION.duration}
                      label={pieLabel}
                      labelLine={{ stroke: theme === 'dark' ? '#52525b' : '#a1a1aa', strokeWidth: 1 }}
                    >
                      {orientationData.map((_, index) => (
                        <Cell
                          key={`orient-${index}`}
                          fill={ORIENTATION_COLORS[index % ORIENTATION_COLORS.length]}
                          stroke="transparent"
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => (
                        <ChartTooltip
                          active={active}
                          payload={payload}
                          theme={theme}
                          valueFormatter={(v) => {
                            const total = orientationData.reduce((s, d) => s + d.value, 0);
                            return `${v.toLocaleString()} (${formatPercent(v, total)})`;
                          }}
                        />
                      )}
                    />
                    <Legend verticalAlign="bottom" wrapperStyle={legendStyle} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart message="No dimension data" />
              )}
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <ChartCard
              title="Files by Media Type"
              subtitle="Grouped by extension, falling back to indexed type"
            >
              {countByGroup.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={countByGroup} margin={CHART_MARGINS.vertical}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="name"
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                      width={32}
                    />
                    <Tooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltip
                          active={active}
                          payload={payload}
                          label={label}
                          theme={theme}
                          valueFormatter={(v) => `${v.toLocaleString()} files`}
                        />
                      )}
                    />
                    <Bar
                      dataKey="count"
                      name="Files"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={48}
                      animationDuration={CHART_ANIMATION.duration}
                      {...BAR_HOVER}
                    >
                      {countByGroup.map((entry) => (
                        <Cell key={entry.name} fill={GROUP_COLORS[entry.name] || accentHex} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard title="Image Resolution" subtitle="Megapixel distribution">
              {resolutionData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={resolutionData} margin={CHART_MARGINS.vertical}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="name"
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                      width={32}
                    />
                    <Tooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltip
                          active={active}
                          payload={payload}
                          label={label}
                          theme={theme}
                          valueFormatter={(v) => `${v.toLocaleString()} images`}
                        />
                      )}
                    />
                    <Bar
                      dataKey="count"
                      name="Images"
                      fill="#06b6d4"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={40}
                      animationDuration={CHART_ANIMATION.duration}
                      {...BAR_HOVER}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart message="No resolution data" />
              )}
            </ChartCard>
          </div>
        </>
      )}

      {/* Timeline: Growth charts */}
      {showTimeline && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <ChartCard title="Library Growth" subtitle="New items per month" tall>
            {timelineData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData} margin={CHART_MARGINS.default}>
                  <defs>
                    <linearGradient id="timelineGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={accentHex} stopOpacity={0.4} />
                      <stop offset="100%" stopColor={accentHex} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="transparent"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    stroke="transparent"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    width={32}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => (
                      <ChartTooltip
                        active={active}
                        payload={payload}
                        label={label}
                        theme={theme}
                        labelFormatter={(l) => String(l)}
                        valueFormatter={(v) => `${v.toLocaleString()} items`}
                      />
                    )}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    name="New items"
                    stroke={accentHex}
                    fill="url(#timelineGradient)"
                    strokeWidth={2}
                    animationDuration={CHART_ANIMATION.duration}
                    dot={{ r: 3, fill: accentHex, strokeWidth: 0 }}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: theme === 'dark' ? '#18181b' : '#fff' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </ChartCard>

          <ChartCard title="Cumulative Library Size" subtitle="Total items over time" tall>
            {cumulativeData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={cumulativeData} margin={CHART_MARGINS.default}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="transparent"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    stroke="transparent"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    width={40}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => (
                      <ChartTooltip
                        active={active}
                        payload={payload}
                        label={label}
                        theme={theme}
                        valueFormatter={(v, name) =>
                          `${v.toLocaleString()} ${name === 'cumulative' ? 'total' : 'new'}`
                        }
                      />
                    )}
                  />
                  <Bar
                    dataKey="count"
                    name="New"
                    fill={`${accentHex}40`}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={28}
                    animationDuration={CHART_ANIMATION.duration}
                    {...BAR_HOVER}
                  />
                  <Line
                    type="monotone"
                    dataKey="cumulative"
                    name="Total"
                    stroke={accentHex}
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: accentHex, strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                    animationDuration={CHART_ANIMATION.duration}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </ChartCard>
        </div>
      )}

      {/* Storage: Storage by type, by extension, and average file size */}
      {showStorage && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <ChartCard title="Storage by Media Type" subtitle="Disk usage per category">
              {storageData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={storageData} layout="vertical" margin={CHART_MARGINS.horizontal}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                    <XAxis
                      type="number"
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => formatBytes(v)}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={68}
                    />
                    <Tooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltip
                          active={active}
                          payload={payload}
                          label={label}
                          theme={theme}
                          valueFormatter={(v, name) => {
                            const row = payload?.[0]?.payload as { prettySize?: string; count?: number };
                            if (name === 'totalSize')
                              return `${row?.prettySize || formatBytes(v)} (${row?.count?.toLocaleString()} files)`;
                            return formatBytes(v);
                          }}
                        />
                      )}
                    />
                    <Bar
                      dataKey="totalSize"
                      name="Storage"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={22}
                      animationDuration={CHART_ANIMATION.duration}
                      {...BAR_HOVER}
                    >
                      {storageData.map((entry) => (
                        <Cell key={entry.name} fill={GROUP_COLORS[entry.name] || accentHex} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard title="Storage by Extension" subtitle="Top formats by disk usage">
              {storageByExt.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={storageByExt} layout="vertical" margin={CHART_MARGINS.horizontal}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                    <XAxis
                      type="number"
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => formatBytes(v)}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      stroke="transparent"
                      tick={{ fill: axisColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltip
                          active={active}
                          payload={payload}
                          label={label}
                          theme={theme}
                          valueFormatter={(v) => {
                            const row = payload?.[0]?.payload as { prettySize?: string; count?: number };
                            return `${row?.prettySize || formatBytes(v)} (${row?.count?.toLocaleString()} files)`;
                          }}
                        />
                      )}
                    />
                    <Bar
                      dataKey="totalSize"
                      name="Storage"
                      fill={accentHex}
                      radius={[0, 4, 4, 0]}
                      maxBarSize={16}
                      animationDuration={CHART_ANIMATION.duration}
                      {...BAR_HOVER}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>
          </div>

          <ChartCard title="Average File Size by Extension" subtitle="Top 12 formats by count" tall>
            {avgSizeData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={avgSizeData} margin={CHART_MARGINS.vertical}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="transparent"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    stroke="transparent"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatBytes(v)}
                    width={56}
                    domain={[0, 'auto']}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => (
                      <ChartTooltip
                        active={active}
                        payload={payload}
                        label={label}
                        theme={theme}
                        valueFormatter={(v) => formatBytes(v)}
                      />
                    )}
                  />
                  <Bar
                    dataKey="size"
                    name="Avg size"
                    fill={accentHex}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                    animationDuration={CHART_ANIMATION.duration}
                    {...BAR_HOVER}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </ChartCard>
        </>
      )}

      {/* Tags: Tag cloud */}
      {showTags && (
        <ChartCard
          title="Tag Cloud"
          subtitle="Size reflects how often each tag is used — click to browse"
          tall
          variant="flex"
          className="min-h-[320px]"
        >
          <TagCloud accentHex={accentHex} theme={theme} />
        </ChartCard>
      )}
    </div>
  );
}
