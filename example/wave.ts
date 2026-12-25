import { createLabel, svgEl } from 'explanim';

// Build the axes and curve once. Both markers use the same vertical scale.
export function drawWave(svg: SVGSVGElement) {
  const cx = 246,
    cy = 416,
    radius = 136;
  const start = 504,
    width = 672;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const x = (degrees: number) => start + (width * degrees) / 360;
  const y = (degrees: number) => cy - radius * Math.sin(radians(degrees));

  const grid = svgEl('g', { stroke: 'var(--rule)', 'stroke-width': 1.5 });
  const ticks = svgEl('g', { stroke: 'var(--bg)', 'stroke-width': 9, 'paint-order': 'stroke' });
  svg.append(grid);
  const label = (x: number, y: number, text: string) =>
    createLabel(ticks, {
      x,
      y,
      text,
      attributes: { 'text-anchor': 'middle', 'font-size': 21, fill: 'var(--muted)' },
    });
  for (const angle of [0, 90, 180, 270, 360]) {
    grid.append(svgEl('path', { d: `M${x(angle)} 264V568` }));
    label(x(angle), 603, angle + '°');
  }
  for (const level of [-1, 0, 1]) {
    const height = cy - level * radius;
    grid.append(svgEl('path', { d: `M${start} ${height}h${width}` }));
    label(471, height + 7, String(level));
  }
  grid.append(
    svgEl('path', {
      d: `M96 ${cy}H396 M${cx} 266V566 M${start} ${cy}h${width}`,
      stroke: 'var(--rule-strong)',
    }),
    svgEl('circle', {
      cx,
      cy,
      r: radius,
      fill: 'none',
      stroke: 'var(--cool)',
      'stroke-width': 2.5,
    }),
  );
  const points = Array.from({ length: 361 }, (_, a) => `${x(a)},${y(a)}`);
  const curve = svgEl('polyline', {
    points: points.join(' '),
    fill: 'none',
    stroke: 'var(--cool)',
    'stroke-width': 3,
  });
  const arc = svgEl('circle', {
    cx,
    cy,
    r: 44,
    fill: 'none',
    stroke: 'var(--accent)',
    'stroke-width': 2,
    pathLength: 360,
    transform: `translate(0 ${2 * cy}) scale(1 -1)`,
  });
  const arm = svgEl('line', { x1: cx, y1: cy, stroke: 'var(--accent)', 'stroke-width': 3 });
  const guide = svgEl('path', {
    stroke: 'var(--accent)',
    'stroke-dasharray': '6 6',
    'stroke-width': 2,
  });
  const projection = svgEl('path', { stroke: 'var(--accent)', 'stroke-width': 3 });
  const dot = () =>
    svgEl('circle', { r: 9, fill: 'var(--accent)', stroke: 'var(--bg)', 'stroke-width': 3 });
  const point = dot(),
    sample = dot();
  point.setAttribute('data-point', '');
  sample.setAttribute('data-sample', '');
  svg.append(
    curve,
    guide,
    projection,
    arc,
    arm,
    svgEl('circle', { cx, cy, r: 5, fill: 'var(--ink)' }),
    point,
    sample,
    ticks,
  );
  const angle = label(cx, 603, '');
  angle.setAttribute('fill', 'var(--accent)');
  const height = label(1120, 148, '');
  label(1120, 100, 'Height');
  height.setAttribute('data-height', '');
  height.setAttribute('font-size', '42');
  height.setAttribute('fill', 'var(--accent)');

  return (degrees: number) => {
    const px = cx + radius * Math.cos(radians(degrees));
    const py = y(degrees);
    arc.setAttribute('stroke-dasharray', `${degrees} 360`);
    projection.setAttribute('d', `M${x(degrees)} ${cy}V${py}`);
    arm.setAttribute('x2', String(px));
    arm.setAttribute('y2', String(py));
    guide.setAttribute('d', `M${px} ${py}H${x(degrees)}`);
    point.setAttribute('transform', `translate(${px} ${py})`);
    sample.setAttribute('transform', `translate(${x(degrees)} ${py})`);
    angle.textContent = Math.round(degrees) + '°';
    height.textContent = (Math.round(Math.sin(radians(degrees)) * 100) / 100).toFixed(2);
  };
}
