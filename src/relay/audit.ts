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

import { readFile } from 'node:fs/promises';
import {
  inspectHandoff,
  issue,
  type AuditIssue,
  type FrameAudit,
  type InspectOptions,
} from '../devtools/audit.js';
import { withDeck, type DeckSource, type DeckStop } from './page.js';

export type { AuditIssue };

export interface AuditOptions extends DeckSource {
  /** Only audit this slide ID. Omit for the whole deck. */
  scene?: string;
}

export interface StopAudit extends DeckStop, FrameAudit {
  /** Largest share of the stage repainted between two samples of the move, 0..1. */
  motion: number;
}

export interface DeckAudit {
  stops: StopAudit[];
  handoffs: AuditIssue[];
}

/** Motion samples per second. */
const FPS = 4;
/** Below this share of the stage, a beat that claims to move shows nothing new. */
const STILL = 0.0005;
/** Above this share, there is no single thing to follow. */
const BUSY = 0.35;

/** Lint every presenter stop and watch the motion that leads to it. */
export async function auditDeck({ url, root, scene }: AuditOptions = {}): Promise<DeckAudit> {
  const source = await readFile(new URL('../devtools/audit.js', import.meta.url), 'base64');
  return withDeck({ url, root }, async ({ page, size, play }) => {
    await page.setViewportSize({
      width: 640,
      height: Math.round((640 * size.height) / size.width),
    });
    const lens = await page.evaluateHandle(
      (code): Promise<typeof import('../devtools/audit.js')> =>
        import(/* @vite-ignore */ `data:text/javascript;base64,${code}`),
      source,
    );
    const inspect = (options: InspectOptions) =>
      lens.evaluate(
        (module, options) =>
          module.inspectStage(
            document.querySelector<SVGSVGElement>('.layer-svg')!,
            document.querySelector<HTMLElement>('.layer-dom')!,
            options,
          ),
        options,
      );

    const roundBox = (box?: AuditIssue['box']) =>
      box && [Math.round(box.x), Math.round(box.y), Math.round(box.w), Math.round(box.h)];
    const issueKey = (found: AuditIssue) =>
      JSON.stringify([found.rule, found.message, roundBox(found.box), roundBox(found.otherBox)]);
    const report: DeckAudit = { stops: [], handoffs: [] };
    let samples: { at: number; change: number; issues: AuditIssue[] }[] = [];
    let frame = 0;
    let resetAfterTransition = false;
    for await (const event of play({ scene, fps: FPS, transitions: true })) {
      if ('transition' in event) {
        report.handoffs.push(...inspectHandoff(event.transition));
        await lens.evaluate((module) => module.resetChange());
        resetAfterTransition = true;
      } else if ('copies' in event) {
        if (!event.unchanged) {
          if (resetAfterTransition) {
            const live = await page.evaluate(() => !document.querySelector('.scene-transition'));
            if (live) {
              await lens.evaluate((module) => module.resetChange());
              resetAfterTransition = false;
            }
          }
          const png = (await page.screenshot({ type: 'png' })).toString('base64');
          const change = await lens.evaluate((module, png) => module.changeSince(png), png);
          const { issues } = await inspect({ moving: true });
          samples.push({ at: (frame + 1) / FPS, change, issues });
        }
        frame += event.copies;
      } else if ('stop' in event) {
        const { stop } = event;
        const settled = await inspect({ seconds: stop.endSec - stop.startSec });
        // Samples from the handoff into this scene belong to neither stop.
        const moves = samples.filter(({ at }) => at > stop.startSec);
        const motion = Math.max(0, ...moves.map(({ change }) => change));
        const distinct = new Map<string, AuditIssue>();
        const seenMessages = new Set<string>();
        for (const found of settled.issues) {
          distinct.set(issueKey(found), found);
          seenMessages.add(`${found.rule}\0${found.message}`);
        }
        for (const move of moves) {
          const frameSeen = new Set<string>();
          for (const found of move.issues) {
            const messageKey = `${found.rule}\0${found.message}`;
            if (seenMessages.has(messageKey)) continue;
            const key = issueKey(found);
            if (!distinct.has(key)) distinct.set(key, found);
            frameSeen.add(messageKey);
          }
          for (const messageKey of frameSeen) seenMessages.add(messageKey);
        }
        const issues = [...distinct.values()];
        if (stop.motionSec >= 1 && motion < STILL)
          issues.push(
            issue('still-motion', `Nothing visible moves for ${stop.motionSec.toFixed(1)} s`),
          );
        if (motion > BUSY)
          issues.push(
            issue('busy-motion', `${Math.round(motion * 100)}% of the stage changes at once`),
          );
        report.stops.push({ ...stop, ...settled, motion, issues });
        samples = [];
      }
    }
    return report;
  });
}

/** Findings under the stop that shows them, then the densest and busiest moments. */
export function formatAudit({ stops, handoffs }: DeckAudit): string {
  const groups: [string, readonly AuditIssue[]][] = [
    ...stops.map((stop): [string, AuditIssue[]] => [`${stop.scene}/${stop.beat}`, stop.issues]),
    ['Handoffs', handoffs],
  ];
  const lines = groups.flatMap(([title, issues]) =>
    issues.length
      ? [
          title,
          ...issues.map((i) => `  ${i.severity.padEnd(5)}  ${i.rule.padEnd(16)}  ${i.message}`),
        ]
      : [],
  );
  const count = (severity: string) =>
    groups.flatMap(([, issues]) => issues).filter((i) => i.severity === severity).length;
  const peak = (key: 'density' | 'motion') => {
    const top = stops.reduce((a, b) => (b[key] > a[key] ? b : a));
    return `${(top[key] * 100).toFixed(1)}% at ${top.scene}/${top.beat}`;
  };
  return [
    ...lines,
    `${stops.length} stops: ${count('error')} errors, ${count('warn')} warnings`,
    `Densest frame ${peak('density')}. Most change in 1/${FPS} s ${peak('motion')}.`,
  ].join('\n');
}
