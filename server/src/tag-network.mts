import type { TagCoOccurrence } from './db/types.mjs';

const COMMUNITY_COLORS = [
  '#8b5cf6', '#10b981', '#3b82f6', '#f97316', '#ec4899', '#06b6d4',
  '#eab308', '#6366f1', '#ef4444', '#14b8a6', '#84cc16', '#f43f5e',
] as const;

const GRAPH_VERSION = 2;
const SNAPSHOT_TTL_MS = 10 * 60_000;
const GRAPH_TTL_MS = 30 * 60_000;
const MAX_GRAPH_CACHE_ENTRIES = 12;
const MAX_SNAPSHOT_CACHE_ENTRIES = 4;
const MAX_CANDIDATE_EDGES = 50_000;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export interface TagNetworkSnapshot {
  tagCounts: Record<string, number>;
  totalPhotos: number;
  rawEdges: TagCoOccurrence[];
}

export interface TagNetworkDatabaseLike {
  getTagCounts(): Promise<Record<string, number>>;
  getPhotoCount(): Promise<number>;
  getTagCoOccurrences(options?: {
    minWeight?: number;
    minTagCount?: number;
    limit?: number;
  }): Promise<TagCoOccurrence[]>;
}

export interface TagNetworkOptions {
  minTagCount?: number;
  minWeight?: number;
  maxNodes?: number;
  megaTagPct?: number;
  pmiThreshold?: number;
  minScore?: number;
  maxDegree?: number;
}

export interface ScoredEdge {
  source: string;
  target: string;
  weight: number;
  pmi: number;
  npmi: number;
  overlap: number;
  score: number;
}

export interface TagNetworkNode {
  id: string;
  count: number;
  community: number;
  color: string;
  val: number;
  degree: number;
  strength: number;
  rank: number;
  x: number;
  y: number;
  fx: number;
  fy: number;
}

export interface TagNetworkCluster {
  id: number;
  color: string;
  hull: Array<{ x: number; y: number }>;
  nodeCount: number;
  label: string;
  labelCount: number;
  totalItems: number;
  radius: number;
  cx: number;
  cy: number;
}

export interface TagNetworkGraph {
  version: number;
  generatedAt: string;
  nodes: TagNetworkNode[];
  links: ScoredEdge[];
  interLinks: ScoredEdge[];
  clusters: TagNetworkCluster[];
  stats: {
    tags: number;
    links: number;
    interLinks: number;
    communities: number;
    prunedMegaTags: number;
    candidateLinks: number;
    buildMs: number;
  };
}

interface CacheEntry<T> {
  data?: T;
  promise?: Promise<T>;
  expiresAt: number;
  lastAccess: number;
}

interface DatabaseCache {
  snapshots: Map<number, CacheEntry<TagNetworkSnapshot>>;
  graphs: Map<string, CacheEntry<TagNetworkGraph>>;
}

let cacheGeneration = 0;
let databaseCaches = new WeakMap<object, DatabaseCache>();

function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

function getCommunityColor(community: number): string {
  return COMMUNITY_COLORS[community % COMMUNITY_COLORS.length] ?? '#8b5cf6';
}

function getDatabaseCache(db: object): DatabaseCache {
  let cache = databaseCaches.get(db);
  if (!cache) {
    cache = { snapshots: new Map(), graphs: new Map() };
    databaseCaches.set(db, cache);
  }
  return cache;
}

