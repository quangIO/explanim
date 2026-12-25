import { renderVideo } from 'explanim/render';

const video = await renderVideo({
  output: 'media/sine.mp4',
  width: 1920,
  fps: 60,
});

console.log(`${video.output} · ${video.frames} frames · ${video.duration}s`);
if (video.subtitles) console.log(video.subtitles.srt, video.subtitles.vtt);
