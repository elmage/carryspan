import type { AgentLog } from '../../src/agent/map-goal.ts';

export interface LoggedLine {
  readonly level: 'info' | 'warn';
  readonly fields: object;
  readonly message: string;
}

// An AgentLog that keeps every line, so a test can assert on the one line a call must write.
export function createRecordingLog(): AgentLog & { readonly lines: readonly LoggedLine[] } {
  const lines: LoggedLine[] = [];
  return {
    lines,
    info: (fields, message) => lines.push({ level: 'info', fields, message }),
    warn: (fields, message) => lines.push({ level: 'warn', fields, message }),
  };
}

// Everything a log reader would see of a value. JSON.stringify drops the message and the stack of
// an Error because they are not enumerable, and the real logger writes both, so a check for text
// that must not be logged expands the errors first.
export function textOfLogged(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item instanceof Error
      ? { name: item.name, message: item.message, stack: item.stack, cause: item.cause }
      : item,
  );
}

// Pino writes the level as a number, and this is its number for warn.
export const PINO_WARN_LEVEL = 40;

// A logger stream for Fastify that parses every JSON line it is given. The array keeps filling while
// the app runs, so a test reads it after the step under test.
export function createLineCapture(): {
  readonly stream: { write(chunk: string): void };
  readonly lines: readonly unknown[];
} {
  const lines: unknown[] = [];
  return {
    lines,
    stream: {
      write: (chunk) => {
        lines.push(JSON.parse(chunk));
      },
    },
  };
}
