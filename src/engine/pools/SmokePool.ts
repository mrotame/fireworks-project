import { rand, rngNext } from '../presets';
import { MAX_SMOKE, SmokeBuffers } from '../SceneRenderer';

export const WIND_X = 0.75;
export const WIND_Z = -0.2;

export interface CurlSampler {
  sample(wx: number, wy: number, wz: number, time: number, out: Float32Array): void;
}

export class SmokePool {
  public count = 0;
  public readonly capacity: number;

  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly age: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly startSize: Float32Array;
  private readonly endSize: Float32Array;
  private readonly baseAlpha: Float32Array;
  private readonly rot: Float32Array;
  private readonly rotSpeed: Float32Array;
  private readonly seed: Float32Array;
  private readonly tmpCurl = new Float32Array(3);

  constructor(capacity = MAX_SMOKE) {
    this.capacity = capacity;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.z = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.startSize = new Float32Array(capacity);
    this.endSize = new Float32Array(capacity);
    this.baseAlpha = new Float32Array(capacity);
    this.rot = new Float32Array(capacity);
    this.rotSpeed = new Float32Array(capacity);
    this.seed = new Float32Array(capacity);
  }

  public spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    baseAlpha: number
  ): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.maxLife[i] = maxLife;
    this.startSize[i] = startSize;
    this.endSize[i] = endSize;
    this.baseAlpha[i] = baseAlpha;
    this.rot[i] = rand(0, Math.PI * 2);
    this.rotSpeed[i] = rand(-0.18, 0.18);
    this.seed[i] = rngNext();
  }

  private remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.x[i] = this.x[last];
    this.y[i] = this.y[last];
    this.z[i] = this.z[last];
    this.vx[i] = this.vx[last];
    this.vy[i] = this.vy[last];
    this.vz[i] = this.vz[last];
    this.age[i] = this.age[last];
    this.maxLife[i] = this.maxLife[last];
    this.startSize[i] = this.startSize[last];
    this.endSize[i] = this.endSize[last];
    this.baseAlpha[i] = this.baseAlpha[last];
    this.rot[i] = this.rot[last];
    this.rotSpeed[i] = this.rotSpeed[last];
    this.seed[i] = this.seed[last];
  }

  public update(dt: number, curlField?: CurlSampler, elapsedTime = 0): void {
    let i = 0;
    const tc = this.tmpCurl;
    while (i < this.count) {
      const nextAge = this.age[i] + dt;
      if (nextAge >= this.maxLife[i]) {
        this.remove(i);
        continue;
      }
      this.age[i] = nextAge;
      const damp = 1.0 / (1.0 + 1.35 * dt);
      const sy = this.y[i];
      const windScale = Math.max(0.4, Math.min(2.2, 0.4 + 0.035 * sy));

      let vxi = this.vx[i] * damp + WIND_X * 0.25 * windScale * dt;
      let vyi = this.vy[i] * damp + 0.35 * dt; // Gentle thermal buoyancy
      let vzi = this.vz[i] * damp + WIND_Z * 0.2 * windScale * dt;

      if (curlField) {
        curlField.sample(this.x[i], sy, this.z[i], elapsedTime, tc);
        const amp = 0.45 * dt;
        vxi += tc[0] * amp;
        vyi += tc[1] * amp * 0.45;
        vzi += tc[2] * amp;
      }

      this.vx[i] = vxi;
      this.vy[i] = vyi;
      this.vz[i] = vzi;
      this.x[i] += vxi * dt;
      this.y[i] += vyi * dt;
      this.z[i] += vzi * dt;
      this.rot[i] += this.rotSpeed[i] * dt;
      i++;
    }
  }

  public writeTo(smb: SmokeBuffers): void {
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      const u = this.age[i] / this.maxLife[i];
      const expand = 1.0 - Math.pow(1.0 - u, 2.2);
      const fadeIn = Math.min(1.0, u * 6.5);
      const fadeOut = Math.pow(1.0 - u, 1.4);

      smb.pos[i3] = this.x[i];
      smb.pos[i3 + 1] = this.y[i];
      smb.pos[i3 + 2] = this.z[i];
      smb.size[i] =
        this.startSize[i] + (this.endSize[i] - this.startSize[i]) * expand;
      smb.alpha[i] = this.baseAlpha[i] * fadeIn * fadeOut;
      smb.rotation[i] = this.rot[i];
      smb.seed[i] = this.seed[i];
      smb.burn[i] = 0.85 * Math.exp(-14.0 * u);
    }
  }

  public clear(): void {
    this.count = 0;
  }
}
