export class ConstraintConflict extends Error {
  constructor(
    message: string,
    readonly blockers: readonly string[] = [],
  ) {
    super(message)
  }
}