export function pruneMegaTags(
  tagCounts: Record<string, number>,
  totalPhotos: number,
  megaTagPct: number,
): Set<string> {
  const pruned = new Set<string>();
  for (const [tag, count] of Object.entries(tagCounts)) {
    if (totalPhotos > 0 && count / totalPhotos > megaTagPct) pruned.add(tag);
  }
  return pruned;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Discount low-support coincidences instead of clustering by raw PMI alone. */
export function scoreEdges(
  rawEdges: TagCoOccurrence[],
  tagCounts: Record<string, number>,
  totalPhotos: number,
  options: { pmiThreshold: number; minScore: number },
): ScoredEdge[] {
  const { pmiThreshold, minScore } = options;
  if (totalPhotos <= 0) return [];
  const edges: ScoredEdge[] = [];

  for (const rawEdge of rawEdges) {
    const source = String(rawEdge.source);
    const target = String(rawEdge.target);
    const weight = Number(rawEdge.weight);
    const countA = tagCounts[source] ?? 0;
    const countB = tagCounts[target] ?? 0;
    if (!Number.isFinite(weight) || weight <= 0 || countA <= 0 || countB <= 0) continue;

    const pa = countA / totalPhotos;
    const pb = countB / totalPhotos;
    const pab = weight / totalPhotos;
    const pmi = Math.log2(pab / (pa * pb));
    if (!Number.isFinite(pmi) || pmi < pmiThreshold) continue;

    const information = -Math.log2(pab);
    const npmi = information > 0 ? clamp(pmi / information, -1, 1) : 1;
    const cosine = clamp(weight / Math.sqrt(countA * countB), 0, 1);
    const overlap = clamp(weight / Math.min(countA, countB), 0, 1);
    const supportReliability = 1 - Math.exp(-weight / 3);
    const score = supportReliability * (0.5 * Math.max(npmi, 0) + 0.3 * cosine + 0.2 * overlap);
    if (score >= minScore) edges.push({ source, target, weight, pmi, npmi, overlap, score });
  }

  return edges.sort(
    (a, b) =>
      b.score - a.score ||
      b.weight - a.weight ||
      compareText(a.source, b.source) ||
      compareText(a.target, b.target),
  );
}

function edgeKey(edge: ScoredEdge): string {
  return edge.source < edge.target
    ? `${edge.source}\0${edge.target}`
    : `${edge.target}\0${edge.source}`;
}

export function topKSparsify(edges: ScoredEdge[], maxDegree: number): ScoredEdge[] {
  const byNode = new Map<string, ScoredEdge[]>();
  for (const edge of edges) {
    for (const node of [edge.source, edge.target]) {
      let list = byNode.get(node);
      if (!list) {
        list = [];
        byNode.set(node, list);
      }
      list.push(edge);
    }
  }

  const kept = new Set<string>();
  for (const nodeEdges of byNode.values()) {
    nodeEdges.sort(
      (a, b) =>
        b.score - a.score || b.weight - a.weight || compareText(edgeKey(a), edgeKey(b)),
    );
    for (const edge of nodeEdges.slice(0, maxDegree)) kept.add(edgeKey(edge));
  }
  return edges.filter((edge) => kept.has(edgeKey(edge)));
}

function buildAdjacency(nodeIds: string[], edges: ScoredEdge[]): Map<string, Map<string, number>> {
  const adjacency = new Map<string, Map<string, number>>(nodeIds.map((id) => [id, new Map()]));
  for (const edge of edges) {
    const sourceMap = adjacency.get(edge.source);
    const targetMap = adjacency.get(edge.target);
    if (!sourceMap || !targetMap) continue;
    sourceMap.set(edge.target, edge.score);
    targetMap.set(edge.source, edge.score);
  }
  return adjacency;
}

/** Stable traversal and tie-breaking make communities repeatable across restarts. */
export function detectCommunities(nodeIds: string[], edges: ScoredEdge[]): Map<string, number> {
  if (nodeIds.length === 0) return new Map();
  const adjacency = buildAdjacency(nodeIds, edges);
  const strength = new Map<string, number>();
  let totalStrength = 0;
  for (const id of nodeIds) {
    const neighbors = adjacency.get(id);
    const value = neighbors
      ? [...neighbors.values()].reduce((sum, weight) => sum + weight, 0)
      : 0;
    strength.set(id, value);
    totalStrength += value;
  }

  const orderedNodes = [...nodeIds].sort(
    (a, b) => (strength.get(b) ?? 0) - (strength.get(a) ?? 0) || compareText(a, b),
  );
  const community = new Map<string, number>(nodeIds.map((id, index) => [id, index]));
  const communityStrength = new Map<number, number>(
    nodeIds.map((id, index) => [index, strength.get(id) ?? 0]),
  );
  const resolution = 1.08;

  if (totalStrength > 0) {
    for (let pass = 0; pass < 16; pass += 1) {
      let moved = false;
      for (const node of orderedNodes) {
        const nodeStrength = strength.get(node) ?? 0;
        if (nodeStrength === 0) continue;
        const current = community.get(node) ?? 0;
        communityStrength.set(current, (communityStrength.get(current) ?? 0) - nodeStrength);
        const weightsByCommunity = new Map<number, number>([[current, 0]]);
        const neighbors = adjacency.get(node);
        if (neighbors) {
          for (const [neighbor, weight] of neighbors) {
            const candidate = community.get(neighbor) ?? 0;
            weightsByCommunity.set(candidate, (weightsByCommunity.get(candidate) ?? 0) + weight);
          }
        }

        let best = current;
        let bestGain = -Infinity;
        for (const candidate of [...weightsByCommunity.keys()].sort((a, b) => a - b)) {
          const insideWeight = weightsByCommunity.get(candidate) ?? 0;
          const gain =
            insideWeight -
            (resolution * nodeStrength * (communityStrength.get(candidate) ?? 0)) / totalStrength;
          if (gain > bestGain + 1e-12 || (Math.abs(gain - bestGain) <= 1e-12 && candidate < best)) {
            best = candidate;
            bestGain = gain;
          }
        }
        community.set(node, best);
        communityStrength.set(best, (communityStrength.get(best) ?? 0) + nodeStrength);
        if (best !== current) moved = true;
      }
      if (!moved) break;
    }
  }

  const isolated: string[] = [];
  const groups = new Map<number, string[]>();
  for (const id of nodeIds) {
    const key = community.get(id) ?? 0;
    let group = groups.get(key);
    if (!group) {
      group = [];
      groups.set(key, group);
    }
    group.push(id);
  }
  for (const members of groups.values()) {
    if (members.length >= 3) continue;
    const neighbourWeights = new Map<number, number>();
    for (const member of members) {
      const neighbors = adjacency.get(member);
      if (!neighbors) continue;
      for (const [neighbor, weight] of neighbors) {
        const candidate = community.get(neighbor) ?? 0;
        if (candidate !== community.get(member)) {
          neighbourWeights.set(candidate, (neighbourWeights.get(candidate) ?? 0) + weight);
        }
      }
    }
    const bestNeighbour = [...neighbourWeights.entries()].sort(
      (a, b) => b[1] - a[1] || a[0] - b[0],
    )[0]?.[0];
    if (bestNeighbour === undefined) isolated.push(...members);
    else for (const member of members) community.set(member, bestNeighbour);
  }
  if (isolated.length > 0) {
    const isolatedCommunity = Math.max(-1, ...community.values()) + 1;
    for (const id of isolated) community.set(id, isolatedCommunity);
  }
  return community;
}

function remapCommunities(
  community: Map<string, number>,
  nodeIds: string[],
  tagCounts: Record<string, number>,
): Map<string, number> {
  const groups = new Map<number, string[]>();
  for (const id of nodeIds) {
    const key = community.get(id) ?? 0;
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(id);
  }
  const ordered = [...groups.entries()].sort((a, b) => {
    const totalA = a[1].reduce((sum, id) => sum + (tagCounts[id] ?? 0), 0);
    const totalB = b[1].reduce((sum, id) => sum + (tagCounts[id] ?? 0), 0);
    const firstA = [...a[1]].sort(compareText)[0] ?? '';
    const firstB = [...b[1]].sort(compareText)[0] ?? '';
    return totalB - totalA || compareText(firstA, firstB);
  });
  const remap = new Map<number, number>(ordered.map(([oldId], index) => [oldId, index]));
  return new Map(nodeIds.map((id) => [id, remap.get(community.get(id) ?? 0) ?? 0]));
}

function splitLinksByCommunity(
  links: ScoredEdge[],
  communities: Map<string, number>,
): { linksInCommunity: ScoredEdge[]; linksBetweenCommunities: ScoredEdge[] } {
  const linksInCommunity: ScoredEdge[] = [];
  const linksBetweenCommunities: ScoredEdge[] = [];
  for (const link of links) {
    if (communities.get(link.source) === communities.get(link.target)) linksInCommunity.push(link);
    else linksBetweenCommunities.push(link);
  }
  return { linksInCommunity, linksBetweenCommunities };
}

function nodeRadius(node: TagNetworkNode): number {
  return 6 + Math.sqrt(Math.max(node.val, 1)) * 2;
}

function createCircleHull(
  cx: number,
  cy: number,
  radius: number,
  pointCount = 28,
): Array<{ x: number; y: number }> {
  return Array.from({ length: pointCount }, (_, index) => {
    const angle = (index / pointCount) * Math.PI * 2;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}

function layoutCommunityMembers(members: TagNetworkNode[]): number {
  const ordered = [...members].sort(
    (a, b) => b.strength - a.strength || b.count - a.count || compareText(a.id, b.id),
  );
  let radius = 72;
  ordered.forEach((node, index) => {
    if (index === 0) {
      node.x = 0;
      node.y = 0;
    } else {
      const angle = index * GOLDEN_ANGLE;
      const distance = 38 + Math.sqrt(index) * 42;
      node.x = Math.cos(angle) * distance;
      node.y = Math.sin(angle) * distance;
    }
    radius = Math.max(radius, Math.hypot(node.x, node.y) + nodeRadius(node) + 46);
  });
  return radius;
}

interface ClusterLayoutEntry {
  id: number;
  members: TagNetworkNode[];
  radius: number;
  totalItems: number;
  topTag: TagNetworkNode;
  cx: number;
  cy: number;
}

function placeClusters(clusterEntries: ClusterLayoutEntry[]): void {
  const placed: ClusterLayoutEntry[] = [];
  for (let index = 0; index < clusterEntries.length; index += 1) {
    const entry = clusterEntries[index];
    if (!entry) continue;
    let cx = 0;
    let cy = 0;
    if (index > 0) {
      for (let attempt = 1; attempt <= 2_000; attempt += 1) {
        const angle = attempt * GOLDEN_ANGLE;
        const distance = 72 * Math.sqrt(attempt) + entry.radius;
        const candidateX = Math.cos(angle) * distance;
        const candidateY = Math.sin(angle) * distance;
        const overlaps = placed.some(
          (item) =>
            Math.hypot(item.cx - candidateX, item.cy - candidateY) <
            item.radius + entry.radius + 96,
        );
        if (!overlaps) {
          cx = candidateX;
          cy = candidateY;
          break;
        }
      }
    }
    entry.cx = cx;
    entry.cy = cy;
    placed.push(entry);
  }
}

function layoutGraph(nodes: TagNetworkNode[]): TagNetworkCluster[] {
  const byCommunity = new Map<number, TagNetworkNode[]>();
  for (const node of nodes) {
    let list = byCommunity.get(node.community);
    if (!list) {
      list = [];
      byCommunity.set(node.community, list);
    }
    list.push(node);
  }
  const entries: ClusterLayoutEntry[] = [...byCommunity.entries()]
    .map(([id, members]) => {
      const radius = layoutCommunityMembers(members);
      const totalItems = members.reduce((sum, node) => sum + node.count, 0);
      const topTag = [...members].sort(
        (a, b) => b.count - a.count || b.strength - a.strength || compareText(a.id, b.id),
      )[0];
      return topTag ? { id, members, radius, totalItems, topTag, cx: 0, cy: 0 } : null;
    })
    .filter((entry): entry is ClusterLayoutEntry => entry !== null);

  entries.sort((a, b) => b.totalItems - a.totalItems || compareText(a.topTag.id, b.topTag.id));
  placeClusters(entries);

  return entries.map((entry) => {
    for (const node of entry.members) {
      node.x += entry.cx;
      node.y += entry.cy;
      node.fx = node.x;
      node.fy = node.y;
    }
    return {
      id: entry.id,
      color: getCommunityColor(entry.id),
      hull: createCircleHull(entry.cx, entry.cy, entry.radius),
      nodeCount: entry.members.length,
      label: entry.topTag.id,
      labelCount: entry.topTag.count,
      totalItems: entry.totalItems,
      radius: entry.radius,
      cx: entry.cx,
      cy: entry.cy,
    };
  });
}

function trimCache<K, V>(cache: Map<K, CacheEntry<V>>, maximumEntries: number): void {
  while (cache.size > maximumEntries) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].lastAccess - b[1].lastAccess)[0];
    if (!oldest) break;
    cache.delete(oldest[0]);
  }
}

