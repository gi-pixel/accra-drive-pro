// Shared data contracts for the world systems. Phase 0 defines them so later
// phases have stable interfaces. Implementations land in Phase 1.

export type District =
  | 'downtown' | 'commercial' | 'residential' | 'industrial' | 'park' | 'waterfront';

export interface RoadNode {
  id: number; x: number; z: number;
  signalized: boolean; edges: number[];
}

export interface RoadEdge {
  id: number; a: number; b: number;
  kind: 'highway' | 'avenue' | 'street' | 'alley' | 'ramp' | 'bridge';
  lanes: number; width: number; speedLimit: number; elevated: boolean;
}

export interface RoadGraph {
  nodes: RoadNode[];
  edges: RoadEdge[];
  findPath(a: number, b: number): number[];
  nearestNode(x: number, z: number): number;
}

export interface SidewalkPath {
  points: { x: number; z: number }[];
  crossings: { x: number; z: number; nodeId: number }[];
}

export interface Landmark {
  id: string; x: number; z: number; name: string; icon: string;
}

export interface Lot {
  x: number; z: number; w: number; d: number; district: District; rot: number;
}

export interface CityData {
  seed: number;
  size: number;
  districtAt(x: number, z: number): District;
  roads: RoadGraph;
  sidewalks: SidewalkPath[];
  lots: Lot[];
  spawnPoints: { x: number; y: number; z: number; yaw: number }[];
  landmarks: Landmark[];
  waterRects: { x: number; z: number; w: number; d: number }[];
  heightAt(x: number, z: number): number;
}