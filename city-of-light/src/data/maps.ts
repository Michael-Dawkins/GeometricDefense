import type { MapData } from '../sim/grid';
import causeway from './maps/causeway.json';
import diamond from './maps/diamond.json';
import dim from './maps/dim.json';
import field from './maps/field.json';
import flappy from './maps/flappy.json';
import fortress from './maps/fortress.json';
import gates from './maps/gates.json';
import gates2 from './maps/gates2.json';
import hall from './maps/hall.json';
import prime from './maps/prime.json';
import serpent from './maps/serpent.json';
import stacks from './maps/stacks.json';
import zones from './maps/zones.json';

/** Every map of the game, by id. */
export const MAP_DATA: Record<string, MapData> = { flappy, hall, field, zones, serpent, gates, gates2, fortress, stacks, diamond, causeway, dim, prime };

export function mapData(id: string): MapData {
  const data = MAP_DATA[id];
  if (!data) throw new Error(`Unknown map ${id}`);
  return data;
}
