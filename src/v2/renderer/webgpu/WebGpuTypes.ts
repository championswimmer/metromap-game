export type WebGpuTextureFormat = "bgra8unorm" | "rgba8unorm";

export interface WebGpuAdapter {
  requestDevice(): Promise<WebGpuDevice>;
}

export interface WebGpuDeviceLostInfo {
  readonly reason: string;
  readonly message: string;
}

export interface WebGpuShaderModuleDescriptor {
  readonly code: string;
  readonly label?: string;
}

export type WebGpuShaderModule = object;

export interface WebGpuBufferDescriptor {
  readonly label?: string;
  readonly size: number;
  readonly usage: number;
}

export interface WebGpuBuffer {
  destroy(): void;
}

export interface WebGpuQueue {
  writeBuffer(
    buffer: WebGpuBuffer,
    offset: number,
    data: Float32Array<ArrayBufferLike>,
  ): void;
  submit(commandBuffers: readonly WebGpuCommandBuffer[]): void;
}

export interface WebGpuVertexAttribute {
  readonly format: "float32x2" | "float32x4" | "float32";
  readonly offset: number;
  readonly shaderLocation: number;
}

export interface WebGpuVertexBufferLayout {
  readonly arrayStride: number;
  readonly stepMode: "vertex";
  readonly attributes: readonly WebGpuVertexAttribute[];
}

export interface WebGpuBlendComponent {
  readonly srcFactor: "one" | "src-alpha";
  readonly dstFactor: "one-minus-src-alpha";
  readonly operation: "add";
}

export interface WebGpuRenderPipelineDescriptor {
  readonly label?: string;
  readonly layout: "auto";
  readonly vertex: {
    readonly module: WebGpuShaderModule;
    readonly entryPoint: string;
    readonly buffers: readonly WebGpuVertexBufferLayout[];
  };
  readonly fragment: {
    readonly module: WebGpuShaderModule;
    readonly entryPoint: string;
    readonly targets: ReadonlyArray<{
      readonly format: WebGpuTextureFormat;
      readonly blend?: {
        readonly color: WebGpuBlendComponent;
        readonly alpha: WebGpuBlendComponent;
      };
    }>;
  };
  readonly primitive: {
    readonly topology: "triangle-list";
  };
}

export type WebGpuBindGroup = object;

export type WebGpuBindGroupLayout = object;

export interface WebGpuBindGroupEntry {
  readonly binding: number;
  readonly resource: { readonly buffer: WebGpuBuffer };
}

export interface WebGpuRenderPipeline {
  getBindGroupLayout(index: number): WebGpuBindGroupLayout;
}

export interface WebGpuDevice {
  readonly queue: WebGpuQueue;
  readonly lost: Promise<WebGpuDeviceLostInfo>;
  createShaderModule(
    descriptor: WebGpuShaderModuleDescriptor,
  ): WebGpuShaderModule;
  createRenderPipelineAsync(
    descriptor: WebGpuRenderPipelineDescriptor,
  ): Promise<WebGpuRenderPipeline>;
  createBuffer(descriptor: WebGpuBufferDescriptor): WebGpuBuffer;
  createBindGroup(descriptor: {
    readonly label?: string;
    readonly layout: WebGpuBindGroupLayout;
    readonly entries: readonly WebGpuBindGroupEntry[];
  }): WebGpuBindGroup;
  createCommandEncoder(descriptor?: {
    readonly label?: string;
  }): WebGpuCommandEncoder;
  destroy(): void;
}

export interface WebGpuCanvasConfiguration {
  readonly device: WebGpuDevice;
  readonly format: WebGpuTextureFormat;
  readonly usage: number;
  readonly alphaMode: "opaque";
}

export interface WebGpuCanvasContext {
  configure(configuration: WebGpuCanvasConfiguration): void;
  unconfigure(): void;
  getCurrentTexture(): WebGpuTexture;
}

export interface WebGpuTexture {
  createView(): WebGpuTextureView;
}

export type WebGpuTextureView = object;

export interface WebGpuColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface WebGpuRenderPassColorAttachment {
  readonly view: WebGpuTextureView;
  readonly clearValue: WebGpuColor;
  readonly loadOp: "clear";
  readonly storeOp: "store";
}

export interface WebGpuRenderPass {
  setPipeline(pipeline: WebGpuRenderPipeline): void;
  setBindGroup(index: number, group: WebGpuBindGroup): void;
  setVertexBuffer(slot: number, buffer: WebGpuBuffer): void;
  draw(vertexCount: number): void;
  end(): void;
}

export interface WebGpuCommandEncoder {
  beginRenderPass(descriptor: {
    readonly label?: string;
    readonly colorAttachments: readonly WebGpuRenderPassColorAttachment[];
  }): WebGpuRenderPass;
  finish(): WebGpuCommandBuffer;
}

export type WebGpuCommandBuffer = object;

export interface WebGpuGpu {
  requestAdapter(): Promise<WebGpuAdapter | null>;
  getPreferredCanvasFormat?(): WebGpuTextureFormat;
}

export interface WebGpuNavigator {
  readonly gpu?: WebGpuGpu;
}
