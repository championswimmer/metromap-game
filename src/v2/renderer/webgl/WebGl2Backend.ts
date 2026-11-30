import type { CameraState, GpuBackend, GpuScene } from "../types";
import { VERTEX_STRIDE } from "../types";

const FLOAT_BYTES = 4;
const CLEAR_COLOR = [0.035, 0.047, 0.062, 1] as const;

const VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPosition;
layout(location = 1) in vec4 aColor;
layout(location = 2) in float aKind;

uniform vec4 cameraTransform;

out vec4 vColor;
out float vKind;
out vec2 vWorldPosition;

void main() {
  vColor = aColor;
  vKind = aKind;
  vWorldPosition = aPosition;
  vec2 clipPosition = aPosition * cameraTransform.xy + cameraTransform.zw;
  gl_Position = vec4(clipPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec4 vColor;
in float vKind;
in vec2 vWorldPosition;

uniform float time;

out vec4 outColor;

void main() {
  vec4 color = vColor;
  if (vKind > 0.5 && vKind < 1.5) {
    float wave = sin((vWorldPosition.x + vWorldPosition.y) * 0.075 + time * 1.7);
    float shimmer = 0.06 + 0.04 * wave;
    color.rgb = min(color.rgb + vec3(shimmer, shimmer, shimmer * 0.7), vec3(1.0));
  }
  outColor = color;
}
`;

interface BufferResources {
  readonly buffer: WebGLBuffer;
  readonly vao: WebGLVertexArrayObject;
}

export class WebGl2Backend implements GpuBackend {
  readonly backendName = "webgl2";

  private canvas: HTMLCanvasElement | null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private staticResources: BufferResources | null = null;
  private dynamicResources: BufferResources | null = null;
  private cameraLocation: WebGLUniformLocation | null = null;
  private timeLocation: WebGLUniformLocation | null = null;
  private scene: GpuScene | null = null;
  private staticRevision: string | null = null;
  private dynamicRevision: string | null = null;
  private resourcesValid = false;
  private pendingCssWidth = 0;
  private pendingCssHeight = 0;
  private pendingPixelRatio = 1;

  constructor(canvas: HTMLCanvasElement | null = null) {
    this.canvas = canvas;
  }

  async initialize(
    canvas: HTMLCanvasElement | null = this.canvas,
  ): Promise<void> {
    if (canvas === null) {
      throw new Error("WebGL2 initialization failed: no canvas was provided.");
    }
    if (this.canvas !== null) {
      if (this.canvas === canvas && this.gl !== null && this.resourcesValid) {
        return;
      }
      if (this.gl !== null) {
        this.destroy();
      }
    }

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      depth: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
    if (gl === null) {
      throw new Error("WebGL2 initialization failed: WebGL2 is unavailable.");
    }

    this.canvas = canvas;
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", this.handleContextLost);
    canvas.addEventListener("webglcontextrestored", this.handleContextRestored);

    try {
      this.createResources(gl);
      this.applyPendingResize();
    } catch (error) {
      this.destroy();
      if (error instanceof Error) {
        throw error;
      }
      throw new Error("WebGL2 initialization failed: unknown resource error.");
    }
  }

  resize(
    width: number,
    height: number,
    pixelRatio = window.devicePixelRatio || 1,
  ): void {
    this.pendingCssWidth = Math.max(0, width);
    this.pendingCssHeight = Math.max(0, height);
    this.pendingPixelRatio = Math.max(0.1, pixelRatio);
    this.applyPendingResize();
  }

  setScene(scene: GpuScene): void {
    this.scene = scene;
    if (this.canRender()) {
      this.ensureResourcesAndScene();
    }
  }

  render(scene: GpuScene, camera: CameraState, timeSeconds: number): void;
  render(camera: CameraState, timeSeconds?: number): void;
  render(
    sceneOrCamera: GpuScene | CameraState,
    cameraOrTime: CameraState | number = 0,
    possibleTime = 0,
  ): void {
    let camera: CameraState;
    let timeSeconds: number;
    if (typeof cameraOrTime === "number") {
      camera = sceneOrCamera as CameraState;
      timeSeconds = cameraOrTime;
    } else {
      this.scene = sceneOrCamera as GpuScene;
      camera = cameraOrTime;
      timeSeconds = possibleTime;
    }

    const gl = this.gl;
    if (gl === null || gl.isContextLost()) {
      this.resourcesValid = false;
      return;
    }

    this.ensureResourcesAndScene();
    if (
      !this.resourcesValid ||
      this.program === null ||
      this.staticResources === null ||
      this.dynamicResources === null
    ) {
      return;
    }

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(
      CLEAR_COLOR[0],
      CLEAR_COLOR[1],
      CLEAR_COLOR[2],
      CLEAR_COLOR[3],
    );
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    const scaleX =
      camera.viewportWidth > 0 ? (2 * camera.zoom) / camera.viewportWidth : 0;
    const scaleY =
      camera.viewportHeight > 0
        ? (-2 * camera.zoom) / camera.viewportHeight
        : 0;
    gl.uniform4f(
      this.cameraLocation,
      scaleX,
      scaleY,
      -camera.centerX * scaleX,
      -camera.centerY * scaleY,
    );
    gl.uniform1f(this.timeLocation, timeSeconds);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.drawVertices(
      gl,
      this.staticResources,
      this.scene?.staticVertices ?? null,
    );
    this.drawVertices(
      gl,
      this.dynamicResources,
      this.scene?.dynamicVertices ?? null,
    );
  }

  destroy(): void {
    const canvas = this.canvas;
    if (canvas !== null) {
      canvas.removeEventListener("webglcontextlost", this.handleContextLost);
      canvas.removeEventListener(
        "webglcontextrestored",
        this.handleContextRestored,
      );
    }

    const gl = this.gl;
    if (gl !== null && !gl.isContextLost()) {
      this.deleteResources(gl);
    }
    this.canvas = null;
    this.gl = null;
    this.program = null;
    this.staticResources = null;
    this.dynamicResources = null;
    this.cameraLocation = null;
    this.timeLocation = null;
    this.resourcesValid = false;
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.resourcesValid = false;
    this.program = null;
    this.staticResources = null;
    this.dynamicResources = null;
    this.cameraLocation = null;
    this.timeLocation = null;
  };

  private readonly handleContextRestored = (): void => {
    this.resourcesValid = false;
    this.program = null;
    this.staticResources = null;
    this.dynamicResources = null;
    this.cameraLocation = null;
    this.timeLocation = null;
    this.staticRevision = null;
    this.dynamicRevision = null;
  };

  private canRender(): boolean {
    const gl = this.gl;
    return gl !== null && !gl.isContextLost();
  }

  private ensureResourcesAndScene(): void {
    const gl = this.gl;
    const scene = this.scene;
    if (gl === null || scene === null || gl.isContextLost()) {
      return;
    }

    if (!this.resourcesValid) {
      this.createResources(gl);
    }

    if (
      this.staticResources !== null &&
      scene.staticRevision !== this.staticRevision
    ) {
      this.upload(
        gl,
        this.staticResources.buffer,
        scene.staticVertices,
        gl.STATIC_DRAW,
      );
      this.staticRevision = scene.staticRevision;
    }
    if (
      this.dynamicResources !== null &&
      scene.dynamicRevision !== this.dynamicRevision
    ) {
      this.upload(
        gl,
        this.dynamicResources.buffer,
        scene.dynamicVertices,
        gl.DYNAMIC_DRAW,
      );
      this.dynamicRevision = scene.dynamicRevision;
    }
  }

  private createResources(gl: WebGL2RenderingContext): void {
    const vertexShader = this.compileShader(
      gl,
      gl.VERTEX_SHADER,
      VERTEX_SHADER,
    );
    const fragmentShader = this.compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      FRAGMENT_SHADER,
    );
    const program = gl.createProgram();
    if (program === null) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      throw new Error(
        "WebGL2 initialization failed: could not create shader program.",
      );
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? "unknown linker error";
      gl.deleteProgram(program);
      throw new Error(
        `WebGL2 initialization failed: shader link error: ${log}`,
      );
    }

    try {
      const staticResources = this.createBufferResources(gl);
      const dynamicResources = this.createBufferResources(gl);
      const cameraLocation = gl.getUniformLocation(program, "cameraTransform");
      const timeLocation = gl.getUniformLocation(program, "time");
      if (cameraLocation === null || timeLocation === null) {
        throw new Error(
          "WebGL2 initialization failed: required uniforms are unavailable.",
        );
      }

      this.program = program;
      this.staticResources = staticResources;
      this.dynamicResources = dynamicResources;
      this.cameraLocation = cameraLocation;
      this.timeLocation = timeLocation;
      this.staticRevision = null;
      this.dynamicRevision = null;
      this.resourcesValid = true;
    } catch (error) {
      gl.deleteProgram(program);
      throw error;
    }
  }

  private compileShader(
    gl: WebGL2RenderingContext,
    type: GLenum,
    source: string,
  ): WebGLShader {
    const shader = gl.createShader(type);
    if (shader === null) {
      throw new Error("WebGL2 initialization failed: could not create shader.");
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? "unknown compiler error";
      gl.deleteShader(shader);
      throw new Error(
        `WebGL2 initialization failed: shader compile error: ${log}`,
      );
    }
    return shader;
  }

  private createBufferResources(gl: WebGL2RenderingContext): BufferResources {
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    if (buffer === null || vao === null) {
      if (buffer !== null) {
        gl.deleteBuffer(buffer);
      }
      if (vao !== null) {
        gl.deleteVertexArray(vao);
      }
      throw new Error(
        "WebGL2 initialization failed: could not create vertex buffers.",
      );
    }

    const strideBytes = VERTEX_STRIDE * FLOAT_BYTES;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, strideBytes, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, strideBytes, 2 * FLOAT_BYTES);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, strideBytes, 6 * FLOAT_BYTES);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return { buffer, vao };
  }

  private upload(
    gl: WebGL2RenderingContext,
    buffer: WebGLBuffer,
    vertices: Float32Array,
    usage: GLenum,
  ): void {
    if (vertices.length % VERTEX_STRIDE !== 0) {
      throw new Error(
        `WebGL2 upload failed: vertex buffer length ${vertices.length} is not a multiple of ${VERTEX_STRIDE}.`,
      );
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, usage);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  private drawVertices(
    gl: WebGL2RenderingContext,
    resources: BufferResources,
    vertices: Float32Array | null,
  ): void {
    if (vertices === null || vertices.length === 0) {
      return;
    }
    gl.bindVertexArray(resources.vao);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / VERTEX_STRIDE);
    gl.bindVertexArray(null);
  }

  private applyPendingResize(): void {
    const gl = this.gl;
    const canvas = this.canvas;
    if (gl === null || canvas === null || gl.isContextLost()) {
      return;
    }

    if (this.pendingCssWidth > 0 || this.pendingCssHeight > 0) {
      canvas.style.width = `${this.pendingCssWidth}px`;
      canvas.style.height = `${this.pendingCssHeight}px`;
      const width = Math.max(
        1,
        Math.round(this.pendingCssWidth * this.pendingPixelRatio),
      );
      const height = Math.max(
        1,
        Math.round(this.pendingCssHeight * this.pendingPixelRatio),
      );
      if (canvas.width !== width) {
        canvas.width = width;
      }
      if (canvas.height !== height) {
        canvas.height = height;
      }
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  private deleteResources(gl: WebGL2RenderingContext): void {
    if (this.staticResources !== null) {
      gl.deleteBuffer(this.staticResources.buffer);
      gl.deleteVertexArray(this.staticResources.vao);
    }
    if (this.dynamicResources !== null) {
      gl.deleteBuffer(this.dynamicResources.buffer);
      gl.deleteVertexArray(this.dynamicResources.vao);
    }
    if (this.program !== null) {
      gl.deleteProgram(this.program);
    }
    this.staticResources = null;
    this.dynamicResources = null;
    this.program = null;
  }
}

export default WebGl2Backend;
