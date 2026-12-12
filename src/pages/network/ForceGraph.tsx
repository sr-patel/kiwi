import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { ForceGraphData } from '@/pages/network/types';
import { linkSelectionKey } from '@/pages/network/types';
import {
  distanceToSegment,
  fitAtlasTransform,
  screenToWorld,
  zoomAtlasAt,
  type AtlasTransform,
} from './atlasMath';
import {
  computeSimBounds,
  createForceSimulation,
  stepForceSimulation,
  type ForceSimulation,
  type SimLink,
  type SimNode,
} from './forceSimulation';

export interface TagForceGraphProps {
  graphData: ForceGraphData;
  selectedTag: string | null;
  selectedLink: { source: string; target: string } | null;
  onSelectTag: (tag: string | null) => void;
  onSelectLink: (source: string, target: string) => void;
  onClearSelection: () => void;
  showInterLinks: boolean;
  showLabels: boolean;
  minWeight: number;
  physicsRunning: boolean;
  reheatRequest: number;
  fitRequest: number;
  zoomRequest: { id: number; factor: number } | null;
  accentHex: string;
  isDark: boolean;
  onVisibleCountsChange?: (counts: { nodes: number; links: number; maxWeight: number }) => void;
}

type HoverTarget =
  | { kind: 'node'; node: SimNode; x: number; y: number }
  | { kind: 'link'; link: SimLink; x: number; y: number }
  | null;

type DragMode =
  | {
      kind: 'pan';
      pointerId: number;
      startX: number;
      startY: number;
      origin: AtlasTransform;
      moved: boolean;
    }
  | {
      kind: 'node';
      pointerId: number;
      node: SimNode;
      startX: number;
      startY: number;
      moved: boolean;
    };

function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '');
  const value = Number.parseInt(
    normalized.length === 3
      ? normalized
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : normalized,
    16,
  );
  if (Number.isNaN(value)) return `rgba(120, 120, 130, ${alpha})`;
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Subtle quadratic control point for an edge so overlapping links separate cleanly */
function getEdgeControlPoint(link: SimLink): { cx: number; cy: number; mx: number; my: number } {
  const dx = link.target.x - link.source.x;
  const dy = link.target.y - link.source.y;
  const dist = Math.hypot(dx, dy) || 1;
  const midX = (link.source.x + link.target.x) * 0.5;
  const midY = (link.source.y + link.target.y) * 0.5;
  // Deterministic gentle curvature (7% of edge length, capped at 28px)
  const sign = (link.source.rank + link.target.rank) % 2 === 0 ? 1 : -1;
  const curve = Math.min(28, dist * 0.08) * sign;
  const nx = -dy / dist;
  const ny = dx / dist;
  const cx = midX + nx * curve;
  const cy = midY + ny * curve;
  // True midpoint on quadratic Bezier at t = 0.5
  const mx = 0.25 * link.source.x + 0.5 * cx + 0.25 * link.target.x;
  const my = 0.25 * link.source.y + 0.5 * cy + 0.25 * link.target.y;
  return { cx, cy, mx, my };
}

