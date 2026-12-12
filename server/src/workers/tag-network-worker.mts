import { parentPort, workerData } from 'node:worker_threads';
import { errorMessage } from '../errors.mjs';
import {
  buildTagNetworkGraph,
  type TagNetworkOptions,
  type TagNetworkSnapshot,
} from '../tag-network.mjs';

interface TagNetworkWorkerData {
  snapshot: TagNetworkSnapshot;
  options: TagNetworkOptions;
}

try {
  const { snapshot, options } = workerData as TagNetworkWorkerData;
  const result = buildTagNetworkGraph(snapshot, options);
  parentPort?.postMessage({ ok: true, result });
} catch (error: unknown) {
  parentPort?.postMessage({ ok: false, error: errorMessage(error) });
}
