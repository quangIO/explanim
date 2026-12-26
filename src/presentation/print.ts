import { Deck } from '../core/deck.js';
import type { Scene } from '../core/types.js';
import { visualClone, localizeIds } from '../core/visualSnapshot.js';
import { resolveStageSize, setStageSize, type StageSize } from '../core/size.js';

/** Freeze retained SVG/HTML and Canvas2D pixels without driving the live deck.
 * Local IDs prevent a later page from referring to an earlier page's clips. */
export function capturePrintPage(deck: Deck, scene: Scene, step: number): HTMLElement {
  const page = document.createElement('section');
  page.className = 'print-page';
  setStageSize(page, deck.size);
  page.setAttribute('aria-label', `${scene.title} · beat ${step + 1}`);
  page.dataset.sceneId = scene.id;
  page.dataset.step = String(step);
  const { canvas, svg, dom } = deck.surfaces;
  const layers = canvas.dataset.canvasActive === 'true' ? [canvas, svg, dom] : [svg, dom];
  for (const layer of layers) {
    const clone = visualClone(layer);
    localizeIds(clone);
    clone.style.cssText += `;position:absolute;left:0;top:0;transform:none;width:${deck.size.width}px;height:${deck.size.height}px;`;
    page.append(clone);
  }
  if (scene.printTitle) {
    const title = document.createElement('div');
    title.className = 'print-title';
    title.textContent = scene.printTitle;
    page.append(title);
  }
  return page;
}

export async function showPrintExport(
  mount: HTMLElement,
  scenes: readonly Scene[],
  title: string,
  dimensions?: Partial<StageSize>,
) {
  const size = resolveStageSize(dimensions);
  setStageSize(mount, size);
  setStageSize(document.body, size);
  document.body.classList.add('presentation-export');
  document.title = `${title} (PDF)`;
  mount.replaceChildren();
  const pageStyle = document.createElement('style');
  pageStyle.textContent = `@page { size: ${size.width}px ${size.height}px; margin: 0; }`;
  const toolbar = document.createElement('header');
  toolbar.className = 'export-toolbar';
  toolbar.innerHTML = /* HTML */ `
    <h1>Export PDF</h1>
    <label>
      Pages
      <select aria-label="Export pages">
        <option value="final">Completed slides</option>
        <option value="beats">Every presenter beat</option>
      </select>
    </label>
    <button type="button" data-action="prepare">Prepare pages</button>
    <button type="button" data-action="print" disabled>Print / Save as PDF</button>
    <p role="status">
      Choose pages, then save as PDF in the print dialog. Decorative ambient motion is omitted.
    </p>
  `;
  const pages = document.createElement('div');
  pages.className = 'print-pages';
  const renderer = document.createElement('main');
  renderer.className = 'stage-mount export-renderer';
  renderer.style.cssText = `position:fixed;left:-10000px;top:0;width:${size.width}px;height:${size.height}px;`;
  mount.append(pageStyle, toolbar, pages, renderer);
  const deck = new Deck(renderer, scenes, {
    size,
    reduced: true,
    navigation: false,
    buttons: false,
    syncHash: false,
    globalProgress: false,
  });
  const prepare = toolbar.querySelector<HTMLButtonElement>('[data-action="prepare"]')!;
  const print = toolbar.querySelector<HTMLButtonElement>('[data-action="print"]')!;
  const select = toolbar.querySelector('select')!;
  const status = toolbar.querySelector('p')!;
  let busy = false,
    disposed = false;
  addEventListener(
    'pagehide',
    () => {
      disposed = true;
      deck.destroy();
    },
    { once: true },
  );
  print.onclick = () => window.print();
  select.onchange = () => {
    print.disabled = true;
    status.textContent = 'Prepare pages to apply this selection.';
  };
  prepare.onclick = async () => {
    if (busy) return;
    busy = true;
    prepare.disabled = true;
    select.disabled = true;
    print.disabled = true;
    pages.replaceChildren();
    try {
      await document.fonts.ready;
      for (let s = 0; s < scenes.length && !disposed; s++) {
        const scene = scenes[s];
        const steps =
          select.value === 'beats'
            ? Array.from({ length: scene.steps }, (_, i) => i)
            : [scene.steps - 1];
        for (const step of steps) {
          await deck.goTo(s, step);
          if (disposed) return;
          pages.append(capturePrintPage(deck, scene, step));
          status.textContent = `Preparing slide ${s + 1} of ${scenes.length} · ${pages.childElementCount} pages`;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }
      }
      await document.fonts.ready;
      // Embedded raster images must decode before the print dialog snapshots.
      await Promise.all(
        [...pages.querySelectorAll('img')].map((img) => img.decode().catch(() => {})),
      );
      status.textContent = `${pages.childElementCount} pages ready. Choose “Save as PDF” in the print dialog.`;
      print.disabled = false;
    } catch (error) {
      status.textContent = `Export failed: ${error instanceof Error ? error.message : String(error)}. You can retry.`;
    } finally {
      busy = false;
      prepare.disabled = false;
      select.disabled = false;
    }
  };
}
