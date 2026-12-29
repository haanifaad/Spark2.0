import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import path from 'path';
import readline from 'readline';
import { EventEmitter } from 'events';
import fs from 'fs';
import { desktopCapturer, screen } from 'electron';
import { CaptureResult, EngineStatus, MonitorInfo, WindowInfo } from '../src/types/screendive';

interface PendingReq {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Private stdio JSON-lines IPC client for screendive-native.exe.
 * Exposes ZERO TCP/HTTP/WebSocket ports so no external agent (e.g. SPARK) can connect to it.
 */
export class EngineClient extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, PendingReq>();
  private nextId = 1;
  private readyPromise: Promise<void> | null = null;
  private exePath: string;
  private lastStatus: EngineStatus = { running: false, status: 'stopped' };

  constructor(appRoot: string) {
    super();
    this.exePath = path.join(appRoot, 'engine', 'screendive-native.exe');
  }

  public getStatus(): EngineStatus {
    return { ...this.lastStatus, running: this.proc !== null && !this.proc.killed };
  }

  public async start(): Promise<void> {
    if (this.proc && !this.proc.killed) {
      if (this.readyPromise) return this.readyPromise;
      return;
    }
    if (!fs.existsSync(this.exePath)) {
      if (process.platform !== 'win32') {
        this.lastStatus = {
          running: true,
          status: 'ok',
          version: 'observe-fallback-1.0',
          ocrAvailable: false,
          ocrLanguage: 'cross-platform-observe',
        };
        return;
      }
      this.lastStatus = { running: false, status: 'missing_binary' };
      throw new Error(`Native engine missing at ${this.exePath}. Run npm run build:engine.`);
    }

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const proc = spawn(this.exePath, [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.proc = proc;

      const rl = readline.createInterface({ input: proc.stdout });
      let readyFired = false;
      const timeout = setTimeout(() => {
        if (!readyFired && this.proc === proc) {
          this.proc = null;
          this.readyPromise = null;
          try {
            rl.close();
          } catch {
            // ignore
          }
          try {
            proc.kill();
          } catch {
            // ignore
          }
          reject(new Error('Native engine did not report ready within 10s'));
        }
      }, 10000);

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.event === 'ready') {
          this.lastStatus = {
            running: true,
            status: 'ok',
            version: String(msg.version ?? '1.0.0'),
            ocrAvailable: Boolean(msg.ocrAvailable),
            ocrLanguage: String(msg.ocrLanguage ?? 'unknown'),
          };
          if (!readyFired) {
            readyFired = true;
            clearTimeout(timeout);
            resolve();
          }
          this.emit('ready', this.lastStatus);
          return;
        }

        if (msg.event === 'emergency_stop') {
          this.lastStatus.emergencyTripped = true;
          this.emit('emergency_stop', String(msg.source ?? 'native_hotkey'));
          return;
        }

        if (msg.event === 'user_takeover') {
          this.emit('user_takeover', String(msg.source ?? 'physical_input'));
          return;
        }

        if (msg.event === 'speech_hypothesized' || msg.event === 'speech_recognized') {
          this.emit('speech', {
            type: msg.event === 'speech_hypothesized' ? 'hypothesized' : 'recognized',
            text: String(msg.text ?? ''),
            confidence: typeof msg.confidence === 'number' ? msg.confidence : undefined,
          });
          return;
        }

        const id = Number(msg.id);
        const pending = this.pending.get(id);
        if (pending) {
          this.pending.delete(id);
          clearTimeout(pending.timer);
          if (msg.ok) {
            pending.resolve(msg.data);
          } else {
            pending.reject(new Error(String(msg.error ?? 'Engine command failed')));
          }
        }
      });

      proc.stderr.on('data', (chunk) => {
        this.emit('stderr', chunk.toString('utf8'));
      });