async function loadSnapshot(
  db: TagNetworkDatabaseLike,
  minWeight: number,
): Promise<TagNetworkSnapshot> {
  const cache = getDatabaseCache(db);
  const now = Date.now();
  const existing = cache.snapshots.get(minWeight);
  if (existing?.data && existing.expiresAt > now) {
    existing.lastAccess = now;
    return existing.data;
  }
  if (existing?.promise) return existing.promise;

  const requestedGeneration = cacheGeneration;
  const promise = Promise.all([
    db.getTagCounts(),
    db.getPhotoCount(),
    db.getTagCoOccurrences({ minWeight, minTagCount: 0, limit: MAX_CANDIDATE_EDGES }),
  ]).then(([tagCounts, totalPhotos, rawEdges]) => {
    const data: TagNetworkSnapshot = { tagCounts, totalPhotos, rawEdges };
    if (requestedGeneration === cacheGeneration) {
      cache.snapshots.set(minWeight, {
        data,
        expiresAt: Date.now() + SNAPSHOT_TTL_MS,
        lastAccess: Date.now(),
      });
      trimCache(cache.snapshots, MAX_SNAPSHOT_CACHE_ENTRIES);
    }
    return data;
  });
  cache.snapshots.set(minWeight, { promise, expiresAt: now + SNAPSHOT_TTL_MS, lastAccess: now });
  trimCache(cache.snapshots, MAX_SNAPSHOT_CACHE_ENTRIES);
  try {
    return await promise;
  } catch (error) {
    cache.snapshots.delete(minWeight);
    throw error;
  }
}

