import type { TagNetworkLink, TagNetworkNode } from '@/pages/network/types';
import { linkSelectionKey } from '@/pages/network/types';
import type { AtlasBounds } from './atlasMath';

export interface SimNode {
  id: string;
  count: number;
  community: number;
  color: string;
  val: number;
  degree: number;
  strength: number;
  rank: number;
  radius: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pinnedX: number | null;
  pinnedY: number | null;
}

export interface SimLink {
  key: string;
  source: SimNode;
  target: SimNode;
  sourceId: string;
  targetId: string;
  weight: number;
  score: number;
  normalizedWeight: number;
  isInterCluster: boolean;
  restLength: number;
  stiffness: number;
}

export interface ForceSimulation {
  nodes: SimNode[];
  nodeById: Map<string, SimNode>;
  links: SimLink[];
  maxWeight: number;
  maxCount: number;
  alpha: number;
  alphaDecay: number;
  alphaMin: number;
}

interface QuadNode {
  x: number;
  y: number;
  halfSize: number;
  mass: number;
  cx: number;
  cy: number;
  body: SimNode | null;
  children: [QuadNode | null, QuadNode | null, QuadNode | null, QuadNode | null] | null;
}

/** Scale node radius by square-root of image quantity (area proportional to count: 3px – 13.5px) */
function nodeVisualRadius(count: number, minCount: number, maxCount: number): number {
  const safeMin = Math.max(1, minCount);
  const safeMax = Math.max(safeMin + 1, maxCount);
  const sqrtMin = Math.sqrt(safeMin);
  const sqrtMax = Math.sqrt(safeMax);
  const normalized = (Math.sqrt(Math.max(safeMin, count)) - sqrtMin) / (sqrtMax - sqrtMin);
  return 3 + Math.max(0, Math.min(1, normalized)) * 10.5;
}

function createQuadNode(x: number, y: number, halfSize: number): QuadNode {
  return { x, y, halfSize, mass: 0, cx: 0, cy: 0, body: null, children: null };
}

function quadIndex(quad: QuadNode, x: number, y: number): 0 | 1 | 2 | 3 {
  const east = x >= quad.x ? 1 : 0;
  const south = y >= quad.y ? 2 : 0;
  return (east + south) as 0 | 1 | 2 | 3;
}

function insertBody(quad: QuadNode, body: SimNode, depth = 0): void {
  if (quad.mass === 0) {
    quad.body = body;
    quad.mass = 1;
    quad.cx = body.x;
    quad.cy = body.y;
    return;
  }

  const totalMass = quad.mass + 1;
  quad.cx = (quad.cx * quad.mass + body.x) / totalMass;
  quad.cy = (quad.cy * quad.mass + body.y) / totalMass;
  quad.mass = totalMass;

  if (depth >= 14 || quad.halfSize < 0.5) {
    return;
  }

  if (!quad.children) {
    const hs = quad.halfSize * 0.5;
    quad.children = [
      createQuadNode(quad.x - hs, quad.y - hs, hs),
      createQuadNode(quad.x + hs, quad.y - hs, hs),
      createQuadNode(quad.x - hs, quad.y + hs, hs),
      createQuadNode(quad.x + hs, quad.y + hs, hs),
    ];
    if (quad.body) {
      const existing = quad.body;
      quad.body = null;
      const idx = quadIndex(quad, existing.x, existing.y);
      const child = quad.children[idx];
      if (child) insertBody(child, existing, depth + 1);
    }
  }

  const idx = quadIndex(quad, body.x, body.y);
  const child = quad.children[idx];
  if (child) insertBody(child, body, depth + 1);
}

function buildQuadtree(nodes: SimNode[]): QuadNode {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x > maxX) maxX = n.x;
    if (n.y > maxY) maxY = n.y;
  }
  const cx = (minX + maxX) * 0.5 || 0;
  const cy = (minY + maxY) * 0.5 || 0;
  const halfSize = Math.max(maxX - minX, maxY - minY, 200) * 0.55 + 40;
  const root = createQuadNode(cx, cy, halfSize);
  for (const n of nodes) {
    insertBody(root, n);
  }
  return root;
}

function applyRepulsion(quad: QuadNode, node: SimNode, charge: number, theta: number, alpha: number): void {
  if (quad.mass === 0 || quad.body === node) return;

  let dx = node.x - quad.cx;
  let dy = node.y - quad.cy;
  let distSq = dx * dx + dy * dy;

  if (distSq < 4) {
    dx = ((node.rank * 37) % 13) - 6 || 1.1;
    dy = ((node.rank * 53) % 13) - 6 || -1.1;
    distSq = dx * dx + dy * dy;
  }

  const size = quad.halfSize * 2;
  if (!quad.children || (size * size) / distSq < theta * theta) {
    const dist = Math.sqrt(distSq);
    // Softened Coulomb repulsion so close pairs never explode or jitter
    const force = (charge * quad.mass * alpha) / (distSq + 1200);
    node.vx += (dx / dist) * force;
    node.vy += (dy / dist) * force;
    return;
  }

  for (const child of quad.children) {
    if (child && child.mass > 0) {
      applyRepulsion(child, node, charge, theta, alpha);
    }
  }
}

