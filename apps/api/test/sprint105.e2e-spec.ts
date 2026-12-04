import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  assemblyDraftPrompt,
  ASSEMBLY_DRAFT_RULES,
  cleanSceneRuns,
  sceneTextLevel,
  textSpans,
  type TextAreasResult,
} from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 105 (Media AI): the search for old text tells which scenes are clean (no old text),
 * easy (text on a plain surround, erased cleanly) or hard to clean (text over a hand or the
 * product). The scenes are marked so, the clean and easy ones can be taken at once, and the AI
 * that proposes an assembly prefers them.
 */
const OWNER = {
  email: 'owner105@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Cảnh sạch',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const beat = (capabilities: string[]) => ({
  cpuPct: 10,
  ramUsedMb: 4000,
  ramTotalMb: 16000,
  diskUsedGb: 100,
  diskTotalGb: 500,
  gpus: [],
  cpuTempC: null,
  capabilities,
});
/** A 20 s video: a line on a plain surround 2–6 s, one over a hand 8–11 s, a title 0–0.4 s. */
const RESULT: TextAreasResult = {
  frames: 40,
  areas: [
    {
      x: 10,
      y: 80,
      w: 80,
      h: 4,
      share: 0.4,
      busy: 30,
      pieces: [
        { x: 20, y: 80, w: 60, h: 4, first: 5, last: 11, fromSec: 2, toSec: 6, busy: 20 },
        { x: 30, y: 80, w: 40, h: 4, first: 17, last: 21, fromSec: 8, toSec: 11, busy: 80 },
      ],
    },
    { x: 20, y: 60, w: 60, h: 6, share: 0.03, busy: 10, toSec: 0.4 },
  ],
};
const SCENES = [
  { start: 0, end: 1.5 },
  { start: 1.5, end: 7 },
  { start: 7, end: 12 },
  { start: 12, end: 16 },
  { start: 16, end: 20 },
];

describe('Sprint 105: clean, easy and hard scenes', () => {
  it('reads when old text shows and whether it is hard to erase there', () => {
    expect(textSpans(RESULT)).toEqual([
      { fromSec: 0, toSec: 0.4, hard: false },
      { fromSec: 2, toSec: 6, hard: false },
      { fromSec: 8, toSec: 11, hard: true },
    ]);
    // A surround not measured (a search from before) counts as hard.
    expect(textSpans({ frames: 24, areas: [{ x: 0, y: 0, w: 10, h: 10, share: 1 }] })).toEqual([
      { fromSec: 0, toSec: null, hard: true },
    ]);
  });

  it('marks each scene by the worst text in it, a flashing title included', () => {
    const spans = textSpans(RESULT);
    expect(SCENES.map((s) => sceneTextLevel(s, spans))).toEqual([
      'easy',
      'easy',
      'hard',
      'clean',
      'clean',
    ]);
    // Text that only reaches 0.1 s into a scene does not count against it.
    expect(sceneTextLevel({ start: 5.9, end: 8 }, [{ fromSec: 2, toSec: 6, hard: true }])).toBe(
      'clean',
    );
  });

  it('takes the runs of clean and easy scenes as parts', () => {
    expect(cleanSceneRuns(SCENES, ['easy', 'easy', 'hard', 'clean', 'clean'])).toEqual([
      { start: 0, end: 7 },
      { start: 12, end: null },
    ]);
    expect(cleanSceneRuns(SCENES, ['hard', 'hard', 'hard', 'hard', 'hard'])).toEqual([]);
  });

  it('tells the AI that proposes an assembly how clean each scene is', () => {
    const notes = { scenes: SCENES.map((_, i) => `cảnh ${i + 1}`), summary: '' };
    const p = assemblyDraftPrompt(SCENES, notes, '', 20, [
      'easy',
      'easy',
      'hard',
      'clean',
      'clean',
    ]);
    expect(p).toContain('Cảnh 3 (5 giây, chữ cũ: Khó che): cảnh 3');
    expect(p).toContain('Cảnh 4 (4 giây, chữ cũ: Sạch): cảnh 4');
    expect(assemblyDraftPrompt(SCENES, notes, '', 20)).toContain('Cảnh 3 (5 giây): cảnh 3');
    expect(ASSEMBLY_DRAFT_RULES).toContain('tránh cảnh "Khó che"');
  });
});

describe('Sprint 105 (e2e): the search says when old text shows', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let video = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const said = new Map<string, string[]>();
  const claim = async (k: string) =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent(k))
        .send({ capabilities: said.get(k) })
        .expect(200)
    ).body.job;
  const finish = (k: string, id: string, body: object) =>
    http.post(`/api/v1/agent/jobs/${id}/finish`).set(agent(k)).send(body).expect(200);
  async function device(name: string, caps: string[]) {
    const c = (
      await http.post('/api/v1/devices').set(as()).send({ name, kind: 'media_worker' }).expect(201)
    ).body;
    const key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: name } })
        .expect(200)
    ).body.token as string;
    await http.post('/api/v1/agent/heartbeat').set(agent(key)).send(beat(caps)).expect(200);
    said.set(key, caps);
    return { id: c.device.id as string, key };
  }

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Video có phụ đề`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'chu.mp4')
        .send(mp4('a'))
        .expect(201)
    ).body.id;
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('gives the stretches of old text with the areas a search found', async () => {
    const finder = await device('AI-01', ['diagnostics', 'media.find_text']);
    const F = `${C}/assets/${video}/find-text`;
    expect((await http.get(F).set(as()).expect(200)).body.search).toBeNull();
    const search = (await http.post(F).set(as()).send({}).expect(202)).body;
    expect(search.spans).toBeNull();
    expect((await claim(finder.key)).id).toBe(search.id);
    await finish(finder.key, search.id, { status: 'completed', result: RESULT });
    const { search: done } = (await http.get(F).set(as()).expect(200)).body;
    expect(done.spans).toEqual(textSpans(RESULT));
    expect(done.covers).toHaveLength(2);
  });
});
