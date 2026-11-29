import type { MapData } from '../sim/grid';
import diamond from './maps/diamond.json';
import field from './maps/field.json';
import flappy from './maps/flappy.json';
import fortress from './maps/fortress.json';
import gates from './maps/gates.json';
import hall from './maps/hall.json';
import mapList from './maps/map_list.json';
import serpent from './maps/serpent.json';
import zones from './maps/zones.json';

const DATA: Record<string, MapData> = { flappy, zones, hall, diamond, field, serpent, gates, fortress };

export interface MapEntry {
  id: string;
  label: string;
  /** Multiplies enemy life. */
  difficulty: number;
  data: MapData;
}

export const MAPS: MapEntry[] = mapList.maps.map((m) => ({
  id: m.resourceName,
  label: m.label,
  difficulty: m.difficulty,
  data: DATA[m.resourceName],
}));

export function findMap(id: string): MapEntry {
  return MAPS.find((m) => m.id === id) ?? MAPS[0];
}