export function TagForceGraph({
  graphData,
  selectedTag,
  selectedLink,
  onSelectTag,
  onSelectLink,
  onClearSelection,
  showInterLinks,
  showLabels,
  minWeight,
  physicsRunning,
  reheatRequest,
  fitRequest,
  zoomRequest,
  accentHex,
  isDark,
  onVisibleCountsChange,
}: TagForceGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<ForceSimulation | null>(null);
  const dragRef = useRef<DragMode | null>(null);
  const transformRef = useRef<AtlasTransform>({ x: 0, y: 0, scale: 1 });
  const hoverRef = useRef<HoverTarget>(null);
  const rafRef = useRef<number | null>(null);
  const needsDrawRef = useRef(true);
  const dimensionsRef = useRef({ width: 960, height: 640 });
  const hasFittedSimRef = useRef<ForceSimulation | null>(null);
  const focusBlendRef = useRef(0);
  const lastFocusRef = useRef<{
    nodeId: string | null;
    linkKey: string | null;
    endpoints: Set<string> | null;
  }>({ nodeId: null, linkKey: null, endpoints: null });

  const [dimensions, setDimensions] = useState({ width: 960, height: 640 });
  const [hover, setHover] = useState<HoverTarget>(null);
  const [isDragging, setIsDragging] = useState(false);

  const selectedLinkKey = selectedLink ? linkSelectionKey(selectedLink.source, selectedLink.target) : null;

  // Build / rebuild the weighted force simulation only when underlying arrays or filters actually change
  const simulation = useMemo(() => {
    return createForceSimulation(
      graphData.nodes,
      graphData.links,
      graphData.interLinks,
      showInterLinks,
      minWeight,
    );
  }, [graphData.nodes, graphData.links, graphData.interLinks, showInterLinks, minWeight]);

  simRef.current = simulation;

  useEffect(() => {
    onVisibleCountsChange?.({
      nodes: simulation.nodes.length,
      links: simulation.links.length,
      maxWeight: simulation.maxWeight,
    });
  }, [simulation, onVisibleCountsChange]);

  const adjacency = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const link of simulation.links) {
      let sSet = map.get(link.sourceId);
      if (!sSet) {
        sSet = new Set();
        map.set(link.sourceId, sSet);
      }
      sSet.add(link.targetId);

      let tSet = map.get(link.targetId);
      if (!tSet) {
        tSet = new Set();
        map.set(link.targetId, tSet);
      }
      tSet.add(link.sourceId);
    }
    return map;
  }, [simulation]);

  const requestDraw = useCallback(() => {
    needsDrawRef.current = true;
  }, []);

  const fitGraph = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    const { width, height } = dimensionsRef.current;
    const bounds = computeSimBounds(sim.nodes);
    transformRef.current = fitAtlasTransform(bounds, width, height, 42);
    needsDrawRef.current = true;
  }, []);

  // Measure container without resetting user zoom on minor resizes
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(320, Math.round(entry.contentRect.width));
      const height = Math.max(360, Math.round(entry.contentRect.height));
      const prev = dimensionsRef.current;
      dimensionsRef.current = { width, height };
      setDimensions({ width, height });
      if (hasFittedSimRef.current !== simRef.current) {
        hasFittedSimRef.current = simRef.current;
        fitGraph();
      } else if (prev.width !== width || prev.height !== height) {
        // Keep current viewport center stable when sidebar toggles or window resizes
        transformRef.current = {
          ...transformRef.current,
          x: transformRef.current.x + (width - prev.width) * 0.5,
          y: transformRef.current.y + (height - prev.height) * 0.5,
        };
      }
      needsDrawRef.current = true;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [fitGraph]);

  // Fit on new simulation or explicit Fit button click
  useEffect(() => {
    hasFittedSimRef.current = simulation;
    fitGraph();
  }, [fitGraph, fitRequest, simulation]);

  // Native non-passive wheel listener so wheel & trackpad zoom work smoothly everywhere
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleNativeWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      // Normalize line-mode (Firefox/mouse wheel) vs pixel-mode (Chrome/trackpad)
      const delta =
        event.deltaMode === 1
          ? event.deltaY * 28
          : event.deltaMode === 2
            ? event.deltaY * 320
            : event.deltaY;
      const clampedDelta = Math.max(-240, Math.min(240, delta));
      const factor = Math.exp(-clampedDelta * 0.0022);
      const current = transformRef.current;
      transformRef.current = zoomAtlasAt(current, point, current.scale * factor);
      needsDrawRef.current = true;
    };

    canvas.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleNativeWheel);
    };
  }, []);

  // Reheat simulation gently on explicit request
  useEffect(() => {
    if (reheatRequest === 0) return;
    const sim = simRef.current;
    if (!sim) return;
    for (const node of sim.nodes) {
      node.vx += (Math.random() - 0.5) * 10;
      node.vy += (Math.random() - 0.5) * 10;
    }
    sim.alpha = 0.55;
    needsDrawRef.current = true;
  }, [reheatRequest]);

  // Zoom button requests
  useEffect(() => {
    if (!zoomRequest) return;
    const { width, height } = dimensionsRef.current;
    const center = { x: width / 2, y: height / 2 };
    const current = transformRef.current;
    transformRef.current = zoomAtlasAt(current, center, current.scale * zoomRequest.factor);
    needsDrawRef.current = true;
  }, [zoomRequest]);

  // Only pan to selected tag if it would be off-screen or covered by the right photo drawer
  useEffect(() => {
    if (!selectedTag) return;
    const sim = simRef.current;
    const node = sim?.nodeById.get(selectedTag);
    if (!node) return;
    const { width, height } = dimensionsRef.current;
    const current = transformRef.current;
    const sx = node.x * current.scale + current.x;
    const sy = node.y * current.scale + current.y;
    const drawerSafeRight = width > 768 ? width - Math.min(620, width * 0.54) - 36 : width - 36;
    const isComfortablyVisible = sx >= 48 && sx <= drawerSafeRight && sy >= 56 && sy <= height - 56;
    if (isComfortablyVisible) {
      needsDrawRef.current = true;
      return;
    }
    const targetScale = Math.max(current.scale, 0.9);
    const centerX = width > 768 ? drawerSafeRight * 0.52 : width * 0.5;
    transformRef.current = {
      x: centerX - node.x * targetScale,
      y: height * 0.5 - node.y * targetScale,
      scale: targetScale,
    };
    needsDrawRef.current = true;
  }, [selectedTag]);

  // Only pan to selected link if its midpoint would be off-screen or covered by the right drawer
  useEffect(() => {
    if (!selectedLink) return;
    const sim = simRef.current;
    if (!sim) return;
    const s = sim.nodeById.get(selectedLink.source);
    const t = sim.nodeById.get(selectedLink.target);
    if (!s || !t) return;
    const { width, height } = dimensionsRef.current;
    const midX = (s.x + t.x) * 0.5;
    const midY = (s.y + t.y) * 0.5;
    const current = transformRef.current;
    const sx = midX * current.scale + current.x;
    const sy = midY * current.scale + current.y;
    const drawerSafeRight = width > 768 ? width - Math.min(620, width * 0.54) - 36 : width - 36;
    const isComfortablyVisible = sx >= 48 && sx <= drawerSafeRight && sy >= 56 && sy <= height - 56;
    if (isComfortablyVisible) {
      needsDrawRef.current = true;
      return;
    }
    const targetScale = Math.max(current.scale, 0.85);
    const centerX = width > 768 ? drawerSafeRight * 0.52 : width * 0.5;
    transformRef.current = {
      x: centerX - midX * targetScale,
      y: height * 0.5 - midY * targetScale,
      scale: targetScale,
    };
    needsDrawRef.current = true;
  }, [selectedLink]);

  useEffect(() => {
    requestDraw();
  }, [
    selectedTag,
    selectedLinkKey,
    showLabels,
    accentHex,
    isDark,
    dimensions,
    physicsRunning,
    requestDraw,
  ]);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!canvas || !sim) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = dimensions;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const transform = transformRef.current;
    const currentHover = hoverRef.current;
    const bgHex = isDark ? '#09090b' : '#f8fafc';

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Deep subtle background
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, width, height);

    // Subtle radial vignette in dark mode for depth
    if (isDark) {
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.1,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.75,
      );
      grad.addColorStop(0, 'rgba(39, 39, 42, 0.22)');
      grad.addColorStop(1, 'rgba(9, 9, 11, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    // 2. Subtle spatial dot grid
    const gridSpacing = transform.scale < 0.4 ? 140 : transform.scale < 1.1 ? 70 : 35;
    const screenSpacing = gridSpacing * transform.scale;
    if (screenSpacing >= 18) {
      const startX = ((transform.x % screenSpacing) + screenSpacing) % screenSpacing;
      const startY = ((transform.y % screenSpacing) + screenSpacing) % screenSpacing;
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.038)' : 'rgba(15,23,42,0.05)';
      for (let gx = startX; gx < width; gx += screenSpacing) {
        for (let gy = startY; gy < height; gy += screenSpacing) {
          ctx.fillRect(gx - 0.6, gy - 0.6, 1.2, 1.2);
        }
      }
    }

    const activeNodeId =
      currentHover?.kind === 'node' ? currentHover.node.id : selectedTag ?? null;
    const activeLinkKey =
      currentHover?.kind === 'link' ? currentHover.link.key : selectedLinkKey;
    const activeLinkEndpoints =
      currentHover?.kind === 'link'
        ? new Set([currentHover.link.sourceId, currentHover.link.targetId])
        : selectedLink
          ? new Set([selectedLink.source, selectedLink.target])
          : null;

    const hasActiveFocus = Boolean(activeNodeId || activeLinkKey);
    if (hasActiveFocus) {
      lastFocusRef.current = {
        nodeId: activeNodeId,
        linkKey: activeLinkKey,
        endpoints: activeLinkEndpoints,
      };
    }

    const blend = focusBlendRef.current;
    const useFocus = hasActiveFocus || blend > 0.01;
    const focusedNodeId = hasActiveFocus ? activeNodeId : lastFocusRef.current.nodeId;
    const focusedLinkEndpoints = hasActiveFocus
      ? activeLinkEndpoints
      : lastFocusRef.current.endpoints;
    const focusedNeighbors = focusedNodeId ? adjacency.get(focusedNodeId) : null;

    ctx.save();
    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.scale, transform.scale);

    // 3. Draw curved weighted edges
    const highlightedLinks: SimLink[] = [];
    const invScalePow = 1 / Math.pow(transform.scale, 0.45);
    const edgeDimFactor = 1 - blend * 0.68; // smoothly fades from 1.0 -> 0.32 (no harsh flash)

    for (const link of sim.links) {
      const isSelected = link.key === selectedLinkKey;
      const isHovered = currentHover?.kind === 'link' && currentHover.link.key === link.key;
      const isIncidentToFocusedNode =
        useFocus &&
        focusedNodeId !== null &&
        (link.sourceId === focusedNodeId || link.targetId === focusedNodeId);

      if (isSelected || isHovered || isIncidentToFocusedNode) {
        highlightedLinks.push(link);
        continue;
      }

      const { cx, cy } = getEdgeControlPoint(link);
      const baseWidth = 0.55 + link.normalizedWeight * 2.1;
      let alpha = link.isInterCluster
        ? 0.08 + link.normalizedWeight * 0.14
        : 0.16 + link.normalizedWeight * 0.34;
      if (useFocus) alpha *= edgeDimFactor;

      ctx.beginPath();
      if (link.isInterCluster) {
        ctx.setLineDash([4 / transform.scale, 4 / transform.scale]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.moveTo(link.source.x, link.source.y);
      ctx.quadraticCurveTo(cx, cy, link.target.x, link.target.y);
      ctx.lineWidth = Math.max(0.45 / transform.scale, baseWidth * invScalePow);
      ctx.strokeStyle = link.isInterCluster
        ? isDark
          ? `rgba(161, 161, 170, ${alpha})`
          : `rgba(100, 116, 139, ${alpha})`
        : hexToRgba(link.source.color, alpha);
      ctx.stroke();
    }

    ctx.setLineDash([]);

    // Highlighted edges on top
    for (const link of highlightedLinks) {
      const isSelected = link.key === selectedLinkKey;
      const isHovered = currentHover?.kind === 'link' && currentHover.link.key === link.key;
      const isStrongAccent = isSelected || isHovered;
      const { cx, cy } = getEdgeControlPoint(link);
      const baseWidth = 0.9 + link.normalizedWeight * 2.8;
      const strokeWidth = isStrongAccent
        ? Math.max(2.4, baseWidth + 1.6) * invScalePow
        : Math.max(1.0, baseWidth + 0.3 * blend) * invScalePow;

      if (isStrongAccent) {
        ctx.beginPath();
        ctx.moveTo(link.source.x, link.source.y);
        ctx.quadraticCurveTo(cx, cy, link.target.x, link.target.y);
        ctx.lineWidth = strokeWidth + 5 / transform.scale;
        ctx.strokeStyle = hexToRgba(accentHex, (isDark ? 0.3 : 0.22) * Math.max(0.4, blend));
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(link.source.x, link.source.y);
      ctx.quadraticCurveTo(cx, cy, link.target.x, link.target.y);
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = isStrongAccent
        ? accentHex
        : hexToRgba(link.source.color, 0.35 + (isDark ? 0.5 : 0.43) * blend);
      ctx.stroke();
    }

    // 4. Draw sleek, jewel-like nodes
    const nodeDimOpacity = 0.92 - blend * 0.58; // smoothly fades from 0.92 -> 0.34
    for (const node of sim.nodes) {
      const isSelected = node.id === selectedTag;
      const isHovered = currentHover?.kind === 'node' && currentHover.node.id === node.id;
      const isEndpoint = focusedLinkEndpoints?.has(node.id) ?? false;
      const isNeighbor = focusedNeighbors?.has(node.id) ?? false;
      const isEmphasized = isSelected || isHovered || isEndpoint || isNeighbor;

      const opacity = useFocus ? (isEmphasized ? 0.92 + 0.08 * blend : nodeDimOpacity) : 0.92;
      const r = node.radius;

      // Ambient constellation glow for hubs or emphasized nodes
      if (isSelected || isHovered || (hasActiveFocus && isEndpoint)) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 5.5 / Math.sqrt(transform.scale), 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(isSelected || isEndpoint ? accentHex : node.color, 0.26 * Math.max(0.35, blend));
        ctx.fill();
      } else if (!hasActiveFocus && r >= 6.5) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r * 1.75, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(node.color, isDark ? 0.12 : 0.1);
        ctx.fill();
      }

      // Main dot
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(node.color, opacity);
      ctx.fill();

      // Subtle crisp outline
      ctx.lineWidth = (isSelected || isHovered || isEndpoint ? 1.8 : 0.85) / Math.sqrt(transform.scale);
      ctx.strokeStyle =
        isSelected || isEndpoint
          ? accentHex
          : isHovered
            ? isDark
              ? '#ffffff'
              : '#09090b'
            : isDark
              ? `rgba(255, 255, 255, ${opacity * 0.35})`
              : `rgba(15, 23, 42, ${opacity * 0.2})`;
      ctx.stroke();
    }

    ctx.restore(); // exit world transform

    // 5. Screen-space midpoint pill on hovered / selected edge
    for (const link of highlightedLinks) {
      const isSelected = link.key === selectedLinkKey;
      const isHovered = currentHover?.kind === 'link' && currentHover.link.key === link.key;
      if (!isSelected && !isHovered) continue;

      const { mx, my } = getEdgeControlPoint(link);
      const sx = mx * transform.scale + transform.x;
      const sy = my * transform.scale + transform.y;
      const badgeText = `${link.weight.toLocaleString()} shared`;
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      const textWidth = ctx.measureText(badgeText).width;
      const pillW = textWidth + 16;
      const pillH = 22;

      drawRoundedRect(ctx, sx - pillW / 2, sy - pillH / 2, pillW, pillH, 11);
      ctx.fillStyle = accentHex;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, sx, sy + 0.5);
    }

    // 6. Clean, airy unboxed floating labels with strict collision avoidance
    const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const labelCandidates: Array<{ node: SimNode; priority: number }> = [];

    for (const node of sim.nodes) {
      const sx = node.x * transform.scale + transform.x;
      const sy = node.y * transform.scale + transform.y;
      if (sx < -100 || sx > width + 100 || sy < -50 || sy > height + 50) continue;

      const isSelected = node.id === selectedTag;
      const isHovered = currentHover?.kind === 'node' && currentHover.node.id === node.id;
      const isEndpoint = hasActiveFocus && (activeLinkEndpoints?.has(node.id) ?? false);
      const isNeighbor = hasActiveFocus && (focusedNeighbors?.has(node.id) ?? false);

      if (isSelected || isHovered || isEndpoint) {
        labelCandidates.push({ node, priority: 3 });
      } else if (isNeighbor) {
        labelCandidates.push({ node, priority: 2 });
      } else if (showLabels) {
        const screenRadius = node.radius * transform.scale;
        if (screenRadius >= 3.2 || node.rank <= 28 || transform.scale >= 1.15) {
          labelCandidates.push({ node, priority: 1 });
        }
      }
    }

    labelCandidates.sort(
      (a, b) => b.priority - a.priority || b.node.count - a.node.count || a.node.rank - b.node.rank,
    );

    const dimmedLabelAlpha = 0.84 - blend * 0.56; // smoothly dims non-focused labels from 0.84 -> 0.28

    for (const { node, priority } of labelCandidates) {
      const sx = node.x * transform.scale + transform.x;
      const sy = node.y * transform.scale + transform.y;
      const sr = node.radius * transform.scale;

      const fontSize = priority >= 3 ? 12 : priority === 2 ? 11 : Math.min(11.5, Math.max(9.5, 9 + sr * 0.2));
      ctx.font = `${priority >= 2 ? 600 : 500} ${fontSize}px Inter, system-ui, sans-serif`;

      const text = priority >= 3 ? `#${node.id}` : node.id;
      const textWidth = ctx.measureText(text).width;
      const boxW = textWidth + (priority >= 3 ? 14 : 6);
      const boxH = fontSize + (priority >= 3 ? 8 : 4);
      const bx = sx - boxW / 2;
      const by = sy + sr + 4;

      if (priority < 3) {
        const pad = priority === 2 ? 4 : 8;
        let overlaps = false;
        for (const box of placedBoxes) {
          if (bx < box.x2 + pad && bx + boxW > box.x1 - pad && by < box.y2 + 3 && by + boxH > box.y1 - 3) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;
      }

      placedBoxes.push({ x1: bx, y1: by, x2: bx + boxW, y2: by + boxH });

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (priority >= 3) {
        drawRoundedRect(ctx, bx, by, boxW, boxH, 6);
        ctx.fillStyle = isDark ? 'rgba(24, 24, 27, 0.94)' : 'rgba(255, 255, 255, 0.96)';
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = accentHex;
        ctx.stroke();
        ctx.fillStyle = isDark ? '#fafafa' : '#09090b';
        ctx.fillText(text, sx, by + boxH / 2 + 0.5);
      } else {
        const alpha = priority === 2 ? 0.95 : dimmedLabelAlpha;
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = isDark ? `rgba(9, 9, 11, ${alpha})` : `rgba(248, 250, 252, ${alpha})`;
        ctx.strokeText(text, sx, by + boxH / 2);
        ctx.fillStyle =
          priority === 2
            ? isDark
              ? `rgba(244, 244, 245, ${alpha})`
              : `rgba(15, 23, 42, ${alpha})`
            : isDark
              ? `rgba(228, 228, 231, ${alpha})`
              : `rgba(30, 41, 59, ${alpha})`;
        ctx.fillText(text, sx, by + boxH / 2);
      }
    }

    ctx.restore();
  }, [accentHex, adjacency, dimensions, isDark, selectedLink, selectedLinkKey, selectedTag, showLabels]);

  // Animation loop: steps physics when warm & smoothly eases focus dimming without flashing
  useEffect(() => {
    let active = true;

    const tick = () => {
      if (!active) return;
      const sim = simRef.current;
      if (sim && physicsRunning && sim.alpha >= sim.alphaMin) {
        stepForceSimulation(sim);
        needsDrawRef.current = true;
      }

      const targetBlend = hoverRef.current !== null || selectedTag !== null || selectedLinkKey !== null ? 1 : 0;
      const diff = targetBlend - focusBlendRef.current;
      if (Math.abs(diff) > 0.006) {
        focusBlendRef.current += diff * 0.14;
        needsDrawRef.current = true;
      } else if (focusBlendRef.current !== targetBlend) {
        focusBlendRef.current = targetBlend;
        needsDrawRef.current = true;
      }

      if (needsDrawRef.current) {
        needsDrawRef.current = false;
        drawFrame();
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      active = false;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [drawFrame, physicsRunning, selectedLinkKey, selectedTag]);

  // Screen-space hit testing: nodes first, then curved weighted edges
  const hitTest = useCallback((screenX: number, screenY: number): HoverTarget => {
    const sim = simRef.current;
    if (!sim) return null;
    const transform = transformRef.current;
    const world = screenToWorld({ x: screenX, y: screenY }, transform);

    // 1. Nodes (generous minimum 9px screen hit radius so small nodes are easy to click)
    let bestNode: SimNode | null = null;
    let bestNodeDist = Infinity;
    const minWorldHit = 9 / transform.scale;
    for (let i = sim.nodes.length - 1; i >= 0; i -= 1) {
      const node = sim.nodes[i];
      const dist = Math.hypot(world.x - node.x, world.y - node.y);
      const hitRadius = Math.max(node.radius + 4 / transform.scale, minWorldHit);
      if (dist <= hitRadius && dist < bestNodeDist) {
        bestNode = node;
        bestNodeDist = dist;
      }
    }
    if (bestNode) {
      return { kind: 'node', node: bestNode, x: screenX, y: screenY };
    }

    // 2. Curved edges in screen space (2-segment approximation via true Bezier midpoint)
    let bestLink: SimLink | null = null;
    let bestLinkDist = Infinity;
    const pt = { x: screenX, y: screenY };
    for (const link of sim.links) {
      const { mx, my } = getEdgeControlPoint(link);
      const sx = link.source.x * transform.scale + transform.x;
      const sy = link.source.y * transform.scale + transform.y;
      const midX = mx * transform.scale + transform.x;
      const midY = my * transform.scale + transform.y;
      const tx = link.target.x * transform.scale + transform.x;
      const ty = link.target.y * transform.scale + transform.y;
      const dist = Math.min(
        distanceToSegment(pt, { x: sx, y: sy }, { x: midX, y: midY }),
        distanceToSegment(pt, { x: midX, y: midY }, { x: tx, y: ty }),
      );
      const threshold = Math.max(8, (1 + link.normalizedWeight * 2.5) * 0.6 + 5);
      if (dist <= threshold && dist < bestLinkDist) {
        bestLink = link;
        bestLinkDist = dist;
      }
    }
    if (bestLink) {
      return { kind: 'link', link: bestLink, x: screenX, y: screenY };
    }

    return null;
  }, []);

  const pointerCoords = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    const point = pointerCoords(event);
    const hit = hitTest(point.x, point.y);

    event.currentTarget.setPointerCapture(event.pointerId);

    if (hit?.kind === 'node') {
      const world = screenToWorld(point, transformRef.current);
      hit.node.pinnedX = world.x;
      hit.node.pinnedY = world.y;
      dragRef.current = {
        kind: 'node',
        pointerId: event.pointerId,
        node: hit.node,
        startX: point.x,
        startY: point.y,
        moved: false,
      };
      setIsDragging(true);
      return;
    }

    dragRef.current = {
      kind: 'pan',
      pointerId: event.pointerId,
      startX: point.x,
      startY: point.y,
      origin: { ...transformRef.current },
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const point = pointerCoords(event);
    const drag = dragRef.current;

    if (drag && drag.pointerId === event.pointerId) {
      const dx = point.x - drag.startX;
      const dy = point.y - drag.startY;
      if (Math.hypot(dx, dy) > 4) {
        drag.moved = true;
      }

      if (drag.kind === 'node') {
        const world = screenToWorld(point, transformRef.current);
        drag.node.pinnedX = world.x;
        drag.node.pinnedY = world.y;
        drag.node.x = world.x;
        drag.node.y = world.y;
        if (simRef.current) {
          // Gentle reheat so neighbors follow smoothly without twitching
          simRef.current.alpha = Math.max(simRef.current.alpha, 0.22);
        }
        needsDrawRef.current = true;
        return;
      }

      transformRef.current = {
        ...drag.origin,
        x: drag.origin.x + dx,
        y: drag.origin.y + dy,
      };
      needsDrawRef.current = true;
      return;
    }

    const nextHover = hitTest(point.x, point.y);
    const prevHover = hoverRef.current;
    hoverRef.current = nextHover;

    const changed =
      prevHover?.kind !== nextHover?.kind ||
      (prevHover?.kind === 'node' && nextHover?.kind === 'node' && prevHover.node.id !== nextHover.node.id) ||
      (prevHover?.kind === 'link' && nextHover?.kind === 'link' && prevHover.link.key !== nextHover.link.key);

    if (changed) {
      needsDrawRef.current = true;
    }
    setHover(nextHover);
  };

  const handlePointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    dragRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (drag.kind === 'node') {
      drag.node.pinnedX = null;
      drag.node.pinnedY = null;
      if (!drag.moved) {
        onSelectTag(drag.node.id);
      }
      needsDrawRef.current = true;
      return;
    }

    if (!drag.moved) {
      const point = pointerCoords(event);
      const hit = hitTest(point.x, point.y);
      if (hit?.kind === 'node') {
        onSelectTag(hit.node.id);
      } else if (hit?.kind === 'link') {
        onSelectLink(hit.link.sourceId, hit.link.targetId);
      } else {
        onClearSelection();
      }
    }
  };

  const handlePointerLeave = () => {
    if (dragRef.current) return;
    if (hoverRef.current !== null) {
      hoverRef.current = null;
      setHover(null);
      needsDrawRef.current = true;
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === '0') {
      event.preventDefault();
      fitGraph();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      const { width, height } = dimensionsRef.current;
      const center = { x: width / 2, y: height / 2 };
      const current = transformRef.current;
      transformRef.current = zoomAtlasAt(current, center, current.scale * 1.28);
      needsDrawRef.current = true;
    } else if (event.key === '-') {
      event.preventDefault();
      const { width, height } = dimensionsRef.current;
      const center = { x: width / 2, y: height / 2 };
      const current = transformRef.current;
      transformRef.current = zoomAtlasAt(current, center, current.scale / 1.28);
      needsDrawRef.current = true;
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClearSelection();
    }
  };

  const cursorClass = isDragging
    ? 'cursor-grabbing'
    : hover
      ? 'cursor-pointer'
      : 'cursor-grab';

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label="Interactive weighted tag force-directed network. Drag nodes to rearrange, scroll to zoom, click a tag node to view its photos, or click a connection line to view photos with both tags."
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onKeyDown={handleKeyDown}
        className={`block h-full w-full touch-none outline-none ${cursorClass}`}
      />

      {/* Contextual hover tooltip */}
      {hover && !isDragging && (
        <div
          className={`pointer-events-none absolute z-20 max-w-xs rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-md ${
            isDark
              ? 'border-zinc-700/80 bg-zinc-950/92 text-zinc-100'
              : 'border-zinc-200 bg-white/95 text-zinc-900'
          }`}
          style={{
            left: Math.min(hover.x + 16, Math.max(12, dimensions.width - 250)),
            top: Math.max(12, hover.y - 58),
          }}
        >
          {hover.kind === 'node' ? (
            <>
              <div className="flex items-center gap-2 font-semibold">
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: hover.node.color }}
                />
                <span className="truncate">#{hover.node.id}</span>
              </div>
              <div className={`mt-1 flex items-center gap-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                <span>{hover.node.count.toLocaleString()} items</span>
                <span>·</span>
                <span>{hover.node.degree} connections</span>
              </div>
              <div className="mt-1 text-[10px] text-zinc-500">
                Click to inspect · Drag to move
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 font-semibold">
                <span className="truncate">#{hover.link.sourceId}</span>
                <span style={{ color: accentHex }}>↔</span>
                <span className="truncate">#{hover.link.targetId}</span>
              </div>
              <div className={`mt-1 flex items-center gap-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                <span className="font-medium tabular-nums">
                  {hover.link.weight.toLocaleString()}{' '}
                  {hover.link.weight === 1 ? 'shared image' : 'shared images'}
                </span>
                {hover.link.isInterCluster && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    Bridge
                  </span>
                )}
              </div>
              <div className="mt-1 text-[10px] font-medium" style={{ color: accentHex }}>
                Click connection to view images with both tags
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
