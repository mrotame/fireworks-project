import * as THREE from 'three';
import {
  ColorPaletteId,
  FireworkAudioEvents,
  FireworkTypeId,
  RGB,
} from '../../types';
import { SparkPool } from '../pools/SparkPool';
import { SmokePool } from '../pools/SmokePool';
import { FlashPool } from '../pools/FlashPool';
import { LightManager } from '../systems/LightManager';
import { AdaptiveLOD } from '../systems/AdaptiveLOD';
import { SimpleGpuSpawner } from '../systems/RocketSystem';
import {
  burstBrocade,
  burstChrysanthemum,
  burstKamuro,
  burstPeony,
  burstWillow,
} from './classic';
import { burstPalm, burstPistil, burstStrobe } from './structural';
import {
  burstCrackling,
  burstCrossette,
  burstMultiBreak,
  burstTimeRain,
} from './secondary';
import { burstFallingLeaves } from './leaves';
import { burstHeart, burstRing, burstSaturn } from './patterns';
import { burstMine } from './ground';

export interface RibbonAllocator {
  allocate(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    width: number,
    curveId: number
  ): number;
}

export interface StatelessSpawner {
  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    dragK: number,
    gravScale: number,
    size: number,
    brightness: number,
    streakTime: number,
    curveId: number,
    r: number,
    g: number,
    b: number
  ): void;
}

export interface BurstLightingHook {
  addPopPulse(
    groupId: number,
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    energy: number
  ): void;
  beginSubBurst(
    x: number,
    y: number,
    z: number,
    visualScale: number,
    isMulticolor: boolean,
    useChromaticSplit?: boolean
  ): number;
  markGroundEffect(groupId: number): void;
}

export interface BurstContext {
  readonly sparks: SparkPool;
  readonly smoke: SmokePool;
  readonly flashes: FlashPool;
  readonly lights: LightManager;
  readonly lod: AdaptiveLOD;
  readonly gpuSparks?: SimpleGpuSpawner;
  readonly ribbons?: RibbonAllocator;
  readonly stateless?: StatelessSpawner;
  readonly audio?: FireworkAudioEvents;
  readonly burstLighting?: BurstLightingHook;
  readonly isNightBeach?: boolean;
  readonly tmpQuat: THREE.Quaternion;
  readonly tmpEuler: THREE.Euler;
  readonly tmpVec: THREE.Vector3;
  readonly tmpAx1: THREE.Vector3;
  readonly tmpAx2: THREE.Vector3;
  readonly cameraPos: THREE.Vector3;
  scaleCount(baseCount: number): number;
  scaleShedRate(baseRate: number): number;
  randomOrientation(): THREE.Quaternion;
  fibonacciDirection(
    index: number,
    total: number,
    quat: THREE.Quaternion,
    jitter?: number
  ): THREE.Vector3;
  computeDist3D(x: number, y: number, z: number): number;
}

export interface BurstParams {
  cx: number;
  cy: number;
  cz: number;
  primary: RGB;
  secondary: RGB;
  palette: ColorPaletteId;
  customColorHex?: string;
  pan: number;
  boomWeight: number;
  breaksRemaining?: number;
}

export type BurstGenerator = (ctx: BurstContext, params: BurstParams) => void;

export const BURST_REGISTRY: Record<FireworkTypeId, BurstGenerator> = {
  peony: burstPeony,
  chrysanthemum: burstChrysanthemum,
  willow: burstWillow,
  brocade: burstBrocade,
  palm: burstPalm,
  crossette: burstCrossette,
  pistil: burstPistil,
  strobe: burstStrobe,
  crackling: burstCrackling,
  kamuro: burstKamuro,
  'falling-leaves': burstFallingLeaves,
  ring: burstRing,
  heart: burstHeart,
  saturn: burstSaturn,
  multibreak: burstMultiBreak,
  timerain: burstTimeRain,
  mine: burstMine,
};