      proc.on('exit', (code) => {
        try {
          rl.close();
        } catch {
          // ignore
        }
        if (this.proc === proc) {
          this.proc = null;
          this.readyPromise = null;
        }
        this.lastStatus = { running: false, status: `exited_${code ?? 'null'}` };
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error('Native engine exited'));
        }
        this.pending.clear();
        if (!readyFired) {
          clearTimeout(timeout);
          reject(new Error(`Native engine exited prematurely (code ${code})`));
        }
        this.emit('exit', code);
      });

      proc.on('error', (err) => {
        try {
          rl.close();
        } catch {
          // ignore
        }
        if (this.proc === proc) {
          this.proc = null;
          this.readyPromise = null;
        }
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error('Native engine failed'));
        }
        this.pending.clear();
        this.lastStatus = { running: false, status: 'error' };
        if (!readyFired) {
          clearTimeout(timeout);
          reject(err);
        }
      });
    });

    return this.readyPromise;
  }

  public async call<T = unknown>(cmd: string, params: Record<string, unknown> = {}, timeoutMs = 20000): Promise<T> {
    if ((!this.proc || this.proc.killed) && !fs.existsSync(this.exePath) && process.platform !== 'win32') {
      return (await this.callCrossPlatformFallback(cmd, params)) as T;
    }
    if (!this.proc || this.proc.killed) {
      await this.start();
    }
    const proc = this.proc;
    if (!proc || !proc.stdin.writable) {
      throw new Error('Native engine stdin is unavailable');
    }

    const id = this.nextId++;
    const payload = JSON.stringify({ id, cmd, params }) + '\n';

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Engine command '${cmd}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        timer,
      });

      proc.stdin.write(payload, 'utf8', (err) => {
        if (err) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  public async stop(): Promise<void> {
    if (!this.proc) return;
    try {
      this.proc.stdin.write(JSON.stringify({ id: 0, cmd: 'shutdown', params: {} }) + '\n');
    } catch {
      // ignore
    }
    const p = this.proc;
    this.proc = null;
    this.readyPromise = null;
    const t = setTimeout(() => {
      try {
        if (!p.killed) p.kill();
      } catch {
        // ignore
      }
    }, 300);
    t.unref();
  }

  private async callCrossPlatformFallback(cmd: string, params: Record<string, unknown>): Promise<unknown> {
    if (cmd === 'get_monitors') {
      const displays = screen.getAllDisplays();
      const primaryId = screen.getPrimaryDisplay().id;
      return displays.map<MonitorInfo>((d, idx) => ({
        index: idx,
        deviceName: d.label || `Display ${idx + 1}`,
        primary: d.id === primaryId,
        bounds: d.bounds,
        workingArea: d.workArea,
        logicalBounds: d.bounds,
        dpiX: Math.round(96 * d.scaleFactor),
        dpiY: Math.round(96 * d.scaleFactor),
        dpiScale: d.scaleFactor,
      }));
    }
    if (cmd === 'capture_screen') {
      const displays = screen.getAllDisplays();
      const monIdx = Number(params.monitorIndex ?? 0);
      const display = displays[monIdx] ?? displays[0];
      const width = display?.size.width ?? 1440;
      const height = display?.size.height ?? 900;
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: Math.min(1920, width), height: Math.min(1080, height) },
      });
      const source = sources[monIdx] ?? sources[0];
      const format = params.format === 'png' ? 'png' : 'jpeg';
      const dataUrl = source
        ? format === 'png'
          ? source.thumbnail.toDataURL()
          : `data:image/jpeg;base64,${source.thumbnail.toJPEG(Number(params.quality ?? 78)).toString('base64')}`
        : '';
      return {
        dataUrl,
        format,
        width: source?.thumbnail.getSize().width ?? width,
        height: source?.thumbnail.getSize().height ?? height,
        originalWidth: width,
        originalHeight: height,
        captureBounds: display?.bounds ?? { x: 0, y: 0, width, height },
        monitorIndex: monIdx,
        dpiScale: display?.scaleFactor ?? 1,
        byteSize: dataUrl.length,
        timestamp: new Date().toISOString(),
      } satisfies CaptureResult;
    }
    if (cmd === 'list_windows' || cmd === 'get_active_window') {
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } });
      const wins: WindowInfo[] = sources.map((s, idx) => ({
        hwnd: s.id,
        title: s.name,
        processName: s.name.split(' - ').pop() || s.name,
        pid: idx + 1,
        exePath: '',
        className: 'CrossPlatformWindow',
        bounds: screen.getPrimaryDisplay().bounds,
        state: 'normal',
        isForeground: idx === 0,
        zOrder: idx,
      }));
      return cmd === 'get_active_window' ? wins[0] ?? null : wins;
    }
    if (cmd === 'ocr_screen') {
      return { available: false, fullText: '', lines: [], lineCount: 0 };
    }
    if (cmd === 'get_cursor') {
      const pt = screen.getCursorScreenPoint();
      return { x: pt.x, y: pt.y, logicalX: pt.x, logicalY: pt.y, dpiScale: 1 };
    }
    throw new Error(`Command '${cmd}' requires native Windows input control; macOS/Linux fallback supports Observe mode.`);
  }
}
