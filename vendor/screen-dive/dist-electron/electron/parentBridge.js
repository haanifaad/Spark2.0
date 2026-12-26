"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParentBridge = void 0;
/**
 * Private anonymous parent-child IPC bridge activated ONLY when SPARK 2.0 spawns Screen Dive
 * with SCREENDIVE_PARENT_BRIDGE=1 and Node's anonymous IPC channel (stdio: 'ipc').
 * Exposes ZERO TCP/HTTP/WebSocket ports or named pipes.
 */
class ParentBridge {
    enabled;
    startHidden;
    handler = null;
    started = false;
    constructor() {
        this.enabled = process.env.SCREENDIVE_PARENT_BRIDGE === '1' && typeof process.send === 'function';
        this.startHidden = process.argv.includes('--start-hidden');
    }
    setHandler(handler) {
        this.handler = handler;
    }
    start() {
        if (!this.enabled || this.started)
            return;
        this.started = true;
        process.on('message', (raw) => {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw))
                return;
            const req = raw;
            if (typeof req.id !== 'number' || typeof req.cmd !== 'string')
                return;
            void this.dispatch(req);
        });
        process.on('disconnect', () => {
            if (this.handler) {
                void this.handler('parent_disconnected', {});
            }
        });
    }
    emit(event, data) {
        if (!this.enabled || typeof process.send !== 'function')
            return;
        try {
            process.send({ event, data });
        }
        catch {
            // ignore closed channel
        }
    }
    async dispatch(req) {
        if (!this.handler) {
            this.write({ id: req.id, ok: false, error: 'Bridge handler not ready' });
            return;
        }
        try {
            const data = await this.handler(req.cmd, req.params && typeof req.params === 'object' ? req.params : {});
            this.write({ id: req.id, ok: true, data });
        }
        catch (err) {
            this.write({
                id: req.id,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }
    write(payload) {
        if (!this.enabled || typeof process.send !== 'function')
            return;
        try {
            process.send(payload);
        }
        catch {
            // ignore closed channel
        }
    }
}
exports.ParentBridge = ParentBridge;
