/** Typed application errors. Server actions translate these into form results. */

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(message: string, code: string, status = 400) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.status = status;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "You need to sign in to do that.") {
    super(message, "UNAUTHORIZED", 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to do that.") {
    super(message, "FORBIDDEN", 403);
  }
}

export class NotFoundError extends AppError {
  constructor(entity = "Record") {
    super(`${entity} not found.`, "NOT_FOUND", 404);
  }
}

export class ValidationError extends AppError {
  readonly fieldErrors: Record<string, string[]>;
  constructor(message = "Please check the highlighted fields.", fieldErrors: Record<string, string[]> = {}) {
    super(message, "VALIDATION", 422);
    this.fieldErrors = fieldErrors;
  }
}

/** Debits did not equal credits. The engine refuses to post. */
export class UnbalancedJournalError extends AppError {
  constructor(debit: string, credit: string) {
    super(
      `Journal does not balance: debits ${debit} vs credits ${credit}.`,
      "UNBALANCED_JOURNAL",
      500,
    );
  }
}

export class PeriodLockedError extends AppError {
  constructor(date: string, lockedThrough: string) {
    super(
      `${date} falls in a locked period (locked through ${lockedThrough}).`,
      "PERIOD_LOCKED",
      409,
    );
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, "CONFLICT", 409);
  }
}

export class InsufficientStockError extends AppError {
  constructor(itemName: string, available: string, requested: string) {
    super(
      `Not enough stock for ${itemName}: ${available} available, ${requested} requested.`,
      "INSUFFICIENT_STOCK",
      409,
    );
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Shape every server action returns. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; fieldErrors?: Record<string, string[]> };

export function actionError(error: unknown): ActionResult<never> {
  if (error instanceof ValidationError) {
    return { ok: false, error: error.message, code: error.code, fieldErrors: error.fieldErrors };
  }
  if (isAppError(error)) {
    return { ok: false, error: error.message, code: error.code };
  }
  if (error instanceof Error) {
    console.error("[unhandled action error]", error);
    return { ok: false, error: "Something went wrong. Please try again.", code: "INTERNAL" };
  }
  console.error("[unhandled action error]", error);
  return { ok: false, error: "Something went wrong. Please try again.", code: "INTERNAL" };
}
