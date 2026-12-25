/** Serializable media definitions shared by slides, players, and remote control. */
export type VideoSource =
  | { readonly type: 'youtube'; readonly id: string }
  | { readonly type: 'file'; readonly src: string };

/** Recorded media is played only by the audience presentation. */
export interface SceneVideo {
  readonly source: VideoSource;
  readonly poster?: string;
  /** Initial and restart position, in whole seconds. */
  readonly startSeconds?: number;
  readonly autoplay?: boolean;
  readonly muted?: boolean;
}
