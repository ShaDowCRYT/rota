export interface SafeDatabaseError {
  code: string | null;
  constraint: string | null;
  table: string | null;
  column: string | null;
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

export function safeDatabaseError(error: unknown): SafeDatabaseError {
  const safe: SafeDatabaseError = {
    code: null,
    constraint: null,
    table: null,
    column: null,
  };
  let current = asRecord(error)?.cause;

  while (current !== undefined) {
    const record = asRecord(current);
    if (record === undefined) break;
    if (safe.code === null && typeof record.code === "string") safe.code = record.code;
    if (safe.constraint === null && typeof record.constraint === "string") {
      safe.constraint = record.constraint;
    }
    if (safe.table === null && typeof record.table === "string") safe.table = record.table;
    if (safe.column === null && typeof record.column === "string") safe.column = record.column;
    current = record.cause;
  }

  return safe;
}

export function logDatabaseError(label: string, error: unknown): void {
  const safe = safeDatabaseError(error);
  process.stderr.write(`${label}_code: ${safe.code ?? "null"}\n`);
  process.stderr.write(`${label}_constraint: ${safe.constraint ?? "null"}\n`);
  process.stderr.write(`${label}_table: ${safe.table ?? "null"}\n`);
  process.stderr.write(`${label}_column: ${safe.column ?? "null"}\n`);
}
