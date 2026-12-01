const DEFAULT_CELL_SIZE = 0.01;
const DEFAULT_QUERY_LIMIT = 100;

export function buildSpatialIndex(records, { cellSize = DEFAULT_CELL_SIZE } = {}) {
  if (!Number.isFinite(cellSize) || cellSize <= 0) {
    throw new RangeError("cellSize must be a positive finite number");
  }

  const heads = new Map();
  const recordsByIndex = [];
  let positions = new Float64Array(3 * 1024);
  let next = new Int32Array(1024);
  let count = 0;
  let skippedCount = 0;

  for (const record of records) {
    const position = readPosition(record?.position);
    if (!position || record.id === undefined || record.id === null || record.id === "") {
      skippedCount += 1;
      continue;
    }
    if (count === next.length) {
      next = growTypedArray(next);
      positions = growTypedArray(positions);
    }
    recordsByIndex.push(record);
    positions[count * 3] = position[0];
    positions[count * 3 + 1] = position[1];
    positions[count * 3 + 2] = position[2];

    const key = cellKey(
      Math.floor(position[0] / cellSize),
      Math.floor(position[1] / cellSize),
      Math.floor(position[2] / cellSize)
    );
    next[count] = heads.get(key) ?? -1;
    heads.set(key, count);
    count += 1;
  }

  return {
    cellSize,
    size: count,
    skippedCount,
    cellCount: heads.size,
    _heads: heads,
    _records: recordsByIndex,
    _positions: positions.subarray(0, count * 3),
    _next: next.subarray(0, count)
  };
}

export function queryNearby(index, position, radius, limit = DEFAULT_QUERY_LIMIT) {
  const center = readPosition(position);
  if (!center || !Number.isFinite(radius) || radius < 0 || !Number.isFinite(limit) || limit <= 0) return [];

  const resultLimit = Math.min(Math.floor(limit), index.size);
  if (resultLimit === 0) return [];

  const radiusSquared = radius * radius;
  const minimum = center.map((value) => Math.floor((value - radius) / index.cellSize));
  const maximum = center.map((value) => Math.floor((value + radius) / index.cellSize));
  const cellVolume = (maximum[0] - minimum[0] + 1)
    * (maximum[1] - minimum[1] + 1)
    * (maximum[2] - minimum[2] + 1);
  const matches = [];
  const distances = [];

  const consider = (recordIndex) => {
    const offset = recordIndex * 3;
    const x = index._positions[offset] - center[0];
    const y = index._positions[offset + 1] - center[1];
    const z = index._positions[offset + 2] - center[2];
    const distanceSquared = x * x + y * y + z * z;
    if (distanceSquared > radiusSquared) return;

    if (matches.length < resultLimit) {
      matches.push(recordIndex);
      distances.push(distanceSquared);
      siftUp(matches, distances, matches.length - 1, index._records);
      return;
    }
    if (!isWorse(matches[0], distanceSquared, recordIndex, index._records, distances[0])) return;
    matches[0] = recordIndex;
    distances[0] = distanceSquared;
    siftDown(matches, distances, 0, index._records);
  };

  if (!Number.isFinite(cellVolume) || cellVolume > Math.max(4096, index.cellCount * 4)) {
    for (let recordIndex = 0; recordIndex < index.size; recordIndex += 1) consider(recordIndex);
  } else {
    for (let x = minimum[0]; x <= maximum[0]; x += 1) {
      for (let y = minimum[1]; y <= maximum[1]; y += 1) {
        for (let z = minimum[2]; z <= maximum[2]; z += 1) {
          let recordIndex = index._heads.get(cellKey(x, y, z)) ?? -1;
          while (recordIndex !== -1) {
            consider(recordIndex);
            recordIndex = index._next[recordIndex];
          }
        }
      }
    }
  }

  const ordered = matches.map((recordIndex, indexInHeap) => ({
    record: index._records[recordIndex],
    distanceSquared: distances[indexInHeap]
  }));
  ordered.sort((first, second) => first.distanceSquared - second.distanceSquared
    || compareIds(first.record.id, second.record.id));
  return ordered.map((entry) => entry.record);
}

function readPosition(position) {
  if (Array.isArray(position) || ArrayBuffer.isView(position)) {
    if (position.length < 3) return null;
    const coordinates = [Number(position[0]), Number(position[1]), Number(position[2])];
    return coordinates.every(Number.isFinite) ? coordinates : null;
  }
  if (!position || typeof position !== "object") return null;
  const coordinates = [Number(position.x), Number(position.y), Number(position.z)];
  return coordinates.every(Number.isFinite) ? coordinates : null;
}

function cellKey(x, y, z) {
  const offset = 65536;
  const maxCell = 65535;
  if (Number.isInteger(x) && x >= -offset && x <= maxCell
    && Number.isInteger(y) && y >= -offset && y <= maxCell
    && Number.isInteger(z) && z >= -offset && z <= maxCell) {
    return (x + offset) * 2 ** 34 + (y + offset) * 2 ** 17 + z + offset;
  }
  return `${x},${y},${z}`;
}

function growTypedArray(array) {
  const grown = new array.constructor(array.length * 2);
  grown.set(array);
  return grown;
}

function compareIds(first, second) {
  const firstId = String(first);
  const secondId = String(second);
  return firstId < secondId ? -1 : firstId > secondId ? 1 : 0;
}

function isWorse(firstIndex, candidateDistance, candidateIndex, records, firstDistance) {
  return firstDistance > candidateDistance
    || (firstDistance === candidateDistance
      && compareIds(records[firstIndex].id, records[candidateIndex].id) > 0);
}

function siftUp(indices, distances, childIndex, records) {
  while (childIndex > 0) {
    const parentIndex = Math.floor((childIndex - 1) / 2);
    if (!isWorse(indices[childIndex], distances[parentIndex], indices[parentIndex], records, distances[childIndex])) break;
    [indices[childIndex], indices[parentIndex]] = [indices[parentIndex], indices[childIndex]];
    [distances[childIndex], distances[parentIndex]] = [distances[parentIndex], distances[childIndex]];
    childIndex = parentIndex;
  }
}

function siftDown(indices, distances, parentIndex, records) {
  while (true) {
    const leftIndex = parentIndex * 2 + 1;
    const rightIndex = leftIndex + 1;
    let worstIndex = parentIndex;
    if (leftIndex < indices.length
      && isWorse(indices[leftIndex], distances[worstIndex], indices[worstIndex], records, distances[leftIndex])) {
      worstIndex = leftIndex;
    }
    if (rightIndex < indices.length
      && isWorse(indices[rightIndex], distances[worstIndex], indices[worstIndex], records, distances[rightIndex])) {
      worstIndex = rightIndex;
    }
    if (worstIndex === parentIndex) return;
    [indices[parentIndex], indices[worstIndex]] = [indices[worstIndex], indices[parentIndex]];
    [distances[parentIndex], distances[worstIndex]] = [distances[worstIndex], distances[parentIndex]];
    parentIndex = worstIndex;
  }
}