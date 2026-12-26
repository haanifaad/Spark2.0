export type ParentBridgeHandler = (cmd: string, params: Record<string, unknown>) => Promise<unknown>;

interface BridgeRequest {
  id: number;
  cmd: string;
  params?: Record<string, unknown>;
}

/**
 * Private anonymous parent-child IPC bridge activated ONLY when SPARK 2.0 spawns Screen Dive
 * with SCREENDIVE_PARENT_BRIDGE=1 and Node's anonymous IPC channel (stdio: 'ipc').
 * Exposes ZERO TCP/HTTP/WebSocket ports or named pipes.
 */
export class ParentBridge {
  public readonly enabled: boolean;
  public readonly startHidden: boolean;
  private handler: ParentBridgeHandler | null = null;
  private started = false;

  constructor() {
    this.enabled = process.env.SCREENDIVE_PARENT_BRIDGE === '1' && typeof process.send === 'function';
    this.startHidden = process.argv.includes('--start-hidden');
  }

  public setHandler(handler: ParentBridgeHandler): void {
    this.handler = handler;
  }

  public start(): void {
    if (!this.enabled || this.started) return;
    this.started = true;

    process.on('message', (raw: unknown) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const req = raw as BridgeRequest;
      if (typeof req.id !== 'number' || typeof req.cmd !== 'string') return;
      void this.dispatch(req);
    });

    process.on('disconnect', () => {
      if (this.handler) {
        void this.handler('parent_disconnected', {});
      }
    });
  }

  public emit(event: string, data: unknown): void {
    if (!this.enabled || typeof process.send !== 'function') return;
    try {
      process.send({ event, data });
    } catch {
      // ignore closed channel
    }
  }

  private async dispatch(req: BridgeRequest): Promise<void> {
    if (!this.handler) {
      this.write({ id: req.id, ok: false, error: 'Bridge handler not ready' });
      return;
    }
    try {
      const data = await this.handler(req.cmd, req.params && typeof req.params === 'object' ? req.params : {});
      this.write({ id: req.id, ok: true, data });
    } catch (err) {
      this.write({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private write(payload: { id: number; ok: boolean; data?: unknown; error?: string }): void {
    if (!this.enabled || typeof process.send !== 'function') return;
    try {
      process.send(payload);
    } catch {
      // ignore closed channel
    }
  }
}
