import { LODState } from '../../types';

export const EMA_ALPHA = 0.1;
export const FPS_THRESHOLD_DT = 0.022;
export const FPS_CRITICAL_DT = 0.036;
export const LOD_MIN_SCALE = 0.45;
export const FILL_THRESHOLD = 0.80;

export class AdaptiveLOD implements LODState {
  public emaDt = 1 / 60;
  public scale = 1.0;
  public sparkFillRatio = 0;

  public update(dt: number, activeSparks: number, capacity: number): void {
    this.emaDt = this.emaDt * (1.0 - EMA_ALPHA) + dt * EMA_ALPHA;
    this.sparkFillRatio = capacity > 0 ? activeSparks / capacity : 0;

    let dtScale = 1.0;
    if (this.emaDt > FPS_THRESHOLD_DT) {
      const t = Math.min(
        1.0,
        (this.emaDt - FPS_THRESHOLD_DT) / (FPS_CRITICAL_DT - FPS_THRESHOLD_DT)
      );
      dtScale = 1.0 - t * (1.0 - LOD_MIN_SCALE);
    }

    let fillScale = 1.0;
    if (this.sparkFillRatio > FILL_THRESHOLD) {
      const t = Math.min(
        1.0,
        (this.sparkFillRatio - FILL_THRESHOLD) / (1.0 - FILL_THRESHOLD)
      );
      fillScale = 1.0 - t * (1.0 - LOD_MIN_SCALE);
    }

    const target = Math.min(dtScale, fillScale);
    // Drop fast to protect frame time, recover gradually to avoid oscillation
    const response = target < this.scale ? 0.25 : 0.04;
    this.scale = Math.max(
      LOD_MIN_SCALE,
      Math.min(1.0, this.scale + (target - this.scale) * response)
    );
  }

  public scaleCount(baseCount: number): number {
    return Math.max(8, Math.round(baseCount * this.scale));
  }

  public scaleShedRate(baseRate: number): number {
    return baseRate * (0.35 + 0.65 * this.scale);
  }
}