function emptyGraph(prunedMegaTags: number, buildMs: number): TagNetworkGraph {
  return {
    version: GRAPH_VERSION,
    generatedAt: new Date().toISOString(),
    nodes: [],
    links: [],
    interLinks: [],
    clusters: [],
    stats: {
      tags: 0,
      links: 0,
      interLinks: 0,
      communities: 0,
      prunedMegaTags,
      candidateLinks: 0,
      buildMs,
    },
  };
}

export function buildTagNetworkGraph(
  snapshot: TagNetworkSnapshot,
  options: TagNetworkOptions = {},
): TagNetworkGraph {
  const startedAt = Date.now();
  const {
    minTagCount = 10,
    maxNodes = 100,
    megaTagPct = 0.35,
    pmiThreshold = 0.5,
    minScore = 0.12,
    maxDegree = 6,
  } = options;
  const { tagCounts, totalPhotos, rawEdges } = snapshot;
  const megaTags = pruneMegaTags(tagCounts, totalPhotos, megaTagPct);
  const qualifyingTags = Object.entries(tagCounts)
    .filter(([tag, count]) => count >= minTagCount && !megaTags.has(tag))
    .sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]))
    .slice(0, maxNodes);
  if (qualifyingTags.length === 0) return emptyGraph(megaTags.size, Date.now() - startedAt);

  const cappedTags = new Set(qualifyingTags.map(([tag]) => tag));
  const candidateEdges = rawEdges.filter(
    (edge) => cappedTags.has(edge.source) && cappedTags.has(edge.target),
  );
  const scoredEdges = scoreEdges(candidateEdges, tagCounts, totalPhotos, {
    pmiThreshold,
    minScore,
  });
  const sparseEdges = topKSparsify(scoredEdges, maxDegree);
  const nodeIds = qualifyingTags.map(([tag]) => tag);
  const communities = remapCommunities(detectCommunities(nodeIds, sparseEdges), nodeIds, tagCounts);
  const adjacency = buildAdjacency(nodeIds, sparseEdges);
  const maxCount = Math.max(1, ...qualifyingTags.map(([, count]) => count));

  const nodes: TagNetworkNode[] = nodeIds.map((id, rank) => {
    const neighbors = adjacency.get(id);
    const weights = neighbors ? [...neighbors.values()] : [];
    const strength = weights.reduce((sum, value) => sum + value, 0);
    const community = communities.get(id) ?? 0;
    const count = tagCounts[id] ?? 0;
    return {
      id,
      count,
      community,
      color: getCommunityColor(community),
      val: 4 + Math.pow(count / maxCount, 0.55) * 24,
      degree: weights.length,
      strength,
      rank: rank + 1,
      x: 0,
      y: 0,
      fx: 0,
      fy: 0,
    };
  });
  const { linksInCommunity, linksBetweenCommunities } = splitLinksByCommunity(
    sparseEdges,
    communities,
  );
  const clusters = layoutGraph(nodes);
  return {
    version: GRAPH_VERSION,
    generatedAt: new Date().toISOString(),
    nodes,
    links: linksInCommunity,
    interLinks: linksBetweenCommunities,
    clusters,
    stats: {
      tags: nodes.length,
      links: linksInCommunity.length,
      interLinks: linksBetweenCommunities.length,
      communities: clusters.length,
      prunedMegaTags: megaTags.size,
      candidateLinks: candidateEdges.length,
      buildMs: Date.now() - startedAt,
    },
  };
}

