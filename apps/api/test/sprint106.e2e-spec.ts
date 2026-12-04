import { cleanSceneRuns, easyScenes, sceneRuns } from '@maris/contracts';

/**
 * Sprint 106 (Media AI): scenes are ticked one by one, in any order and not only next to each
 * other, in one or several source videos; each run of ticked scenes next to each other becomes
 * one part of the assembly.
 */
const SCENES = [
  { start: 0, end: 2.5 },
  { start: 2.5, end: 5 },
  { start: 5, end: 9 },
  { start: 9, end: 12 },
  { start: 12, end: 15.2 },
];

describe('Sprint 106: ticking scenes', () => {
  it('turns scenes ticked apart into separate parts, in time order', () => {
    expect(sceneRuns(SCENES, [3, 0])).toEqual([
      { start: 0, end: 2.5 },
      { start: 9, end: 12 },
    ]);
  });

  it('joins ticked scenes next to each other into one part', () => {
    expect(sceneRuns(SCENES, [2, 1, 0])).toEqual([{ start: 0, end: 9 }]);
  });

  it('runs a part to the end of the video when the last scene is ticked', () => {
    expect(sceneRuns(SCENES, [1, 4, 3])).toEqual([
      { start: 2.5, end: 5 },
      { start: 9, end: null },
    ]);
  });

  it('ignores nothing ticked, ticks twice and numbers that are not scenes', () => {
    expect(sceneRuns(SCENES, [])).toEqual([]);
    expect(sceneRuns(SCENES, [2, 2, -1, 9])).toEqual([{ start: 5, end: 9 }]);
  });

  it('ticks the clean and easy scenes as the Sprint 105 button did', () => {
    const levels = ['clean', 'hard', 'easy', 'easy', 'hard'] as const;
    expect(easyScenes(levels)).toEqual([0, 2, 3]);
    expect(sceneRuns(SCENES, easyScenes(levels))).toEqual(cleanSceneRuns(SCENES, levels));
    expect(cleanSceneRuns(SCENES, levels)).toEqual([
      { start: 0, end: 2.5 },
      { start: 5, end: 12 },
    ]);
  });
});
