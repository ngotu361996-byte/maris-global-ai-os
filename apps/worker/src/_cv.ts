import { readFileSync, writeFileSync } from 'node:fs';
import { surroundColor, surroundBusy, probeVideo } from './video';
import { textAreaSeconds, textPieceSeconds } from '@maris/contracts';
const [base, src] = process.argv.slice(2);
(async () => {
  const probe = await probeVideo('ffprobe', src!);
  const size = { width: 544, height: 960 };
  const frames = readFileSync(base + '.raw');
  const found = JSON.parse(readFileSync(base + '.json', 'utf8'));
  const count = found.frames;
  const result = { ...found, areas: found.areas.map((a: any) => {
    const color = surroundColor(frames, size, count, a);
    const busy = surroundBusy(frames, size, count, a);
    const when = textAreaSeconds(a.first, a.last, count, probe.durationSec);
    const pieces = a.pieces?.map((p: any) => { const around = surroundBusy(frames, size, count, p); const tint = surroundColor(frames, size, count, p);
      return { ...p, ...textPieceSeconds(p.first, p.last, count, probe.durationSec), ...(around !== null ? { busy: around } : {}), ...(tint ? { color: tint } : {}) }; });
    return { ...a, ...(color ? { color } : {}), ...(busy !== null ? { busy } : {}), ...when, pieces };
  }) };
  writeFileSync(base + '.result.json', JSON.stringify(result, null, 1));
})();
