/** Errors the customer's app understands. The app turns the code into Arabic text. */
export class AppError extends Error {
  constructor(readonly code: string, readonly status = 400, readonly details?: unknown) {
    super(code);
    this.name = 'AppError';
  }
}
