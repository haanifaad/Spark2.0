import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  EMAIL_LIMITS,
  type EmailErrorCode,
  type EmailScheduledMessage,
  isEmailScheduledList,
} from "@spark/contracts/ipc";
import { Effect, Semaphore } from "effect";
import { writeJsonFileAtomically } from "../../backend/atomic-json-file";
import { readVersionedJsonFile, type VersionedJsonFormat } from "../../backend/versioned-json-store";
import { saveFailedError } from "./email-errors";
import type { EmailError } from "./email-operations";

const STORED_VERSION = 1;

interface StoredScheduled {
  messages: EmailScheduledMessage[];
}

const FORMAT: VersionedJsonFormat<StoredScheduled> = {
  current: STORED_VERSION,
  releases: {
    1: (file: unknown) => {
      const candidate = file && typeof file === "object" && "messages" in file ? { messages: file.messages } : file;
      return isEmailScheduledList(candidate) ? { messages: candidate.messages } : { messages: [] };
    },
  },
};

export class EmailScheduledStore {
  readonly #path: string;
  #writePath: string;
  #messages: EmailScheduledMessage[] = [];
  readonly #writes = Semaphore.makeUnsafe(1);

  constructor(path: string) {
    this.#path = path;
    this.#writePath = path;
  }

  load(): Effect.Effect<void, EmailError> {
    return Effect.gen({ self: this }, function* () {
      yield* Effect.tryPromise({
        try: () => mkdir(dirname(this.#path), { recursive: true, mode: 0o700 }),
        catch: () => saveFailedError(),
      });
      const loaded = yield* readVersionedJsonFile(this.#path, FORMAT).pipe(Effect.mapError(() => saveFailedError()));
      this.#writePath = loaded.writePath;
      this.#messages = loaded.value ? [...loaded.value.messages] : [];
    });
  }

  list(): EmailScheduledMessage[] {
    return [...this.#messages].sort((left, right) => Date.parse(left.sendAt) - Date.parse(right.sendAt));
  }

  get(id: string): EmailScheduledMessage | undefined {
    return this.#messages.find((message) => message.id === id);
  }

  add(message: EmailScheduledMessage): Effect.Effect<EmailScheduledMessage, EmailError> {
    return this.#writes.withPermit(
      Effect.gen({ self: this }, function* () {
        if (this.#messages.length >= EMAIL_LIMITS.scheduled) return yield* Effect.fail(saveFailedError());
        const next = [...this.#messages, message];
        yield* this.#write(next);
        return message;
      }),
    );
  }

  remove(id: string): Effect.Effect<boolean, EmailError> {
    return this.#writes.withPermit(
      Effect.gen({ self: this }, function* () {
        const next = this.#messages.filter((message) => message.id !== id);
        if (next.length === this.#messages.length) return false;
        yield* this.#write(next);
        return true;
      }),
    );
  }

  setError(id: string, error: EmailErrorCode | null): Effect.Effect<void, EmailError> {
    return this.#writes.withPermit(
      Effect.gen({ self: this }, function* () {
        if (!this.#messages.some((message) => message.id === id)) return;
        const next = this.#messages.map((message) => (message.id === id ? { ...message, error } : message));
        yield* this.#write(next);
      }),
    );
  }

  removeAccount(accountId: string): Effect.Effect<void, EmailError> {
    return this.#writes.withPermit(
      Effect.gen({ self: this }, function* () {
        const next = this.#messages.filter((message) => message.accountId !== accountId);
        if (next.length === this.#messages.length) return;
        yield* this.#write(next);
      }),
    );
  }

  #write(messages: EmailScheduledMessage[]): Effect.Effect<void, EmailError> {
    return writeJsonFileAtomically(this.#writePath, { version: STORED_VERSION, messages }).pipe(
      Effect.mapError(() => saveFailedError()),
      Effect.tap(() =>
        Effect.sync(() => {
          this.#messages = messages;
        }),
      ),
    );
  }
}
