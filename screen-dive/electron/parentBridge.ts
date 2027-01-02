import crypto from 'crypto';

export const PARENT_BRIDGE_PROTOCOL_VERSION = 1;
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

export type ParentBridgeErrorCode =
  | 'PROTOCOL_ERROR'
  | 'IPC_ERROR'
  | 'STARTUP_ERROR'
  | 'NATIVE_ENGINE_ERROR'
  | 'CAPTURE_ERROR'
  | 'PROVIDER_ERROR'
  | 'VISION_UNAVAILABLE'
  | 'ACTION_EXECUTION_ERROR'
  | 'MONITOR_ERROR';

export type ParentBridgeHandler = (cmd: string, params: Record<string, unknown>) => Promise<unknown>;

export interface BridgeRequest {
  id: number;
  cmd: string;
  params?: Record<string, unknown>;
  protocolVersion?: number;
  instanceId?: string;
}

export interface BridgeResponse {
  protocolVersion: number;
  instanceId: string;
  id: number;
  ok: boolean;
  data?: unknown;
  error?: string;
  errorCode?: ParentBridgeErrorCode;
}

export interface BridgeEventEnvelope {
  protocolVersion: number;
  instanceId: string;
  event: string;
  data: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function extractErrorCode(err: unknown): ParentBridgeErrorCode {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (
      code === 'PROTOCOL_ERROR' ||
      code === 'IPC_ERROR' ||
      code === 'STARTUP_ERROR' ||
      code === 'NATIVE_ENGINE_ERROR' ||
      code === 'CAPTURE_ERROR' ||
      code === 'PROVIDER_ERROR' ||
      code === 'VISION_UNAVAILABLE' ||
      code === 'ACTION_EXECUTION_ERROR' ||
      code === 'MONITOR_ERROR'
    ) {
      return code;
    }
  }
  return 'IPC_ERROR';
}

export function validateBridgeRequest(
  raw: unknown,
  expectedInstanceId: string,
  expectedVersion = PARENT_BRIDGE_PROTOCOL_VERSION,
): { ok: true; request: BridgeRequest } | { ok: false; id: number | null; error: string; errorCode: ParentBridgeErrorCode } {
  if (!isPlainObject(raw)) {
    return { ok: false, id: null, error: 'Bridge message must be an object.', errorCode: 'PROTOCOL_ERROR' };
  }
  const id = raw.id;
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 0) {
    return { ok: false, id: null, error: 'Bridge request id must be a non-negative integer.', errorCode: 'PROTOCOL_ERROR' };
  }
  if (raw.protocolVersion !== expectedVersion) {
    return {
      ok: false,
      id,
      error: `Unsupported or missing bridge protocolVersion ${String(raw.protocolVersion)} (expected ${expectedVersion}).`,
      errorCode: 'PROTOCOL_ERROR',
    };
  }
  if (typeof raw.instanceId !== 'string' || raw.instanceId !== expectedInstanceId) {
    return {
      ok: false,
      id,
      error: `Missing or mismatched bridge instanceId (expected ${expectedInstanceId}).`,
      errorCode: 'PROTOCOL_ERROR',
    };
  }
  if (typeof raw.cmd !== 'string' || raw.cmd.trim().length === 0 || raw.cmd.length > 128) {
    return { ok: false, id, error: 'Bridge command must be a non-empty string.', errorCode: 'PROTOCOL_ERROR' };
  }
  if (raw.params !== undefined && !isPlainObject(raw.params)) {
    return { ok: false, id, error: 'Bridge params must be an object when provided.', errorCode: 'PROTOCOL_ERROR' };
  }
  try {
    const serialized = JSON.stringify(raw);
    if (serialized.length > MAX_MESSAGE_BYTES) {
      return { ok: false, id, error: 'Bridge message exceeds maximum allowed size.', errorCode: 'PROTOCOL_ERROR' };
    }
  } catch {
    return { ok: false, id, error: 'Bridge message is not serializable.', errorCode: 'PROTOCOL_ERROR' };
  }
  return {
    ok: true,
    request: {
      id,
      cmd: raw.cmd,
      params: raw.params as Record<string, unknown> | undefined,
      protocolVersion: expectedVersion,
      instanceId: expectedInstanceId,
    },
  };
}