export function createForceSimulation(
  rawNodes: TagNetworkNode[],
  rawLinks: TagNetworkLink[],
  rawInterLinks: TagNetworkLink[],
  includeInterLinks: boolean,
  minWeight = 1,
): ForceSimulation {
  const maxCount = rawNodes.reduce((acc, n) => Math.max(acc, n.count), 1);
  const minCount = rawNodes.reduce((acc, n) => Math.min(acc, n.count), maxCount);

  // Spread initial layout generously across a wide aspect-friendly world (slightly wider than tall)
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of rawNodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x > maxX) maxX = n.x;
    if (n.y > maxY) maxY = n.y;
  }
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const span = Math.max(spanX, spanY);
  const targetSpan = Math.min(2400, Math.max(900, Math.sqrt(Math.max(1, rawNodes.length)) * 145));
  const scaleInit = targetSpan / span;
  const midX = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
  const midY = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0;

  const nodes: SimNode[] = rawNodes.map((n, index) => {
    const goldenAngle = index * 2.399963229728653;
    const spiralR = 60 * Math.sqrt(index + 1);
    const hasCoords = Number.isFinite(n.x) && Number.isFinite(n.y) && span > 0.001;
    // Slight 1.25x horizontal stretch to use widescreen monitors better
    const x = hasCoords ? (n.x - midX) * scaleInit * 1.2 : Math.cos(goldenAngle) * spiralR * 1.2;
    const y = hasCoords ? (n.y - midY) * scaleInit : Math.sin(goldenAngle) * spiralR;

    return {
      id: n.id,
      count: n.count,
      community: n.community,
      color: n.color,
      val: n.val,
      degree: n.degree ?? 0,
      strength: n.strength ?? 0,
      rank: n.rank ?? index + 1,
      radius: nodeVisualRadius(n.count, minCount, maxCount),
      x,
      y,
      vx: 0,
      vy: 0,
      pinnedX: null,
      pinnedY: null,
    };
  });

  const nodeById = new Map<string, SimNode>(nodes.map((n) => [n.id, n]));

  const combined: Array<{ link: TagNetworkLink; isInterCluster: boolean }> = [];
  const seenKeys = new Set<string>();

  for (const link of rawLinks) {
    if (link.weight < minWeight) continue;
    const key = linkSelectionKey(link.source, link.target);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    combined.push({ link, isInterCluster: false });
  }

  if (includeInterLinks) {
    for (const link of rawInterLinks) {
      if (link.weight < minWeight) continue;
      const key = linkSelectionKey(link.source, link.target);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      combined.push({ link, isInterCluster: true });
    }
  }

  const maxWeight = combined.reduce((acc, item) => Math.max(acc, item.link.weight), 1);
  const logMaxWeight = Math.max(Math.log1p(maxWeight), 1);

  const links: SimLink[] = [];
  for (const { link, isInterCluster } of combined) {
    const source = nodeById.get(link.source);
    const target = nodeById.get(link.target);
    if (!source || !target || source === target) continue;

    const normalizedWeight = Math.min(1, Math.log1p(Math.max(1, link.weight)) / logMaxWeight);
    // Spacious rest lengths so edges are clearly visible and easy to click
    const baseRest = isInterCluster ? 340 : 195;
    const restLength = Math.max(
      source.radius + target.radius + 58,
      baseRest - normalizedWeight * (isInterCluster ? 85 : 85),
    );
    const stiffness = (isInterCluster ? 0.014 : 0.038) + normalizedWeight * (isInterCluster ? 0.024 : 0.065);

    links.push({
      key: linkSelectionKey(link.source, link.target),
      source,
      target,
      sourceId: link.source,
      targetId: link.target,
      weight: link.weight,
      score: link.score ?? normalizedWeight,
      normalizedWeight,
      isInterCluster,
      restLength,
      stiffness,
    });
  }

  for (const node of nodes) {
    node.degree = 0;
  }
  for (const link of links) {
    link.source.degree += 1;
    link.target.degree += 1;
  }

  const sim: ForceSimulation = {
    nodes,
    nodeById,
    links,
    maxWeight,
    maxCount,
    alpha: 1.0,
    alphaDecay: 0.945,
    alphaMin: 0.008,
  };

  // Pre-settle fully so the graph appears spacious, balanced, and completely calm (no twitching!)
  const warmupTicks = nodes.length > 350 ? 75 : 130;
  for (let i = 0; i < warmupTicks; i += 1) {
    if (!stepForceSimulation(sim)) break;
  }
  // Zero residual velocity so it starts rock-steady
  for (const node of sim.nodes) {
    node.vx = 0;
    node.vy = 0;
  }
  sim.alpha = 0;

  return sim;
}

