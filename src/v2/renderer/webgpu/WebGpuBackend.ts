import type { CameraState, GpuBackend, GpuScene } from "../types";
import type {
  WebGpuBindGroup,
  WebGpuBuffer,
  WebGpuCanvasContext,
  WebGpuDevice,
  WebGpuNavigator,
  WebGpuRenderPass,
  WebGpuRenderPipeline,
  WebGpuTextureFormat,
} from "./WebGpuTypes";

const VERTEX_FLOATS = 7;
const VERTEX_BYTES = VERTEX_FLOATS * 4;
const UNIFORM_BYTES = 8 * 4;
const GPU_BUFFER_USAGE_VERTEX = 0x20;
const GPU_BUFFER_USAGE_UNIFORM = 0x40;
const GPU_BUFFER_USAGE_COPY_DST = 0x08;
const GPU_TEXTURE_USAGE_RENDER_ATTACHMENT = 0x10;
const CLEAR_COLOR = {
  r: 0xed / 255,
  g: 0xf2 / 255,
  b: 0xf0 / 255,
  a: 1,
} as const;

const SHADER = `
struct Uniforms {
  transform: vec4<f32>,
  timing: vec4<f32>,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;

struct VertexIn {
  @location(0) position: vec2<f32>,
  @location(1) color: vec4<f32>,
  @location(2) kind: f32,
}

struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
}

@vertex
fn vertexMain(input: VertexIn) -> VertexOut {
  var world = input.position;
  if (input.kind > 0.5 && input.kind < 1.5) {
    let wave = sin(world.x * 0.08 + world.y * 0.045 + uniforms.timing.x * 1.2);
    world.y += wave * 0.35;
  }

  var output: VertexOut;
  output.position = vec4<f32>(
    world * uniforms.transform.xy + uniforms.transform.zw,
    0.0,
    1.0
  );
  output.color = input.color;
  return output;
}

@fragment
fn fragmentMain(input: VertexOut) -> @location(0) vec4<f32> {
  return input.color;
}
`;

function validFormat(
  format: WebGpuTextureFormat | undefined,
): WebGpuTextureFormat {
  return format ?? "bgra8unorm";
}

export class WebGpuBackend implements GpuBackend {
  readonly backendName = "webgpu";

  private canvas: HTMLCanvasElement | null = null;
  private context: WebGpuCanvasContext | null = null;
  private device: WebGpuDevice | null = null;
  private pipeline: WebGpuRenderPipeline | null = null;
  private bindGroup: WebGpuBindGroup | null = null;
  private uniformBuffer: WebGpuBuffer | null = null;
  private staticBuffer: WebGpuBuffer | null = null;
  private dynamicBuffer: WebGpuBuffer | null = null;
  private staticVertexCount = 0;
  private dynamicVertexCount = 0;
  private staticRevision: string | null = null;
  private dynamicRevision: string | null = null;
  private scene: GpuScene | null = null;
  private readonly uniformData = new Float32Array(8);
  private failure: Error | null = null;
  private destroyed = false;

  async initialize(canvas: HTMLCanvasElement): Promise<void> {
    this.assertActive();

    this.canvas = canvas;

    const gpu = (navigator as WebGpuNavigator).gpu;
    if (gpu === undefined) {
      throw new Error("WebGPU is unavailable");
    }

    const context = canvas.getContext(
      "webgpu",
    ) as unknown as WebGpuCanvasContext | null;
    if (context === null) {
      throw new Error("Unable to create a WebGPU canvas context");
    }

    const adapter = await gpu.requestAdapter();
    this.assertActive();
    if (adapter === null) {
      throw new Error("No suitable WebGPU adapter is available");
    }

    const device = await adapter.requestDevice();
    this.assertActive();
    this.context = context;
    this.device = device;
    const format = validFormat(gpu.getPreferredCanvasFormat?.());
    context.configure({
      device,
      format,
      usage: GPU_TEXTURE_USAGE_RENDER_ATTACHMENT,
      alphaMode: "opaque",
    });

    void device.lost.then((info) => {
      if (!this.destroyed) {
        this.failure = new Error(
          `WebGPU device lost (${info.reason}): ${info.message || "unknown reason"}`,
        );
      }
    });

    const shaderModule = device.createShaderModule({
      label: "MetroMap colored triangle shader",
      code: SHADER,
    });
    const pipeline = await device.createRenderPipelineAsync({
      label: "MetroMap colored triangle pipeline",
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vertexMain",
        buffers: [
          {
            arrayStride: VERTEX_BYTES,
            stepMode: "vertex",
            attributes: [
              { shaderLocation: 0, format: "float32x2", offset: 0 },
              { shaderLocation: 1, format: "float32x4", offset: 2 * 4 },
              { shaderLocation: 2, format: "float32", offset: 6 * 4 },
            ],
          },
        ],
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fragmentMain",
        targets: [
          {
            format,
            blend: {
              color: {
                srcFactor: "src-alpha",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
              },
              alpha: {
                srcFactor: "one",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
              },
            },
          },
        ],
      },
      primitive: { topology: "triangle-list" },
    });
    this.assertActive();
    const uniformBuffer = device.createBuffer({
      label: "MetroMap camera uniforms",
      size: UNIFORM_BYTES,
      usage: GPU_BUFFER_USAGE_UNIFORM | GPU_BUFFER_USAGE_COPY_DST,
    });
    const bindGroup = device.createBindGroup({
      label: "MetroMap camera bind group",
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
    });