/**
 * Private anonymous parent-child IPC bridge activated ONLY when SPARK 2.0 spawns Screen Dive
 * with SCREENDIVE_PARENT_BRIDGE=1 and Node's anonymous IPC channel (stdio: 'ipc').
 * Exposes ZERO TCP/HTTP/WebSocket ports or named pipes.
 */
export class ParentBridge {
  public readonly enabled: boolean;
  public readonly startHidden: boolean;
  public readonly protocolVersion = PARENT_BRIDGE_PROTOCOL_VERSION;
  public readonly instanceId: string;
  private handler: ParentBridgeHandler | null = null;
  private started = false;
  private readonly sendFn: (payload: BridgeResponse | BridgeEventEnvelope) => void;

  constructor(options?: {
    enabled?: boolean;
    instanceId?: string;
    sendFn?: (payload: BridgeResponse | BridgeEventEnvelope) => void;
  }) {
    this.enabled =
      options?.enabled ?? (process.env.SCREENDIVE_PARENT_BRIDGE === '1' && typeof process.send === 'function');
    this.startHidden = process.argv.includes('--start-hidden');
    this.instanceId =
      options?.instanceId?.trim() ||
      process.env.SCREENDIVE_INSTANCE_ID?.trim() ||
      crypto.randomUUID();
    this.sendFn =
      options?.sendFn ??
      ((payload) => {
        if (!this.enabled || typeof process.send !== 'function') return;
        try {
          process.send(payload);
        } catch {
          // ignore closed channel
        }
      });
  }

  public setHandler(handler: ParentBridgeHandler): void {
    this.handler = handler;
  }

  public start(): void {
    if (!this.enabled || this.started) return;
    this.started = true;

    process.on('message', (raw: unknown) => {
      void this.handleIncomingMessage(raw);
    });

    process.on('disconnect', () => {
      if (this.handler) {
        void this.handler('parent_disconnected', {});
      }
    });
  }

  public async handleIncomingMessage(raw: unknown): Promise<void> {
    const validated = validateBridgeRequest(raw, this.instanceId, this.protocolVersion);
    if (!validated.ok) {
      if (validated.id !== null) {
        this.write({
          protocolVersion: this.protocolVersion,
          instanceId: this.instanceId,
          id: validated.id,
          ok: false,
          error: validated.error,
          errorCode: validated.errorCode,
        });
      }
      return;
    }
    await this.dispatch(validated.request);
  }

  public emit(event: string, data: unknown): void {
    if (!this.enabled) return;
    this.sendFn({
      protocolVersion: this.protocolVersion,
      instanceId: this.instanceId,
      event,
      data,
    });
  }

  private async dispatch(req: BridgeRequest): Promise<void> {
    if (!this.handler) {
      this.write({
        protocolVersion: this.protocolVersion,
        instanceId: this.instanceId,
        id: req.id,
        ok: false,
        error: 'Bridge handler not ready',
        errorCode: 'STARTUP_ERROR',
      });
      return;
    }
    try {
      const data = await this.handler(req.cmd, req.params && isPlainObject(req.params) ? req.params : {});
      this.write({
        protocolVersion: this.protocolVersion,
        instanceId: this.instanceId,
        id: req.id,
        ok: true,
        data,
      });
    } catch (err) {
      this.write({
        protocolVersion: this.protocolVersion,
        instanceId: this.instanceId,
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        errorCode: extractErrorCode(err),
      });
    }
  }

  private write(payload: BridgeResponse): void {
    if (!this.enabled) return;
    this.sendFn(payload);
  }
}
