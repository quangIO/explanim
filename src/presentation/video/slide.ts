import type { Scene, SceneTransitionSpec, SceneVideo } from '../../core/types.js';
import { validVideoSource, validVideoStart, videoURL } from './state.js';
import './video.css';

/** One presenter stop, with an audience player and a printable preview poster. */
export function createVideoSlide(
  options: SceneVideo & {
    id: string;
    title: string;
    chapter?: string;
    transition?: SceneTransitionSpec;
    hold?: number;
    description?: string;
    notes?: string;
  },
): Scene {
  if (
    !/^[\w-]{1,100}$/.test(options.id) ||
    !options.title.trim() ||
    !validVideoSource(options.source) ||
    (options.startSeconds !== undefined && !validVideoStart(options.startSeconds))
  )
    throw new Error('A video slide needs an identity, a title, and a valid media source.');
  const video: SceneVideo = {
    source: options.source,
    poster: options.poster,
    startSeconds: options.startSeconds ?? 0,
    autoplay: options.autoplay ?? true,
    muted: options.muted ?? true,
  };
  return {
    id: options.id,
    title: options.title,
    chapter: options.chapter,
    transition: options.transition,
    holds: options.hold !== undefined ? [options.hold] : undefined,
    steps: 1,
    beatNames: ['watch'],
    video,
    printTitle: options.title,
    notes: options.notes ?? 'Play the recording, then continue.',
    build(ctx) {
      const poster = document.createElement('section');
      poster.className = 'video-slide-poster';
      if (video.poster) {
        const image = document.createElement('img');
        image.src = video.poster;
        image.alt = '';
        poster.append(image);
      }
      const copy = document.createElement('div');
      copy.className = 'video-slide-copy';
      const title = document.createElement('h1');
      title.textContent = options.title;
      const description = document.createElement('p');
      description.textContent = options.description ?? 'Recorded demonstration';
      const link = document.createElement('a');
      link.href = videoURL(video.source, video.startSeconds);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = video.source.type === 'youtube' ? 'Watch on YouTube' : 'Open video';
      copy.append(title, description, link);
      poster.append(copy);
      ctx.stage.dom.append(poster);
      ctx.tl.addLabel('step0', 0);
    },
  };
}
