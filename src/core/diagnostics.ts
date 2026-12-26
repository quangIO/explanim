/** Serializable diagnostics. Producing transition details is opt-in. */
export interface ContinuityDecision {
  key: string;
  source: string;
  mode:
    | 'connector'
    | 'morph'
    | 'rectangle'
    | 'retained-text'
    | 'retained-graphic'
    | 'crossfade'
    | 'zoom'
    | 'unmatched';
  reason: string;
}
export interface TransitionReport {
  from: string;
  to: string;
  decisions: ContinuityDecision[];
}
export class SceneError extends Error {
  constructor(
    readonly sceneId: string,
    readonly beat: string | number,
    readonly phase: string,
    cause: unknown,
    readonly reproduction?: string,
  ) {
    super(
      `[${sceneId} / ${beat}] ${phase}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
    this.name = 'SceneError';
  }
}
