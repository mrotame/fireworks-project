import * as THREE from 'three';
import { Pass } from 'postprocessing';
import {
  GPU_SPARK_RENDER_FS,
  GPU_SPARK_RENDER_VS,
  SPARK_TF_FRAGMENT_SHADER,
  SPARK_TF_VERTEX_SHADER,
} from './shaders';
import { CURL_SPATIAL_FREQ, CURL_TIME_SPEED, CurlField3D } from './CurlField3D';
import { LUT_HEIGHT, LUT_WIDTH } from './presets';
import { SimpleGpuSpawner } from './systems/RocketSystem';

export const GPU_MAX_SPARKS = 200_000;
export const MAX_MOTHER_STARS = 4096;
const SPAWN_STAGING_MAX = 8192;
const STRIDE_FLOATS = 24;
const STRIDE_BYTES = STRIDE_FLOATS * 4;

const TF_VARYINGS = [
  'vOutPosLife',
  'vOutVelMaxLife',
  'vOutPhysParams',
  'vOutColorCurve',
  'vOutRenderParams',
  'vOutFlicker',
];

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('GpuSparkSystem shader error:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
  varyings?: string[]
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  if (varyings) {
    gl.transformFeedbackVaryings(prog, varyings, gl.INTERLEAVED_ATTRIBS);
  }
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('GpuSparkSystem link error:', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export class GpuSparkSystem implements SimpleGpuSpawner {
  public readonly capacity = GPU_MAX_SPARKS;
  public activeEstimate = 0;

  private readonly threeRenderer: THREE.WebGLRenderer;
  private readonly gl: WebGL2RenderingContext;
  private readonly tfProgram: WebGLProgram;
  private readonly renderProgram: WebGLProgram;

  private readBuf: WebGLBuffer;
  private writeBuf: WebGLBuffer;
  private readVao: WebGLVertexArrayObject;
  private writeVao: WebGLVertexArrayObject;
  private renderVaoRead: WebGLVertexArrayObject;
  private renderVaoWrite: WebGLVertexArrayObject;
  private readonly quadVbo: WebGLBuffer;
  private readonly quadIbo: WebGLBuffer;
  private readonly tf: WebGLTransformFeedback;
  private readonly curlGlTex: WebGLTexture;
  private readonly lutGlTex: WebGLTexture;

  private readonly curlEncoded: number;
  private readonly curlMaxMag: number;
  private readonly curlGridSize: number;
  private waterEnabled = 0;
  private waterY = -2.0;
  private softScale = 0.35;
  private depthTestEnabled = false;
  private rocketColorAdjust = new THREE.Vector3(1, 1, 1);
  private fireworkColorAdjust = new THREE.Vector3(1, 1, 1);

  private readonly staging = new Float32Array(SPAWN_STAGING_MAX * STRIDE_FLOATS);
  private pendingCount = 0;
  private ringCursor = 0;
  private elapsedTime = 0;
  private maxEndTime = 0;

  // Cached uniform locations
  private readonly uTfDt: WebGLUniformLocation | null;
  private readonly uTfTime: WebGLUniformLocation | null;
  private readonly uTfGravity: WebGLUniformLocation | null;
  private readonly uTfWindX: WebGLUniformLocation | null;
  private readonly uTfWindZ: WebGLUniformLocation | null;
  private readonly uTfAltShear: WebGLUniformLocation | null;
  private readonly uTfCurlFreq: WebGLUniformLocation | null;
  private readonly uTfCurlSpeed: WebGLUniformLocation | null;
  private readonly uTfCurlStrength: WebGLUniformLocation | null;
  private readonly uTfCurlGridSize: WebGLUniformLocation | null;
  private readonly uTfCurlEncoded: WebGLUniformLocation | null;
  private readonly uTfCurlMaxMag: WebGLUniformLocation | null;
  private readonly uTfCurlTex: WebGLUniformLocation | null;

  private readonly uRdView: WebGLUniformLocation | null;
  private readonly uRdProj: WebGLUniformLocation | null;
  private readonly uRdInvFocal: WebGLUniformLocation | null;
  private readonly uRdViewportH: WebGLUniformLocation | null;
  private readonly uRdTime: WebGLUniformLocation | null;
  private readonly uRdLut: WebGLUniformLocation | null;
  private readonly uRdWaterEnabled: WebGLUniformLocation | null;
  private readonly uRdWaterY: WebGLUniformLocation | null;
  private readonly uRdSoftScale: WebGLUniformLocation | null;
  private readonly uRdRocketColorAdj: WebGLUniformLocation | null;
  private readonly uRdFireworkColorAdj: WebGLUniformLocation | null;

  public static isSupported(renderer: THREE.WebGLRenderer): boolean {
    const ctx = renderer.getContext();
    return typeof WebGL2RenderingContext !== 'undefined' && ctx instanceof WebGL2RenderingContext;
  }

  public static create(
    renderer: THREE.WebGLRenderer,
    curlField: CurlField3D,
    lutTex: THREE.DataTexture
  ): GpuSparkSystem | null {
    if (!GpuSparkSystem.isSupported(renderer)) return null;
    try {
      return new GpuSparkSystem(renderer, curlField, lutTex);
    } catch (err) {
      console.warn('GpuSparkSystem init failed, falling back to CPU:', err);
      return null;
    }
  }

  private constructor(
    renderer: THREE.WebGLRenderer,
    curlField: CurlField3D,
    lutTex: THREE.DataTexture
  ) {
    this.threeRenderer = renderer;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.gl = gl;

    const tfProg = linkProgram(
      gl,
      SPARK_TF_VERTEX_SHADER,
      SPARK_TF_FRAGMENT_SHADER,
      TF_VARYINGS
    );
    const rdProg = linkProgram(gl, GPU_SPARK_RENDER_VS, GPU_SPARK_RENDER_FS);
    if (!tfProg || !rdProg) {
      if (tfProg) gl.deleteProgram(tfProg);
      if (rdProg) gl.deleteProgram(rdProg);
      throw new Error('Failed to compile/link Transform Feedback shaders');
    }
    this.tfProgram = tfProg;
    this.renderProgram = rdProg;

    // Ping-pong particle buffers initialized as dead (age = 1.0, maxLife = 0.0)
    const empty = new Float32Array(this.capacity * STRIDE_FLOATS);
    for (let i = 0; i < this.capacity; i++) {
      empty[i * STRIDE_FLOATS + 1] = -9999.0;
      empty[i * STRIDE_FLOATS + 3] = 1.0;
    }
    this.readBuf = this.makeParticleBuffer(gl, empty);
    this.writeBuf = this.makeParticleBuffer(gl, empty);

    this.readVao = this.makeTfVao(gl, this.readBuf);
    this.writeVao = this.makeTfVao(gl, this.writeBuf);

    // Base quad geometry for instanced capsule rendering
    this.quadVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, 0, 1, 0, 1, 1, -1, 1]),
      gl.STATIC_DRAW
    );

    this.quadIbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIbo);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array([0, 1, 2, 0, 2, 3]),
      gl.STATIC_DRAW
    );

    this.renderVaoRead = this.makeRenderVao(gl, this.readBuf);
    this.renderVaoWrite = this.makeRenderVao(gl, this.writeBuf);

    this.tf = gl.createTransformFeedback()!;

    // Upload CurlField3D as native WebGL2 3D texture (zero __webglTexture hacks)
    const curlRes = this.createCurlTexture(gl, curlField);
    this.curlGlTex = curlRes.tex;
    this.curlEncoded = curlRes.encoded;
    this.curlMaxMag = curlRes.maxMag;
    this.curlGridSize = curlField.gridSize;

    // Upload 256x8 thermal gradient LUT natively
    this.lutGlTex = this.createLutTexture(gl, lutTex);

    // Cache uniform locations
    this.uTfDt = gl.getUniformLocation(tfProg, 'uDt');
    this.uTfTime = gl.getUniformLocation(tfProg, 'uTime');
    this.uTfGravity = gl.getUniformLocation(tfProg, 'uGravity');
    this.uTfWindX = gl.getUniformLocation(tfProg, 'uWindX');
    this.uTfWindZ = gl.getUniformLocation(tfProg, 'uWindZ');
    this.uTfAltShear = gl.getUniformLocation(tfProg, 'uAltShear');
    this.uTfCurlFreq = gl.getUniformLocation(tfProg, 'uCurlSpatialFreq');
    this.uTfCurlSpeed = gl.getUniformLocation(tfProg, 'uCurlTimeSpeed');
    this.uTfCurlStrength = gl.getUniformLocation(tfProg, 'uCurlStrength');
    this.uTfCurlGridSize = gl.getUniformLocation(tfProg, 'uCurlGridSize');
    this.uTfCurlEncoded = gl.getUniformLocation(tfProg, 'uCurlEncoded');
    this.uTfCurlMaxMag = gl.getUniformLocation(tfProg, 'uCurlMaxMag');
    this.uTfCurlTex = gl.getUniformLocation(tfProg, 'uCurlTex');

    this.uRdView = gl.getUniformLocation(rdProg, 'uViewMatrix');
    this.uRdProj = gl.getUniformLocation(rdProg, 'uProjMatrix');
    this.uRdInvFocal = gl.getUniformLocation(rdProg, 'uInvFocal');
    this.uRdViewportH = gl.getUniformLocation(rdProg, 'uViewportHeight');
    this.uRdTime = gl.getUniformLocation(rdProg, 'uTime');
    this.uRdLut = gl.getUniformLocation(rdProg, 'uGradientLUT');
    this.uRdWaterEnabled = gl.getUniformLocation(rdProg, 'uWaterEnabled');
    this.uRdWaterY = gl.getUniformLocation(rdProg, 'uWaterY');
    this.uRdSoftScale = gl.getUniformLocation(rdProg, 'uSoftScale');
    this.uRdRocketColorAdj = gl.getUniformLocation(rdProg, 'uRocketColorAdjust');
    this.uRdFireworkColorAdj = gl.getUniformLocation(rdProg, 'uFireworkColorAdjust');

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    this.threeRenderer.state.reset();
  }

  private makeParticleBuffer(
    gl: WebGL2RenderingContext,
    initial: Float32Array
  ): WebGLBuffer {
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, initial, gl.DYNAMIC_COPY);
    return buf;
  }

  private makeTfVao(
    gl: WebGL2RenderingContext,
    buf: WebGLBuffer
  ): WebGLVertexArrayObject {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let loc = 0; loc < 6; loc++) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE_BYTES, loc * 16);
    }
    gl.bindVertexArray(null);
    return vao;
  }

  private makeRenderVao(
    gl: WebGL2RenderingContext,
    particleBuf: WebGLBuffer
  ): WebGLVertexArrayObject {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.vertexAttribDivisor(0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIbo);

    gl.bindBuffer(gl.ARRAY_BUFFER, particleBuf);
    // locations 1..5 map to offsets 0, 16, 48, 64, 80 (skip aPhysParams at offset 32)
    const offsets = [0, 16, 48, 64, 80];
    for (let i = 0; i < offsets.length; i++) {
      const loc = i + 1;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE_BYTES, offsets[i]);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindVertexArray(null);
    return vao;
  }

  private createCurlTexture(
    gl: WebGL2RenderingContext,
    curlField: CurlField3D
  ): { tex: WebGLTexture; encoded: number; maxMag: number } {
    const N = curlField.gridSize;
    const src = curlField.getData();
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const hasFloatLinear = Boolean(gl.getExtension('OES_texture_float_linear'));
    if (hasFloatLinear) {
      const rgba = new Float32Array(N * N * N * 4);
      for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
        rgba[j] = src[i];
        rgba[j + 1] = src[i + 1];
        rgba[j + 2] = src[i + 2];
        rgba[j + 3] = 1.0;
      }
      gl.texImage3D(
        gl.TEXTURE_3D, 0, gl.RGBA32F, N, N, N, 0, gl.RGBA, gl.FLOAT, rgba
      );
      gl.bindTexture(gl.TEXTURE_3D, null);
      return { tex, encoded: 0, maxMag: 1 };
    }

    // Fallback: signed RGBA8 linear (guaranteed on all WebGL2 implementations)
    let maxAbs = 1e-4;
    for (let i = 0; i < src.length; i++) {
      const a = Math.abs(src[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const u8 = new Uint8Array(N * N * N * 4);
    const inv = 0.5 / maxAbs;
    for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
      u8[j] = Math.max(0, Math.min(255, Math.round((src[i] * inv + 0.5) * 255)));
      u8[j + 1] = Math.max(0, Math.min(255, Math.round((src[i + 1] * inv + 0.5) * 255)));
      u8[j + 2] = Math.max(0, Math.min(255, Math.round((src[i + 2] * inv + 0.5) * 255)));
      u8[j + 3] = 255;
    }
    gl.texImage3D(
      gl.TEXTURE_3D, 0, gl.RGBA8, N, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, u8
    );
    gl.bindTexture(gl.TEXTURE_3D, null);
    return { tex, encoded: 1, maxMag: maxAbs };
  }

  private createLutTexture(
    gl: WebGL2RenderingContext,
    lutTex: THREE.DataTexture
  ): WebGLTexture {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.RGBA, LUT_WIDTH, LUT_HEIGHT, 0,
      gl.RGBA, gl.UNSIGNED_BYTE, lutTex.image.data as Uint8Array
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  public setWaterEnabled(enabled: boolean, waterY: number, softScale: number): void {
    this.waterEnabled = enabled ? 1.0 : 0.0;
    this.waterY = waterY;
    this.softScale = softScale;
  }

  public setDepthTestEnabled(enabled: boolean): void {
    this.depthTestEnabled = enabled;
  }

  public setColorAdjust(rocket: THREE.Vector3, firework: THREE.Vector3): void {
    this.rocketColorAdjust.copy(rocket);
    this.fireworkColorAdjust.copy(firework);
  }

  public queueSpawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    maxLife: number,
    r: number, g: number, b: number,
    curveId: number,
    size: number, brightness: number, heat: number, streakTime: number,
    quadDrag: number, linDrag: number, gravScale: number, turbulence: number,
    flickerFreq: number, flickerMode: number,
    isRocket = 0
  ): boolean {
    if (this.pendingCount >= SPAWN_STAGING_MAX) return false;
    const o = this.pendingCount++ * STRIDE_FLOATS;
    const s = this.staging;

    s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = 0;
    s[o + 4] = vx; s[o + 5] = vy; s[o + 6] = vz; s[o + 7] = maxLife;
    s[o + 8] = quadDrag; s[o + 9] = linDrag; s[o + 10] = gravScale; s[o + 11] = turbulence;
    s[o + 12] = r; s[o + 13] = g; s[o + 14] = b; s[o + 15] = (curveId + 0.5) / 8.0;
    s[o + 16] = size; s[o + 17] = brightness; s[o + 18] = heat; s[o + 19] = streakTime;
    s[o + 20] = flickerFreq; s[o + 21] = Math.random() * Math.PI * 2; s[o + 22] = flickerMode; s[o + 23] = isRocket;

    const endTime = this.elapsedTime + maxLife + 0.08;
    if (endTime > this.maxEndTime) {
      this.maxEndTime = endTime;
    }

    return true;
  }

  public isIdle(elapsedTime: number): boolean {
    return this.pendingCount === 0 && elapsedTime >= this.maxEndTime;
  }

  public reset(): void {
    const gl = this.gl;
    const zeros = new Float32Array(this.capacity * STRIDE_FLOATS);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.readBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, zeros);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.writeBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, zeros);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.pendingCount = 0;
    this.ringCursor = 0;
    this.activeEstimate = 0;
    this.maxEndTime = 0;
    this.threeRenderer.state.reset();
  }

  private flushPendingSpawns(gl: WebGL2RenderingContext): void {
    const count = this.pendingCount;
    if (count === 0) return;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.readBuf);
    const firstPart = Math.min(count, this.capacity - this.ringCursor);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      this.ringCursor * STRIDE_BYTES,
      this.staging,
      0,
      firstPart * STRIDE_FLOATS
    );

    const remainder = count - firstPart;
    if (remainder > 0) {
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.staging,
        firstPart * STRIDE_FLOATS,
        remainder * STRIDE_FLOATS
      );
    }

    this.ringCursor = (this.ringCursor + count) % this.capacity;
    this.activeEstimate = Math.min(this.capacity, this.activeEstimate + count);
    this.pendingCount = 0;
  }

  public step(dt: number, elapsedTime: number): void {
    const gl = this.gl;
    this.elapsedTime = elapsedTime;
    this.flushPendingSpawns(gl);

    // Decay approximate live counter for debug telemetry
    this.activeEstimate = Math.max(0, Math.round(this.activeEstimate * Math.exp(-dt * 1.1)));

    gl.bindVertexArray(this.readVao);
    gl.useProgram(this.tfProgram);
    gl.uniform1f(this.uTfDt, dt);
    gl.uniform1f(this.uTfTime, elapsedTime);
    gl.uniform1f(this.uTfGravity, 9.8);
    gl.uniform1f(this.uTfWindX, 0.75);
    gl.uniform1f(this.uTfWindZ, -0.2);
    gl.uniform1f(this.uTfAltShear, 0.035);
    gl.uniform1f(this.uTfCurlFreq, CURL_SPATIAL_FREQ);
    gl.uniform1f(this.uTfCurlSpeed, CURL_TIME_SPEED);
    gl.uniform1f(this.uTfCurlStrength, 0.65);
    gl.uniform1f(this.uTfCurlGridSize, this.curlGridSize);
    gl.uniform1f(this.uTfCurlEncoded, this.curlEncoded);
    gl.uniform1f(this.uTfCurlMaxMag, this.curlMaxMag);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, this.curlGlTex);
    gl.uniform1i(this.uTfCurlTex, 0);

    gl.enable(gl.RASTERIZER_DISCARD);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.tf);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.writeBuf);

    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, this.capacity);
    gl.endTransformFeedback();

    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindVertexArray(null);

    // Ping-pong swap
    const tmpB = this.readBuf; this.readBuf = this.writeBuf; this.writeBuf = tmpB;
    const tmpV = this.readVao; this.readVao = this.writeVao; this.writeVao = tmpV;
    const tmpR = this.renderVaoRead; this.renderVaoRead = this.renderVaoWrite; this.renderVaoWrite = tmpR;

    // CRITICAL: sync Three.js cached WebGL state
    this.threeRenderer.state.reset();
  }

  public renderToTarget(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    inputBuffer: THREE.WebGLRenderTarget,
    options?: {
      viewportW?: number;
      viewportH?: number;
      overrideWaterEnabled?: boolean;
      overrideWaterY?: number;
      overrideSoftScale?: number;
      overrideDepthTest?: boolean;
    }
  ): void {
    const gl = this.gl;
    const vpW = options?.viewportW ?? inputBuffer.width;
    const vpH = options?.viewportH ?? inputBuffer.height;
    const depthTest = options?.overrideDepthTest ?? this.depthTestEnabled;
    const waterEnabled =
      options?.overrideWaterEnabled !== undefined
        ? options.overrideWaterEnabled
          ? 1.0
          : 0.0
        : this.waterEnabled;
    const waterY = options?.overrideWaterY ?? this.waterY;
    const softScale = options?.overrideSoftScale ?? this.softScale;

    renderer.setRenderTarget(inputBuffer);
    gl.viewport(0, 0, vpW, vpH);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (depthTest) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
    } else {
      gl.disable(gl.DEPTH_TEST);
    }
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    gl.useProgram(this.renderProgram);
    gl.uniformMatrix4fv(this.uRdView, false, camera.matrixWorldInverse.elements);
    gl.uniformMatrix4fv(this.uRdProj, false, camera.projectionMatrix.elements);
    const invFocal = 2.0 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    gl.uniform1f(this.uRdInvFocal, invFocal);
    gl.uniform1f(this.uRdViewportH, vpH);
    gl.uniform1f(this.uRdTime, this.elapsedTime);
    gl.uniform1f(this.uRdWaterEnabled, waterEnabled);
    gl.uniform1f(this.uRdWaterY, waterY);
    gl.uniform1f(this.uRdSoftScale, softScale);
    gl.uniform3f(
      this.uRdRocketColorAdj,
      this.rocketColorAdjust.x,
      this.rocketColorAdjust.y,
      this.rocketColorAdjust.z
    );
    gl.uniform3f(
      this.uRdFireworkColorAdj,
      this.fireworkColorAdjust.x,
      this.fireworkColorAdjust.y,
      this.fireworkColorAdjust.z
    );

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lutGlTex);
    gl.uniform1i(this.uRdLut, 0);

    gl.bindVertexArray(this.renderVaoRead);
    gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, this.capacity);
    gl.bindVertexArray(null);

    // CRITICAL: sync Three.js cached WebGL state
    renderer.state.reset();
  }

  public dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.readBuf);
    gl.deleteBuffer(this.writeBuf);
    gl.deleteBuffer(this.quadVbo);
    gl.deleteBuffer(this.quadIbo);
    gl.deleteVertexArray(this.readVao);
    gl.deleteVertexArray(this.writeVao);
    gl.deleteVertexArray(this.renderVaoRead);
    gl.deleteVertexArray(this.renderVaoWrite);
    gl.deleteTransformFeedback(this.tf);
    gl.deleteTexture(this.curlGlTex);
    gl.deleteTexture(this.lutGlTex);
    gl.deleteProgram(this.tfProgram);
    gl.deleteProgram(this.renderProgram);
  }
}

export class GpuSparkRenderPass extends Pass {
  private readonly gpuSparks: GpuSparkSystem;
  private readonly cam: THREE.PerspectiveCamera;

  constructor(gpuSparks: GpuSparkSystem, camera: THREE.PerspectiveCamera) {
    super('GpuSparkRenderPass');
    this.gpuSparks = gpuSparks;
    this.cam = camera;
    this.needsSwap = false;
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    inputBuffer: THREE.WebGLRenderTarget | null,
    _outputBuffer: THREE.WebGLRenderTarget | null
  ): void {
    if (!inputBuffer) return;
    this.gpuSparks.renderToTarget(renderer, this.cam, inputBuffer);
  }
}
