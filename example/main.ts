import { present, slide } from 'explanim';
import 'explanim/theme.css';
import { drawWave } from './wave.js';

const sine = slide({
  id: 'sine',
  chapter: 'Trigonometry',
  title: 'From a circle to a sine wave',
  caption: 'The sine of an angle is the height of a point on the unit circle.',
  notes: 'Follow the dashed line. The two dots always share a height.',
  initial: 45,
  draw: drawWave,
  beats: {
    peak: { to: 90, caption: 'At a quarter turn, the point reaches the top of the circle.' },
    crossing: { to: 180, caption: 'Halfway around, the point crosses the horizontal axis.' },
    trough: {
      to: 270,
      caption: 'Below the axis, the height is negative. The lowest point is at 270°.',
      subtitles: ['Below the axis, sine is negative.', 'At 270°, it reaches −1.'],
    },
    cycle: {
      to: 360,
      caption: 'One full turn brings the point back to zero and completes one wave.',
    },
  },
});

await present(sine, { hot: import.meta.hot });