export function stepForceSimulation(sim: ForceSimulation): boolean {
  if (sim.alpha < sim.alphaMin || sim.nodes.length === 0) {
    sim.alpha = 0;
    return false;
  }

  const alpha = sim.alpha;
  const nodes = sim.nodes;
  const links = sim.links;
  // Strong repulsion + gentle anisotropic center gravity for a wide, airy constellation
  const charge = nodes.length > 350 ? 6200 : 8800;
  const gravityX = 0.0038;
  const gravityY = 0.0056;
  const damping = 0.68;

  // 1. Barnes-Hut many-body repulsion
  const quad = buildQuadtree(nodes);
  for (const node of nodes) {
    if (node.pinnedX !== null && node.pinnedY !== null) continue;
    applyRepulsion(quad, node, charge, 0.85, alpha);
  }

  // 2. Weighted spring attraction along edges
  for (const link of links) {
    const dx = link.target.x - link.source.x;
    const dy = link.target.y - link.source.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    const displacement = dist - link.restLength;
    const force = displacement * link.stiffness * alpha;
    const fx = (dx / dist) * force;
    const fy = (dy / dist) * force;

    const wSource = 1 / (1 + Math.log1p(link.source.degree) * 0.35);
    const wTarget = 1 / (1 + Math.log1p(link.target.degree) * 0.35);
    const wSum = wSource + wTarget;
    const ratioSource = wSource / wSum;
    const ratioTarget = wTarget / wSum;

    if (link.source.pinnedX === null) {
      link.source.vx += fx * ratioSource;
      link.source.vy += fy * ratioSource;
    }
    if (link.target.pinnedX === null) {
      link.target.vx -= fx * ratioTarget;
      link.target.vy -= fy * ratioTarget;
    }
  }

  // 3. Soft velocity-based collision avoidance (scaled by alpha so it NEVER twitches!)
  const cellSize = 72;
  const grid = new Map<string, SimNode[]>();
  for (const node of nodes) {
    const gx = Math.floor(node.x / cellSize);
    const gy = Math.floor(node.y / cellSize);
    const key = `${gx},${gy}`;
    const bucket = grid.get(key);
    if (bucket) {
      bucket.push(node);
    } else {
      grid.set(key, [node]);
    }
  }

  for (const node of nodes) {
    const gx = Math.floor(node.x / cellSize);
    const gy = Math.floor(node.y / cellSize);
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oy = -1; oy <= 1; oy += 1) {
        const neighbors = grid.get(`${gx + ox},${gy + oy}`);
        if (!neighbors) continue;
        for (const other of neighbors) {
          if (other.rank <= node.rank) continue;
          const dx = other.x - node.x;
          const dy = other.y - node.y;
          const minDist = node.radius + other.radius + 32;
          const distSq = dx * dx + dy * dy;
          if (distSq < minDist * minDist && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const push = ((minDist - dist) / dist) * 0.22 * alpha;
            const px = dx * push;
            const py = dy * push;
            if (node.pinnedX === null) {
              node.vx -= px;
              node.vy -= py;
            }
            if (other.pinnedX === null) {
              other.vx += px;
              other.vy += py;
            }
          }
        }
      }
    }
  }

  // 4. Gentle gravity & strongly damped integration
  const maxStep = 24;
  let totalMotion = 0;
  for (const node of nodes) {
    if (node.pinnedX !== null && node.pinnedY !== null) {
      node.x = node.pinnedX;
      node.y = node.pinnedY;
      node.vx = 0;
      node.vy = 0;
      continue;
    }

    node.vx += -node.x * gravityX * alpha;
    node.vy += -node.y * gravityY * alpha;

    node.vx *= damping;
    node.vy *= damping;

    const speed = Math.hypot(node.vx, node.vy);
    if (speed > maxStep) {
      node.vx = (node.vx / speed) * maxStep;
      node.vy = (node.vy / speed) * maxStep;
    }

    node.x += node.vx;
    node.y += node.vy;
    totalMotion += speed;
  }

  sim.alpha *= sim.alphaDecay;

  // Come to a clean, dead-still rest once average motion is sub-pixel
  if (totalMotion / Math.max(1, nodes.length) < 0.06 && sim.alpha < 0.15) {
    sim.alpha = 0;
    for (const node of nodes) {
      node.vx = 0;
      node.vy = 0;
    }
    return false;
  }

  return sim.alpha >= sim.alphaMin;
}

export function computeSimBounds(nodes: SimNode[]): AtlasBounds {
  if (nodes.length === 0) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const pad = node.radius + 24;
    if (node.x - pad < minX) minX = node.x - pad;
    if (node.y - pad < minY) minY = node.y - pad;
    if (node.x + pad > maxX) maxX = node.x + pad;
    if (node.y + pad > maxY) maxY = node.y + pad;
  }
  return { minX, minY, maxX, maxY };
}
