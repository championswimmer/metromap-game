/**
 * Passenger data model for MetroMap.io
 */

export interface Passenger {
  id: string;
  sourceStationId: string;
  destinationStationId: string;
  spawnTime: number;
  path: string[];
  nextWaypointIndex: number;
  currentStationId?: string;
  currentTrainId?: string;
}

/**
 * Create a new passenger
 */
export function createPassenger(
  sourceId: string,
  destinationId: string,
  spawnTime: number,
  randomSuffix?: number,
): Passenger {
  return {
    id:
      randomSuffix === undefined
        ? `p-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
        : `p-${spawnTime}-${Math.floor(randomSuffix * 0xffffffff)}`,
    sourceStationId: sourceId,
    destinationStationId: destinationId,
    spawnTime,
    path: [],
    nextWaypointIndex: 0,
    currentStationId: sourceId,
  };
}
