import { FlashBuffers, MAX_FLASHES } from '../SceneRenderer';

export class FlashPool {
  public count = 0;
  public readonly capacity: number;

  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly r: Float32Array;
  private readonly g: Float32Array;
  private readonly b: Float32Array;
  private readonly age: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly startSize: Float32Array;
  private readonly endSize: Float32Array;
  private readonly peak: Float32Array;

  constructor(capacity = MAX_FLASHES) {
    this.capacity = capacity;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.z = new Float32Array(capacity);
    this.r = new Float32Array(capacity);
    this.g = new Float32Array(capacity);
    this.b = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.startSize = new Float32Array(capacity);
    this.endSize = new Float32Array(capacity);
    this.peak = new Float32Array(capacity);
  }

  public spawn(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    peak: number
  ): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.r[i] = r;
    this.g[i] = g;
    this.b[i] = b;
    this.age[i] = 0;
    this.maxLife[i] = maxLife;
    this.startSize[i] = startSize;
    this.endSize[i] = endSize;
    this.peak[i] = peak;
  }

  private remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.x[i] = this.x[last];
    this.y[i] = this.y[last];
    this.z[i] = this.z[last];
    this.r[i] = this.r[last];
    this.g[i] = this.g[last];
    this.b[i] = this.b[last];
    this.age[i] = this.age[last];
    this.maxLife[i] = this.maxLife[last];
    this.startSize[i] = this.startSize[last];
    this.endSize[i] = this.endSize[last];
    this.peak[i] = this.peak[last];
  }

  public update(dt: number): void {
    let i = 0;
    while (i < this.count) {
      const nextAge = this.age[i] + dt;
      if (nextAge >= this.maxLife[i]) {
        this.remove(i);
        continue;
      }
      this.age[i] = nextAge;
      i++;
    }
  }

  public writeTo(fb: FlashBuffers): void {
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      const u = this.age[i] / this.maxLife[i];
      const expand = 1.0 - Math.pow(1.0 - u, 3.0);

      fb.pos[i3] = this.x[i];
      fb.pos[i3 + 1] = this.y[i];
      fb.pos[i3 + 2] = this.z[i];
      fb.color[i3] = this.r[i];
      fb.color[i3 + 1] = this.g[i];
      fb.color[i3 + 2] = this.b[i];
      fb.size[i] =
        this.startSize[i] + (this.endSize[i] - this.startSize[i]) * expand;
      fb.intensity[i] = this.peak[i] * Math.pow(1.0 - u, 2.4);
    }
  }

  public clear(): void {
    this.count = 0;
  }
}
