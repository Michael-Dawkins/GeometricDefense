import type { MapData } from '../sim/grid';
import diamond from './maps/diamond.json';
import flappy from './maps/flappy.json';
import hall from './maps/hall.json';
import mapList from './maps/map_list.json';
import zones from './maps/zones.json';

const DATA: Record<string, MapData> = { flappy, zones, hall, diamond };

export interface MapEntry {
  id: string;
  label: string;
  data: MapData;
}

export const MAPS: MapEntry[] = mapList.maps.map((m) => ({
  id: m.resourceName,
  label: m.label,
  data: DATA[m.resourceName],
}));

export function findMap(id: string): MapEntry {
  return MAPS.find((m) => m.id === id) ?? MAPS[0];
}