function graphCacheKey(options: TagNetworkOptions): string {
  return [
    GRAPH_VERSION,
    options.minTagCount ?? 10,
    options.minWeight ?? 2,
    options.maxNodes ?? 100,
    options.megaTagPct ?? 0.35,
    options.pmiThreshold ?? 0.5,
    options.minScore ?? 0.12,
    options.maxDegree ?? 6,
  ].join(':');
}

export async function getTagNetworkGraph(
  db: TagNetworkDatabaseLike,
  options: TagNetworkOptions = {},
  builder: (
    snapshot: TagNetworkSnapshot,
    options: TagNetworkOptions,
  ) => TagNetworkGraph | Promise<TagNetworkGraph> = buildTagNetworkGraph,
): Promise<TagNetworkGraph> {
  const cache = getDatabaseCache(db);
  const key = graphCacheKey(options);
  const now = Date.now();
  const existing = cache.graphs.get(key);
  if (existing?.data && existing.expiresAt > now) {
    existing.lastAccess = now;
    return existing.data;
  }
  if (existing?.promise) return existing.promise;

  const requestedGeneration = cacheGeneration;
  const promise = loadSnapshot(db, options.minWeight ?? 2).then((snapshot) =>
    builder(snapshot, options),
  );
  cache.graphs.set(key, { promise, expiresAt: now + GRAPH_TTL_MS, lastAccess: now });
  trimCache(cache.graphs, MAX_GRAPH_CACHE_ENTRIES);
  try {
    const data = await promise;
    if (requestedGeneration === cacheGeneration) {
      cache.graphs.set(key, {
        data,
        expiresAt: Date.now() + GRAPH_TTL_MS,
        lastAccess: Date.now(),
      });
      trimCache(cache.graphs, MAX_GRAPH_CACHE_ENTRIES);
    }
    return data;
  } catch (error) {
    cache.graphs.delete(key);
    throw error;
  }
}

export function invalidateTagNetworkCache(): void {
  cacheGeneration += 1;
  databaseCaches = new WeakMap();
}

export const __test = {
  buildTagNetworkGraph,
  detectCommunities,
  pruneMegaTags,
  scoreEdges,
  topKSparsify,
};
