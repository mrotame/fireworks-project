import { SceneRenderer } from '../SceneRenderer';
import { MAX_DYNAMIC_LIGHTS } from '../shaders';

export interface ActiveRocketLight {
  prevX: number;
  prevY: number;
  prevZ: number;
  trailColor: { r: number; g: number; b: number };
}

interface DynamicLight {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  age: number;
  duration: number;
  falloff: number;
  peakIntensity: number;
}

export class LightManager {
  private readonly lights: DynamicLight[] = [];

  public add(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    falloff: number,
    peakIntensity: number,
    duration: number
  ): void {
    this.lights.push({ x, y, z, r, g, b, age: 0, duration, falloff, peakIntensity });
    if (this.lights.length > MAX_DYNAMIC_LIGHTS * 2) {
      this.lights.shift();
    }
  }

  public update(dt: number): void {
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.age += dt;
      if (l.age >= l.duration) {
        this.lights.splice(i, 1);
      }
    }
  }

  public upload(
    renderer: SceneRenderer,
    rockets: readonly ActiveRocketLight[]
  ): void {
    let lightSlot = 0;

    for (
      let i = this.lights.length - 1;
      i >= 0 && lightSlot < MAX_DYNAMIC_LIGHTS;
      i--
    ) {
      const l = this.lights[i];
      const u = l.age / l.duration;
      const envelope = Math.pow(1 - u, 1.85);
      const intensity = l.peakIntensity * envelope;
      renderer.setDynamicLight(
        lightSlot++,
        l.x,
        l.y,
        l.z,
        l.falloff,
        l.r * intensity,
        l.g * intensity,
        l.b * intensity
      );
    }

    for (let i = 0; i < rockets.length && lightSlot < MAX_DYNAMIC_LIGHTS; i++) {
      const r = rockets[i];
      // Do not emit light while rocket is still below the waterline / launch floor before rising into view
      const emerge = Math.min(1, Math.max(0, (r.prevY - -2.0) / 4.5));
      if (emerge <= 0.01) continue;
      renderer.setDynamicLight(
        lightSlot++,
        r.prevX,
        r.prevY,
        r.prevZ,
        0.045,
        r.trailColor.r * 0.7 * emerge,
        r.trailColor.g * 0.7 * emerge,
        r.trailColor.b * 0.7 * emerge
      );
    }

    renderer.clearDynamicLightsFrom(lightSlot);
  }

  public updateAndUpload(
    dt: number,
    renderer: SceneRenderer,
    rockets: readonly ActiveRocketLight[]
  ): void {
    this.update(dt);
    this.upload(renderer, rockets);
  }

  public clear(): void {
    this.lights.length = 0;
  }
}
