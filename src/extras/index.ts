// Copyright 2026 The Explanim Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

export { drawIcon, ICONS, type IconDrawer, type IconName, type IconOptions } from './icons.js';
export {
  createPairedTracks,
  type PairedFrameOptions,
  type PairedRowSpec,
  type PairedTarget,
  type PairedTargetOptions,
  type PairedTracksOptions,
} from './pairedTracks.js';
export {
  placeInBox,
  scatterPoints,
  seededRandom,
  type PlaceInBoxOptions,
  type ScatterOptions,
} from './scatter.js';
export {
  createBookmark,
  createBookSpine,
  createPatternBar,
  packSpans,
  type BookmarkOptions,
  type BookPose,
  type BookSpine,
  type BookStyle,
  type PatternBar,
  type PatternBarOptions,
} from './shapes.js';
