export { createOverlay } from './overlay.js';
export { createBeatChoices } from './beatChoices.js';
export type { OverlayOptions } from './overlay.js';
export { createLabel, createLabeledBox, createArrow, connectAnchors } from './diagram.js';
export type { SvgAttributes, LabelOptions, LabeledBoxOptions, ArrowOptions } from './diagram.js';
export { createCenteredLabel } from './centeredLabel.js';
export type { CenteredLabelOptions } from './centeredLabel.js';
export { bindTextToBox } from '../core/textBox.js';
export type { TextBoxAlign, TextBoxPlacement, TextBoxLayout } from '../core/textBox.js';
export { createCodeLine } from './codeLine.js';
export type { CodePart } from './codeLine.js';
export { createCodeBlock, diffLines, tokenizeCode } from './codeBlock.js';
export type {
  CodeBlock,
  CodeBlockOptions,
  CodeLanguage,
  CodeLineMarks,
  CodeToken,
  DiffEntry,
  TokenKind,
} from './codeBlock.js';
export { createFieldPanel } from './fieldPanel.js';
export type { FieldPanelOptions } from './fieldPanel.js';
export { bindContent } from '../core/bindings.js';
export { rectAnchor } from './anchors.js';
export type { Anchor } from './anchors.js';
export { createSceneFrame, markSceneText } from './sceneFrame.js';
export type { SceneFrameTheme, SceneText, SceneTextRole } from './sceneFrame.js';
export { bindScene } from './scene.js';
export type {
  CameraTarget,
  SceneBuilder,
  SceneCamera,
  SceneCodeBlock,
  SceneMoves,
  SceneOptions,
  Timing,
} from './scene.js';
export type { Canvas, Group, ImageOptions } from './canvas.js';
export { stepPath } from './plot.js';
export type {
  Plot,
  Track,
  Bar,
  BarOptions,
  BarLabelOptions,
  StepHandle,
  StepOptions,
} from './plot.js';
export type { Shift, ShiftOptions } from './shift.js';
export type { Target, Tone } from './handle.js';
export type { StripCell } from './strip.js';
export { BELOW_AXIS, GUTTER, SMALL, linesAway } from './layout.js';
export { lerpRegion, region } from './region.js';
export type { Region } from './region.js';
export { clamp, lerp, scaleLinear, subProgress } from './numeric.js';
export { createCellStrip } from './cellStrip.js';
export type { CellStripOptions } from './cellStrip.js';

export { createStory } from './story.js';
export type { StoryTheme } from './story.js';
export type {
  DiagramSlideOptions,
  StorySlide,
  StorySlideOptions,
  StoryStop,
  StorySetup,
  StoryMotion,
  SlideText,
} from './storySlide.js';
export { createSlide } from './slide.js';
export { withPresenterStops } from './pacing.js';
export type {
  SlideAction,
  SlideBeat,
  SlideContext,
  SlideOptions,
  VideoBeatOptions,
} from './slide.js';
export type { SceneMotion, OwnResource, Disposable } from './sceneMotion.js';
export { createSvgViewport, createSvgGrid } from './viewport.js';
export type { SvgViewportOptions, SvgGridOptions, GridAxis } from './viewport.js';
export { createCellRange } from './cellRange.js';
export type { CellRangeOptions } from './cellRange.js';