    this.pipeline = pipeline;
    this.uniformBuffer = uniformBuffer;
    this.bindGroup = bindGroup;
  }

  resize(width: number, height: number, pixelRatio = 1): void {
    this.assertActive();
    if (width < 0 || height < 0 || pixelRatio <= 0) {
      throw new Error(
        "Canvas dimensions must be non-negative and pixel ratio must be positive",
      );
    }

    const physicalWidth = Math.max(1, Math.round(width * pixelRatio));
    const physicalHeight = Math.max(1, Math.round(height * pixelRatio));
    const canvas = this.canvas;
    if (canvas !== null) {
      canvas.width = physicalWidth;
      canvas.height = physicalHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
  }

  setScene(scene: GpuScene): void {
    this.assertActive();
    this.scene = scene;
  }

  render(camera: CameraState, timeSeconds = 0): void {
    this.assertReady();
    const scene = this.scene;
    if (scene === null) {
      throw new Error("No WebGPU scene has been provided");
    }

    const device = this.requireDevice();
    const context = this.requireContext();
    const pipeline = this.pipeline;
    const bindGroup = this.bindGroup;
    if (pipeline === null || bindGroup === null) {
      throw new Error("WebGPU pipeline is unavailable");
    }

    this.uploadRevisions(scene);
    const scaleX = (2 * camera.zoom) / camera.viewportWidth;
    const scaleY = (-2 * camera.zoom) / camera.viewportHeight;
    this.uniformData[0] = scaleX;
    this.uniformData[1] = scaleY;
    this.uniformData[2] = -camera.centerX * scaleX;
    this.uniformData[3] = -camera.centerY * scaleY;
    this.uniformData[4] = timeSeconds;
    this.uniformData[5] = 0;
    this.uniformData[6] = 0;
    this.uniformData[7] = 0;
    device.queue.writeBuffer(this.requireUniformBuffer(), 0, this.uniformData);

    const encoder = device.createCommandEncoder({ label: "MetroMap frame" });
    const pass = encoder.beginRenderPass({
      label: "MetroMap clear and draw",
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: CLEAR_COLOR,
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    this.drawVertices(pass, this.staticBuffer, this.staticVertexCount);
    this.drawVertices(pass, this.dynamicBuffer, this.dynamicVertexCount);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.staticBuffer?.destroy();
    this.dynamicBuffer?.destroy();
    this.uniformBuffer?.destroy();
    this.context?.unconfigure();
    this.device?.destroy();
    this.staticBuffer = null;
    this.dynamicBuffer = null;
    this.uniformBuffer = null;
    this.bindGroup = null;
    this.pipeline = null;
    this.context = null;
    this.device = null;
    this.canvas = null;
  }

  private uploadRevisions(scene: GpuScene): void {
    if (scene.staticRevision !== this.staticRevision) {
      this.staticBuffer?.destroy();
      this.staticBuffer = this.createVertexBuffer(
        "MetroMap static vertices",
        scene.staticVertices,
      );
      this.staticVertexCount = scene.staticVertices.length / VERTEX_FLOATS;
      this.staticRevision = scene.staticRevision;
    }

    if (scene.dynamicRevision !== this.dynamicRevision) {
      this.dynamicBuffer?.destroy();
      this.dynamicBuffer = this.createVertexBuffer(
        "MetroMap dynamic vertices",
        scene.dynamicVertices,
      );
      this.dynamicVertexCount = scene.dynamicVertices.length / VERTEX_FLOATS;
      this.dynamicRevision = scene.dynamicRevision;
    }
  }

  private createVertexBuffer(
    label: string,
    vertices: Float32Array<ArrayBufferLike>,
  ): WebGpuBuffer | null {
    if (vertices.length % VERTEX_FLOATS !== 0) {
      throw new Error(
        `${label} data does not use the expected 7-float vertex stride`,
      );
    }
    if (vertices.length === 0) {
      return null;
    }

    const buffer = this.requireDevice().createBuffer({
      label,
      size: vertices.byteLength,
      usage: GPU_BUFFER_USAGE_VERTEX | GPU_BUFFER_USAGE_COPY_DST,
    });
    this.requireDevice().queue.writeBuffer(buffer, 0, vertices);
    return buffer;
  }

  private drawVertices(
    pass: WebGpuRenderPass,
    buffer: WebGpuBuffer | null,
    vertexCount: number,
  ): void {
    if (buffer !== null && vertexCount > 0) {
      pass.setVertexBuffer(0, buffer);
      pass.draw(vertexCount);
    }
  }

  private requireDevice(): WebGpuDevice {
    const device = this.device;
    if (device === null) {
      throw new Error("WebGPU backend is not initialized");
    }
    return device;
  }

  private requireContext(): WebGpuCanvasContext {
    const context = this.context;
    if (context === null) {
      throw new Error("WebGPU backend is not initialized");
    }
    return context;
  }

  private requireUniformBuffer(): WebGpuBuffer {
    const buffer = this.uniformBuffer;
    if (buffer === null) {
      throw new Error("WebGPU uniform buffer is unavailable");
    }
    return buffer;
  }

  private assertReady(): void {
    this.assertActive();
    if (this.device === null || this.context === null) {
      throw new Error("WebGPU backend is not initialized");
    }
  }

  private assertActive(): void {
    if (this.destroyed) {
      throw new Error("WebGPU backend has been destroyed");
    }
    if (this.failure !== null) {
      throw this.failure;
    }
  }
}
