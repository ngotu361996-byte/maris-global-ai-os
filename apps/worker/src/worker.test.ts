import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heartbeatSchema, workerJobInputSchemas } from '@maris/contracts';
import { normalizeServer } from './config';
import { cpuPercent, parseNvidiaSmi, Sampler } from './metrics';

const noFiles = {
  download: () => Promise.reject(new Error('không có tệp')),
  upload: () => Promise.reject(new Error('không gửi tệp')),
  downloadTo: () => Promise.reject(new Error('không có tệp')),
  uploadFile: () => Promise.reject(new Error('không gửi tệp')),
  uploadPreview: () => Promise.reject(new Error('không gửi ảnh')),
  uploadEdit: () => Promise.reject(new Error('không gửi ảnh')),
  sendTranscript: () => Promise.reject(new Error('không gửi phụ đề')),
  subtitle: () => Promise.reject(new Error('không có phụ đề')),
};

test('parses nvidia-smi output, keeping unreadable values as null', () => {
  const gpus = parseNvidiaSmi(
    '0, NVIDIA GeForce RTX 4090, 37, 2048, 24564, 61\r\n1, Tesla T4, [N/A], 0, 15360, [N/A]\n\n',
  );
  assert.deepEqual(gpus, [
    {
      index: 0,
      name: 'NVIDIA GeForce RTX 4090',
      utilPct: 37,
      memUsedMb: 2048,
      memTotalMb: 24564,
      tempC: 61,
    },
    { index: 1, name: 'Tesla T4', utilPct: null, memUsedMb: 0, memTotalMb: 15360, tempC: null },
  ]);
  assert.deepEqual(parseNvidiaSmi('NVIDIA-SMI has failed'), []);
});

test('works out CPU use from two readings', () => {
  assert.equal(cpuPercent({ idle: 100, total: 200 }, { idle: 150, total: 300 }), 50);
  assert.equal(cpuPercent({ idle: 1, total: 1 }, { idle: 1, total: 1 }), null);
});

test('accepts https anywhere and http only on this machine or the local network', () => {
  assert.equal(normalizeServer('https://maris.example.com'), 'https://maris.example.com/api/v1');
  assert.equal(normalizeServer('http://localhost:4000/api/v1/'), 'http://localhost:4000/api/v1');
  assert.equal(normalizeServer('http://192.168.1.20:4000'), 'http://192.168.1.20:4000/api/v1');
  assert.throws(() => normalizeServer('http://maris.example.com'), /https/);
  assert.throws(() => normalizeServer('ftp://x'), /https/);
  assert.throws(() => normalizeServer('https://u:p@maris.example.com'), /mật khẩu/);
  assert.equal(
    normalizeServer('http://maris.example.com', true),
    'http://maris.example.com/api/v1',
  );
});

test('a sample from this machine is accepted by the server schema', async () => {
  const s = new Sampler();
  await new Promise((r) => setTimeout(r, 100));
  const sample = await s.sample();
  assert.ok(heartbeatSchema.safeParse(sample).success);
  assert.ok((sample.ramTotalMb ?? 0) > 0);
});

test('the test job counts, reports progress, fails on request and stops when told', async () => {
  const { HANDLERS, JobError } = await import('./jobs');
  const reports: (number | undefined)[] = [];
  const ctx = (signal: AbortSignal) => ({
    signal,
    server: 'http://127.0.0.1:9',
    timeoutSec: 60,
    report: (p?: number) => reports.push(p),
    ...noFiles,
  });
  assert.deepEqual(await HANDLERS['test.wait']({ seconds: 1 }, ctx(new AbortController().signal)), {
    waitedSec: 1,
  });
  assert.deepEqual(reports, [100]);
  await assert.rejects(
    HANDLERS['test.wait']({ seconds: 1, fail: true }, ctx(new AbortController().signal)),
    (e: unknown) => e instanceof JobError && e.code === 'TEST_FAILURE',
  );
  const c = new AbortController();
  setTimeout(() => c.abort(), 100);
  await assert.rejects(
    HANDLERS['test.wait']({ seconds: 30 }, ctx(c.signal)),
    (e: unknown) => e instanceof JobError && e.code === 'CANCELLED',
  );
  await assert.rejects(HANDLERS['test.wait']({ seconds: 1, command: 'whoami' }, ctx(c.signal)));
});

test('the machine check reports this machine and never fails when MARIS or a GPU is missing', async () => {
  const { HANDLERS, capabilities } = await import('./jobs');
  const r = (await HANDLERS.diagnostics(
    {},
    {
      signal: new AbortController().signal,
      server: 'http://127.0.0.1:9',
      timeoutSec: 60,
      report: () => {},
      ...noFiles,
    },
  )) as { hostname: string; ram: { totalMb: number }; latencyMs: number | null; gpus: unknown[] };
  assert.equal(typeof r.hostname, 'string');
  assert.ok(r.ram.totalMb > 0);
  assert.equal(r.latencyMs, null);
  assert.ok(Array.isArray(r.gpus));
  const caps = await capabilities({ allowCode: false });
  assert.ok(caps.includes('diagnostics') && caps.includes('test.wait'));
  assert.ok(!caps.includes('code.run'), 'code runs only when the owner adds --allow-code');
  // A worker that takes video jobs says which newer parts of them it understands.
  for (const f of ['media.video.subtitles', 'media.video.covers'] as const)
    assert.equal(caps.includes(f), caps.includes('media.video'));
});

test('the sandbox runs code with no network, no capabilities, an unprivileged user and limits', async () => {
  const { sandboxArgs, sandboxPayload } = await import('./sandbox');
  const args = sandboxArgs('maris-sandbox-x', 'python');
  const pair = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(args[0], 'run');
  assert.ok(args.includes('--rm') && args.includes('--read-only'));
  assert.equal(pair('--network'), 'none');
  assert.equal(pair('--memory'), '256m');
  assert.equal(pair('--memory-swap'), '256m');
  assert.equal(pair('--pids-limit'), '64');
  assert.equal(pair('--cap-drop'), 'ALL');
  assert.equal(pair('--security-opt'), 'no-new-privileges');
  assert.equal(pair('--user'), '65534:65534');
  assert.ok(!args.some((a) => a.startsWith('-v') || a === '--volume' || a === '--mount'));
  assert.ok(!args.includes('--privileged'));
  // The code itself never goes on the command line.
  const code = 'print("secret-marker")';
  assert.ok(!sandboxArgs('n', 'node').some((a) => a.includes('secret-marker')));
  assert.equal(sandboxPayload(code, 'in').toString(), `${code.length}\n${code}in`);
  assert.equal(sandboxPayload('é', '').toString(), '2\né');
});

test('code runs in Docker, gets its stdin, has no network and is stopped at its time limit', async (t) => {
  const { dockerAvailable, runSandbox } = await import('./sandbox');
  if (!(await dockerAvailable())) return t.skip('Docker không chạy trên máy này');
  const signal = new AbortController().signal;
  const py = await runSandbox(
    {
      language: 'python',
      code: 'import sys, os\nprint(sys.stdin.read().upper())\nprint(os.getuid())\nsys.exit(3)',
      stdin: 'xin chào',
    },
    { signal, timeoutMs: 60_000 },
  );
  assert.equal(py.stdout, 'XIN CHÀO\n65534\n');
  assert.equal(py.exitCode, 3);
  const node = await runSandbox(
    {
      language: 'node',
      code: [
        "const input = require('fs').readFileSync(0, 'utf8');",
        "require('net').connect(80, '1.1.1.1').on('error', (e) => { console.log(input, e.code); });",
      ].join('\n'),
      stdin: '42',
    },
    { signal, timeoutMs: 60_000 },
  );
  assert.match(node.stdout, /^42 (ENETUNREACH|EHOSTUNREACH|ECONNREFUSED)/);
  assert.equal(node.exitCode, 0);
  const write = await runSandbox(
    { language: 'python', code: "open('/etc/x','w')", stdin: '' },
    { signal, timeoutMs: 60_000 },
  );
  assert.notEqual(write.exitCode, 0);
  assert.match(write.stderr, /Read-only|Permission denied/);
  const big = await runSandbox(
    { language: 'python', code: "print('x' * 100000)", stdin: '' },
    { signal, timeoutMs: 60_000 },
  );
  assert.equal(big.stdout.length, 32 * 1024);
  assert.ok(big.stdoutTruncated);
  const slow = await runSandbox(
    { language: 'python', code: 'while True: pass', stdin: '' },
    { signal, timeoutMs: 3000 },
  );
  assert.ok(slow.timedOut);
  assert.equal(slow.exitCode, null);
});

test('image jobs make each size, place the logo, strip location data and refuse SVG', async () => {
  const { loadSharp, renderImage } = await import('./image');
  const { HANDLERS, capabilities, JobError } = await import('./jobs');
  const sharp = await loadSharp();
  assert.ok(sharp, 'sharp loads on this machine');
  assert.ok((await capabilities({ allowCode: false })).includes('media.image'));

  // A 3000×2000 photo, rotated by its EXIF tag, with a GPS-like comment; and a red square logo.
  const photo = await sharp({
    create: { width: 3000, height: 2000, channels: 3, background: '#2050a0' },
  })
    .jpeg()
    .withMetadata({ orientation: 6, exif: { IFD0: { ImageDescription: 'GPS 10.77,106.70' } } })
    .toBuffer();
  const logo = await sharp({
    create: { width: 200, height: 200, channels: 4, background: '#ff0000ff' },
  })
    .png()
    .toBuffer();
  const input = workerJobInputSchemas['media.image'].parse({
    assetId: '00000000-0000-7000-8000-000000000001',
    logoAssetId: '00000000-0000-7000-8000-000000000002',
    presets: ['feed_square', 'story', 'original'],
    logo: { position: 'top-left', sizePct: 10, opacity: 0.5, marginPct: 0 },
    format: 'png',
  });

  const square = await renderImage(sharp, photo, logo, 'feed_square', input);
  assert.deepEqual([square.width, square.height, square.ext], [1080, 1080, 'png']);
  const m = await sharp(square.data).metadata();
  assert.deepEqual([m.width, m.height, m.orientation, m.exif], [1080, 1080, undefined, undefined]);
  // The logo is 108 px wide at the top left, half transparent over the blue photo.
  const { data, info } = await sharp(square.data).raw().toBuffer({ resolveWithObject: true });
  const px = (x: number, y: number) => {
    const i = (y * info.width + x) * info.channels;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
  const near = (a: number[], b: number[], d: number) => a.every((v, i) => Math.abs(v - b[i]!) <= d);
  // Half red over #2050a0 is about (144, 40, 80).
  assert.ok(near(px(50, 50), [144, 40, 80], 6), `logo pixel ${px(50, 50)}`);
  assert.ok(near(px(200, 200), [32, 80, 160], 3), `photo pixel ${px(200, 200)}`);

  // The photo is upright (portrait) at its own size when "original" is chosen.
  const original = await renderImage(sharp, photo, null, 'original', { ...input, format: 'jpeg' });
  assert.deepEqual([original.width, original.height, original.ext], [2000, 3000, 'jpg']);
  const fitted = await renderImage(sharp, photo, null, 'landscape', {
    ...input,
    fit: 'contain',
    background: '#00ff00',
    format: 'webp',
  });
  assert.deepEqual([fitted.width, fitted.height, fitted.ext], [1920, 1080, 'webp']);
  assert.equal((await sharp(fitted.data).metadata()).format, 'webp');

  // Auto-level widens a dull image's tones around its own brightness and leaves a full range alone.
  const halves = await sharp({
    create: { width: 300, height: 200, channels: 3, background: '#7a7a7a' },
  })
    .composite([
      {
        input: await sharp({
          create: { width: 150, height: 200, channels: 3, background: '#9a9a9a' },
        })
          .png()
          .toBuffer(),
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
  const levelled = await renderImage(sharp, halves, null, 'original', {
    ...input,
    autoLevel: true,
  });
  const [lv] = (await sharp(levelled.data).stats()).channels;
  assert.ok(
    lv!.max - lv!.min > 32 + 8 && Math.abs((lv!.max + lv!.min) / 2 - 138) <= 2,
    `${lv!.min}-${lv!.max}`,
  );
  const full = await sharp({ create: { width: 2, height: 1, channels: 3, background: '#000' } })
    .composite([
      {
        input: Buffer.from([255, 255, 255]),
        raw: { width: 1, height: 1, channels: 3 },
        left: 1,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
  const same = await renderImage(sharp, full, null, 'original', { ...input, autoLevel: true });
  assert.deepEqual(
    [...(await sharp(same.data).removeAlpha().raw().toBuffer())],
    [0, 0, 0, 255, 255, 255],
  );

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  await assert.rejects(renderImage(sharp, svg, null, 'thumbnail', input), /không hỗ trợ/);

  // The handler fetches only the job's files and sends one image per size.
  const fetched: string[] = [];
  const sent: string[] = [];
  const result = (await HANDLERS['media.image'](
    { ...input, presets: ['thumbnail', 'feed_portrait'] },
    {
      signal: new AbortController().signal,
      server: 'http://127.0.0.1:9',
      timeoutSec: 600,
      report: () => {},
      ...noFiles,
      download: async (id) => {
        fetched.push(id);
        return id === input.assetId ? photo : logo;
      },
      upload: async (preset, name) => {
        sent.push(name);
        return { itemId: `item-${preset}` };
      },
    },
  )) as { outputs: { preset: string; itemId: string; width: number; height: number }[] };
  assert.deepEqual(fetched, [input.assetId, input.logoAssetId]);
  assert.deepEqual(sent, ['thumbnail-1280x720.png', 'feed_portrait-1080x1350.png']);
  assert.deepEqual(
    result.outputs.map((o) => [o.preset, o.itemId, o.width, o.height]),
    [
      ['thumbnail', 'item-thumbnail', 1280, 720],
      ['feed_portrait', 'item-feed_portrait', 1080, 1350],
    ],
  );
  await assert.rejects(
    HANDLERS['media.image'](
      { ...input, logoAssetId: null },
      {
        signal: new AbortController().signal,
        server: 'http://127.0.0.1:9',
        timeoutSec: 600,
        report: () => {},
        ...noFiles,
        download: async () => svg,
        upload: async () => ({ itemId: 'x' }),
      },
    ),
    (e: unknown) => e instanceof JobError && e.code === 'MEDIA_IMAGE_INVALID',
  );
});

test('video arguments crop or fit each size, place the logo and mix or replace the sound', async () => {
  const { videoArgs, cutRange, parseProbe, progressSec, coverArgs } = await import('./video');
  const input = workerJobInputSchemas['media.video'].parse({
    assetId: '00000000-0000-4000-8000-000000000001',
    logoAssetId: '00000000-0000-4000-8000-000000000002',
    voiceItemId: '00000000-0000-4000-8000-000000000003',
    voiceVersion: 1,
    presets: ['story', 'landscape', 'story'],
    logo: { position: 'top-left', sizePct: 20, opacity: 0.5 },
    startSec: 2,
    endSec: 12,
    denoise: true,
    sharpen: true,
  });
  assert.deepEqual(input.presets, ['story', 'landscape']);
  const probe = { durationSec: 30, width: 1920, height: 1080, hasAudio: true };
  const cut = cutRange(input, probe.durationSec, 3600);
  assert.deepEqual(cut, { start: 2, length: 10 });
  const plan = videoArgs({
    source: 'in.mp4',
    logo: 'logo.png',
    voice: 'voice.mp3',
    out: 'out.mp4',
    preset: 'story',
    probe,
    cut: cut as { start: number; length: number },
    input,
  });
  assert.equal(plan.width, 1080);
  assert.equal(plan.height, 1920);
  const graph = plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  assert.match(graph, /scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920/);
  assert.match(graph, /hqdn3d/);
  assert.match(graph, /unsharp/);
  assert.match(
    graph,
    /\[1:v\]scale=216:768:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa=0.5\[logo\]/,
  );
  assert.match(graph, /overlay=32:32/);
  assert.match(graph, /\[0:a\]volume=0.25\[orig\]/);
  assert.match(graph, /amix=inputs=2:duration=first/);
  assert.deepEqual(plan.args.slice(5, 11), ['-ss', '2', '-t', '10', '-i', 'in.mp4']);
  assert.ok(plan.args.includes('-map_metadata'));

  // Fit whole on a background, no logo, voice instead of the original sound.
  const fit = videoArgs({
    source: 'in.mp4',
    logo: null,
    voice: 'voice.mp3',
    out: 'out.mp4',
    preset: 'feed_square',
    probe,
    cut: { start: 0, length: 30 },
    input: { ...input, fit: 'contain', background: '#ffffff', voiceMix: 'replace', denoise: false },
  });
  const g2 = fit.args[fit.args.indexOf('-filter_complex') + 1]!;
  assert.match(g2, /pad=1080:1080:\(ow-iw\)\/2:\(oh-ih\)\/2:color=0xffffff/);
  assert.match(g2, /\[1:a\]apad\[a\]/);
  assert.doesNotMatch(g2, /0:a/);
  assert.doesNotMatch(g2, /hqdn3d/);

  // A silent video with no voice-over has no sound track.
  const silent = videoArgs({
    source: 'in.mp4',
    logo: null,
    voice: null,
    out: 'out.mp4',
    preset: 'original',
    probe: { durationSec: 5, width: 4000, height: 3001, hasAudio: false },
    cut: { start: 0, length: 5 },
    input,
  });
  assert.ok(silent.args.includes('-an'));
  assert.deepEqual([silent.width, silent.height], [3840, 2880]);

  assert.match(
    String(cutRange({ startSec: 40, endSec: null }, 30, 3600)),
    /sau khi video kết thúc/,
  );
  assert.match(String(cutRange({ startSec: 0, endSec: null }, 7200, 3600)), /dài hơn 60 phút/);
  assert.deepEqual(cutRange({ startSec: 5, endSec: 90 }, 30, 3600), { start: 5, length: 25 });

  // A phone video recorded upright is shown portrait.
  const turned = parseProbe(
    JSON.stringify({
      streams: [
        { codec_type: 'video', width: 1920, height: 1080, side_data_list: [{ rotation: -90 }] },
      ],
      format: { duration: '12.5' },
    }),
  );
  assert.deepEqual(turned, { durationSec: 12.5, width: 1080, height: 1920, hasAudio: false });
  assert.throws(() => parseProbe(JSON.stringify({ streams: [{ codec_type: 'audio' }] })), /hình/);
  assert.equal(progressSec('frame=10\nout_time_us=2500000\nout_time_ms=3000000\n'), 3);
  assert.equal(progressSec('frame=1\n'), null);
  assert.deepEqual(coverArgs('o.mp4', 99, 10, 'c.jpg').slice(5, 7), ['-ss', '9.9']);
});

test('video jobs run FFmpeg: cut, resize, logo, voice-over and a cover picture', async (t) => {
  const { findFfmpeg, probeVideo } = await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { HANDLERS, JobError, capabilities } = await import('./jobs');
  const { loadSharp } = await import('./image');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, copyFileSync, writeFileSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  assert.ok((await capabilities({ allowCode: false })).includes('media.video'));

  const dir = mkdtempSync(join(tmpdir(), 'maris-video-test-'));
  const src = join(dir, 'src.mp4');
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=640x360:rate=25:duration=4',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=4',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    src,
  ]);
  const voice = join(dir, 'voice.wav');
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=880:duration=1',
    voice,
  ]);
  const sharp = (await loadSharp())!;
  const logo = join(dir, 'logo.png');
  writeFileSync(
    logo,
    await sharp({ create: { width: 200, height: 100, channels: 4, background: '#ff000080' } })
      .png()
      .toBuffer(),
  );
  const input = {
    assetId: '00000000-0000-4000-8000-000000000001',
    logoAssetId: '00000000-0000-4000-8000-000000000002',
    voiceItemId: '00000000-0000-4000-8000-000000000003',
    voiceVersion: 1,
    presets: ['story', 'feed_square'],
    startSec: 1,
    endSec: 3,
    denoise: true,
    sharpen: true,
    coverAtSec: 0.5,
  };
  const got: string[] = [];
  const sent: { preset: string; name: string; file: string }[] = [];
  const kept = join(dir, 'kept');
  const result = (await HANDLERS['media.video'](input, {
    ...noFiles,
    signal: new AbortController().signal,
    server: 'http://127.0.0.1:9',
    timeoutSec: 600,
    report: () => {},
    downloadTo: async (what, dest) => {
      const id = 'assetId' in what ? what.assetId : 'itemId' in what ? what.itemId : 'workspace';
      got.push(id);
      copyFileSync(id === input.assetId ? src : id === input.logoAssetId ? logo : voice, dest);
      return statSync(dest).size;
    },
    uploadFile: async (preset, name, file) => {
      const copy = `${kept}-${name}`;
      copyFileSync(file, copy);
      sent.push({ preset, name, file: copy });
      return { itemId: `item-${preset}` };
    },
  })) as { outputs: { preset: string; width: number; height: number; durationSec?: number }[] };
  assert.deepEqual(got, [input.assetId, input.logoAssetId, input.voiceItemId]);
  assert.deepEqual(
    sent.map((s) => s.name),
    ['story-1080x1920.mp4', 'feed_square-1080x1080.mp4', 'story-cover.jpg'],
  );
  assert.deepEqual(
    result.outputs.map((o) => [o.preset, o.width, o.height]),
    [
      ['story', 1080, 1920],
      ['feed_square', 1080, 1080],
      ['cover', 1080, 1920],
    ],
  );
  const story = await probeVideo(ff.ffprobe, sent[0]!.file);
  assert.equal(story.width, 1080);
  assert.equal(story.height, 1920);
  assert.ok(story.hasAudio);
  assert.ok(Math.abs(story.durationSec - 2) < 0.2, `cut to 2 s, got ${story.durationSec}`);
  const cover = await sharp(sent[2]!.file).metadata();
  assert.equal(cover.format, 'jpeg');
  assert.equal(cover.width, 1080);

  // A start after the end of the video is refused before any work.
  await assert.rejects(
    HANDLERS['media.video'](
      {
        ...input,
        logoAssetId: null,
        voiceItemId: null,
        voiceVersion: null,
        startSec: 10,
        endSec: null,
      },
      {
        ...noFiles,
        signal: new AbortController().signal,
        server: 'http://127.0.0.1:9',
        timeoutSec: 600,
        report: () => {},
        downloadTo: async (_what, dest) => {
          copyFileSync(src, dest);
          return 1;
        },
      },
    ),
    (e: unknown) => e instanceof JobError && e.code === 'MEDIA_VIDEO_CUT_INVALID',
  );

  // A file that is not a video fails clearly.
  await assert.rejects(
    HANDLERS['media.video'](
      { ...input, logoAssetId: null, voiceItemId: null, voiceVersion: null },
      {
        ...noFiles,
        signal: new AbortController().signal,
        server: 'http://127.0.0.1:9',
        timeoutSec: 600,
        report: () => {},
        downloadTo: async (_what, dest) => {
          writeFileSync(dest, 'không phải video');
          return 1;
        },
      },
    ),
    (e: unknown) => e instanceof JobError && e.code === 'MEDIA_VIDEO_INVALID',
  );
});

test('test runs: steps have no Internet, no capabilities, an unprivileged user and limits', async () => {
  const { runNames, stepArgs, unpackArgs, serviceArgs } = await import('./devtest');
  const { devTestProfileSchema } = await import('@maris/contracts');
  const n = runNames('abc');
  const p = devTestProfileSchema.parse({
    image: 'node:22',
    setup: 'corepack pnpm install',
    steps: [{ name: 'Kiểm thử', command: 'corepack pnpm test' }],
    env: { NODE_ENV: 'test', HOME: '/etc' },
    services: ['postgres'],
  });
  const pair = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
  const step = stepArgs(n, p, 1, 'corepack pnpm test', 'none');
  assert.equal(pair(step, '--network'), 'none');
  assert.ok(step.includes('--read-only') && step.includes('--rm'));
  assert.equal(pair(step, '--cap-drop'), 'ALL');
  assert.equal(pair(step, '--security-opt'), 'no-new-privileges');
  assert.equal(pair(step, '--user'), '65534:65534');
  assert.equal(pair(step, '--memory'), pair(step, '--memory-swap'));
  assert.ok(!step.includes('--privileged') && !step.some((a) => a.includes('docker.sock')));
  // Only the run's own volumes are mounted, never a folder of this machine.
  const mounts = step.filter((_, i) => step[i - 1] === '-v');
  assert.deepEqual(mounts, [`${n.work}:/work`, `${n.home}:/home/runner`]);
  assert.ok(step.includes('NODE_ENV=test'));
  assert.ok(step.includes('HOME=/home/runner') && !step.includes('HOME=/etc'), 'HOME stays on the run volume');
  assert.deepEqual(step.slice(-3), ['node:22', '-c', 'corepack pnpm test']);
  assert.equal(pair(stepArgs(n, p, 1, 'x', 'internal'), '--network'), n.network);
  assert.equal(pair(stepArgs(n, p, 1, 'x', 'internet'), '--network'), 'bridge');
  const unpack = unpackArgs(n, 'node:22');
  assert.equal(pair(unpack, '--network'), 'none');
  assert.equal(pair(unpack, '--cap-drop'), 'ALL');
  const svc = serviceArgs(n, 'postgres');
  assert.equal(pair(svc, '--network'), n.network);
  assert.equal(pair(svc, '--network-alias'), 'postgres');
  assert.ok(!svc.includes('-p') && !svc.includes('--publish'), 'services are not reachable from outside');
});

test('test runs: output is cleaned and fits the result limit, the failing step keeping the most', async () => {
  const { cleanOutput, fitOutputs } = await import('./devtest');
  const { JOB_RESULT_MAX_BYTES } = await import('@maris/contracts');
  assert.equal(cleanOutput('\u001b[31merror\u001b[0m\r\nok\u0007'), 'error\nok');
  const big = (c: string) => `${c.repeat(99_000)}END`;
  const base = { phase: 'step' as const, timedOut: false, skipped: false, durationMs: 1, truncated: false };
  const steps = fitOutputs([
    { ...base, name: 'build', exitCode: 0, output: big('a') },
    { ...base, name: 'test', exitCode: 1, output: big('"\n') },
    { ...base, name: 'lint', exitCode: null, skipped: true, output: '' },
  ]);
  assert.ok(Buffer.byteLength(JSON.stringify({ steps })) < JOB_RESULT_MAX_BYTES);
  assert.ok(steps[1]!.output.endsWith('END') && steps[1]!.truncated, 'keeps the end of the output');
  assert.ok(steps[1]!.output.length > steps[0]!.output.length);
});

test('a test run unpacks the snapshot, runs the steps in Docker and stops at the first failure', async (t) => {
  const { dockerAvailable } = await import('./sandbox');
  if (!(await dockerAvailable())) return t.skip('Docker không chạy trên máy này');
  const { execFileSync } = await import('node:child_process');
  if (!execFileSync('docker', ['images', '-q', 'node:22-alpine']).toString().trim())
    return t.skip('Chưa có ảnh node:22-alpine');
  const { mkdtempSync, writeFileSync, copyFileSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { runDevTest } = await import('./devtest');
  const { devTestProfileSchema } = await import('@maris/contracts');
  const dir = mkdtempSync(join(tmpdir(), 'maris-devtest-'));
  writeFileSync(join(dir, 'a.js'), "console.log('hello from', process.getuid()); require('fs').writeFileSync('out.txt', 'x');\n");
  const tgz = join(tmpdir(), `${Date.now()}-ws.tar.gz`);
  execFileSync('tar', ['-czf', tgz, '-C', dir, '.']);
  const profile = devTestProfileSchema.parse({
    image: 'node:22-alpine',
    setup: null,
    steps: [
      { name: 'chạy', command: 'node a.js && cat out.txt' },
      { name: 'mạng', command: "node -e \"require('http').get('http://example.com',()=>process.exit(0)).on('error',e=>{console.error('NET',e.code);process.exit(3)})\"" },
      { name: 'không chạy', command: 'echo never' },
    ],
    stepMinutes: 1,
  });
  const notes: string[] = [];
  const r = await runDevTest(
    { runId: '00000000-0000-0000-0000-000000000000', profile },
    {
      signal: new AbortController().signal,
      report: (_p, note) => note && notes.push(note),
      downloadWorkspace: async (dest) => {
        copyFileSync(tgz, dest);
        return statSync(dest).size;
      },
      uploadPreview: () => Promise.reject(new Error('không có bản DEMO')),
    },
  );
  const [prep, run, net, skipped] = r.steps;
  assert.equal(prep!.phase, 'services');
  assert.equal(prep!.exitCode, 0, prep!.output);
  assert.equal(run!.exitCode, 0, run!.output);
  assert.match(run!.output, /hello from 65534/);
  assert.equal(net!.exitCode, 3, 'no Internet in a test step');
  assert.match(net!.output, /NET/);
  assert.equal(skipped!.skipped, true);
  // Nothing is left behind.
  const left = execFileSync('docker', ['volume', 'ls', '-q', '--filter', 'name=maris-test-']).toString().trim();
  assert.equal(left, '');
});

test('Build DEMO: the app runs in the sandbox, the browser reaches only the app, as nobody', async () => {
  const { runNames, demoAppArgs, demoShotArgs, readDemoResult, DEMO_HOST } = await import('./devtest');
  const { devTestProfileSchema, DEV_DEMO_BROWSER_IMAGE } = await import('@maris/contracts');
  const n = runNames('d48');
  const p = devTestProfileSchema.parse({
    image: 'node:22',
    steps: [{ name: 'Build', command: 'corepack pnpm build' }],
    demo: { command: 'corepack pnpm start', port: 3000, pages: ['/', '/login', '/'] },
  });
  assert.deepEqual(p.demo!.pages, ['/', '/login'], 'pages are kept once');
  assert.equal(p.demo!.readySeconds, 120);
  const pair = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
  const app = demoAppArgs(n, p, p.demo!);
  assert.ok(app.includes('-d') && !app.includes('--rm'));
  assert.equal(pair(app, '--network'), n.network, 'internal network only');
  assert.equal(pair(app, '--network-alias'), DEMO_HOST);
  assert.ok(app.includes('--read-only') && pair(app, '--cap-drop') === 'ALL' && pair(app, '--user') === '65534:65534');
  assert.ok(app.includes('PORT=3000'));
  assert.ok(!app.includes('-p') && !app.includes('--publish'), 'the app is not reachable from this machine');
  assert.deepEqual(app.slice(-3), ['node:22', '-c', 'corepack pnpm start']);
  const shot = demoShotArgs(n, p.demo!);
  assert.equal(pair(shot, '--network'), n.network);
  assert.equal(pair(shot, '--user'), '65534:65534');
  assert.equal(pair(shot, '--cap-drop'), 'ALL');
  assert.ok(shot.includes('--read-only'));
  assert.deepEqual(shot.filter((_, i) => shot[i - 1] === '-v'), [`${n.shots}:/shots`]);
  assert.ok(shot.includes(DEV_DEMO_BROWSER_IMAGE));
  assert.ok(shot.includes('DEMO_BASE=http://app:3000'));
  // Only pages of the profile are believed, and an error page is not ok.
  const pages = readDemoResult(
    JSON.stringify({ pages: [{ index: 0, page: '/', status: 200, ok: true, error: null }, { index: 1, page: '/login', status: 500, ok: true }, { index: 5, page: '/x', ok: true }] }),
    p.demo!,
  );
  assert.deepEqual(pages.map((x) => [x.page, x.status, x.ok]), [['/', 200, true], ['/login', 500, false]]);
  assert.deepEqual(readDemoResult('not json', p.demo!).map((x) => x.ok), [false, false]);
});

test('Build DEMO starts the built app and sends a screenshot of each page', async (t) => {
  const { dockerAvailable } = await import('./sandbox');
  if (!(await dockerAvailable())) return t.skip('Docker không chạy trên máy này');
  const { execFileSync } = await import('node:child_process');
  const { DEV_DEMO_BROWSER_IMAGE, devTestProfileSchema } = await import('@maris/contracts');
  for (const image of ['node:22-alpine', DEV_DEMO_BROWSER_IMAGE])
    if (!execFileSync('docker', ['images', '-q', image]).toString().trim()) return t.skip(`Chưa có ảnh ${image}`);
  const { mkdtempSync, writeFileSync, copyFileSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { runDevTest } = await import('./devtest');
  const dir = mkdtempSync(join(tmpdir(), 'maris-demo-'));
  writeFileSync(
    join(dir, 'server.js'),
    "require('http').createServer((q, s) => { s.writeHead(q.url === '/broken' ? 500 : 200, { 'content-type': 'text/html' }); s.end('<h1>MARIS DEMO ' + q.url + '</h1>'); }).listen(Number(process.env.PORT), process.env.HOST);\n",
  );
  const tgz = join(tmpdir(), `${Date.now()}-demo.tar.gz`);
  execFileSync('tar', ['-czf', tgz, '-C', dir, '.']);
  const profile = devTestProfileSchema.parse({
    image: 'node:22-alpine',
    steps: [{ name: 'build', command: 'node --check server.js' }],
    stepMinutes: 1,
    demo: { command: 'node server.js', port: 4321, pages: ['/', '/broken'], readySeconds: 30 },
  });
  const sent: { index: number; size: number; png: boolean }[] = [];
  const r = await runDevTest(
    { runId: '00000000-0000-0000-0000-000000000000', profile },
    {
      signal: new AbortController().signal,
      report: () => undefined,
      downloadWorkspace: async (dest) => {
        copyFileSync(tgz, dest);
        return statSync(dest).size;
      },
      uploadPreview: async (index, data) => {
        sent.push({ index, size: data.length, png: data.subarray(1, 4).toString() === 'PNG' });
      },
    },
  );
  const demo = r.steps.at(-1)!;
  assert.equal(demo.phase, 'demo');
  assert.equal(demo.exitCode, 1, 'a page answering 500 fails the DEMO');
  assert.deepEqual(r.demo!.map((x) => [x.page, x.status, x.ok]), [['/', 200, true], ['/broken', 500, false]]);
  assert.deepEqual(sent.map((x) => [x.index, x.png]), [[0, true], [1, true]]);
  assert.ok(sent.every((x) => x.size > 1000));
  const left = execFileSync('docker', ['ps', '-aq', '--filter', 'name=maris-test-']).toString().trim();
  assert.equal(left, '', 'containers are removed');
  assert.equal(execFileSync('docker', ['volume', 'ls', '-q', '--filter', 'name=maris-test-']).toString().trim(), '');
});

test('Media AI runs with no network, read-only, no capabilities, as nobody, models read-only', async () => {
  const { mediaAiArgs } = await import('./media-ai');
  const a = mediaAiArgs('remove_bg', 'x');
  const at = (flag: string) => a[a.indexOf(flag) + 1];
  assert.equal(at('--network'), 'none');
  assert.ok(a.includes('--read-only'));
  assert.equal(at('--cap-drop'), 'ALL');
  assert.equal(at('--security-opt'), 'no-new-privileges');
  assert.equal(at('--user'), '65534:65534');
  assert.match(at('--mount')!, /^type=bind,src=.*image-basic,dst=\/models,readonly$/);
  assert.equal(a[a.length - 1], 'remove_bg');
  assert.throws(() => mediaAiArgs('sh' as never, 'x'));
});

test('a model pack is kept only when every file matches its SHA-256', async (t) => {
  const { createServer } = await import('node:http');
  const { createHash } = await import('node:crypto');
  const { mkdtempSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { MODEL_PACK_INFO } = await import('@maris/contracts');
  const { packReady, pullPack } = await import('./media-ai');
  const body = Buffer.from('mô hình giả '.repeat(1000));
  const srv = createServer((_req, res) => res.end(body));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  t.after(() => srv.close());
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/m.onnx`;
  const saved = MODEL_PACK_INFO['image-basic'].files;
  t.after(() => {
    MODEL_PACK_INFO['image-basic'].files = saved;
  });
  const dir = mkdtempSync(join(tmpdir(), 'maris-models-'));
  process.env.MARIS_MODELS_DIR = dir;
  t.after(() => delete process.env.MARIS_MODELS_DIR);
  const file = { name: 'm.onnx', url, bytes: body.length, license: 'MIT', source: url };
  MODEL_PACK_INFO['image-basic'].files = [{ ...file, sha256: '0'.repeat(64) }];
  await assert.rejects(pullPack('image-basic', () => {}), /SHA-256/);
  assert.equal(existsSync(join(dir, 'image-basic', 'm.onnx')), false);
  assert.equal(existsSync(join(dir, 'image-basic', 'm.onnx.part')), false);
  assert.equal(await packReady('image-basic'), false);
  MODEL_PACK_INFO['image-basic'].files = [{ ...file, sha256: createHash('sha256').update(body).digest('hex') }];
  await pullPack('image-basic', () => {});
  assert.equal(await packReady('image-basic'), true);
});

test('an edit plan runs its steps: background removal, white background, upscale, platform size', async (t) => {
  const { loadSharp } = await import('./image');
  const { runEditPlan } = await import('./edit');
  const { EDIT_RECIPE_INFO, editStepsSchema } = await import('@maris/contracts');
  const sharp = await loadSharp();
  if (!sharp) return t.skip('sharp không có trên máy này');
  const source = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#203040' } })
    .jpeg()
    .toBuffer();
  const ops: string[] = [];
  // Stand-ins for the container: transparent corners, and four times larger.
  const ai = async (op: string, png: Buffer) => {
    ops.push(op);
    const m = await sharp(png).metadata();
    if (op === 'upscale') return sharp(png).resize(m.width! * 4, m.height! * 4).png().toBuffer();
    const w = m.width!;
    const h = m.height!;
    const mask = Buffer.alloc(w * h);
    for (let y = Math.floor(h / 4); y < Math.floor((3 * h) / 4); y++)
      mask.fill(255, y * w + Math.floor(w / 4), y * w + Math.floor((3 * w) / 4));
    return sharp(await sharp(png).removeAlpha().png().toBuffer()).joinChannel(mask, { raw: { width: m.width!, height: m.height!, channels: 1 } }).png().toBuffer();
  };
  const recipe = EDIT_RECIPE_INFO.marketplace_standard;
  const input = { planId: '0'.repeat(8) + '-0000-7000-8000-' + '0'.repeat(12), assetId: '0'.repeat(8) + '-0000-7000-8000-' + '0'.repeat(12), steps: editStepsSchema.parse(recipe.steps), format: recipe.format, preview: false };
  const notes: string[] = [];
  const full = await runEditPlan(sharp, source, input, ai, (_i, label, note) => notes.push(`${label}: ${note}`));
  assert.deepEqual(ops, ['remove_bg', 'upscale']);
  assert.deepEqual([full.width, full.height, full.ext], [1080, 1080, 'jpg']);
  assert.ok(notes.some((n) => n.includes('300×200 → 600×400')));
  // The corner was made transparent, then white.
  const px = await sharp(full.data).extract({ left: 540, top: 300, width: 1, height: 1 }).raw().toBuffer();
  assert.ok(px[0]! > 240 && px[1]! > 240 && px[2]! > 240);

  // The preview is small and skips upscaling.
  ops.length = 0;
  const preview = await runEditPlan(sharp, source, { ...input, preview: true }, ai, () => {});
  assert.deepEqual(ops, ['remove_bg']);
  assert.ok(Math.max(preview.width, preview.height) <= 512);

  // A transparent PNG keeps its alpha channel.
  const png = await runEditPlan(sharp, source, { ...input, steps: editStepsSchema.parse([{ skill: 'img.remove_bg' }]), format: 'png' }, ai, () => {});
  assert.equal((await sharp(png.data).metadata()).hasAlpha, true);

  // SVG is refused before any model runs.
  ops.length = 0;
  await assert.rejects(runEditPlan(sharp, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'), input, ai, () => {}));
  assert.deepEqual(ops, []);
});

test('the Media AI container passes its self test, locked down as for jobs', async (t) => {
  const { dockerAvailable } = await import('./sandbox');
  const { imageReady, mediaAiArgs, MEDIA_AI_IMAGE } = await import('./media-ai');
  if (!(await dockerAvailable()) || !(await imageReady())) {
    assert.ok(!process.env.MARIS_REQUIRE_MEDIA_AI, 'MARIS_REQUIRE_MEDIA_AI: ảnh Media AI phải có');
    return t.skip(`Chưa có Docker hoặc ảnh ${MEDIA_AI_IMAGE}`);
  }
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  process.env.MARIS_MODELS_DIR = mkdtempSync(join(tmpdir(), 'maris-models-'));
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(process.env.MARIS_MODELS_DIR, 'image-basic'));
  const args = mediaAiArgs('remove_bg', `maris-media-ai-test-${process.pid}`);
  args[args.length - 1] = 'selftest';
  delete process.env.MARIS_MODELS_DIR;
  assert.match(execFileSync('docker', args, { encoding: 'utf8', input: '' }), /selftest ok/);
});

test('real models: background removal and upscaling in the Media AI container', async (t) => {
  const { mediaAiReady, runMediaAi } = await import('./media-ai');
  const { loadSharp } = await import('./image');
  const sharp = await loadSharp();
  if (!sharp || !(await mediaAiReady())) {
    assert.ok(!process.env.MARIS_REQUIRE_MEDIA_AI, 'MARIS_REQUIRE_MEDIA_AI: Media AI phải sẵn sàng');
    return t.skip('Chưa cài Media AI (media-ai setup) trên máy này');
  }
  // A light square on a dark background.
  const src = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#101418' } })
    .composite([{ input: { create: { width: 60, height: 60, channels: 3, background: '#f0e0c0' } }, left: 50, top: 30 }])
    .png()
    .toBuffer();
  const signal = new AbortController().signal;
  const cut = await runMediaAi('remove_bg', src, signal, 300_000);
  const m = await sharp(cut).metadata();
  assert.deepEqual([m.width, m.height, m.hasAlpha], [160, 120, true]);
  const alpha = await sharp(cut).extractChannel(3).raw().toBuffer();
  assert.ok(alpha[60 * 160 + 80]! > alpha[5 * 160 + 5]!, 'the subject is more opaque than the corner');
  const big = await runMediaAi('upscale', src, signal, 300_000);
  const b = await sharp(big).metadata();
  assert.deepEqual([b.width, b.height], [640, 480]);
});

test('speech runs in Media AI with the speech pack and only a known language', async () => {
  const { mediaAiArgs } = await import('./media-ai');
  const a = mediaAiArgs('transcribe', 'x', 'vi');
  assert.match(a[a.indexOf('--mount') + 1]!, /^type=bind,src=.*speech,dst=\/models,readonly$/);
  assert.equal(a[a.indexOf('--network') + 1], 'none');
  assert.deepEqual(a.slice(-2), ['transcribe', 'vi']);
  assert.deepEqual(mediaAiArgs('transcribe', 'x').slice(-2), ['transcribe', 'auto']);
  assert.throws(() => mediaAiArgs('transcribe', 'x', 'vi; rm' as never));
  assert.equal(mediaAiArgs('remove_bg', 'x', 'vi').at(-1), 'remove_bg');
});

test('subtitles: the filter scales to the frame and sits at the bottom or the top', async () => {
  const { subtitleFilter, videoArgs } = await import('./video');
  const wide = subtitleFilter({ size: 'medium', position: 'bottom' }, 1920, 1080);
  assert.match(
    wide,
    /^subtitles=subtitles\.srt:charenc=UTF-8:force_style='.*FontSize=18,.*Alignment=2,/,
  );
  const tall = subtitleFilter({ size: 'medium', position: 'top' }, 1080, 1920);
  assert.match(tall, /FontSize=10,.*Alignment=8/);
  assert.match(subtitleFilter({ size: 'large', position: 'middle' }, 1920, 1080), /Alignment=5,/);
  const input = {
    assetId: '00000000-0000-4000-8000-000000000001',
    logoAssetId: null,
    voiceItemId: null,
    voiceVersion: null,
    voiceMix: 'mix' as const,
    originalVolume: 0.25,
    folderId: null,
    presets: ['story' as const],
    fit: 'cover' as const,
    background: '#000000',
    logo: { position: 'top-right' as const, sizePct: 15, marginPct: 3, opacity: 1 },
    startSec: 0,
    endSec: null,
    denoise: false,
    sharpen: false,
    quality: 'standard' as const,
    coverAtSec: null,
    subtitleId: '00000000-0000-4000-8000-000000000009',
    subtitleStyle: { size: 'large' as const, position: 'bottom' as const },
    covers: [],
    cutSilence: false,
    stabilize: false,
    color: 'none' as const,
    reframe: false,
    musicAssetId: null,
    musicVolume: 0.2,
    duckMusic: true,
  };
  const probe = { durationSec: 4, width: 640, height: 360, hasAudio: false };
  const plan = videoArgs({
    source: 's',
    logo: null,
    voice: null,
    subtitles: true,
    out: 'o',
    preset: 'story',
    probe,
    cut: { start: 0, length: 4 },
    input,
  });
  const graph = plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  assert.match(
    graph,
    /crop=1080:1920,setsar=1,subtitles=subtitles\.srt:.*FontSize=14,.*,format=yuv420p\[v\]$/,
  );
  const none = videoArgs({
    source: 's',
    logo: null,
    voice: null,
    out: 'o',
    preset: 'story',
    probe,
    cut: { start: 0, length: 4 },
    input,
  });
  assert.doesNotMatch(none.args.join(' '), /subtitles=/);
});

test('subtitles are printed on the video, and speech is taken as 16 kHz mono WAV', async (t) => {
  const { findFfmpeg, probeSound, runFfmpeg, speechArgs, videoArgs, SUBTITLE_FILE } =
    await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { toSrt, shiftCues } = await import('@maris/contracts');
  const { loadSharp } = await import('./image');
  const sharp = (await loadSharp())!;
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-subs-test-'));
  const src = join(dir, 'src.mp4');
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x404040:size=640x360:rate=25:duration=4',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=4',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    src,
  ]);
  // A cue from 2 s to 6 s of the source; the cut starts at 1 s, so it shows from 1 s to 3 s.
  const cues = shiftCues([{ start: 2, end: 6, text: 'XIN CHÀO MARIS ĐÂY LÀ PHỤ ĐỀ' }], 1, 3);
  assert.deepEqual(cues, [{ start: 1, end: 3, text: 'XIN CHÀO MARIS ĐÂY LÀ PHỤ ĐỀ' }]);
  writeFileSync(join(dir, SUBTITLE_FILE), toSrt(cues), 'utf8');
  const probe = { durationSec: 4, width: 640, height: 360, hasAudio: true };
  const input = {
    assetId: '00000000-0000-4000-8000-000000000001',
    logoAssetId: null,
    voiceItemId: null,
    voiceVersion: null,
    voiceMix: 'mix' as const,
    originalVolume: 0.25,
    folderId: null,
    presets: ['original' as const],
    fit: 'cover' as const,
    background: '#000000',
    logo: { position: 'top-right' as const, sizePct: 15, marginPct: 3, opacity: 1 },
    startSec: 1,
    endSec: null,
    denoise: false,
    sharpen: false,
    quality: 'standard' as const,
    coverAtSec: null,
    subtitleId: '00000000-0000-4000-8000-000000000009',
    subtitleStyle: { size: 'large' as const, position: 'bottom' as const },
    covers: [],
    cutSilence: false,
    stabilize: false,
    color: 'none' as const,
    reframe: false,
    musicAssetId: null,
    musicVolume: 0.2,
    duckMusic: true,
  };
  const bottomBrightness = async (video: string, at: number) => {
    const png = execFileSync(ff.ffmpeg, [
      '-v',
      'error',
      '-ss',
      String(at),
      '-i',
      video,
      '-frames:v',
      '1',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      '-',
    ]);
    const { data, info } = await sharp(png)
      .extract({ left: 0, top: 270, width: 640, height: 90 })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return data.reduce((n, v) => n + (v > 200 ? 1 : 0), 0) / (info.width * info.height);
  };
  for (const subtitles of [true, false]) {
    const out = join(dir, `out-${subtitles}.mp4`);
    const plan = videoArgs({
      source: src,
      logo: null,
      voice: null,
      subtitles,
      out,
      preset: 'original',
      probe,
      cut: { start: 1, length: 3 },
      input,
    });
    await runFfmpeg(ff.ffmpeg, plan.args, { signal: new AbortController().signal, cwd: dir });
    const lit = await bottomBrightness(out, 2);
    if (subtitles) assert.ok(lit > 0.01, `white text at the bottom (${lit})`);
    else assert.ok(lit < 0.001, `no text without subtitles (${lit})`);
    if (subtitles)
      assert.ok((await bottomBrightness(out, 0.3)) < 0.001, 'nothing before the cue starts');
  }

  const wav = join(dir, 'speech.wav');
  await runFfmpeg(ff.ffmpeg, speechArgs(src, wav, 3), { signal: new AbortController().signal });
  const head = readFileSync(wav);
  assert.equal(head.toString('latin1', 0, 4), 'RIFF');
  assert.equal(head.readUInt16LE(22), 1, 'one channel');
  assert.equal(head.readUInt32LE(24), 16000, '16 kHz');
  assert.equal(head.readUInt16LE(34), 16, '16 bit');
  const sound = await probeSound(ff.ffprobe, wav);
  assert.ok(Math.abs(sound.durationSec - 3) < 0.1 && sound.hasAudio);
});

test('covers: an area in percent of the frame is blurred or filled before scaling', async () => {
  const { coverFilters } = await import('./video');
  assert.equal(coverFilters([], 640, 360), null);
  const c = coverFilters(
    [
      { x: 0, y: 75, w: 100, h: 25, mode: 'color', color: '#112233' },
      { x: 10.3, y: 10, w: 20, h: 10, mode: 'blur', color: '#000000' },
    ],
    640,
    360,
  )!;
  assert.equal(c.label, 'cv1');
  assert.equal(c.graph[0], '[0:v]drawbox=x=0:y=270:w=640:h=90:color=0x112233@1:t=fill[cv0]');
  assert.deepEqual(c.graph.slice(1), [
    '[cv0]split[cvb1][cva1]',
    '[cva1]crop=128:36:64:36,boxblur=8:3:4:3[cvz1]',
    '[cvb1][cvz1]overlay=64:36[cv1]',
  ]);
  // A tiny area still gets a valid blur.
  assert.match(
    coverFilters([{ x: 99, y: 99, w: 1, h: 1, mode: 'blur', color: '#000000' }], 640, 360)!
      .graph[1]!,
    /crop=8:8:.*boxblur=1:3:1:3/,
  );
});

test('old text is erased and filled in from around it, the AI picks the cleanest way (Sprint 102)', async (t) => {
  const { coverFilters, surroundBusy, findFfmpeg } = await import('./video');
  const { coversFromTextAreas, jobFeatures, jobInputFor, COVER_ERASE_BUSY_MAX } = await import(
    '@maris/contracts'
  );
  // The filter: delogo over the area grown by 0.6 of its height, a pixel inside the frame.
  const g = coverFilters([{ x: 25, y: 50, w: 50, h: 10, mode: 'erase', color: '#000000', toSec: 2 }], 640, 360)!;
  assert.deepEqual(g.graph, ["[0:v]delogo=x=138:y=158:w=364:h=80:enable='between(t,0.000,2.000)'[cv0]"]);
  const edge = coverFilters([{ x: 0, y: 90, w: 100, h: 10, mode: 'erase', color: '#000000' }], 640, 360)!;
  assert.equal(edge.graph[0], '[0:v]delogo=x=1:y=302:w=638:h=57[cv0]');
  // A plain surround is erased, a busy one gets a band of its colour.
  const found = coversFromTextAreas({
    frames: 24,
    areas: [
      { x: 10, y: 80, w: 80, h: 4, share: 1, color: '#101010', busy: 30 },
      { x: 10, y: 60, w: 80, h: 6, share: 0.1, color: '#202020', busy: COVER_ERASE_BUSY_MAX + 1 },
      { x: 10, y: 10, w: 30, h: 4, share: 1, busy: 2 },
      { x: 50, y: 10, w: 30, h: 4, share: 1, color: '#303030' },
    ],
  });
  assert.deepEqual(
    found.map((c) => [c.mode, c.color]),
    [['erase', '#101010'], ['color', '#202020'], ['erase', '#000000'], ['color', '#303030']],
  );
  // Only a worker that knows how gets a job with an erased area; nothing is taken out for others.
  assert.deepEqual(jobFeatures('media.video', { covers: [found[0]] }), ['media.video.covers', 'media.cover_erase']);
  assert.deepEqual(jobFeatures('media.video', { covers: [found[1]] }), ['media.video.covers']);
  assert.ok(jobFeatures('media.assemble', { clips: [{ covers: [found[0]] }] }).includes('media.cover_erase'));
  assert.deepEqual(jobInputFor('media.video', { covers: [found[0]] }, ['media.video.covers', 'media.cover_erase']), {
    covers: [found[0]],
  });
  // The spread of brightness around an area, in the frames its text shows.
  const W = 40;
  const H = 40;
  const frames = Buffer.alloc(W * H * 3 * 2, 100);
  for (let i = W * H * 3; i < frames.length; i += 6) frames[i] = frames[i + 1] = frames[i + 2] = 250;
  const area = { x: 25, y: 40, w: 50, h: 20 };
  assert.equal(surroundBusy(frames, { width: W, height: H }, 2, { ...area, first: 0, last: 0 }), 0);
  assert.ok(surroundBusy(frames, { width: W, height: H }, 2, { ...area, first: 1, last: 1 })! > 60);

  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { execFileSync } = await import('node:child_process');
  // A grey picture with a white block of "text" in the middle: erased, the area is grey again.
  const raw = execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x404040:size=640x360:rate=25:duration=1,drawbox=x=200:y=170:w=240:h=20:color=white:t=fill',
    '-filter_complex',
    `[0:v]${g.graph[0]!.slice('[0:v]'.length, g.graph[0]!.lastIndexOf('['))}`,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    '-',
  ]);
  let worst = 0;
  for (let y = 170; y < 190; y++)
    for (let x = 200; x < 440; x++) worst = Math.max(worst, Math.abs(raw[y * 640 + x]! - 0x40));
  assert.ok(worst < 12, `the text is gone (${worst})`);
});

test('old text is erased line by line, just where and while each line shows (Sprint 104)', async (t) => {
  const { coverFilters, findFfmpeg } = await import('./video');
  const { coversFromTextAreas, jobInputFor, textPieceSeconds } = await import('@maris/contracts');
  // Frames 2 a second (10 s, 20 frames): a line seen in frames 4–7 shows between the frame
  // before and the frame after; from the start or to the end, no time is given.
  assert.deepEqual(textPieceSeconds(4, 7, 20, 10), { fromSec: 1.5, toSec: 4 });
  assert.deepEqual(textPieceSeconds(0, 19, 20, 10), {});
  // The area holds the longest line; each piece holds one line, and only erasing uses them.
  const pieces = [
    { x: 10, y: 80, w: 80, h: 4, first: 0, last: 3, toSec: 2 },
    { x: 40, y: 80.1, w: 20, h: 3.9, first: 4, last: 7, fromSec: 1.5, toSec: 4 },
  ];
  const [erased, banded] = coversFromTextAreas({
    frames: 20,
    areas: [
      { x: 10, y: 80, w: 80, h: 4, share: 1, color: '#101010', busy: 10, pieces },
      { x: 10, y: 20, w: 80, h: 4, share: 1, color: '#202020', busy: 90, pieces },
    ],
  });
  assert.deepEqual(erased!.pieces, [
    { x: 10, y: 80, w: 80, h: 4, toSec: 2 },
    { x: 40, y: 80.1, w: 20, h: 3.9, fromSec: 1.5, toSec: 4 },
  ]);
  assert.equal(banded!.mode, 'color');
  // Each piece is erased on its own, from its own time, with a smaller margin (0.3 of its height).
  const g = coverFilters([erased!], 640, 360)!;
  assert.deepEqual(g.graph, [
    "[0:v]delogo=x=60:y=284:w=520:h=22:enable='between(t,0.000,2.000)'[cv0]",
    "[cv0]delogo=x=252:y=284:w=136:h=22:enable='between(t,1.500,4.000)'[cv1]",
  ]);
  // A band does not use the pieces: it is a background for the new subtitles.
  assert.equal(coverFilters([banded!], 640, 360)!.graph.length, 1);
  // A worker from before is not shown the pieces, and erases the whole area as it did.
  const video = { covers: [erased] };
  assert.deepEqual(jobInputFor('media.video', video, ['media.video.covers', 'media.cover_erase']), {
    covers: [{ ...erased, pieces: undefined }].map(({ pieces: _p, ...c }) => c),
  });
  assert.deepEqual(jobInputFor('media.video', video, ['media.video.covers', 'media.cover_erase', 'media.cover_pieces']), video);
  const assembly = jobInputFor('media.assemble', { clips: [{ covers: [erased] }] }, [
    'media.assemble.covers',
    'media.assemble.subtitles',
  ]) as { clips: { covers: Record<string, unknown>[] }[] };
  assert.ok(!('pieces' in assembly.clips[0]!.covers[0]!));

  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { execFileSync } = await import('node:child_process');
  // A long white line for 1 s, then a short one: each is erased; the short line's patch is small,
  // so the picture beside it (a lighter grey on the right) is left alone then.
  const lines = execFileSync(ff.ffmpeg, [
    '-v', 'error', '-f', 'lavfi', '-i',
    'color=c=0x404040:size=640x360:rate=10:duration=2,drawbox=x=560:y=0:w=80:h=360:color=0x808080:t=fill,' +
      "drawbox=x=70:y=290:w=500:h=10:color=white:t=fill:enable='lt(t,1)'," +
      "drawbox=x=262:y=290:w=116:h=10:color=white:t=fill:enable='gte(t,1)'",
    '-filter_complex',
    `[0:v]${coverFilters([{ ...erased!, pieces: [{ ...erased!.pieces![0]!, toSec: 1 }, { ...erased!.pieces![1]!, fromSec: 1, toSec: undefined }] }], 640, 360)!.graph.join(';').slice('[0:v]'.length).replace(/\[cv1\]$/, '')}`,
    '-f', 'rawvideo', '-pix_fmt', 'gray', '-',
  ], { maxBuffer: 64 * 1024 * 1024 });
  const at = (frame: number, x: number, y: number) => lines[frame * 640 * 360 + y * 640 + x]!;
  let worst = 0;
  for (const frame of [3, 15])
    for (let x = 262; x < 378; x++) worst = Math.max(worst, Math.abs(at(frame, x, 295) - 0x40));
  assert.ok(worst < 12, `both lines are gone (${worst})`);
  assert.ok(Math.abs(at(3, 100, 295) - 0x40) < 12, 'the long line is gone');
  assert.ok(Math.abs(at(15, 580, 295) - 0x80) < 4, 'beside the short line, the picture is as it was');
});

test('covers hide old text printed in the video (FFmpeg)', async (t) => {
  const { findFfmpeg, runFfmpeg, videoArgs } = await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { loadSharp } = await import('./image');
  const sharp = (await loadSharp())!;
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-cover-test-'));
  const src = join(dir, 'src.mp4');
  // A grey picture with a white grid ("old subtitles") in its bottom quarter.
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x404040:size=640x360:rate=25:duration=2,drawgrid=x=0:y=270:w=6:h=6:t=2:c=white,drawbox=x=0:y=0:w=640:h=270:color=0x404040@1:t=fill',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    src,
  ]);
  const probe = { durationSec: 2, width: 640, height: 360, hasAudio: false };
  const bright = async (video: string) => {
    const png = execFileSync(ff.ffmpeg, [
      '-v',
      'error',
      '-ss',
      '1',
      '-i',
      video,
      '-frames:v',
      '1',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      '-',
    ]);
    const { data, info } = await sharp(png)
      .extract({ left: 20, top: 280, width: 600, height: 70 })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return data.reduce((n, v) => n + (v > 180 ? 1 : 0), 0) / (info.width * info.height);
  };
  const base = {
    assetId: '00000000-0000-4000-8000-000000000001',
    logoAssetId: null,
    voiceItemId: null,
    voiceVersion: null,
    voiceMix: 'mix' as const,
    originalVolume: 0.25,
    folderId: null,
    presets: ['original' as const],
    fit: 'cover' as const,
    background: '#000000',
    logo: { position: 'top-right' as const, sizePct: 15, marginPct: 3, opacity: 1 },
    startSec: 0,
    endSec: null,
    denoise: false,
    sharpen: false,
    quality: 'standard' as const,
    coverAtSec: null,
    subtitleId: null,
    subtitleStyle: { size: 'medium' as const, position: 'bottom' as const },
    cutSilence: false,
    stabilize: false,
    color: 'none' as const,
    reframe: false,
    musicAssetId: null,
    musicVolume: 0.2,
    duckMusic: true,
  };
  const area = { x: 0, y: 75, w: 100, h: 25 };
  const results: Record<string, number> = {};
  for (const [name, covers] of [
    ['none', []],
    ['color', [{ ...area, mode: 'color' as const, color: '#000000' }]],
    ['blur', [{ ...area, mode: 'blur' as const, color: '#000000' }]],
  ] as const) {
    const out = join(dir, `${name}.mp4`);
    const plan = videoArgs({
      source: src,
      logo: null,
      voice: null,
      out,
      preset: 'original',
      probe,
      cut: { start: 0, length: 2 },
      input: { ...base, covers: [...covers] },
    });
    await runFfmpeg(ff.ffmpeg, plan.args, { signal: new AbortController().signal });
    results[name] = await bright(out);
  }
  assert.ok(results.none! > 0.2, `the old text is there (${results.none})`);
  assert.ok(results.color! < 0.001, `filled (${results.color})`);
  assert.ok(results.blur! < 0.02, `blurred (${results.blur})`);
});

test('real models: speech becomes timed text in the Media AI container', async (t) => {
  const { mediaAiReady } = await import('./media-ai');
  const { findFfmpeg } = await import('./video');
  const ff = await findFfmpeg();
  const { execFileSync } = await import('node:child_process');
  let espeak = false;
  try {
    execFileSync('espeak-ng', ['--version']);
    espeak = true;
  } catch {
    /* not installed */
  }
  if (!ff || !espeak || !(await mediaAiReady('speech'))) {
    assert.ok(
      !process.env.MARIS_REQUIRE_MEDIA_AI,
      'MARIS_REQUIRE_MEDIA_AI: Media AI speech, FFmpeg and espeak-ng phải có',
    );
    return t.skip('Chưa cài Media AI (gói speech), FFmpeg hoặc espeak-ng trên máy này');
  }
  const { HANDLERS, capabilities } = await import('./jobs');
  assert.ok((await capabilities({ allowCode: false })).includes('media.transcribe'));
  const { mkdtempSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-speech-test-'));
  const wav = join(dir, 'said.wav');
  execFileSync('espeak-ng', [
    '-v',
    'en-us',
    '-s',
    '140',
    '-w',
    wav,
    'Hello. This is a test of the subtitle system. Thank you for watching.',
  ]);
  const src = join(dir, 'said.mp4');
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:size=320x180:rate=25',
    '-i',
    wav,
    '-shortest',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    src,
  ]);
  const got: { sent: { language: string; segments: { start: number; end: number; text: string }[] } | null } = {
    sent: null,
  };
  const notes: string[] = [];
  const result = (await HANDLERS['media.transcribe'](
    {
      subtitleId: '00000000-0000-4000-8000-000000000001',
      assetId: '00000000-0000-4000-8000-000000000002',
      language: 'auto',
    },
    {
      ...noFiles,
      signal: new AbortController().signal,
      server: '',
      timeoutSec: 900,
      report: (_p, note) => void (note && notes.push(note)),
      downloadTo: async (_what, dest) => {
        copyFileSync(src, dest);
        return 1;
      },
      sendTranscript: async (r) => {
        got.sent = r as (typeof got)['sent'];
        return { cues: (r.segments ?? []).length };
      },
    },
  )) as { language: string; cues: number };
  const sent = got.sent;
  assert.ok(sent, 'the transcript is sent');
  const text = sent.segments
    .map((s) => s.text)
    .join(' ')
    .toLowerCase();
  assert.equal(result.language, 'en');
  assert.match(text, /test/);
  assert.match(text, /subtitle/);
  assert.ok(sent.segments.every((s) => s.end > s.start && s.start >= 0));
});

test('features: a job names what it needs, and an older worker gets no field it would refuse', async () => {
  const { jobFeatures, jobInputFor } = await import('@maris/contracts');
  const plain = { assetId: 'a', presets: ['story'], covers: [], subtitleStyle: { position: 'bottom' } };
  const sub = { ...plain, subtitleId: 's' };
  const band = { x: 0, y: 78, w: 100, h: 16, mode: 'blur', color: '#000000' };
  assert.deepEqual(jobFeatures('media.video', plain), []);
  assert.deepEqual(jobFeatures('media.video', sub), ['media.video.subtitles']);
  assert.deepEqual(jobFeatures('media.video', { ...plain, covers: [band] }), ['media.video.covers']);
  assert.deepEqual(
    jobFeatures('media.video', { ...sub, subtitleStyle: { position: 'middle' } }),
    ['media.video.subtitles', 'media.video.covers'],
  );
  assert.deepEqual(jobFeatures('media.image', sub), []);
  // Before subtitles and covers existed: neither field is handed over.
  assert.deepEqual(jobInputFor('media.video', plain, ['media.video']), {
    assetId: 'a',
    presets: ['story'],
  });
  // With subtitles but before covers: the subtitle stays, `covers` goes.
  assert.deepEqual(jobInputFor('media.video', sub, ['media.video', 'media.video.subtitles']), {
    assetId: 'a',
    presets: ['story'],
    subtitleId: 's',
    subtitleStyle: { position: 'bottom' },
  });
  const all = ['media.video', 'media.video.subtitles', 'media.video.covers'];
  assert.deepEqual(jobInputFor('media.video', { ...sub, covers: [band] }, all), {
    ...sub,
    covers: [band],
  });
});

test('text search: frames sized for the detector, found areas become covers, subtitles sit on them', async () => {
  const { textFrameSize, textFrameArgs, coverMidPct, subtitleFilter } = await import('./video');
  const { mediaAiArgs } = await import('./media-ai');
  const { VIDEO_COVERS_MAX, coversFromTextAreas, jobFeatures, workerJobInputSchemas } = await import(
    '@maris/contracts'
  );
  assert.deepEqual(textFrameSize({ width: 1080, height: 1920 }, 960), { width: 544, height: 960 });
  assert.deepEqual(textFrameSize({ width: 1920, height: 1080 }, 960), { width: 960, height: 544 });
  assert.deepEqual(textFrameSize({ width: 4000, height: 40 }, 960), { width: 960, height: 32 });
  const fa = textFrameArgs('s.mp4', { width: 544, height: 960 }, 12, 24);
  assert.equal(
    fa[fa.indexOf('-vf') + 1],
    "select='isnan(prev_selected_t)+gt(floor(t/0.500000),floor(prev_selected_t/0.500000))',scale=544:960",
  );
  assert.equal(fa[fa.indexOf('-fps_mode') + 1], 'passthrough');
  assert.equal(fa[fa.indexOf('-frames:v') + 1], '24');

  const a = mediaAiArgs('find_text', 'x', undefined, { width: 544, height: 960 });
  assert.match(a[a.indexOf('--mount') + 1]!, /^type=bind,src=.*text,dst=\/models,readonly$/);
  assert.equal(a[a.indexOf('--network') + 1], 'none');
  assert.deepEqual(a.slice(-3), ['find_text', '544', '960']);
  assert.throws(() => mediaAiArgs('find_text', 'x'));
  assert.throws(() => mediaAiArgs('find_text', 'x', undefined, { width: 5440, height: 960 }));

  // Areas the search returns are kept inside the frame, blurred, `VIDEO_COVERS_MAX` at most (12
  // since Sprint 111, was 4); one too narrow to cover is left out.
  const covers = coversFromTextAreas({
    frames: 24,
    areas: [
      { x: 21.1, y: 78.2, w: 59.3, h: 8.6, share: 0.75 },
      { x: 90, y: 95, w: 20, h: 9, share: 1 },
      { x: 5, y: 5, w: 0.4, h: 3, share: 1 },
      { x: 1, y: 1, w: 10, h: 5, share: 0.5 },
      { x: 50, y: 1, w: 10, h: 5, share: 0.5 },
      { x: 70, y: 1, w: 10, h: 5, share: 0.5 },
    ],
  });
  assert.equal(covers.length, 5);
  const many = Array.from({ length: VIDEO_COVERS_MAX + 2 }, (_, i) => ({ x: 1, y: i * 5, w: 10, h: 4, share: 1 }));
  assert.equal(coversFromTextAreas({ frames: 24, areas: many }).length, VIDEO_COVERS_MAX);
  assert.deepEqual(covers[0], { x: 21.1, y: 78.2, w: 59.3, h: 8.6, mode: 'blur', color: '#000000' });
  assert.deepEqual(covers[1], { x: 90, y: 95, w: 10, h: 5, mode: 'blur', color: '#000000' });

  // The middle of the largest covered area, where it lands in each output.
  const band = { x: 10, y: 70, w: 80, h: 10, mode: 'blur' as const, color: '#000000' };
  const small = { x: 0, y: 0, w: 10, h: 5, mode: 'blur' as const, color: '#000000' };
  const tall = { width: 1080, height: 1920 };
  const at = (fit: 'cover' | 'contain', preset: 'original' | 'story' | 'feed_square', W: number, H: number) =>
    coverMidPct({ covers: [small, band], fit }, preset, tall, W, H);
  assert.equal(at('cover', 'original', 1080, 1920), 75);
  assert.equal(at('cover', 'story', 1080, 1920), 75);
  // Square, cropped to fill: the picture is 1080 x 1920, its middle 1080 rows are kept.
  assert.ok(Math.abs(at('cover', 'feed_square', 1080, 1080)! - ((0.75 * 1920 - 420) / 1080) * 100) < 0.01);
  // Square, whole picture: the frame's height is kept, so the place is the same.
  assert.equal(at('contain', 'feed_square', 1080, 1080), 75);
  assert.equal(
    coverMidPct({ covers: [{ ...band, y: 2, h: 6 }], fit: 'cover' }, 'feed_square', tall, 1080, 1080),
    null,
    'an area cut away by the frame gives no place',
  );
  assert.equal(coverMidPct({ covers: [], fit: 'cover' }, 'story', tall, 1080, 1920), null);

  const on = subtitleFilter({ size: 'medium', position: 'cover' }, 1920, 1080, 75);
  assert.match(on, /Alignment=2,MarginV=61'$/);
  assert.match(subtitleFilter({ size: 'medium', position: 'cover' }, 1920, 1080, null), /MarginV=16'$/);
  assert.match(subtitleFilter({ size: 'medium', position: 'cover' }, 1920, 1080, 99.9), /MarginV=4'$/);

  // A job that puts subtitles on a covered area needs an area, and a worker that knows how.
  const job = {
    assetId: '00000000-0000-4000-8000-000000000001',
    presets: ['story'],
    subtitleId: '00000000-0000-4000-8000-000000000009',
    subtitleStyle: { size: 'medium', position: 'cover' },
  };
  assert.equal(workerJobInputSchemas['media.video'].safeParse(job).success, false);
  assert.equal(workerJobInputSchemas['media.video'].safeParse({ ...job, covers: [band] }).success, true);
  assert.deepEqual(jobFeatures('media.video', { ...job, covers: [band] }), [
    'media.video.subtitles',
    'media.video.covers',
    'media.video.subtitle_on_cover',
  ]);
});

test('a found area is filled with the colour around it and each subtitle line is sized to fit it', async () => {
  const { surroundColor, subtitlesOnCover, coverSpot, videoArgs, lineWidth } = await import(
    './video'
  );
  // Capitals and wide scripts take more room than small letters; accents take none.
  assert.ok(lineWidth('PHỤ ĐỀ') > lineWidth('phụ đề') && lineWidth('phụ đề') === lineWidth('phu de'));
  assert.equal(lineWidth('你好'), 2);
  const { coversFromTextAreas } = await import('@maris/contracts');

  // Two frames 40 x 20: orange everywhere, white letters inside the area, one odd pixel beside it.
  const W = 40;
  const H = 20;
  const frames = Buffer.alloc(W * H * 3 * 2);
  for (let i = 0; i < frames.length; i += 3) frames.set([240, 120, 16], i);
  const area = { x: 25, y: 40, w: 50, h: 20 };
  for (let f = 0; f < 2; f++)
    for (let y = 8; y < 12; y++)
      for (let x = 10; x < 30; x++) frames.set([255, 255, 255], f * W * H * 3 + (y * W + x) * 3);
  frames.set([0, 0, 0], (7 * W + 9) * 3);
  assert.equal(surroundColor(frames, { width: W, height: H }, 2, area), '#f07810');
  assert.equal(
    surroundColor(frames, { width: W, height: H }, 2, { x: 0, y: 0, w: 100, h: 100 }),
    null,
    'an area that fills the frame has nothing around it',
  );

  const covers = coversFromTextAreas({
    frames: 24,
    areas: [
      { ...area, share: 1, color: '#F07810' },
      { x: 1, y: 1, w: 10, h: 5, share: 0.5 },
    ],
  });
  assert.deepEqual(covers[0], { ...area, mode: 'color', color: '#f07810' });
  assert.equal(covers[1]!.mode, 'blur');

  // 1920 x 1080, medium: the usual size is 18 units of 288, 67.5 px. Each line gets its own size.
  const style = { size: 'medium' as const, position: 'cover' as const };
  const ass = subtitlesOnCover(
    [
      { start: 0.3, end: 3.8, text: 'Xin chào' },
      { start: 4, end: 3661.25, text: 'Dòng này dài hơn hẳn dòng chữ cũ ở trong video {\\an8}' },
      { start: 5, end: 6, text: '<i>Hai dòng</i>\nở đây' },
      { start: 6, end: 7, text: 'Một dòng dài tới mức không thể nào nằm gọn trong vùng che nhỏ như thế này được đâu' },
    ],
    style,
    1920,
    1080,
    { mid: 75, midX: 40, w: 50, h: 10 },
  );
  assert.match(ass, /^PlayResX: 1920$/m);
  assert.match(ass, /^PlayResY: 1080$/m);
  assert.match(ass, /^Style: Default,Arial,68,/m);
  const said = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
  // A short line keeps the usual size, centred on the area.
  assert.equal(
    said[0],
    'Dialogue: 0,0:00:00.30,0:00:03.80,Default,,0,0,0,,{\\pos(768,810)\\fs68\\bord6.1}Xin chào',
  );
  // The line is too long for the area in one row: in two rows its letters are larger (Sprint 96),
  // and fully inside the area (Sprint 97). Braces and backslashes cannot act as codes.
  assert.equal(
    said[1],
    'Dialogue: 0,0:00:04.00,1:01:01.25,Default,,0,0,0,,{\\pos(768,810)\\fs38\\bord3.4}Dòng này dài hơn hẳn dòng\\Nchữ cũ ở trong video (/an8)',
  );
  // Two short lines would share the area's height (108 px) at 46 px: in one row, which fits the
  // area's width, they are as large as usual (Sprint 96). SRT markup is dropped.
  assert.match(said[2]!, /\\fs68\\bord6\.1\}Hai dòng ở đây$/);
  // A line far too long for the area is wrapped in two rows, broken before a word that starts a
  // phrase ("trong") rather than inside "nằm gọn" (Sprint 97).
  assert.match(said[3]!, /\\fs38\\bord3\.4\}Một dòng dài tới mức không thể nào nằm gọn\\Ntrong vùng che/);

  // The area in each output: a 1080 x 1920 picture cropped to a square keeps the area's width and
  // makes it taller in percent of the frame.
  const band = { x: 10, y: 45, w: 80, h: 10, mode: 'color' as const, color: '#f07810' };
  const tall = { width: 1080, height: 1920 };
  assert.deepEqual(coverSpot({ covers: [band], fit: 'cover' }, 'story', tall, 1080, 1920), {
    mid: 50,
    midX: 50,
    w: 80,
    h: 10,
  });
  const sq = coverSpot({ covers: [band], fit: 'cover' }, 'feed_square', tall, 1080, 1080)!;
  assert.ok(Math.abs(sq.w - 80) < 0.01 && Math.abs(sq.h - (192 / 1080) * 100) < 0.01);
  const padded = coverSpot({ covers: [band], fit: 'contain' }, 'feed_square', tall, 1080, 1080)!;
  assert.ok(Math.abs(padded.w - 45) < 0.01 && Math.abs(padded.h - 10) < 0.01);
  // A wide picture cropped to a tall frame: only the part of the area inside the frame counts.
  const side = coverSpot(
    { covers: [{ ...band, x: 0, w: 50 }], fit: 'cover' },
    'story',
    { width: 1920, height: 1080 },
    1080,
    1920,
  )!;
  // The picture is 3413 px wide in the frame and starts 1167 px left of it: 540 px of the area show.
  assert.ok(Math.abs(side.w - 50) < 0.1 && Math.abs(side.midX - 25) < 0.1, JSON.stringify(side));

  const { workerJobInputSchemas } = await import('@maris/contracts');
  const input = workerJobInputSchemas['media.video'].parse({
    assetId: '00000000-0000-4000-8000-000000000001',
    presets: ['story'],
    subtitleId: '00000000-0000-4000-8000-000000000009',
    subtitleStyle: { size: 'medium', position: 'cover' },
    covers: [{ x: 20, y: 78, w: 60, h: 4, mode: 'color', color: '#f07810' }],
  });
  const plan = videoArgs({
    source: 's.mp4',
    logo: null,
    voice: null,
    subtitles: true,
    subtitlesOnCover: true,
    out: 'o.mp4',
    preset: 'story',
    probe: { width: 1080, height: 1920, durationSec: 8, hasAudio: false } as never,
    cut: { start: 0, length: 8 },
    input,
  });
  const graph = plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  assert.match(graph, /drawbox=x=216:y=1496:w=648:h=76:color=0xf07810@1:t=fill/);
  assert.match(graph, /,subtitles=subtitles\.ass:charenc=UTF-8,/);
  assert.doesNotMatch(graph, /subtitles\.srt/);
});

test('subtitles are printed on the covered area of the video (FFmpeg)', async (t) => {
  const { findFfmpeg, runFfmpeg, videoArgs, captureFfmpeg, textFrameArgs, SUBTITLE_FILE } =
    await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { toSrt, workerJobInputSchemas } = await import('@maris/contracts');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-oncover-test-'));
  const src = join(dir, 'src.mp4');
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x404040:size=640x360:rate=25:duration=2',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    src,
  ]);
  writeFileSync(join(dir, SUBTITLE_FILE), toSrt([{ start: 0, end: 2, text: 'PHỤ ĐỀ MỚI' }]), 'utf8');
  // A black band from 20% to 40% of the height; the subtitles go on it instead of the bottom.
  const input = workerJobInputSchemas['media.video'].parse({
    assetId: '00000000-0000-4000-8000-000000000001',
    presets: ['original'],
    subtitleId: '00000000-0000-4000-8000-000000000009',
    subtitleStyle: { size: 'large', position: 'cover' },
    covers: [{ x: 0, y: 20, w: 100, h: 20, mode: 'color', color: '#000000' }],
  });
  const probe = { durationSec: 2, width: 640, height: 360, hasAudio: false };
  const out = join(dir, 'out.mp4');
  const plan = videoArgs({
    source: src,
    logo: null,
    voice: null,
    subtitles: true,
    out,
    preset: 'original',
    probe,
    cut: { start: 0, length: 2 },
    input,
  });
  const signal = new AbortController().signal;
  await runFfmpeg(ff.ffmpeg, plan.args, { signal, cwd: dir });
  // The raw frames a text search takes: here one frame, to read where the white text is.
  const size = { width: 640, height: 352 };
  const frame = await captureFfmpeg(ff.ffmpeg, textFrameArgs(out, size, 2, 1), {
    signal,
    maxBytes: size.width * size.height * 3,
    timeoutMs: 60_000,
  });
  assert.equal(frame.length, size.width * size.height * 3);
  const rows: number[] = [];
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++)
      if (frame[(y * size.width + x) * 3]! > 200) {
        rows.push(y);
        break;
      }
  assert.ok(rows.length > 5, 'white text is printed');
  const band = [0.2 * size.height, 0.4 * size.height] as const;
  assert.ok(
    rows[0]! >= band[0] && rows.at(-1)! <= band[1],
    `the text (rows ${rows[0]}–${rows.at(-1)}) is inside the covered band (${band[0]}–${band[1]})`,
  );

  // A small area on the left: the line is placed on it and shrunk until it fits inside.
  const { subtitlesOnCover, coverSpot, SUBTITLE_COVER_FILE } = await import('./video');
  const small = workerJobInputSchemas['media.video'].parse({
    ...input,
    covers: [{ x: 10, y: 60, w: 40, h: 12, mode: 'color', color: '#000000' }],
  });
  const spot = coverSpot(small, 'original', probe, 640, 360)!;
  writeFileSync(
    join(dir, SUBTITLE_COVER_FILE),
    subtitlesOnCover(
      [{ start: 0, end: 2, text: 'PHỤ ĐỀ MỚI DÀI HƠN CHỮ CŨ' }],
      small.subtitleStyle,
      640,
      360,
      spot,
    ),
    'utf8',
  );
  const out2 = join(dir, 'out2.mp4');
  const plan2 = videoArgs({
    source: src,
    logo: null,
    voice: null,
    subtitles: true,
    subtitlesOnCover: true,
    out: out2,
    preset: 'original',
    probe,
    cut: { start: 0, length: 2 },
    input: small,
  });
  await runFfmpeg(ff.ffmpeg, plan2.args, { signal, cwd: dir });
  const frame2 = await captureFfmpeg(ff.ffmpeg, textFrameArgs(out2, size, 2, 1), {
    signal,
    maxBytes: size.width * size.height * 3,
    timeoutMs: 60_000,
  });
  let left = size.width;
  let right = -1;
  let top = size.height;
  let bottom = -1;
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++)
      if (frame2[(y * size.width + x) * 3]! > 200) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  const where = `text at x ${left}–${right}, y ${top}–${bottom}`;
  assert.ok(right - left > 100, `white text is printed: ${where}`);
  assert.ok(left >= 0.1 * size.width && right <= 0.5 * size.width, `inside the area's sides: ${where}`);
  assert.ok(top >= 0.6 * size.height && bottom <= 0.72 * size.height, `inside its height: ${where}`);
  // Centred on the area, not on the frame.
  assert.ok(Math.abs((left + right) / 2 - 0.3 * size.width) < 12, where);
});

test('silences are found in FFmpeg\'s report and the kept parts carry the subtitles along', async () => {
  const { parseSilence, partsToKeep, partsLength, throughParts, cuesThroughParts, silenceArgs, videoArgs, parseProbe, voiceSilences } =
    await import('./video');
  const { jobFeatures, jobInputFor, workerJobInputSchemas, SILENCE_CUT } = await import(
    '@maris/contracts'
  );
  const a = silenceArgs('s.mp4', { start: 2, length: 10 }, -35, 0.7);
  assert.equal(a[a.indexOf('-af') + 1], 'silencedetect=noise=-35dB:d=0.7');
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-i')), ['-ss', '2', '-t', '10']);
  assert.ok(a.includes('-vn'));

  const log = [
    '[silencedetect @ 0x55] silence_start: 2.004',
    '[silencedetect @ 0x55] silence_end: 5.01 | silence_duration: 3.006',
    'frame=  100 fps=0.0 q=-0.0 size=N/A time=00:00:06.00',
    '[silencedetect @ 0x55] silence_start: 9.2',
  ].join('\n');
  // A silence still open when the sound ends runs to the end.
  assert.deepEqual(parseSilence(log, 10), [
    { start: 2.004, end: 5.01 },
    { start: 9.2, end: 10 },
  ]);
  assert.deepEqual(parseSilence('no silence here', 10), []);

  // 0.15 s of each silence stays beside the speech; silence at the very end goes whole.
  const parts = partsToKeep(parseSilence(log, 10), 10, 0.15, 200)!;
  assert.deepEqual(
    parts.map((p) => [Math.round(p.start * 1000) / 1000, Math.round(p.end * 1000) / 1000]),
    [
      [0, 2.154],
      [4.86, 9.35],
    ],
  );
  assert.equal(partsLength(parts), 6.644);
  assert.equal(partsToKeep([], 10, 0.15, 200), null, 'no silence, nothing to cut');
  assert.equal(partsToKeep([{ start: 3, end: 3.4 }], 10, 0.15, 200), null, 'a short pause stays');
  assert.equal(partsToKeep([{ start: 0, end: 9.8 }], 10, 0.15, 200), null, 'all silence: left alone');
  // More silences than parts allowed: the longest ones are cut.
  const many = partsToKeep(
    [
      { start: 1, end: 2 },
      { start: 3, end: 6 },
      { start: 7, end: 8.5 },
    ],
    10,
    0.15,
    3,
  )!;
  assert.deepEqual(
    many.map((p) => [p.start, p.end]),
    [
      [0, 3.15],
      [5.85, 7.15],
      [8.35, 10],
    ],
  );

  // A moment inside what was taken out lands where the cut is.
  assert.equal(throughParts(1, parts), 1);
  assert.ok(Math.abs(throughParts(3, parts) - 2.154) < 1e-9);
  assert.ok(Math.abs(throughParts(6, parts) - (2.154 + 1.14)) < 1e-9);
  assert.deepEqual(
    cuesThroughParts(
      [
        { start: 0.5, end: 1.5, text: 'trước' },
        { start: 2.5, end: 4.5, text: 'trong khoảng lặng' },
        { start: 5, end: 7, text: 'sau' },
      ],
      parts,
    ),
    [
      { start: 0.5, end: 1.5, text: 'trước' },
      { start: 2.294, end: 4.294, text: 'sau' },
    ],
  );

  assert.equal(
    parseProbe(
      JSON.stringify({
        streams: [{ codec_type: 'video', width: 640, height: 360, avg_frame_rate: '30000/1001' }],
        format: { duration: '4' },
      }),
    ).fps,
    30000 / 1001,
  );

  const job = { assetId: '00000000-0000-4000-8000-000000000001', presets: ['original'] };
  const input = workerJobInputSchemas['media.video'].parse({ ...job, cutSilence: true });
  const probe = { durationSec: 10, width: 640, height: 360, hasAudio: true, fps: 25 };
  const plan = videoArgs({
    source: 's.mp4',
    logo: null,
    voice: null,
    out: 'o.mp4',
    preset: 'original',
    probe,
    cut: { start: 0, length: 10 },
    input,
    parts,
  });
  const graph = plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  const keep = "between(t,0.000,2.154)+between(t,4.860,9.350)";
  assert.ok(graph.startsWith(`[0:v]fps=25,select='${keep}',setpts=N/(25*TB)[kept];[kept]scale=`), graph);
  assert.ok(graph.includes(`[0:a:0]aselect='${keep}',asetpts=N/SR/TB[a]`), graph);
  assert.equal(plan.durationSec, 6.644);
  assert.equal(plan.args[plan.args.lastIndexOf('-t') + 1], '6.644');
  // Covers are laid on what is kept.
  const covered = videoArgs({
    source: 's.mp4',
    logo: null,
    voice: null,
    out: 'o.mp4',
    preset: 'original',
    probe,
    cut: { start: 0, length: 10 },
    input: workerJobInputSchemas['media.video'].parse({
      ...job,
      cutSilence: true,
      covers: [{ x: 0, y: 80, w: 100, h: 10, mode: 'color', color: '#000000' }],
    }),
    parts,
  });
  assert.match(covered.args[covered.args.indexOf('-filter_complex') + 1]!, /\[kept\]drawbox=/);
  // Without parts the plan is what it always was.
  const plain = videoArgs({
    source: 's.mp4',
    logo: null,
    voice: null,
    out: 'o.mp4',
    preset: 'original',
    probe,
    cut: { start: 0, length: 10 },
    input,
    parts: null,
  });
  assert.doesNotMatch(plain.args.join(' '), /select=/);
  assert.equal(plain.durationSec, 10);

  // A voice mixed with the original sound: gaps between the read lines are silences whatever
  // sounds under them; before the first line and after the last, only what the mix is silent in.
  assert.deepEqual(
    voiceSilences(
      [
        { start: 0, end: 1 },
        { start: 3, end: 5 },
        { start: 8, end: 20 },
      ],
      [
        { start: 0.2, end: 0.9 },
        { start: 12, end: 14 },
        { start: 18, end: 20 },
      ],
      20,
    ),
    [
      { start: 0.2, end: 0.9 },
      { start: 3, end: 5 },
      { start: 12, end: 14 },
      { start: 18, end: 20 },
    ],
  );
  assert.deepEqual(voiceSilences([{ start: 0, end: 20 }], [], 20), [], 'no voice, sound throughout');
  assert.deepEqual(voiceSilences([], [{ start: 1, end: 3 }], 20), []);
  // With a voice laid over the video, the silences are those of the sound the output will have.
  const voiced = workerJobInputSchemas['media.video'].parse({
    ...job,
    cutSilence: true,
    voiceItemId: '00000000-0000-4000-8000-000000000003',
    voiceVersion: 1,
    voiceMix: 'replace',
  });
  assert.deepEqual(jobFeatures('media.video', voiced), [
    'media.video.silence_cut',
    'media.video.silence_cut_voice',
  ]);
  const heard = silenceArgs('s.mp4', { start: 2, length: 10 }, -35, 0.7, {
    file: 'v.wav',
    originalVolume: null,
  });
  assert.equal(
    heard[heard.indexOf('-filter_complex') + 1],
    '[1:a]apad,atrim=0:10,silencedetect=noise=-35dB:d=0.7[heard]',
  );
  assert.equal(
    silenceArgs('s.mp4', { start: 0, length: 10 }, -35, 0.7, { file: 'v.wav', originalVolume: 0.2 })[
      heard.indexOf('-filter_complex') + 1
    ],
    '[0:a]volume=0.2[orig];[1:a]apad[voice];[orig][voice]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,atrim=0:10,silencedetect=noise=-35dB:d=0.7[heard]',
  );
  const dubbed = videoArgs({
    source: 's.mp4',
    logo: null,
    voice: 'v.wav',
    out: 'o.mp4',
    preset: 'original',
    probe,
    cut: { start: 0, length: 10 },
    input: voiced,
    parts,
  });
  const dubbedGraph = dubbed.args[dubbed.args.indexOf('-filter_complex') + 1]!;
  assert.ok(dubbedGraph.includes(`[0:v]fps=25,select='${keep}'`), dubbedGraph);
  assert.ok(
    dubbedGraph.endsWith(`[1:a]apad,atrim=0:10,aselect='${keep}',asetpts=N/SR/TB[a]`),
    dubbedGraph,
  );
  assert.equal(dubbed.durationSec, 6.644);
  // Without parts a voice is laid as it always was.
  const laid = videoArgs({
    source: 's.mp4',
    logo: null,
    voice: 'v.wav',
    out: 'o.mp4',
    preset: 'original',
    probe,
    cut: { start: 0, length: 10 },
    input: voiced,
    parts: null,
  });
  assert.ok(laid.args[laid.args.indexOf('-filter_complex') + 1]!.endsWith('[1:a]apad[a]'));
  assert.deepEqual(jobFeatures('media.video', input), ['media.video.silence_cut']);
  assert.deepEqual(jobFeatures('media.video', { ...job, cutSilence: false }), []);
  // An older worker refuses a field it does not know, so it is left out for it.
  assert.ok(!('cutSilence' in (jobInputFor('media.video', { ...job, cutSilence: false }, ['media.video']) as object)));
  assert.ok('cutSilence' in (jobInputFor('media.video', input, ['media.video', 'media.video.silence_cut']) as object));
  assert.equal(SILENCE_CUT.minSec, 0.7);
});

test('a video loses its silent stretches and keeps picture and sound together (FFmpeg)', async (t) => {
  const { findFfmpeg, runFfmpeg, videoArgs, probeVideo, detectSilence, silenceArgs, parseSilence, partsToKeep } =
    await import('./video');
  const { workerJobInputSchemas, SILENCE_CUT } = await import('@maris/contracts');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('Chưa cài FFmpeg trên máy này');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-silence-test-'));
  const src = join(dir, 'src.mp4');
  // 8 seconds: a tone for 2 s, silence for 3 s, a tone for 2 s, silence for 1 s.
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x180:rate=25:duration=8',
    '-f',
    'lavfi',
    '-i',
    "sine=frequency=440:sample_rate=44100:duration=8,volume='if(lt(t,2)+between(t,5,7),1,0)':eval=frame",
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    src,
  ]);
  const signal = new AbortController().signal;
  const probe = await probeVideo(ff.ffprobe, src);
  assert.equal(probe.fps, 25);
  const cut = { start: 0, length: 8 };
  const log = await detectSilence(
    ff.ffmpeg,
    silenceArgs(src, cut, SILENCE_CUT.noiseDb, SILENCE_CUT.minSec),
    { signal, timeoutMs: 60_000 },
  );
  const silences = parseSilence(log, cut.length);
  assert.equal(silences.length, 2, log);
  assert.ok(Math.abs(silences[0]!.start - 2) < 0.15 && Math.abs(silences[0]!.end - 5) < 0.15, log);
  const parts = partsToKeep(silences, cut.length, SILENCE_CUT.keepSec, SILENCE_CUT.maxParts)!;
  assert.equal(parts.length, 2);
  const out = join(dir, 'out.mp4');
  const plan = videoArgs({
    source: src,
    logo: null,
    voice: null,
    out,
    preset: 'original',
    probe,
    cut,
    input: workerJobInputSchemas['media.video'].parse({
      assetId: '00000000-0000-4000-8000-000000000001',
      presets: ['original'],
      cutSilence: true,
    }),
    parts,
  });
  await runFfmpeg(ff.ffmpeg, plan.args, { signal, cwd: dir });
  // 2 s + 0.15 s, then 0.15 s + 2 s: about 4.3 seconds of the 8 are left.
  const made = await probeVideo(ff.ffprobe, out);
  assert.ok(Math.abs(made.durationSec - 4.3) < 0.25, `the output is ${made.durationSec} s long`);
  assert.ok(Math.abs(made.durationSec - plan.durationSec) < 0.15);
  assert.ok(made.hasAudio);
  // What is left has no silence long enough to cut: picture and sound were cut at the same places.
  const after = parseSilence(
    await detectSilence(ff.ffmpeg, silenceArgs(out, { start: 0, length: made.durationSec }, -35, 0.7), {
      signal,
      timeoutMs: 60_000,
    }),
    made.durationSec,
  );
  assert.deepEqual(after, []);

  // A voice laid over the video: two read lines (0.5–2 s and 4–5.5 s) with gaps around them. The
  // video's own tone (0–2 s and 5–7 s) is not heard, so the cut follows the voice alone.
  const voice = join(dir, 'voice.wav');
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    "sine=frequency=300:sample_rate=24000:duration=5.5,volume='if(between(t,0.5,2)+gte(t,4),1,0)':eval=frame",
    '-ac',
    '1',
    voice,
  ]);
  // Mixed with the video's own tone at full volume: the gap between the read lines (2–4 s) goes;
  // after the last line the tone still sounds until 7 s, so only the silent last second goes.
  const hear = async (originalVolume: number | null) =>
    parseSilence(
      await detectSilence(
        ff.ffmpeg,
        silenceArgs(src, cut, SILENCE_CUT.noiseDb, SILENCE_CUT.minSec, { file: voice, originalVolume }),
        { signal, timeoutMs: 60_000 },
      ),
      cut.length,
    );
  const { voiceSilences } = await import('./video');
  const under = voiceSilences(await hear(null), await hear(1), cut.length);
  assert.equal(under.length, 2, JSON.stringify(under));
  assert.ok(Math.abs(under[0]!.start - 2) < 0.15 && Math.abs(under[0]!.end - 4) < 0.15);
  assert.ok(Math.abs(under[1]!.start - 7) < 0.15 && under[1]!.end === 8, JSON.stringify(under));

  for (const mix of ['replace', 'mix'] as const) {
    const input = workerJobInputSchemas['media.video'].parse({
      assetId: '00000000-0000-4000-8000-000000000001',
      presets: ['original'],
      cutSilence: true,
      voiceItemId: '00000000-0000-4000-8000-000000000003',
      voiceVersion: 1,
      voiceMix: mix,
      originalVolume: 0,
    });
    const heard = parseSilence(
      await detectSilence(
        ff.ffmpeg,
        silenceArgs(src, cut, SILENCE_CUT.noiseDb, SILENCE_CUT.minSec, {
          file: voice,
          originalVolume: mix === 'mix' ? 0 : null,
        }),
        { signal, timeoutMs: 60_000 },
      ),
      cut.length,
    );
    // Silent before 0.5 s (too short to count), from 2 to 4 s, and from 5.5 s to the end.
    assert.equal(heard.length, 2, `${mix}: ${JSON.stringify(heard)}`);
    assert.ok(Math.abs(heard[0]!.start - 2) < 0.15 && Math.abs(heard[0]!.end - 4) < 0.15);
    assert.ok(Math.abs(heard[1]!.start - 5.5) < 0.15 && heard[1]!.end === 8);
    const kept = partsToKeep(heard, cut.length, SILENCE_CUT.keepSec, SILENCE_CUT.maxParts)!;
    const dubbedOut = join(dir, `dub-${mix}.mp4`);
    const dubbed = videoArgs({
      source: src,
      logo: null,
      voice,
      out: dubbedOut,
      preset: 'original',
      probe,
      cut,
      input,
      parts: kept,
    });
    await runFfmpeg(ff.ffmpeg, dubbed.args, { signal, cwd: dir });
    // 0–2.15 s and 3.85–5.65 s are kept: about 3.95 seconds.
    const got = await probeVideo(ff.ffprobe, dubbedOut);
    assert.ok(Math.abs(got.durationSec - 3.95) < 0.25, `${mix}: the output is ${got.durationSec} s long`);
    assert.ok(Math.abs(got.durationSec - dubbed.durationSec) < 0.15);
    assert.ok(got.hasAudio);
    const left = parseSilence(
      await detectSilence(
        ff.ffmpeg,
        silenceArgs(dubbedOut, { start: 0, length: got.durationSec }, -35, 0.7),
        { signal, timeoutMs: 60_000 },
      ),
      got.durationSec,
    );
    assert.deepEqual(left, [], mix);
  }
});

test('scenes come from the moments the picture changes, and their pictures fit one sheet', async () => {
  const { sceneArgs, parseSceneCuts, sceneSheet, scenePictureArgs, sceneSheetArgs, SCENE_MARK } =
    await import('./video');
  const { scenesFromCuts, scenesResultSchema, SCENE_LIMITS, workerJobInputSchemas, WORKER_JOB_KINDS } =
    await import('@maris/contracts');
  assert.ok(WORKER_JOB_KINDS.includes('media.analyze'));
  assert.throws(() => workerJobInputSchemas['media.analyze'].parse({ assetId: 'x' }));

  const a = sceneArgs('s.mp4', 0.3);
  assert.equal(a[a.indexOf('-vf') + 1], "scale=320:-2,select='gt(scene,0.3)',showinfo");
  assert.ok(a.includes('-an'));
  const log = [
    '[Parsed_showinfo_2 @ 0x1] n:   0 pts:  51200 pts_time:4       duration: 512 fmt:yuv420p',
    '[Parsed_showinfo_2 @ 0x1] n:   1 pts: 115200 pts_time:9.04    duration: 512',
    '[Parsed_showinfo_2 @ 0x1] n:   2 pts: 117760 pts_time:9.2 duration: 512',
    'frame=    3 fps=0.0 q=-0.0 Lsize=N/A time=00:00:09.20',
  ].join('\n');
  assert.ok(log.includes(SCENE_MARK));
  assert.deepEqual(parseSceneCuts(log), [4, 9.04, 9.2]);
  assert.deepEqual(parseSceneCuts('nothing'), []);

  // A scene shorter than a second joins the one before; so does one too short at the end.
  assert.deepEqual(scenesFromCuts([4, 9.04, 9.2], 12), [
    { start: 0, end: 4 },
    { start: 4, end: 9.04 },
    { start: 9.04, end: 12 },
  ]);
  assert.deepEqual(scenesFromCuts([0.4, 4, 11.5], 12), [
    { start: 0, end: 4 },
    { start: 4, end: 12 },
  ]);
  assert.deepEqual(scenesFromCuts([], 7.5), [{ start: 0, end: 7.5 }], 'no cut: one scene');
  assert.deepEqual(scenesFromCuts([3], 0), []);
  assert.deepEqual(scenesFromCuts([-1, 20, 5, 5], 10), [
    { start: 0, end: 5 },
    { start: 5, end: 10 },
  ]);
  // More scenes than allowed: the shortest join a neighbour until they fit.
  assert.deepEqual(scenesFromCuts([2, 3, 10, 12], 20, 1, 3), [
    { start: 0, end: 3 },
    { start: 3, end: 12 },
    { start: 12, end: 20 },
  ]);
  const many = scenesFromCuts(
    Array.from({ length: 99 }, (_, i) => (i + 1) * 2),
    200,
  );
  assert.equal(many.length, SCENE_LIMITS.max);
  assert.equal(many[0]!.start, 0);
  assert.equal(many[many.length - 1]!.end, 200);
  for (const [i, s] of many.entries()) if (i) assert.equal(s.start, many[i - 1]!.end);

  // The pictures keep the video's shape; a row holds at most six.
  assert.deepEqual(sceneSheet({ width: 1920, height: 1080 }, 8, 6, 320), {
    cols: 6,
    rows: 2,
    cellW: 320,
    cellH: 180,
  });
  assert.deepEqual(sceneSheet({ width: 1080, height: 1920 }, 3, 6, 320), {
    cols: 3,
    rows: 1,
    cellW: 180,
    cellH: 320,
  });
  const pic = scenePictureArgs('s.mp4', 2.5, { cellW: 320, cellH: 180 }, 'p.jpg');
  assert.equal(pic[pic.indexOf('-ss') + 1], '2.5');
  assert.ok(pic.indexOf('-ss') < pic.indexOf('-i'), 'the frame is sought before it is read');
  assert.equal(pic[pic.indexOf('-vf') + 1], 'scale=320:180,setsar=1');
  const tile = sceneSheetArgs('scene-%03d.jpg', { cols: 6, rows: 2 }, 'sheet.jpg');
  assert.equal(tile[tile.indexOf('-vf') + 1], 'tile=6x2');

  const result = {
    durationSec: 12,
    scenes: scenesFromCuts([4, 9.04], 12),
    sheet: sceneSheet({ width: 1920, height: 1080 }, 3, 6, 320),
  };
  assert.ok(scenesResultSchema.safeParse(result).success);
  assert.ok(!scenesResultSchema.safeParse({ ...result, scenes: [] }).success);
  assert.ok(
    !scenesResultSchema.safeParse({ ...result, sheet: { ...result.sheet, cols: 2 } }).success,
    'the sheet must hold every scene',
  );
});

test('a video job may steady the picture and change its colours', async () => {
  const { videoArgs } = await import('./video');
  const { jobFeatures, jobInputFor } = await import('@maris/contracts');
  const job = { assetId: '00000000-0000-4000-8000-000000000001', presets: ['story'] };
  const plain = workerJobInputSchemas['media.video'].parse(job);
  assert.equal(plain.stabilize, false);
  assert.equal(plain.color, 'none');
  assert.throws(() => workerJobInputSchemas['media.video'].parse({ ...job, color: 'sepia' }));
  const input = workerJobInputSchemas['media.video'].parse({
    ...job,
    stabilize: true,
    color: 'vivid',
    fit: 'contain',
    covers: [{ x: 0, y: 80, w: 100, h: 20, mode: 'color' }],
  });
  const probe = { durationSec: 10, width: 1920, height: 1080, hasAudio: false, fps: 25 };
  const graph = (extra: object) => {
    const plan = videoArgs({ source: 'in.mp4', logo: null, voice: null, out: 'o.mp4', preset: 'story', probe, cut: { start: 0, length: 10 }, input, ...extra });
    return plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  };
  // The look comes before the frame is fitted, so the background keeps its colour.
  const still = graph({});
  assert.ok(still.includes('eq=contrast=1.06:saturation=1.25,scale=1080:1920:force_original_aspect_ratio=decrease,pad='));
  assert.ok(!still.includes('vidstab') && !still.includes('deshake'));
  // Steadied: areas are covered first, then the picture is steadied, then frames are left out.
  const steady = graph({ stabilize: true, parts: [{ start: 0, end: 4 }, { start: 6, end: 10 }] });
  const at = (x: string) => steady.indexOf(x);
  assert.ok(at('[0:v]drawbox=') === 0, steady);
  assert.ok(at('[cv0]format=yuv420p,vidstabtransform=input=stabilize.trf:smoothing=15:optzoom=1:interpol=bicubic,format=yuv420p[steady]') > 0, steady);
  assert.ok(at("[steady]fps=25,select='") > at('vidstabtransform') && at('[kept]eq=') > at('[steady]fps'), steady);
  assert.ok(graph({ stabilize: true }).includes('[steady];[steady]eq='));
  // Without them the plan is what it was before.
  const before = videoArgs({ source: 'in.mp4', logo: null, voice: null, out: 'o.mp4', preset: 'story', probe, cut: { start: 0, length: 10 }, input: plain });
  assert.ok(before.args[before.args.indexOf('-filter_complex') + 1]!.startsWith('[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920'));
  // Only a worker that lists the features gets such a job; another is not told of the fields.
  assert.deepEqual(jobFeatures('media.video', plain), []);
  assert.deepEqual(jobFeatures('media.video', { ...plain, stabilize: true }), ['media.video.stabilize']);
  assert.deepEqual(jobFeatures('media.video', { ...plain, color: 'warm' }), ['media.video.color']);
  const old = jobInputFor('media.video', plain, ['media.video']) as object;
  assert.ok(!('stabilize' in old) && !('color' in old));
  const now = jobInputFor('media.video', plain, ['media.video', 'media.video.stabilize', 'media.video.color']) as object;
  assert.ok('stabilize' in now && 'color' in now);
});

test('a shaky video is steadied and its colours take the chosen look (FFmpeg)', async (t) => {
  const { canStabilize, findFfmpeg, runFfmpeg, stabilizeDetectArgs, videoArgs } = await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-steady-test-'));
  const still = join(dir, 'still.png');
  const src = join(dir, 'src.mp4');
  // One still picture, seen through a frame that shakes a few times a second.
  execFileSync(ff.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=800x520:rate=1', '-frames:v', '1', still]);
  execFileSync(ff.ffmpeg, [
    '-v', 'error', '-loop', '1', '-framerate', '25', '-t', '3', '-i', still,
    '-vf', "crop=640:360:'80+24*sin(t*19)':'80+18*cos(t*23)'",
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src,
  ]);
  /** The mean of a signalstats value over the frames of a file. */
  const mean = (file: string, key: string, before = '') => {
    const r = spawnSync(
      ff.ffmpeg,
      ['-hide_banner', '-v', 'error', '-i', file, '-vf', `${before}signalstats,metadata=print:key=lavfi.signalstats.${key}:file=-`, '-f', 'null', '-'],
      { encoding: 'utf8', maxBuffer: 1 << 24 },
    );
    const all = [...r.stdout.matchAll(new RegExp(`${key}=([\\d.]+)`, 'g'))].map((m) => Number(m[1]));
    assert.ok(all.length > 10, `signalstats of ${file}: ${r.stderr.slice(-300)}`);
    return all.reduce((a, b) => a + b, 0) / all.length;
  };
  /** How much one frame differs from the next: high for a shaking picture. */
  const shake = (file: string) => mean(file, 'YAVG', 'tblend=all_mode=difference,');
  const input = workerJobInputSchemas['media.video'].parse({
    assetId: '00000000-0000-4000-8000-000000000001',
    presets: ['original'],
  });
  const probe = { durationSec: 3, width: 640, height: 360, hasAudio: false, fps: 25 };
  const cut = { start: 0, length: 3 };
  const signal = new AbortController().signal;
  const make = async (name: string, extra: object, stabilize = false) => {
    const out = join(dir, `${name}.mp4`);
    const plan = videoArgs({ source: src, logo: null, voice: null, out, preset: 'original', probe, cut, input: { ...input, ...extra }, stabilize });
    await runFfmpeg(ff.ffmpeg, plan.args, { signal, cwd: dir });
    return out;
  };

  const shaky = shake(await make('plain', {}));
  assert.ok(shaky > 8, `the source shakes: ${shaky}`);
  // Only an FFmpeg built with vid.stab steadies: measured in a first pass, steadied in the second.
  if (await canStabilize(ff.ffmpeg)) {
    await runFfmpeg(ff.ffmpeg, stabilizeDetectArgs(src, cut), { signal, cwd: dir });
    const steady = shake(await make('steady', { stabilize: true }, true));
    assert.ok(steady < shaky * 0.4, `vid.stab steadies: ${shaky} then ${steady}`);
    // With a look that works in RGB after it (vid.stab stops FFmpeg on a format it does not know).
    const tinted = shake(await make('steady-warm', { stabilize: true, color: 'warm' }, true));
    assert.ok(tinted < shaky * 0.4, `steadied and warm: ${shaky} then ${tinted}`);
  } else t.diagnostic('this FFmpeg has no vid.stab: steadying is not tried');

  // The looks: measured on the whole picture.
  const plain = join(dir, 'plain.mp4');
  const [sat, light] = [mean(plain, 'SATAVG'), mean(plain, 'YAVG')];
  assert.ok(mean(await make('vivid', { color: 'vivid' }), 'SATAVG') > sat * 1.1);
  assert.ok(mean(await make('mono', { color: 'mono' }), 'SATAVG') < 2);
  assert.ok(mean(await make('bright', { color: 'bright' }), 'YAVG') > light + 8);
  // Warm leans to red (V of YUV up, U down); cool the other way.
  const [u, v] = [mean(plain, 'UAVG'), mean(plain, 'VAVG')];
  const warm = await make('warm', { color: 'warm' });
  assert.ok(mean(warm, 'VAVG') > v + 1 && mean(warm, 'UAVG') < u - 1);
  const cool = await make('cool', { color: 'cool' });
  assert.ok(mean(cool, 'VAVG') < v - 1 && mean(cool, 'UAVG') > u + 1);
});

test('a video is split where its picture changes and one sheet shows every scene (FFmpeg)', async (t) => {
  const { findFfmpeg } = await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('Chưa cài FFmpeg trên máy này');
  const { HANDLERS, capabilities } = await import('./jobs');
  const { scenesResultSchema } = await import('@maris/contracts');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  assert.ok((await capabilities({ allowCode: false })).includes('media.analyze'));
  const dir = mkdtempSync(join(tmpdir(), 'maris-scenes-test-'));
  const src = join(dir, 'src.mp4');
  // 7 seconds, upright like a phone video: white for 2 s, black for 3 s, white for 2 s.
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=white:s=180x320:r=25:d=2',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=180x320:r=25:d=3',
    '-f',
    'lavfi',
    '-i',
    'color=c=white:s=180x320:r=25:d=2',
    '-filter_complex',
    '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]',
    '-map',
    '[v]',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    src,
  ]);
  const sheetFile = join(dir, 'sheet.jpg');
  const sent: string[] = [];
  const notes: string[] = [];
  const raw = await HANDLERS['media.analyze']!(
    { assetId: '00000000-0000-4000-8000-000000000001' },
    {
      signal: new AbortController().signal,
      timeoutSec: 600,
      report: (_p: number, note?: string) => void (note && notes.push(note)),
      downloadTo: async (_what: unknown, dest: string) => {
        copyFileSync(src, dest);
        return 1;
      },
      uploadFile: async (preset: string, name: string, file: string) => {
        sent.push(`${preset}:${name}`);
        copyFileSync(file, sheetFile);
        return { itemId: '00000000-0000-4000-8000-000000000009' };
      },
    } as never,
  );
  const result = scenesResultSchema.parse(raw);
  assert.deepEqual(sent, ['scenes:scenes.jpg']);
  assert.equal(result.scenes.length, 3, JSON.stringify(result.scenes));
  assert.ok(Math.abs(result.scenes[1]!.start - 2) < 0.1 && Math.abs(result.scenes[1]!.end - 5) < 0.1);
  assert.equal(result.scenes[0]!.start, 0);
  assert.ok(Math.abs(result.durationSec - 7) < 0.1);
  assert.deepEqual(result.sheet, { cols: 3, rows: 1, cellW: 180, cellH: 320 });
  assert.equal(notes[notes.length - 1], 'Tìm thấy 3 cảnh');
  // The sheet is three pictures side by side: white, black, white.
  const size = execFileSync(ff.ffprobe, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0',
    sheetFile,
  ])
    .toString()
    .trim();
  assert.equal(size, '540,320');
  const px = execFileSync(
    ff.ffmpeg,
    ['-v', 'error', '-i', sheetFile, '-vf', 'scale=3:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
    { encoding: 'buffer' },
  );
  assert.ok(px[0]! > 200 && px[1]! < 50 && px[2]! > 200, `the pictures are ${[...px]}`);
});

test('assembling: clips end with their video, and the parts share one frame, rate and sound', async () => {
  const { assembleParts, assembleArgs, assembleCues, assembleSpots, assembleTexts, assembledLength, ASSEMBLE_FPS } = await import('./video');
  const { ASSEMBLE_LIMITS, workerJobInputSchemas: schemas } = await import('@maris/contracts');
  const id = '00000000-0000-4000-8000-000000000001';
  // What may be asked.
  const ok = schemas['media.assemble'].parse({ clips: [{ assetId: id }] });
  assert.deepEqual(ok.clips, [{ assetId: id, startSec: 0, endSec: null, covers: [], subtitleId: null }]);
  assert.equal(ok.preset, 'story');
  assert.equal(ok.musicVolume, 0.2);
  assert.equal(schemas['media.assemble'].safeParse({ clips: [] }).success, false);
  assert.equal(
    schemas['media.assemble'].safeParse({ clips: [{ assetId: id, startSec: 2, endSec: 2.2 }] }).success,
    false,
  );
  assert.equal(
    schemas['media.assemble'].safeParse({
      clips: Array.from({ length: ASSEMBLE_LIMITS.clipsMax + 1 }, () => ({ assetId: id })),
    }).success,
    false,
  );

  const a = { file: 'a', durationSec: 10, hasAudio: true };
  const b = { file: 'b', durationSec: 4, hasAudio: false };
  const parts = assembleParts(
    [
      { startSec: 1, endSec: 3 },
      { startSec: 2, endSec: 9 },
      { startSec: 0, endSec: null },
    ],
    [a, b, a],
    ASSEMBLE_LIMITS,
  );
  assert.deepEqual(parts, [
    { file: 'a', start: 1, length: 2, hasAudio: true },
    { file: 'b', start: 2, length: 2, hasAudio: false },
    { file: 'a', start: 0, length: 10, hasAudio: true },
  ]);
  assert.match(
    assembleParts([{ startSec: 3.8, endSec: null }], [b], ASSEMBLE_LIMITS) as string,
    /Đoạn 1 bắt đầu ở giây 3.8 nhưng video chỉ dài 4 giây/,
  );
  assert.match(
    assembleParts([{ startSec: 0, endSec: null }], [{ ...a, durationSec: 700 }], ASSEMBLE_LIMITS) as string,
    /tối đa 600 giây/,
  );
  if (typeof parts === 'string') throw new Error(parts);

  const plan = assembleArgs({
    parts,
    music: { file: 'm', volume: 0.2 },
    clipVolume: 0.5,
    width: 1080,
    height: 1920,
    fit: 'cover',
    background: '#000000',
    quality: 'standard',
    out: 'out.mp4',
  });
  assert.equal(plan.durationSec, 14);
  const args = plan.args.join(' ');
  assert.ok(args.includes('-ss 1 -t 2 -i a -ss 2 -t 2 -i b -ss 0 -t 10 -i a -stream_loop -1 -i m'));
  const graph = plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  assert.ok(
    graph.includes(
      `[0:v:0]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=${ASSEMBLE_FPS},`,
    ),
  );
  // The part without sound gets silence of its own length; the others their sound, turned down.
  assert.ok(graph.includes('anullsrc=r=48000:cl=stereo,atrim=0:2[a1]'));
  assert.ok(graph.includes('volume=0.5,apad,atrim=0:10,asetpts=PTS-STARTPTS[a2]'));
  assert.ok(graph.includes('[v0][a0][v1][a1][v2][a2]concat=n=3:v=1:a=1[v][sound]'));
  assert.ok(graph.includes('[3:a:0]') && graph.includes('atrim=0:14,loudnorm=I=-16:TP=-1.5:LRA=7,') && graph.includes('volume=0.2,afade=t=out:st=13:d=1[music]'));
  assert.ok(graph.includes('[sound][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.891:level=0[a]'));
  assert.ok(args.includes('-map [v] -map [a]') && args.includes('-t 14'));

  // Sprint 62: a fade joins the parts with xfade and acrossfade; texts are printed after joining.
  const fadedPlan = assembleArgs({
    parts: [
      { file: 'a', start: 0, length: 4, hasAudio: true },
      { file: 'b', start: 0, length: 6, hasAudio: true },
      { file: 'c', start: 0, length: 5, hasAudio: false },
    ],
    music: null,
    clipVolume: 1,
    width: 1080,
    height: 1920,
    fit: 'cover',
    background: '#000000',
    quality: 'standard',
    transitionSec: 0.5,
    texts: true,
    out: 'o.mp4',
  });
  assert.equal(fadedPlan.durationSec, 14);
  const fg = fadedPlan.args[fadedPlan.args.indexOf('-filter_complex') + 1]!;
  assert.ok(fg.includes('[v0][v1]xfade=transition=fade:duration=0.5:offset=3.5[x1]'));
  assert.ok(fg.includes('[x1][v2]xfade=transition=fade:duration=0.5:offset=9[joined]'));
  assert.ok(fg.includes('[a0][a1]acrossfade=d=0.5:c1=tri:c2=tri[y1]'));
  assert.ok(fg.includes('[y1][a2]acrossfade=d=0.5:c1=tri:c2=tri[sound]'));
  assert.ok(fg.includes('[joined]subtitles=texts.ass:charenc=UTF-8[v]'));
  assert.ok(!fg.includes('concat='));
  const ass = assembleTexts(
    [
      { text: 'Cần câu {mới}\\nhất', when: 'start', position: 'top', seconds: 3 },
      { text: 'Mua ngay', when: 'end', position: 'bottom', seconds: 30 },
      { text: 'MARIS', when: 'whole', position: 'middle', seconds: 3 },
    ],
    1080,
    1920,
    14,
  );
  assert.ok(ass.includes('PlayResX: 1080') && ass.includes('Style: Default,Arial,86,'));
  assert.ok(ass.includes('Dialogue: 0,0:00:00.00,0:00:03.00,Default,,0,0,0,,{\\an8\\fad(250,250)}Cần câu (mới)/nhất'));
  assert.ok(ass.includes('Dialogue: 0,0:00:00.00,0:00:14.00,Default,,0,0,0,,{\\an2\\fad(250,250)}Mua ngay'));
  assert.ok(ass.includes('{\\an5\\fad(250,250)}MARIS'));
  assert.equal(assembledLength([{ length: 4 }, { length: 6 }], 0.5), 9.5);

  // Sprint 92: a text on the covered area follows the area of the part that shows.
  const band = { x: 10, y: 80, w: 80, h: 10, mode: 'color', color: '#101010' } as const;
  const spots = assembleSpots(
    [
      { file: 'a', start: 0, length: 4, hasAudio: true, covers: [band], width: 1080, height: 1920 },
      { file: 'b', start: 0, length: 6, hasAudio: true },
      // A wide video cropped to fill an upright frame: the sides of its band are cut away.
      { file: 'c', start: 0, length: 4, hasAudio: true, covers: [band], width: 1920, height: 1080 },
    ],
    'cover',
    1080,
    1920,
    1,
  );
  assert.deepEqual(spots.map((x) => [x.from, x.to]), [[0, 3.5], [3.5, 8.5], [8.5, 12]]);
  assert.deepEqual(spots[0]!.spot, { mid: 85, midX: 50, w: 80, h: 10, color: '#101010' });
  assert.equal(spots[1]!.spot, null);
  assert.deepEqual(spots[2]!.spot, { mid: 85, midX: 50, w: 100, h: 10, color: '#101010' });
  const onCover = assembleTexts(
    [
      { text: 'Mua ngay', when: 'whole', position: 'cover', seconds: 3 },
      { text: 'Một dòng chữ rất dài để phải thu nhỏ lại cho vừa vùng che', when: 'start', position: 'cover', seconds: 2 },
    ],
    1080,
    1920,
    12,
    spots,
  ).split('\n').filter((l) => l.startsWith('Dialogue'));
  assert.equal(onCover.length, 4);
  // In the band of the first part at the full size, at the bottom over the part without a band.
  assert.ok(onCover[0]!.startsWith('Dialogue: 0,0:00:00.00,0:00:03.50,Default,,0,0,0,,{\\an5\\q2\\pos(540,1632)\\fs86\\bord6.9\\fad(250,0)}Mua ngay'), onCover[0]);
  assert.equal(onCover[1], 'Dialogue: 0,0:00:03.50,0:00:08.50,Default,,0,0,0,,{\\an2\\fad(0,0)}Mua ngay');
  assert.ok(onCover[2]!.includes('0:00:08.50,0:00:12.00') && onCover[2]!.includes('\\fad(0,250)}Mua ngay'));
  // A long line is wrapped into two rows inside the band (864 x 192 px), which leaves its
  // letters larger than one row would (Sprint 95).
  const small = Number(/\\fs(\d+)/.exec(onCover[3]!)![1]);
  assert.ok(small < 77 && small > 50, `long line at ${small}`);
  assert.equal(onCover[3]!.split('}')[1], 'Một dòng chữ rất dài để phải\\Nthu nhỏ lại cho vừa vùng che');
  // Sprint 93: the lines of each part's subtitles, at the part's time in the result.
  const three = [
    { file: 'a', start: 2, length: 4, hasAudio: true, covers: [band], width: 1080, height: 1920 },
    { file: 'b', start: 0, length: 6, hasAudio: true },
    { file: 'c', start: 0, length: 4, hasAudio: true, covers: [band], width: 1920, height: 1080 },
  ];
  const placed = assembleCues(
    three,
    [
      [
        { start: 0, end: 1.5, text: 'trước đoạn' },
        { start: 1.5, end: 3, text: 'vào giữa chừng' },
        { start: 5, end: 7, text: 'tới hết đoạn' },
      ],
      [{ start: 1, end: 2, text: 'đoạn hai' }],
      null,
    ],
    spots,
    1,
  );
  assert.deepEqual(placed.map((x) => [x.from, x.to, x.text, x.spot?.mid ?? null]), [
    [0, 1, 'vào giữa chừng', 85],
    // The first part gives way half way through the fade, at 3.5 s.
    [3, 3.5, 'tới hết đoạn', 85],
    [4, 5, 'đoạn hai', null],
  ]);
  const subs = assembleTexts([], 1080, 1920, 12, spots, placed).split('\n').filter((l) => l.startsWith('Dialogue'));
  assert.equal(subs.length, 3);
  assert.ok(subs[0]!.startsWith('Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,{\\an5\\q2\\pos(540,1632)\\fs') && subs[0]!.endsWith('}vào giữa chừng'), subs[0]);
  assert.equal(subs[2], 'Dialogue: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,{\\an2}đoạn hai');
  // Without parts to go by, such a text is at the bottom.
  assert.ok(assembleTexts([{ text: 'A', when: 'whole', position: 'cover', seconds: 3 }], 1080, 1920, 5).includes('{\\an2\\fad(250,250)}A'));

  // Sprint 63: the voice is the last input; with music it also presses the music down.
  const voicePlan = (duck: boolean, music: boolean, startSec?: number) => {
    const plan = assembleArgs({
      parts: [{ file: 'a', start: 0, length: 4, hasAudio: true }],
      music: music ? { file: 'm', volume: 0.2 } : null,
      voice: { file: 'v', volume: 0.9, startSec },
      duck,
      clipVolume: 1,
      width: 1080,
      height: 1920,
      fit: 'cover',
      background: '#000000',
      quality: 'standard',
      out: 'o.mp4',
    });
    return plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  };
  const ducked = voicePlan(true, true);
  assert.ok(ducked.includes('[2:a:0]') && ducked.includes('volume=0.9,apad,atrim=0:4,asplit=2[voice][key]'));
  assert.ok(ducked.includes('[loud][key]sidechaincompress=') && ducked.includes('[sound][music][voice]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.891:level=0[a]'));
  assert.ok(!voicePlan(false, true).includes('sidechaincompress'));
  // Sprint 64: a later start delays the voice (and so the ducking it drives).
  assert.ok(!ducked.includes('adelay'));
  assert.ok(voicePlan(true, true, 1.5).includes('volume=0.9,adelay=1500:all=1,apad,atrim=0:4,asplit=2[voice][key]'));
  const only = voicePlan(true, false);
  assert.ok(only.includes('[1:a:0]') && !only.includes('sidechaincompress') && only.includes('[sound][voice]amix=inputs=2'));

  // Sprint 91: a part's areas are hidden on its own picture, before it is fitted to the frame.
  const coveredParts = assembleParts(
    [
      { startSec: 0, endSec: 2, covers: [{ x: 10, y: 80, w: 80, h: 10, mode: 'color', color: '#101010' }] },
      { startSec: 0, endSec: 2 },
      { startSec: 0, endSec: 2, covers: [{ x: 0, y: 0, w: 50, h: 50, mode: 'blur', color: '#000000' }] },
    ],
    [
      { file: 'a', durationSec: 5, hasAudio: true, width: 640, height: 360 },
      { file: 'b', durationSec: 5, hasAudio: true, width: 640, height: 360 },
      { file: 'c', durationSec: 5, hasAudio: true, width: 360, height: 640 },
    ],
    ASSEMBLE_LIMITS,
  );
  assert.ok(typeof coveredParts !== 'string');
  assert.equal(coveredParts[1]!.covers, undefined);
  const coveredPlan = assembleArgs({
    parts: coveredParts,
    music: null,
    clipVolume: 1,
    width: 1080,
    height: 1920,
    fit: 'cover',
    background: '#000000',
    quality: 'standard',
    out: 'o.mp4',
  });
  const cg = coveredPlan.args[coveredPlan.args.indexOf('-filter_complex') + 1]!;
  assert.ok(cg.includes('[0:v:0]drawbox=x=64:y=288:w=512:h=36:color=0x101010@1:t=fill[p0cv0];[p0cv0]scale=1080:1920'));
  assert.ok(cg.includes('[1:v:0]scale=1080:1920'));
  assert.ok(cg.includes('[2:v:0]split[p2cvb0][p2cva0]') && cg.includes('[p2cvb0][p2cvz0]overlay=0:0[p2cv0];[p2cv0]scale='));

  // Without music, and with the parts' sound left out, the result still has a (silent) sound track.
  const quiet = assembleArgs({
    parts: parts.slice(0, 1),
    music: null,
    clipVolume: 0,
    width: 320,
    height: 180,
    fit: 'contain',
    background: '#112233',
    quality: 'high',
    out: 'out.mp4',
  });
  const g = quiet.args[quiet.args.indexOf('-filter_complex') + 1]!;
  assert.ok(g.includes('pad=320:180:(ow-iw)/2:(oh-ih)/2:color=0x112233'));
  assert.ok(g.includes('anullsrc=r=48000:cl=stereo,atrim=0:2[a0]') && !g.includes('amix'));
  assert.ok(quiet.args.join(' ').includes('-map [v] -map [sound]') && quiet.args.includes('slow'));
});

test('parts of two videos become one video with music under it (FFmpeg)', async (t) => {
  const { findFfmpeg } = await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('Chưa cài FFmpeg trên máy này');
  const { HANDLERS, capabilities } = await import('./jobs');
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { mkdtempSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  assert.ok((await capabilities({ allowCode: false })).includes('media.assemble'));
  const dir = mkdtempSync(join(tmpdir(), 'maris-assemble-test-'));
  const white = join(dir, 'white.mp4');
  const black = join(dir, 'black.mp4');
  const music = join(dir, 'music.wav');
  // A wide white video with a tone, an upright black video without sound, one second of music.
  execFileSync(ff.ffmpeg, [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=320x180:r=25:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', white,
  ]);
  execFileSync(ff.ffmpeg, [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=180x320:r=24:d=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', black,
  ]);
  execFileSync(ff.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1', music]);
  const W = '00000000-0000-4000-8000-000000000001';
  const B = '00000000-0000-4000-8000-000000000002';
  const M = '00000000-0000-4000-8000-000000000003';
  const files: Record<string, string> = { [W]: white, [B]: black, [M]: music };
  /** Subtitles by id, as the server would give them for a part (Sprint 93). */
  const said: Record<string, { start: number; end: number; text: string }[]> = {};
  const run = async (input: Record<string, unknown>) => {
    const out = join(dir, `out-${Math.random().toString(36).slice(2)}.mp4`);
    const fetched: string[] = [];
    const sent: string[] = [];
    const result = (await HANDLERS['media.assemble']!(input, {
      signal: new AbortController().signal,
      timeoutSec: 600,
      report: () => undefined,
      downloadTo: async (what: { assetId?: string; itemId?: string }, dest: string) => {
        const id = (what.assetId ?? what.itemId)!;
        fetched.push(id);
        copyFileSync(files[id]!, dest);
        return 1;
      },
      uploadFile: async (preset: string, name: string, file: string) => {
        sent.push(`${preset}:${name}`);
        copyFileSync(file, out);
        return { itemId: '00000000-0000-4000-8000-000000000009' };
      },
      subtitle: async (id?: string) => {
        fetched.push(`subtitle:${id}`);
        return said[id!]!;
      },
    } as never)) as { outputs: { width: number; height: number; durationSec: number }[] };
    return { out, fetched, sent, result };
  };
  const probe = (file: string) =>
    JSON.parse(
      execFileSync(ff.ffprobe, [
        '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file,
      ]).toString(),
    ) as { streams: { codec_type: string; width?: number; height?: number }[]; format: { duration: string } };
  /** Mean loudness of a stretch of the file, in dB (FFmpeg's volumedetect). */
  const loudness = (file: string, from: number, len: number) => {
    const r = spawnSync(
      ff.ffmpeg,
      ['-hide_banner', '-ss', String(from), '-t', String(len), '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'],
      { encoding: 'utf8' },
    );
    return Number(/mean_volume: (-?[\d.]+|-inf) dB/.exec(r.stderr)?.[1]?.replace('-inf', '-200') ?? NaN);
  };
  /** Brightness of the middle of the frame at a time. */
  const middle = (file: string, at: number) =>
    execFileSync(
      ff.ffmpeg,
      ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'crop=20:20,scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
      { encoding: 'buffer' },
    )[0]!;

  // White 0–1.5 s, black from second 1 to its end (2 s), white again for half a second: 4 s.
  const clips = [
    { assetId: W, startSec: 0, endSec: 1.5 },
    { assetId: B, startSec: 1, endSec: null },
    { assetId: W, startSec: 0.5, endSec: 1 },
  ];
  const made = await run({ clips, preset: 'original', fit: 'contain', musicAssetId: M });
  // Each file is fetched once, though the white video is used twice.
  assert.deepEqual(made.fetched, [W, B, M]);
  assert.deepEqual(made.sent, ['assembled:assembled-320x180.mp4']);
  assert.deepEqual(made.result.outputs[0], {
    ...made.result.outputs[0],
    width: 320,
    height: 180,
    durationSec: 4,
  });
  const p = probe(made.out);
  assert.ok(Math.abs(Number(p.format.duration) - 4) < 0.15, `it is ${p.format.duration} s long`);
  const v = p.streams.find((x) => x.codec_type === 'video')!;
  assert.deepEqual([v.width, v.height], [320, 180]);
  assert.ok(p.streams.some((x) => x.codec_type === 'audio'));
  assert.ok(middle(made.out, 0.7) > 200, 'the first part is white');
  assert.ok(middle(made.out, 2.5) < 50, 'the second part is black');
  assert.ok(middle(made.out, 3.75) > 200, 'the third part is white');
  // Under the part without sound, the music plays (it is one second long and repeats).
  assert.ok(loudness(made.out, 2.6, 0.8) > -45, `music under the silent part: ${loudness(made.out, 2.6, 0.8)} dB`);

  // Without music that part is silent, and the white part keeps its tone.
  const plain = await run({ clips, preset: 'original', fit: 'contain' });
  assert.deepEqual(plain.fetched, [W, B]);
  assert.ok(loudness(plain.out, 1.8, 1.4) < -80, `silent part: ${loudness(plain.out, 1.8, 1.4)} dB`);
  assert.ok(loudness(plain.out, 0.2, 1) > -30, `tone: ${loudness(plain.out, 0.2, 1)} dB`);

  // Music kept as a video file: only its sound is used, under the picture of the parts.
  const fromVideo = await run({ clips: [{ assetId: B }], preset: 'original', musicAssetId: W, musicVolume: 1 });
  assert.deepEqual(fromVideo.fetched, [B, W]);
  assert.ok(middle(fromVideo.out, 1.5) < 50, 'the picture is the part, not the music video');
  assert.ok(loudness(fromVideo.out, 0.2, 1) > -30, `sound of the music video: ${loudness(fromVideo.out, 0.2, 1)} dB`);
  assert.ok(loudness(fromVideo.out, 2.2, 0.5) > -45, 'it repeats when it is shorter');

  // Sprint 62: with a fade, each joint shows both parts for half a second, so the video is shorter.
  const faded = await run({
    clips: [
      { assetId: W, startSec: 0, endSec: 1.5 },
      { assetId: B, startSec: 1, endSec: null },
    ],
    preset: 'original',
    transition: 'fade',
  });
  assert.equal(faded.result.outputs[0]!.durationSec, 3);
  assert.ok(Math.abs(Number(probe(faded.out).format.duration) - 3) < 0.15);
  assert.ok(middle(faded.out, 0.5) > 200, 'white before the fade');
  const mid = middle(faded.out, 1.25);
  assert.ok(mid > 50 && mid < 200, `half way through the fade it is grey: ${mid}`);
  assert.ok(middle(faded.out, 2) < 50, 'black after the fade');
  // The tone of the white part fades out with it.
  assert.ok(loudness(faded.out, 0.2, 0.6) > -30 && loudness(faded.out, 1.8, 1) < -60);
  await assert.rejects(
    run({ clips: [{ assetId: W, startSec: 0, endSec: 0.7 }, { assetId: B }], preset: 'original', transition: 'fade' }),
    /Đoạn 1 chỉ dài 0.7 giây, cần ít nhất 1 giây để làm hiệu ứng chuyển cảnh/,
  );

  // Sprint 91: a part hides areas of its own picture; the same video elsewhere is left as it is.
  const hidden = await run({
    clips: [
      { assetId: W, startSec: 0, endSec: 1, covers: [{ x: 40, y: 40, w: 20, h: 20, mode: 'color', color: '#000000' }] },
      { assetId: W, startSec: 1, endSec: 2 },
      { assetId: B, startSec: 0, endSec: 1, covers: [{ x: 0, y: 0, w: 50, h: 20 }, { x: 40, y: 40, w: 20, h: 20, mode: 'color', color: '#ffffff' }] },
    ],
    preset: 'original',
    fit: 'contain',
  });
  assert.equal(hidden.result.outputs[0]!.durationSec, 3);
  assert.ok(middle(hidden.out, 0.5) < 50, `the covered middle of the first part is black: ${middle(hidden.out, 0.5)}`);
  assert.ok(middle(hidden.out, 1.5) > 200, 'the second part, of the same video, is not covered');
  assert.ok(middle(hidden.out, 2.5) > 200, `the covered middle of the third part is white: ${middle(hidden.out, 2.5)}`);

  // A text of the end is printed over the last second only.
  const brightest = (file: string, at: number) =>
    Math.max(
      ...execFileSync(
        ff.ffmpeg,
        ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
        { encoding: 'buffer', maxBuffer: 1 << 24 },
      ),
    );
  const titled = await run({
    clips: [{ assetId: B }],
    preset: 'original',
    texts: [{ text: 'MUA NGAY {hôm nay}', when: 'end', position: 'middle', seconds: 1 }],
  });
  assert.ok(brightest(titled.out, 0.5) < 60, `no text at the start: ${brightest(titled.out, 0.5)}`);
  assert.ok(brightest(titled.out, 2.5) > 180, `text in the last second: ${brightest(titled.out, 2.5)}`);

  // Sprint 92: a text "on the covered area" is printed inside the part's band, not at the bottom.
  /** The brightest pixel of a band of the frame (from `y` down `h`, in percent) at a time. */
  const brightestIn = (file: string, at: number, y: number, h: number) =>
    Math.max(
      ...execFileSync(
        ff.ffmpeg,
        ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `crop=iw:ih*${h / 100}:0:ih*${y / 100}`, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
        { encoding: 'buffer', maxBuffer: 1 << 24 },
      ),
    );
  const onBand = await run({
    clips: [
      { assetId: B, startSec: 0, endSec: 1.5, covers: [{ x: 10, y: 20, w: 80, h: 12, mode: 'color', color: '#000000' }] },
      { assetId: B, startSec: 1.5, endSec: 3 },
    ],
    preset: 'original',
    texts: [{ text: 'MUA NGAY HÔM NAY', when: 'whole', position: 'cover', seconds: 3 }],
  });
  assert.ok(brightestIn(onBand.out, 0.7, 20, 12) > 180, `text in the band of the first part: ${brightestIn(onBand.out, 0.7, 20, 12)}`);
  assert.ok(brightestIn(onBand.out, 0.7, 34, 66) < 60, `nothing below the band: ${brightestIn(onBand.out, 0.7, 34, 66)}`);
  assert.ok(brightestIn(onBand.out, 0.7, 0, 18) < 60, 'nothing above the band');
  // The second part covers nothing: there the text is at the bottom.
  assert.ok(brightestIn(onBand.out, 2.3, 20, 12) < 60, 'no text where the band was');
  assert.ok(brightestIn(onBand.out, 2.3, 70, 30) > 180, `text at the bottom of the second part: ${brightestIn(onBand.out, 2.3, 70, 30)}`);

  // Sprint 93: the subtitles of a part's video are printed over that part, on its band.
  const SUB = '00000000-0000-4000-8000-000000000005';
  said[SUB] = [
    { start: 0.2, end: 0.9, text: 'KHÔNG THẤY' },
    { start: 1.6, end: 2.9, text: 'PHAO RẤT NHẠY' },
  ];
  const subbed = await run({
    clips: [
      // From second 1.5 of its video: only the second line is said in this part.
      { assetId: B, startSec: 1.5, endSec: 3, subtitleId: SUB, covers: [{ x: 10, y: 20, w: 80, h: 12, mode: 'color', color: '#000000' }] },
      { assetId: B, startSec: 0, endSec: 1, subtitleId: SUB },
      { assetId: B, startSec: 0, endSec: 1 },
    ],
    preset: 'original',
  });
  assert.deepEqual(subbed.fetched, [B, `subtitle:${SUB}`]);
  assert.ok(brightestIn(subbed.out, 0.7, 20, 12) > 180, `line in the band of the first part: ${brightestIn(subbed.out, 0.7, 20, 12)}`);
  assert.ok(brightestIn(subbed.out, 0.7, 34, 66) < 60, 'nothing below the band');
  // The second part has no band: its line (0.2–0.9 of the video) is at the bottom.
  assert.ok(brightestIn(subbed.out, 2.0, 70, 30) > 180, `line at the bottom of the second part: ${brightestIn(subbed.out, 2.0, 70, 30)}`);
  assert.ok(brightestIn(subbed.out, 2.0, 0, 60) < 60, 'and not in the band');
  // The third part asked for no subtitles.
  assert.ok(brightestIn(subbed.out, 3.5, 0, 100) < 60, 'no line over a part without subtitles');

  // Sprint 63: a voice-over is laid over the video, and the music gives way while it speaks.
  const V = '00000000-0000-4000-8000-000000000004';
  const spoken = join(dir, 'voice.wav');
  // One second of silence, one second of a 300 Hz "voice", then silence.
  execFileSync(ff.ffmpeg, [
    '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3',
    '-af', "volume='between(t,1,2)':eval=frame", spoken,
  ]);
  files[V] = spoken;
  /** Loudness of one pitch in a stretch of the file, in dB. */
  const band = (file: string, hz: number, from: number, len: number) => {
    const r = spawnSync(
      ff.ffmpeg,
      ['-hide_banner', '-ss', String(from), '-t', String(len), '-i', file, '-vn', '-af', `${Array(3).fill(`bandpass=f=${hz}:width_type=h:w=80`).join(',')},volumedetect`, '-f', 'null', '-'],
      { encoding: 'utf8' },
    );
    return Number(/mean_volume: (-?[\d.]+|-inf) dB/.exec(r.stderr)?.[1]?.replace('-inf', '-200') ?? NaN);
  };
  const voiced = await run({ clips: [{ assetId: B }], preset: 'original', musicAssetId: M, musicVolume: 1, voiceItemId: V, voiceVersion: 1 });
  assert.deepEqual(voiced.fetched, [B, M, V]);
  assert.ok(Math.abs(Number(probe(voiced.out).format.duration) - 3) < 0.15);
  const [quiet, speaking] = [band(voiced.out, 300, 0.2, 0.6), band(voiced.out, 300, 1.2, 0.6)];
  assert.ok(speaking > -30 && quiet < speaking - 20, `the voice is heard in its second: ${quiet} then ${speaking} dB`);
  const [before, under] = [band(voiced.out, 880, 0.2, 0.6), band(voiced.out, 880, 1.3, 0.6)];
  // It gives way but is still heard: a few dB down, never silenced.
  assert.ok(under < before - 3 && under > before - 10, `the music gives way to the voice: ${before} then ${under} dB`);
  // A voice recorded at full level presses the music no further than that.
  const L = '00000000-0000-4000-8000-000000000005';
  files[L] = join(dir, 'loud.wav');
  execFileSync(ff.ffmpeg, [
    '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3',
    '-af', "volume='7.5*between(t,1,2)':eval=frame", files[L],
  ]);
  const loud = await run({ clips: [{ assetId: B }], preset: 'original', musicAssetId: M, musicVolume: 0.2, voiceItemId: L, voiceVersion: 1 });
  const [free, pressed] = [band(loud.out, 880, 0.2, 0.6), band(loud.out, 880, 1.3, 0.6)];
  assert.ok(pressed < free - 3 && pressed > free - 10, `the music stays under a loud voice: ${free} then ${pressed} dB`);
  // Asked not to, the music keeps its level.
  const level = await run({ clips: [{ assetId: B }], preset: 'original', musicAssetId: M, musicVolume: 1, voiceItemId: V, voiceVersion: 1, duckMusic: false });
  assert.ok(Math.abs(band(level.out, 880, 1.3, 0.6) - band(level.out, 880, 0.2, 0.6)) < 2);
  // A voice alone, without music.
  const alone = await run({ clips: [{ assetId: B }], preset: 'original', voiceItemId: V, voiceVersion: 1 });
  assert.ok(band(alone.out, 300, 1.2, 0.6) > -30 && loudness(alone.out, 2.3, 0.6) < -60);

  // Sprint 64: the voice may start later in the video; before that there is no voice.
  const late = await run({ clips: [{ assetId: B }], preset: 'original', clipVolume: 0, voiceItemId: V, voiceVersion: 1, voiceStartSec: 1 });
  // The voice's own second (1 to 2 of its file) is now heard from 2 to 3.
  assert.ok(band(late.out, 300, 1.2, 0.6) < -60, `no voice yet: ${band(late.out, 300, 1.2, 0.6)} dB`);
  assert.ok(band(late.out, 300, 2.2, 0.6) > -30, `the voice a second later: ${band(late.out, 300, 2.2, 0.6)} dB`);
  assert.ok(Math.abs(Number(probe(late.out).format.duration) - 3) < 0.15);
  // A voice set to start after the video ends is refused with the reason.
  await assert.rejects(
    run({ clips: [{ assetId: B }], preset: 'original', voiceItemId: V, voiceVersion: 1, voiceStartSec: 3 }),
    /Giọng đọc được đặt bắt đầu ở giây 3 nhưng video dựng chỉ dài 3 giây/,
  );

  // A part that starts after its video ends is refused with the reason.
  await assert.rejects(
    run({ clips: [{ assetId: W, startSec: 5, endSec: null }], preset: 'original' }),
    /Đoạn 1 bắt đầu ở giây 5 nhưng video chỉ dài 2 giây/,
  );
});

test('assembling: a still picture opens the video and another closes it', async () => {
  const { assembleArgs, withStills } = await import('./video');
  const { ASSEMBLE_LIMITS, jobFeatures, workerJobInputSchemas: schemas } = await import('@maris/contracts');
  const id = '00000000-0000-4000-8000-000000000001';
  const img = '00000000-0000-4000-8000-000000000002';
  // What may be asked: none by default, a few seconds each.
  const plain = schemas['media.assemble'].parse({ clips: [{ assetId: id }] });
  assert.equal(plain.intro, null);
  assert.equal(plain.outro, null);
  assert.deepEqual(jobFeatures('media.assemble', plain), []);
  const both = schemas['media.assemble'].parse({
    clips: [{ assetId: id }],
    intro: { assetId: img },
    outro: { assetId: img, seconds: 2 },
  });
  assert.deepEqual(both.intro, { assetId: img, seconds: ASSEMBLE_LIMITS.stillSecDefault });
  assert.deepEqual(jobFeatures('media.assemble', both), ['media.assemble.stills']);
  for (const seconds of [0.5, ASSEMBLE_LIMITS.stillSecMax + 1])
    assert.equal(
      schemas['media.assemble'].safeParse({ clips: [{ assetId: id }], outro: { assetId: img, seconds } }).success,
      false,
    );

  const clip = { file: 'v', start: 2, length: 5, hasAudio: true };
  const parts = withStills([clip], { file: 'i', seconds: 3 }, { file: 'o', seconds: 2 }, ASSEMBLE_LIMITS);
  assert.deepEqual(parts, [
    { file: 'i', start: 0, length: 3, hasAudio: false, still: true },
    clip,
    { file: 'o', start: 0, length: 2, hasAudio: false, still: true },
  ]);
  assert.deepEqual(withStills([clip], null, null, ASSEMBLE_LIMITS), [clip]);
  assert.match(
    withStills([{ ...clip, length: 598 }], { file: 'i', seconds: 3 }, null, ASSEMBLE_LIMITS) as string,
    /tối đa 600 giây/,
  );
  // A fade between a picture and a part needs the part to be long enough for it.
  assert.match(
    withStills([{ ...clip, length: 0.6 }], { file: 'i', seconds: 3 }, null, ASSEMBLE_LIMITS, 0.5) as string,
    /Đoạn 1 chỉ dài 0.6 giây/,
  );
  if (typeof parts === 'string') throw new Error(parts);
  const plan = assembleArgs({
    parts,
    music: null,
    clipVolume: 1,
    width: 1080,
    height: 1920,
    fit: 'contain',
    background: '#000000',
    quality: 'standard',
    out: 'out.mp4',
  });
  assert.equal(plan.durationSec, 10);
  // The pictures are read again and again for as long as they show, and have silence as sound.
  assert.ok(
    plan.args.join(' ').includes('-loop 1 -framerate 30 -t 3 -i i -ss 2 -t 5 -i v -loop 1 -framerate 30 -t 2 -i o'),
  );
  const graph = plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  assert.ok(graph.includes('[0:v:0]scale=1080:1920:force_original_aspect_ratio=decrease,pad='));
  assert.ok(graph.includes('anullsrc=r=48000:cl=stereo,atrim=0:3[a0]'));
  assert.ok(graph.includes('anullsrc=r=48000:cl=stereo,atrim=0:2[a2]'));
  assert.ok(graph.includes('[v0][a0][v1][a1][v2][a2]concat=n=3:v=1:a=1[v][sound]'));
});

test('assembling: the opening and closing pictures show before and after the parts (FFmpeg)', async (t) => {
  const { findFfmpeg } = await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('Chưa cài FFmpeg trên máy này');
  const { HANDLERS } = await import('./jobs');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-stills-test-'));
  const gray = join(dir, 'gray.mp4');
  const white = join(dir, 'white.png');
  const black = join(dir, 'black.jpg');
  execFileSync(ff.ffmpeg, [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=320x180:r=25:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', gray,
  ]);
  execFileSync(ff.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=400x400', '-frames:v', '1', white]);
  execFileSync(ff.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=200x300', '-frames:v', '1', black]);
  const V = '00000000-0000-4000-8000-000000000001';
  const I = '00000000-0000-4000-8000-000000000002';
  const O = '00000000-0000-4000-8000-000000000003';
  const files: Record<string, string> = { [V]: gray, [I]: white, [O]: black };
  const run = async (input: Record<string, unknown>) => {
    const out = join(dir, `out-${Math.random().toString(36).slice(2)}.mp4`);
    const fetched: string[] = [];
    const result = (await HANDLERS['media.assemble']!(input, {
      signal: new AbortController().signal,
      timeoutSec: 600,
      report: () => undefined,
      downloadTo: async (what: { assetId?: string }, dest: string) => {
        fetched.push(what.assetId!);
        copyFileSync(files[what.assetId!]!, dest);
        return 1;
      },
      uploadFile: async (_preset: string, _name: string, file: string) => {
        copyFileSync(file, out);
        return { itemId: '00000000-0000-4000-8000-000000000009' };
      },
      subtitle: async () => [],
    } as never)) as { outputs: { width: number; height: number; durationSec: number }[] };
    return { out, fetched, result };
  };
  const middle = (file: string, at: number) =>
    execFileSync(
      ff.ffmpeg,
      ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'crop=20:20,scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
      { encoding: 'buffer' },
    )[0]!;
  const length = (file: string) =>
    Number(execFileSync(ff.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());

  // White picture 1.5 s, the gray part 2 s, black picture 1 s; the title is printed on the picture.
  const made = await run({
    clips: [{ assetId: V }],
    preset: 'original',
    intro: { assetId: I, seconds: 1.5 },
    outro: { assetId: O, seconds: 1 },
    texts: [{ text: 'MỞ ĐẦU', when: 'start', position: 'bottom', seconds: 1 }],
  });
  assert.deepEqual(made.fetched, [V, I, O]);
  assert.equal(made.result.outputs[0]!.durationSec, 4.5);
  assert.deepEqual([made.result.outputs[0]!.width, made.result.outputs[0]!.height], [320, 180]);
  assert.ok(Math.abs(length(made.out) - 4.5) < 0.15, String(length(made.out)));
  assert.ok(middle(made.out, 0.7) > 220, 'the opening picture shows first');
  const part = middle(made.out, 2.5);
  assert.ok(part > 90 && part < 160, `then the part: ${part}`);
  assert.ok(middle(made.out, 4.2) < 30, 'the closing picture shows last');

  // With fades, each picture fades into the part beside it.
  const faded = await run({
    clips: [{ assetId: V }],
    preset: 'original',
    transition: 'fade',
    intro: { assetId: I, seconds: 1.5 },
    outro: { assetId: O, seconds: 1 },
  });
  assert.equal(faded.result.outputs[0]!.durationSec, 3.5);
  assert.ok(middle(faded.out, 0.3) > 220 && middle(faded.out, 3.4) < 30);
});

test('real models: text printed in a video is found in the Media AI container', async (t) => {
  const { mediaAiReady } = await import('./media-ai');
  const { findFfmpeg } = await import('./video');
  const ff = await findFfmpeg();
  const { execFileSync } = await import('node:child_process');
  let font = '';
  try {
    font = execFileSync('fc-match', ['-f', '%{file}', 'DejaVu Sans:bold'], { encoding: 'utf8' });
  } catch {
    /* no fontconfig */
  }
  if (!ff || !font || !(await mediaAiReady('text'))) {
    assert.ok(
      !process.env.MARIS_REQUIRE_MEDIA_AI,
      'MARIS_REQUIRE_MEDIA_AI: Media AI (gói text), FFmpeg và một font phải có',
    );
    return t.skip('Chưa cài Media AI (gói text), FFmpeg hoặc font trên máy này');
  }
  const { HANDLERS, capabilities } = await import('./jobs');
  const { coversFromTextAreas } = await import('@maris/contracts');
  assert.ok((await capabilities({ allowCode: false })).includes('media.find_text'));
  const { mkdtempSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-text-test-'));
  const src = join(dir, 'src.mp4');
  // A moving picture with a subtitle line near the bottom (on three seconds out of four), a
  // watermark in the top left corner and, in the first two frames only, a title just above the
  // line (Sprint 101: a title that flashes at the start, seen in the first frame looked at).
  execFileSync(ff.ffmpeg, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'mandelbrot=size=540x960:rate=10',
    '-t',
    '8',
    '-vf',
    `drawtext=fontfile=${font}:text='Old subtitle line one':fontsize=26:fontcolor=white:borderw=2:x=(w-tw)/2:y=h*0.80:enable='lt(mod(t,4),3)',drawtext=fontfile=${font}:text='@watermark':fontsize=20:fontcolor=white@0.8:x=20:y=30,drawtext=fontfile=${font}:text='BIG SALE':fontsize=48:fontcolor=yellow:borderw=3:x=(w-tw)/2:y=h*0.80-th-6:enable='lt(t,0.15)'`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    src,
  ]);
  const notes: string[] = [];
  const result = (await HANDLERS['media.find_text'](
    { assetId: '00000000-0000-4000-8000-000000000002' },
    {
      ...noFiles,
      signal: new AbortController().signal,
      server: '',
      timeoutSec: 900,
      report: (_p, note) => void (note && notes.push(note)),
      downloadTo: async (_what, dest) => {
        copyFileSync(src, dest);
        return 1;
      },
    },
  )) as {
    frames: number;
    areas: {
      x: number;
      y: number;
      w: number;
      h: number;
      share: number;
      busy?: number;
      pieces?: {
        x: number;
        y: number;
        w: number;
        h: number;
        first: number;
        last: number;
        busy?: number;
      }[];
    }[];
  };
  assert.equal(result.frames, 24);
  const covers = coversFromTextAreas(result);
  // The line's letters are at 22.6–77.4% across and 80.0–82.1% down; the area holds them closely.
  const line = covers.find((c) => c.y <= 80 && c.y + c.h >= 82.1);
  assert.ok(line, `the subtitle line is found: ${JSON.stringify(result.areas)}`);
  assert.ok(line.x <= 22.6 && line.x + line.w >= 77.4, JSON.stringify(line));
  assert.ok(line.x > 18 && line.x + line.w < 82 && line.y > 77 && line.h < 6, JSON.stringify(line));
  // The watermark's letters are at 3.9–30.0% across and 3.1–5.0% down.
  const mark = covers.find((c) => c.y <= 3.1 && c.x <= 3.9);
  assert.ok(mark, `the watermark is found: ${JSON.stringify(result.areas)}`);
  assert.ok(mark.x + mark.w >= 30 && mark.y + mark.h >= 5 && mark.h < 5, JSON.stringify(mark));
  // The title is a box of its own, above the line's, covered only at the start.
  const title = covers.find((c) => c.y < 77 && c.y + c.h > 77 && c.y + c.h <= 80.5);
  assert.ok(title, `the brief title is found: ${JSON.stringify(result.areas)}`);
  assert.ok(title.fromSec === undefined && title.toSec !== undefined && title.toSec <= 1.5, JSON.stringify(title));
  assert.ok(covers.length <= 4, 'the moving picture itself is not text');
  // Each area comes with the colour of the picture around it and how busy that picture is: a calm
  // background is erased and patched, a busy one is covered with that colour.
  assert.ok(result.areas.every((a) => typeof a.busy === 'number'), JSON.stringify(result.areas));
  // And where its text is line by line (Sprint 104), within the frames it shows in.
  assert.ok(result.areas.every((a) => a.pieces?.length), JSON.stringify(result.areas));
  // Each line comes with how busy the picture around it is (Sprint 105).
  assert.ok(
    result.areas.every((a) => a.pieces!.every((p) => typeof p.busy === 'number')),
    JSON.stringify(result.areas),
  );
  for (const c of [line, mark, title]) {
    assert.ok(c.mode === 'erase' || c.mode === 'color', JSON.stringify(c));
    assert.match(c.color, /^#[0-9a-f]{6}$/);
  }
  assert.ok(notes.some((n) => /khung hình/.test(n)));
});

test('the frame of a cropped video follows the subject calmly', async () => {
  const { REFRAME, reframeExpr, reframeFps, reframePath, reframeShown, reframeThroughParts, scanReframe, videoArgs } =
    await import('./video');
  const { jobFeatures, jobInputFor } = await import('@maris/contracts');
  const job = { assetId: '00000000-0000-4000-8000-000000000001', presets: ['story'] };
  const plain = workerJobInputSchemas['media.video'].parse(job);
  assert.equal(plain.reframe, false);
  assert.deepEqual(jobFeatures('media.video', { ...plain, reframe: true }), ['media.video.reframe']);
  assert.deepEqual(jobFeatures('media.video', plain), []);
  assert.ok(!('reframe' in (jobInputFor('media.video', plain, ['media.video']) as object)));
  assert.ok('reframe' in (jobInputFor('media.video', plain, ['media.video', 'media.video.reframe']) as object));

  // A wide picture in a tall frame has room to move sideways; the same shape has none.
  const wide = reframeShown({ width: 1920, height: 1080 }, { width: 1080, height: 1920 })!;
  assert.equal(wide.axis, 'x');
  assert.ok(Math.abs(wide.shown - 0.316) < 0.001);
  assert.equal(reframeShown({ width: 1080, height: 1920 }, { width: 1920, height: 1080 })!.axis, 'y');
  assert.equal(reframeShown({ width: 1920, height: 1080 }, { width: 1280, height: 720 }), null);
  assert.equal(reframeFps(60), REFRAME.fps);
  assert.ok(reframeFps(3600) * 3600 <= REFRAME.maxFrames);

  // Frames in which a bright bar trembles on the left for 5 seconds, then on the right.
  const { width: W, height: H, fps } = REFRAME;
  const frame = (x: number, k: number) => {
    const f = Buffer.alloc(W * H, 20);
    for (let y = 8 + (k % 2); y < 28; y++) for (let i = 0; i < 6; i++) f[y * W + x + i] = 230;
    return f;
  };
  const n = 10 * fps;
  const scan = scanReframe(Buffer.concat(Array.from({ length: n }, (_, k) => frame(k < n / 2 ? 6 : 52, k))), fps);
  assert.equal(scan.maps.length, n);
  assert.ok(scan.cuts.every((c) => !c), 'a bar that moves is not another shot');
  const path = reframePath(scan, 'x', wide.shown);
  // It starts on the bar at the left, stays there, and glides to the right once, around second 5.
  assert.ok(path[0]!.at < 0.25, JSON.stringify(path));
  assert.equal(path.length, 3, JSON.stringify(path));
  assert.ok(path[1]!.t > 3.5 && path[1]!.t < 5.5 && path[1]!.at === path[0]!.at, JSON.stringify(path));
  assert.ok(Math.abs(path[2]!.t - path[1]!.t - REFRAME.moveSec) < 0.01);
  assert.ok(path[2]!.at > 0.75, JSON.stringify(path));
  // Up and down there is nothing to follow in a frame as tall as the picture.
  assert.deepEqual(reframePath(scan, 'x', 1), [{ t: 0, at: 0.5 }]);

  const expr = reframeExpr(path);
  assert.match(expr, /^[\d.]+\+[\d.]+\*clip\(\(t-[\d.]+\)\/0\.8,0,1\)$/);
  assert.equal(reframeExpr([{ t: 0, at: 0.5 }]), '0.5');
  assert.equal(
    reframeExpr([{ t: 0, at: 0.8 }, { t: 2, at: 0.8 }, { t: 3, at: 0.2 }]),
    '0.8-0.6*clip((t-2)/1,0,1)',
  );
  // With the middle of the cut taken out, the frame jumps where the two kept parts meet.
  const through = reframeThroughParts(
    [{ t: 0, at: 0.2 }, { t: 4, at: 0.2 }, { t: 6, at: 0.8 }],
    [{ start: 0, end: 2 }, { start: 5, end: 8 }],
  );
  assert.deepEqual(through, [
    { t: 0, at: 0.2 },
    { t: 1.999, at: 0.2 },
    { t: 2, at: 0.5 },
    { t: 3, at: 0.8 },
    { t: 4.999, at: 0.8 },
  ]);

  // Another shot: the frame is there at once, without gliding.
  const shots = scanReframe(
    Buffer.concat(
      Array.from({ length: n }, (_, k) => {
        const f = frame(k < n / 2 ? 6 : 52, k);
        if (k >= n / 2) for (let i = 0; i < f.length; i++) f[i] = Math.min(255, f[i]! + 120);
        return f;
      }),
    ),
    fps,
  );
  assert.deepEqual(shots.cuts.map((c, k) => (c ? k : -1)).filter((k) => k >= 0), [n / 2]);
  const jump = reframePath(shots, 'x', wide.shown);
  assert.ok(jump.some((p, i) => i > 0 && Math.abs(p.t - jump[i - 1]!.t - 0.001) < 1e-6 && p.at - jump[i - 1]!.at > 0.5), JSON.stringify(jump));

  // The crop of the output moves by the path; without one it stays in the middle.
  const probe = { durationSec: 10, width: 1920, height: 1080, hasAudio: false, fps: 30 };
  const args = (reframe: Parameters<typeof videoArgs>[0]['reframe']) => {
    const a = videoArgs({ source: 'in.mp4', logo: null, voice: null, out: 'out.mp4', preset: 'story', probe, cut: { start: 0, length: 10 }, input: plain, reframe }).args;
    return a[a.indexOf('-filter_complex') + 1]!;
  };
  assert.ok(args(null).includes('crop=1080:1920,'));
  assert.ok(args({ axis: 'x', path }).includes(`crop=1080:1920:x='(iw-ow)*(${expr})':y=(ih-oh)/2,`));
  assert.ok(args({ axis: 'y', path }).includes(`crop=1080:1920:x=(iw-ow)/2:y='(ih-oh)*(${expr})',`));
});

test('a wide video made tall keeps the person who walks across it in the frame (FFmpeg)', async (t) => {
  const { captureFfmpeg, findFfmpeg, reframeFps, reframeFrameArgs, reframePath, reframeShown, runFfmpeg, scanReframe, videoArgs, outputSize } =
    await import('./video');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-reframe-test-'));
  const src = join(dir, 'src.mp4');
  // A dark room with a patterned picture on its right wall; a bright figure walks from the left
  // side to the right side in 8 seconds.
  execFileSync(ff.ffmpeg, [
    '-v', 'error',
    '-f', 'lavfi', '-i', 'color=c=0x202020:s=640x360:r=25:d=8',
    '-f', 'lavfi', '-i', 'testsrc2=s=60x60:r=25:d=8',
    '-f', 'lavfi', '-i', 'color=c=white:s=70x180:r=25:d=8',
    '-filter_complex', "[1:v]eq=saturation=0:brightness=-0.35[wall];[0:v][wall]overlay=570:20[room];[room][2:v]overlay=x='30+60*t':y='120+8*sin(t*6)'[v]",
    '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src,
  ]);
  const probe = { durationSec: 8, width: 640, height: 360, hasAudio: false, fps: 25 };
  const cut = { start: 0, length: 8 };
  const signal = new AbortController().signal;
  const input = workerJobInputSchemas['media.video'].parse({
    assetId: '00000000-0000-4000-8000-000000000001',
    presets: ['story'],
    reframe: true,
  });
  const fps = reframeFps(cut.length);
  const scan = scanReframe(
    await captureFfmpeg(ff.ffmpeg, reframeFrameArgs(src, cut, fps), { signal, maxBytes: 1 << 22, timeoutMs: 60_000 }),
    fps,
  );
  assert.ok(Math.abs(scan.maps.length - 32) <= 1, `frames looked at: ${scan.maps.length}`);
  const room = reframeShown(probe, outputSize('story', probe))!;
  const path = reframePath(scan, room.axis, room.shown);
  assert.ok(path.length >= 4 && path.length <= 16, `a few calm moves: ${JSON.stringify(path)}`);

  const make = async (name: string, reframe: Parameters<typeof videoArgs>[0]['reframe']) => {
    const out = join(dir, `${name}.mp4`);
    const plan = videoArgs({ source: src, logo: null, voice: null, out, preset: 'story', probe, cut, input, reframe });
    await runFfmpeg(ff.ffmpeg, plan.args, { signal, cwd: dir });
    return out;
  };
  /** How bright the picture is at a second: the white figure fills a good part of a tall frame. */
  const light = (file: string, sec: number) => {
    const r = spawnSync(
      ff.ffmpeg,
      ['-hide_banner', '-v', 'error', '-ss', String(sec), '-i', file, '-frames:v', '1', '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'],
      { encoding: 'utf8' },
    );
    const m = /YAVG=([\d.]+)/.exec(r.stdout);
    assert.ok(m, r.stderr.slice(-300));
    return Number(m[1]);
  };
  const middle = await make('middle', null);
  const followed = await make('followed', { axis: room.axis, path });
  // Kept in the middle, the frame sees the figure only as it passes; following, it sees it throughout.
  const seen = (file: string) => [1, 2.5, 4, 5.5, 7].map((s) => Math.round(light(file, s)));
  const [m, f] = [seen(middle), seen(followed)];
  assert.ok(m[0]! < 50 && m[4]! < 50 && m[2]! > 68, `in the middle: ${m}`);
  assert.ok(f.every((v) => v > 68), `following: ${f} (in the middle: ${m}); ${JSON.stringify(path)}`);
});

test('an edit plan places the subject on a background picture, with a soft shadow', async (t) => {
  const { loadSharp } = await import('./image');
  const { runEditPlan } = await import('./edit');
  const { editStepsSchema, jobFeatures } = await import('@maris/contracts');
  const sharp = await loadSharp();
  if (!sharp) return t.skip('sharp không có trên máy này');
  const id = (n: number) => `00000000-0000-7000-8000-00000000000${n}`;
  // A red product in the middle of a grey photo; the stand-in for the model keeps the middle.
  const source = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#cc2020' } }).png().toBuffer();
  const ai = async (_op: string, png: Buffer) => {
    const m = await sharp(png).metadata();
    const [w, h] = [m.width!, m.height!];
    const mask = Buffer.alloc(w * h);
    for (let y = Math.floor(h / 4); y < Math.floor((3 * h) / 4); y++)
      mask.fill(255, y * w + Math.floor(w / 4), y * w + Math.floor((3 * w) / 4));
    return sharp(await sharp(png).removeAlpha().png().toBuffer()).joinChannel(mask, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
  };
  const table = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#e0d8c8' } }).jpeg().toBuffer();
  const asked: string[] = [];
  const fetchImage = async (assetId: string) => {
    asked.push(assetId);
    return table;
  };

  // The step needs the background removed first, and is not used with a plain colour.
  const scene = { skill: 'img.scene', params: { assetId: id(2) } } as const;
  assert.ok(!editStepsSchema.safeParse([scene]).success);
  assert.ok(!editStepsSchema.safeParse([{ skill: 'img.remove_bg' }, { skill: 'img.background' }, scene]).success);
  assert.ok(!editStepsSchema.safeParse([{ skill: 'img.remove_bg' }, { skill: 'img.scene', params: { assetId: id(2), sizePct: 5 } }]).success);
  const steps = editStepsSchema.parse([{ skill: 'img.remove_bg' }, scene]);
  assert.deepEqual(steps[1]!.params, { assetId: id(2), sizePct: 70, position: 'bottom', shadow: true });
  assert.deepEqual(jobFeatures('media.ai.image', { steps }), ['media.ai.image.scene']);
  assert.deepEqual(jobFeatures('media.ai.image', { steps: [steps[0]] }), []);

  const input = { planId: id(0), assetId: id(1), steps, format: 'png' as const, preview: false };
  const notes: string[] = [];
  const out = await runEditPlan(sharp, source, input, ai, (_i, label, note) => notes.push(`${label}: ${note}`), fetchImage);
  assert.deepEqual(asked, [id(2)]);
  // The result has the size of the background; the product takes 70% of its height.
  assert.deepEqual([out.width, out.height], [1200, 800]);
  assert.ok(notes.some((n) => n === 'Đặt lên ảnh nền: 1200×800, chủ thể 560×560, có bóng đổ'), notes.join(' | '));
  const at = async (data: Buffer, x: number, y: number) => [...(await sharp(data).removeAlpha().extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer())];
  // The product stands at the bottom in the middle, in its own colour; the corner is the background.
  assert.deepEqual(await at(out.data, 600, 500), [204, 32, 32]);
  const corner = await at(out.data, 20, 20);
  assert.ok(Math.abs(corner[0]! - 224) < 4 && Math.abs(corner[2]! - 200) < 4, String(corner));
  // Just under the product the background is darker (its shadow); far to the side it is not.
  const under = await at(out.data, 600, 758);
  const aside = await at(out.data, 60, 758);
  assert.ok(under[0]! < aside[0]! - 25, `shadow: ${under} beside ${aside}`);

  // Without a shadow nothing is darkened; in the middle the product is centred.
  const flat = await runEditPlan(
    sharp,
    source,
    { ...input, steps: editStepsSchema.parse([{ skill: 'img.remove_bg' }, { skill: 'img.scene', params: { assetId: id(2), shadow: false, position: 'center', sizePct: 50 } }]) },
    ai,
    () => {},
    fetchImage,
  );
  assert.deepEqual(await at(flat.data, 600, 400), [204, 32, 32]);
  const below = await at(flat.data, 600, 610);
  assert.ok(Math.abs(below[0]! - 224) < 4, `no shadow: ${below}`);

  // The preview is small, like the background it is laid on.
  const preview = await runEditPlan(sharp, source, { ...input, preview: true }, ai, () => {}, fetchImage);
  assert.deepEqual([preview.width, preview.height], [512, 341]);
  // Nothing left of the subject, or no way to fetch the background, stops the plan.
  await assert.rejects(runEditPlan(sharp, source, input, async (_op, png) => sharp(png).ensureAlpha(0).png().toBuffer(), () => {}, fetchImage), /Không thấy chủ thể/);
  await assert.rejects(runEditPlan(sharp, source, input, ai, () => {}), /ảnh nền/);
});

test('an edit plan draws the texts of an advert from a template, with a logo', async (t) => {
  const { loadSharp } = await import('./image');
  const { runEditPlan, layoutImage } = await import('./edit');
  const { editStepsSchema, jobFeatures, editStepAssets } = await import('@maris/contracts');
  const sharp = await loadSharp();
  if (!sharp) return t.skip('sharp không có trên máy này');
  const id = (n: number) => `00000000-0000-7000-8000-00000000000${n}`;
  const text = { headline: 'Nước mắm <Phú Quốc> & bạn', sub: 'Ủ chượp 12 tháng', price: '189.000đ', cta: 'Mua ngay' };

  // The layout is the last step; only it may follow the platform size. Defaults are filled in.
  const resize = { skill: 'img.resize_platform', params: { preset: 'feed_portrait', fit: 'cover' } } as const;
  assert.ok(!editStepsSchema.safeParse([{ skill: 'img.layout', params: {} }]).success);
  assert.ok(!editStepsSchema.safeParse([{ skill: 'img.layout', params: text }, resize]).success);
  assert.ok(!editStepsSchema.safeParse([resize, { skill: 'img.remove_bg' }, { skill: 'img.layout', params: text }]).success);
  const steps = editStepsSchema.parse([resize, { skill: 'img.layout', params: { ...text, logoAssetId: id(3) } }]);
  assert.deepEqual(steps[1]!.params, { template: 'band_bottom', ...text, color: '#111827', accent: '#f59e0b', logoAssetId: id(3) });
  assert.deepEqual(jobFeatures('media.ai.image', { steps }), ['media.ai.image.layout']);
  assert.deepEqual(editStepAssets(steps), [{ assetId: id(3), what: 'logo' }]);
  assert.deepEqual(editStepAssets(editStepsSchema.parse([{ skill: 'img.layout', params: text }])), []);

  // Text needs a font on the machine; a build machine without one skips the drawing.
  const probe = await sharp({ text: { text: 'A', font: 'Arial', width: 40, height: 40, rgba: true } }).png().toBuffer().catch(() => null);
  if (!probe || ((await sharp(probe).stats()).channels[3]?.max ?? 0) === 0)
    return t.skip('máy này không có phông chữ');

  const source = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#e0d8c8' } }).png().toBuffer();
  const logo = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#1d4ed8' } }).png().toBuffer();
  const asked: string[] = [];
  const fetchImage = async (assetId: string) => {
    asked.push(assetId);
    return logo;
  };
  const noAi = async () => {
    throw new Error('không dùng AI');
  };
  const input = { planId: id(0), assetId: id(1), steps, format: 'png' as const, preview: false };
  const notes: string[] = [];
  const out = await runEditPlan(sharp, source, input, noAi, (_i, label, note) => notes.push(`${label}: ${note}`), fetchImage);
  assert.deepEqual(asked, [id(3)]);
  assert.deepEqual([out.width, out.height], [1080, 1350]);
  assert.ok(notes.some((n) => n === 'Bố cục quảng cáo: Dải màu ở dưới, 4 dòng chữ, có logo'), notes.join(' | '));
  const at = async (data: Buffer, x: number, y: number) => [...(await sharp(data).removeAlpha().extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer())];
  const near = (a: number[], b: number[], d = 6) => a.every((v, i) => Math.abs(v - b[i]!) <= d);
  // The picture is untouched above the band; the logo is in the top left corner.
  assert.ok(near(await at(out.data, 540, 500), [224, 216, 200]), String(await at(out.data, 540, 500)));
  assert.ok(near(await at(out.data, 80, 70), [29, 78, 216]), String(await at(out.data, 80, 70)));
  // The band at the bottom is dark, with white text and the price and button in the accent colour.
  const laid = await layoutImage(sharp, await sharp(source).resize(1080, 1350, { fit: 'cover' }).png().toBuffer(), steps[1]!.params as never, logo);
  assert.ok(laid.band.top > 1350 / 2 && laid.band.top + laid.band.height === 1350, JSON.stringify(laid.band));
  assert.ok(near(await at(out.data, 1070, laid.band.top + 6), [34, 40, 54], 14), String(await at(out.data, 1070, laid.band.top + 6)));
  const band = await sharp(out.data).removeAlpha().extract({ left: 0, top: laid.band.top, width: 1080, height: laid.band.height }).raw().toBuffer();
  let [white, amber] = [0, 0];
  for (let i = 0; i < band.length; i += 3) {
    const [r, g, b] = [band[i]!, band[i + 1]!, band[i + 2]!];
    if (r > 235 && g > 235 && b > 235) white++;
    if (r > 225 && g > 135 && g < 180 && b < 60) amber++;
  }
  assert.ok(white > 2000, `white text pixels: ${white}`);
  assert.ok(amber > 4000, `price and button pixels: ${amber}`);

  // The other templates: a band at the top (logo below, on the right), or the darkened bottom.
  const base = await sharp(source).resize(1080, 1350, { fit: 'cover' }).png().toBuffer();
  const topped = await layoutImage(sharp, base, { ...steps[1]!.params, template: 'band_top', color: '#fde68a' } as never, logo);
  assert.equal(topped.band.top, 0);
  assert.ok(near(await at(topped.png, 1000, 1270), [29, 78, 216]));
  assert.ok(near(await at(topped.png, 540, 900), [224, 216, 200]));
  const shaded = await layoutImage(sharp, base, { ...steps[1]!.params, template: 'shade_bottom', sub: '', price: '', cta: '' } as never);
  assert.equal(shaded.texts, 1);
  const low = await at(shaded.png, 1070, 1345);
  assert.ok(low[0]! < 90, `shade: ${low}`);
  assert.ok(near(await at(shaded.png, 540, 300), [224, 216, 200]));

  // The preview is small; a logo that cannot be fetched stops the plan.
  const preview = await runEditPlan(sharp, source, { ...input, preview: true }, noAi, () => {}, fetchImage);
  assert.deepEqual([preview.width, preview.height], [410, 512]);
  await assert.rejects(runEditPlan(sharp, source, input, noAi, () => {}), /logo/);
});

test('a video job with music: the music runs under the sound, lowered while the voice speaks', async () => {
  const { videoArgs, VIDEO_FEATURES } = await import('./video').then(async (v) => ({
    ...v,
    VIDEO_FEATURES: (await import('./jobs')).VIDEO_FEATURES,
  }));
  const { workerJobInputSchemas, jobFeatures, jobInputFor } = await import('@maris/contracts');
  const music = '00000000-0000-4000-8000-000000000002';
  const base = { assetId: '00000000-0000-4000-8000-000000000001', presets: ['original'] };
  const parse = (more: object) => workerJobInputSchemas['media.video'].parse({ ...base, ...more });
  const probe = { width: 640, height: 360, durationSec: 10, hasAudio: true, fps: 25 };
  const plan = (more: object, o: { voice?: boolean; music?: boolean; hasAudio?: boolean; parts?: { start: number; end: number }[] } = {}) => {
    const p = videoArgs({
      source: 'in.mp4',
      logo: null,
      voice: o.voice ? 'voice.mp3' : null,
      music: o.music === false ? null : 'music.mp3',
      out: 'o.mp4',
      preset: 'original',
      probe: { ...probe, hasAudio: o.hasAudio ?? true },
      cut: { start: 0, length: 10 },
      input: parse({ musicAssetId: music, ...more }),
      parts: o.parts ?? null,
    });
    return { args: p.args, graph: p.args[p.args.indexOf('-filter_complex') + 1]! };
  };
  // Under the video's own sound: repeated, at its volume, cut to the length, faded out at the end.
  const own = plan({});
  assert.deepEqual(own.args.slice(own.args.indexOf('music.mp3') - 3, own.args.indexOf('music.mp3') + 1), ['-stream_loop', '-1', '-i', 'music.mp3']);
  assert.ok(own.graph.includes('[1:a:0]atrim=0:10,loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.35,afade=t=out:st=9:d=1[music]'), own.graph);
  assert.ok(own.graph.includes('[0:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[spoke];[spoke][music]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[a]'), own.graph);
  assert.ok(!own.graph.includes('sidechaincompress'));
  assert.equal(own.args[own.args.lastIndexOf('-map') + 1], '[a]');
  // A video without sound: the music is its sound.
  const mute = plan({ musicVolume: 0.5 }, { hasAudio: false });
  assert.ok(mute.graph.endsWith('volume=0.5,afade=t=out:st=9:d=1[a]'), mute.graph);
  assert.ok(!mute.graph.includes('amix') && !mute.args.includes('-an'));
  // With a voice-over: the voice is also the key that presses the music down.
  const read = plan({ voiceItemId: music, voiceVersion: 1 }, { voice: true });
  assert.ok(read.graph.includes('[1:a]asplit=2[spoken][cue]'), read.graph);
  assert.ok(read.graph.includes('[0:a]volume=0.25[orig];[spoken]apad[voice];[orig][voice]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,atrim=0:10[said]'), read.graph);
  assert.ok(read.graph.includes(',apad,atrim=0:10[key]'), read.graph);
  assert.ok(read.graph.includes('[loud];[loud][key]sidechaincompress=threshold=0.01:ratio=20:attack=30:release=500:makeup=1:mix=0.6[music]'), read.graph);
  assert.ok(read.graph.includes('[2:a:0]atrim=0:10,loudnorm'), read.graph);
  // Not lowered when asked not to; the voice is then read straight from its file.
  const even = plan({ voiceItemId: music, voiceVersion: 1, duckMusic: false, voiceMix: 'replace' }, { voice: true });
  assert.ok(!even.graph.includes('sidechaincompress') && !even.graph.includes('asplit'));
  assert.ok(even.graph.includes('[1:a]apad,atrim=0:10[said]'), even.graph);
  // With silences taken out, the music is laid after: it does not jump where the video is cut.
  const cut = plan({ cutSilence: true }, { parts: [{ start: 0, end: 4 }, { start: 6, end: 10 }] });
  assert.ok(cut.graph.includes("asetpts=N/SR/TB[said]"), cut.graph);
  assert.ok(cut.graph.includes('[1:a:0]atrim=0:8,loudnorm') && cut.graph.includes(',afade=t=out:st=7:d=1[music]'), cut.graph);
  // Volume 0, or no music file: the plan is what it was before.
  const before = plan({ musicAssetId: null }, { music: false });
  assert.ok(!before.graph.includes('[a]') && before.args[before.args.lastIndexOf('-map') + 1] === '0:a:0');
  const silentMusic = plan({ musicVolume: 0 });
  assert.equal(silentMusic.graph, before.graph);
  assert.ok(!silentMusic.args.includes('music.mp3'));
  // Only a worker that lists the feature gets such a job; another is not told of the fields.
  assert.ok(VIDEO_FEATURES.includes('media.video.music'));
  assert.deepEqual(jobFeatures('media.video', parse({})), []);
  assert.deepEqual(jobFeatures('media.video', parse({ musicAssetId: music })), ['media.video.music']);
  const old = jobInputFor('media.video', parse({}), ['media.video']) as object;
  assert.ok(!('musicAssetId' in old) && !('musicVolume' in old) && !('duckMusic' in old));
  const now = jobInputFor('media.video', parse({}), ['media.video', 'media.video.music']) as object;
  assert.ok('musicAssetId' in now && 'musicVolume' in now && 'duckMusic' in now);
});

test('music is heard under a video, to its end, and gives way to the voice (FFmpeg)', async (t) => {
  const { findFfmpeg, runFfmpeg, videoArgs, probeVideo } = await import('./video');
  const { workerJobInputSchemas } = await import('@maris/contracts');
  const ff = await findFfmpeg();
  if (!ff) return t.skip('Chưa cài FFmpeg trên máy này');
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-music-test-'));
  const lavfi = (...a: string[]) => execFileSync(ff.ffmpeg, ['-v', 'error', ...a]);
  // A video of 8 seconds whose own tone (440 Hz) lasts only 3; a silent one; music (1000 Hz) of
  // 3 seconds, shorter than the video; a voice (300 Hz) that speaks from second 2 to second 4.
  const src = join(dir, 'src.mp4');
  lavfi('-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=8', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '1', src);
  const mute = join(dir, 'mute.mp4');
  lavfi('-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mute);
  const music = join(dir, 'music.mp3');
  lavfi('-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100:duration=3', music);
  const voice = join(dir, 'voice.wav');
  lavfi('-f', 'lavfi', '-i', "sine=frequency=300:sample_rate=24000:duration=4,volume='if(gte(t,2),1,0)':eval=frame", '-ac', '1', voice);
  const signal = new AbortController().signal;
  const id = '00000000-0000-4000-8000-000000000001';
  /** How loud the music (its 1000 Hz) is in a stretch of a result, in dB. */
  const musicDb = (file: string, from: number, to: number) => {
    const r = spawnSync(ff.ffmpeg, ['-hide_banner', '-nostdin', '-i', file, '-vn', '-af', `atrim=${from}:${to},bandpass=f=1000:width_type=h:w=60,volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' });
    const m = /mean_volume: (-?[\d.]+) dB/.exec(r.stderr);
    assert.ok(m, r.stderr);
    return Number(m[1]);
  };
  const make = async (source: string, name: string, more: object, withVoice: boolean) => {
    const probe = await probeVideo(ff.ffprobe, source);
    const out = join(dir, name);
    const plan = videoArgs({
      source,
      logo: null,
      voice: withVoice ? voice : null,
      music,
      out,
      preset: 'original',
      probe,
      cut: { start: 0, length: probe.durationSec },
      input: workerJobInputSchemas['media.video'].parse({ assetId: id, presets: ['original'], musicAssetId: id, musicVolume: 0.5, ...more }),
    });
    await runFfmpeg(ff.ffmpeg, plan.args, { signal, cwd: dir });
    const made = await probeVideo(ff.ffprobe, out);
    assert.ok(made.hasAudio, name);
    assert.ok(Math.abs(made.durationSec - probe.durationSec) < 0.2, `${name} is ${made.durationSec} s long`);
    return out;
  };
  // Under the video's own sound: the music repeats past its 3 seconds and past the end of the
  // video's own sound, and fades out over the last second.
  const own = await make(src, 'own.mp4', {}, false);
  const steady = musicDb(own, 0.5, 2.5);
  assert.ok(steady > -40, `music at ${steady} dB`);
  assert.ok(Math.abs(musicDb(own, 4, 6.5) - steady) < 3, 'the music goes on after the video has no sound of its own');
  assert.ok(musicDb(own, 7.6, 8) < steady - 6, 'the music fades out at the end');
  // A video without sound gets the music as its sound.
  const silent = await make(mute, 'silent.mp4', {}, false);
  assert.ok(Math.abs(musicDb(silent, 0.5, 2.5) - steady) < 3);
  // With a voice: the music is lower while the voice speaks (2–4 s) than before it, and is back after.
  const read = await make(src, 'read.mp4', { voiceItemId: id, voiceVersion: 1 }, true);
  const quiet = musicDb(read, 2.5, 3.9);
  assert.ok(Math.abs(musicDb(read, 0.5, 1.9) - steady) < 3);
  assert.ok(quiet < steady - 4 && quiet > steady - 14, `music at ${quiet} dB under the voice, ${steady} dB alone`);
  assert.ok(Math.abs(musicDb(read, 5.5, 6.5) - steady) < 3, 'the music comes back after the voice');
  // Asked not to lower it: the music stays where it was.
  const even = await make(src, 'even.mp4', { voiceItemId: id, voiceVersion: 1, duckMusic: false, voiceMix: 'replace' }, true);
  assert.ok(Math.abs(musicDb(even, 2.5, 3.9) - steady) < 3);
  // Music that starts very quietly (Sprint 88), 27 dB under the other file: it is levelled first,
  // so it is heard about as loud as the other one instead of not at all.
  lavfi('-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100:duration=3,volume=0.045', music);
  const soft = await make(src, 'soft.mp4', {}, false);
  assert.ok(Math.abs(musicDb(soft, 0.5, 2.5) - steady) < 4, `quiet music at ${musicDb(soft, 0.5, 2.5)} dB, the other at ${steady} dB`);
});

test('assembling: texts and subtitles are printed in the colours asked for (FFmpeg)', async (t) => {
  const { assColour, assembleTexts, findFfmpeg } = await import('./video');
  // ASS writes a colour blue first.
  assert.equal(assColour('#ffd400'), '&H0000D4FF');
  assert.equal(assColour('#1a2b3c'), '&H003C2B1A');
  const style = (ass: string) => ass.split('\n').find((l) => l.startsWith('Style: Default'))!;
  const texts = [{ text: 'MUA NGAY', when: 'whole' as const, position: 'middle' as const, seconds: 3 }];
  // White with a black outline unless asked otherwise, as before.
  assert.ok(style(assembleTexts(texts, 640, 360, 2)).includes(',&H00FFFFFF,&H000000FF,&H00000000,&H00000000,'));
  const ass = assembleTexts(texts, 640, 360, 2, [], [], { color: '#ffd400', outline: '#0000ff' });
  assert.ok(style(ass).includes(',&H0000D4FF,&H000000FF,&H00FF0000,&H00000000,'), style(ass));

  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { loadSharp } = await import('./image');
  const sharp = (await loadSharp())!;
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'maris-text-colour-test-'));
  writeFileSync(join(dir, 'texts.ass'), ass);
  const png = execFileSync(
    ff.ffmpeg,
    ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x808080:size=640x360:rate=25:duration=2', '-vf', 'subtitles=texts.ass:charenc=UTF-8', '-ss', '1', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'],
    { cwd: dir, maxBuffer: 16 * 1024 * 1024 },
  );
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let yellow = 0;
  let blue = 0;
  let white = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (r > 200 && g > 160 && b < 80) yellow++;
    else if (b > 180 && r < 80 && g < 80) blue++;
    else if (r > 230 && g > 230 && b > 230) white++;
  }
  // The letters are yellow, their outline blue, and nothing is left white.
  assert.ok(yellow > 300, `yellow ${yellow}`);
  assert.ok(blue > 300, `blue ${blue}`);
  assert.equal(white, 0);
});

test('assembling: text on a covered area fits inside it and goes on the widest area', async () => {
  const { assembleSpots, assembleTexts, fitToBand, lineWidth } = await import('./video');
  const size = 86; // the usual size on a 1080 x 1920 frame
  const inside = (t: { rows: string[]; fs: number }, w: number, h: number) => {
    for (const r of t.rows) assert.ok(lineWidth(r) * 1.1 * t.fs <= w * 0.92, `${r} at ${t.fs}`);
    assert.ok(t.rows.length * t.fs * 1.2 <= h * 0.85, `${t.rows.length} rows at ${t.fs}`);
  };
  // What fits is left as written, at the usual size.
  assert.deepEqual(fitToBand(['Mua ngay'], 864, 192, size), { rows: ['Mua ngay'], fs: 86 });
  // Rows the writer chose are kept when they fit.
  assert.deepEqual(fitToBand(['Mua ngay', 'hôm nay'], 864, 250, size).rows, ['Mua ngay', 'hôm nay']);
  // A sentence in an area like the one of the report (60% of the frame wide, 7.6% high) is
  // wrapped into the rows that give the largest letters, all inside the area.
  const line = 'Chú ý nhìn, chiếc phao này hiện đang điều chỉnh ở trạng thái toàn gỗ';
  const inMid = fitToBand([line], 650, 146, size);
  assert.equal(inMid.rows.join(' '), line);
  assert.ok(inMid.rows.length >= 2 && inMid.fs >= 25, `${inMid.rows.length} rows at ${inMid.fs}`);
  inside(inMid, 650, 146);
  // A thin area (3.2% high) is not grown and not overrun: the letters shrink until they fit.
  const thin = fitToBand([line], 810, 62, size);
  inside(thin, 810, 62);
  assert.ok(thin.fs < 39, `${thin.fs}`);
  // Rows are broken where a phrase ends or starts, not inside a word of two syllables.
  assert.deepEqual(fitToBand(['Hôm nay mình sẽ hướng dẫn các bạn cách câu cá, rất đơn giản thôi'], 900, 250, size).rows, [
    'Hôm nay mình sẽ hướng dẫn',
    'các bạn cách câu cá,',
    'rất đơn giản thôi',
  ]);
  // One long word is not broken, and shrinks to the area's width.
  const word = fitToBand(['Supercalifragilistic'], 200, 40, size);
  assert.deepEqual(word.rows, ['Supercalifragilistic']);
  inside(word, 200, 40);

  // Of two areas, the text goes on the wider one, not on the one with more surface.
  const block = { x: 20, y: 35, w: 60, h: 8, mode: 'color' as const, color: '#888888' };
  const strip = { x: 12, y: 74, w: 76, h: 3.2, mode: 'color' as const, color: '#888888' };
  const [spot] = assembleSpots(
    [{ file: 'a', start: 0, length: 5, hasAudio: true, covers: [block, strip], width: 1080, height: 1920 }],
    'cover',
    1080,
    1920,
  );
  assert.deepEqual(spot!.spot, { mid: 75.6, midX: 50, w: 76, h: 3.2, color: '#888888' });
  // As wide: the lower one.
  const [low] = assembleSpots(
    [{ file: 'a', start: 0, length: 5, hasAudio: true, covers: [{ ...strip, y: 10 }, strip], width: 1080, height: 1920 }],
    'cover',
    1080,
    1920,
  );
  assert.equal(low!.spot!.mid, 75.6);
  // The subtitle of the part is printed there, in one row small enough to stay inside the thin area.
  const [sub] = assembleTexts([], 1080, 1920, 5, [spot!], [{ from: 0, to: 4, text: line, spot: spot!.spot }])
    .split('\n')
    .filter((l) => l.startsWith('Dialogue'));
  assert.match(sub!, /\{\\an5\\q2\\pos\(540,1452\)\\fs23\\bord1\.8\}[^\\]+$/);
});

test('a text search looks at two frames a second, so a short title is seen (Sprint 101)', async () => {
  const { textFrameCount, textAreaSeconds, textAreasResultSchema, FIND_TEXT } = await import(
    '@maris/contracts'
  );
  assert.equal(textFrameCount(5), FIND_TEXT.frames);
  assert.equal(textFrameCount(35.5), 71);
  assert.equal(textFrameCount(600), FIND_TEXT.framesMax);
  assert.equal(textFrameCount(Number.NaN), FIND_TEXT.frames);
  // A title seen in frames 0 to 2 of 71 of a 35.5 s video (one every half second): covered
  // from the start to halfway to the next frame.
  assert.deepEqual(textAreaSeconds(0, 2, 71, 35.5), { toSec: 1.3 });
  assert.equal(textAreasResultSchema.safeParse({ frames: 71, areas: [] }).success, true);
  assert.equal(textAreasResultSchema.safeParse({ frames: 121, areas: [] }).success, false);
});

test('old text is covered only while it shows (FFmpeg)', async (t) => {
  const { coverFilters, coverSpot, assembleArgs, findFfmpeg } = await import('./video');
  const { textAreaSeconds, coversFromTextAreas, jobFeatures } = await import('@maris/contracts');
  // 24 frames of a 12 s video: one every half second. Seen in frames 6 to 9: from 2.75 s to 4.75 s.
  assert.deepEqual(textAreaSeconds(6, 9, 24, 12), { fromSec: 2.8, toSec: 4.8 });
  // Seen from the first frame, or to the last: from the start, or to the end.
  assert.deepEqual(textAreaSeconds(0, 9, 24, 12), { toSec: 4.8 });
  assert.deepEqual(textAreaSeconds(6, 23, 24, 12), { fromSec: 2.8 });
  assert.deepEqual(textAreaSeconds(0, 23, 24, 12), {});
  const found = coversFromTextAreas({
    frames: 24,
    areas: [
      { x: 10, y: 80, w: 80, h: 8, share: 0.9, color: '#202020' },
      { x: 30, y: 40, w: 40, h: 8, share: 0.2, first: 6, last: 9, fromSec: 2.8, toSec: 4.8 },
    ],
  });
  assert.deepEqual(found[1], { x: 30, y: 40, w: 40, h: 8, mode: 'blur', color: '#000000', fromSec: 2.8, toSec: 4.8 });
  assert.equal('fromSec' in found[0]!, false);
  assert.deepEqual(jobFeatures('media.video', { covers: [found[0]] }), ['media.video.covers']);
  assert.deepEqual(jobFeatures('media.video', { covers: found }), ['media.video.covers', 'media.cover_times']);
  assert.ok(jobFeatures('media.assemble', { clips: [{ covers: found }] }).includes('media.cover_times'));
  // In the filters: by the times of the picture, which starts `shift` seconds into the video.
  const band = { x: 10, y: 80, w: 80, h: 8, mode: 'color' as const, color: '#202020', fromSec: 2.8, toSec: 4.8 };
  const g = coverFilters([band, { ...found[1]!, fromSec: 2, toSec: undefined }], 640, 360, '0:v', '', 1)!.graph;
  assert.ok(g[0]!.endsWith(":t=fill:enable='between(t,1.800,3.800)'[cv0]"), g[0]);
  assert.ok(g[3]!.endsWith(":enable='gte(t,1.000)'[cv1]"), g[3]);
  // Text that is over before the picture starts is not covered at all.
  assert.equal(coverFilters([band], 640, 360, '0:v', '', 5), null);
  // The text goes on the widest area, not on the one with more surface.
  const block = { x: 30, y: 30, w: 40, h: 30, mode: 'color' as const, color: '#808080' };
  assert.equal(coverSpot({ covers: [block, band], fit: 'cover' }, 'original', { width: 640, height: 360 }, 640, 360)!.w, 80);
  // An assembled part is covered by the times of its own video.
  const plan = assembleArgs({
    parts: [{ file: 'a.mp4', start: 2, length: 4, hasAudio: false, covers: [band], width: 640, height: 360 }],
    fit: 'cover',
    width: 640,
    height: 360,
    background: '#000000',
    quality: 'standard',
    music: null,
    clipVolume: 1,
    out: 'o.mp4',
  });
  assert.ok(plan.args.join(' ').includes("enable='between(t,0.800,2.800)'"), plan.args.join(' '));

  const ff = await findFfmpeg();
  if (!ff) return t.skip('FFmpeg is not installed on this machine');
  const { execFileSync } = await import('node:child_process');
  // A grey picture with a red band covered from 1 s to 2 s: before and after, the band shows red.
  const red = coverFilters([{ x: 0, y: 0, w: 100, h: 100, mode: 'color', color: '#00ff00', fromSec: 1, toSec: 2 }], 64, 64)!;
  const px = (at: number) =>
    execFileSync(ff.ffmpeg, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=64x64:rate=10:duration=3',
      '-filter_complex', `${red.graph.join(';')}`, '-map', `[${red.label}]`,
      '-ss', String(at), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ]).subarray(0, 3);
  assert.ok(px(0.5)[0]! > 200 && px(0.5)[1]! < 60, `0.5 s ${[...px(0.5)]}`);
  assert.ok(px(1.5)[1]! > 200 && px(1.5)[0]! < 60, `1.5 s ${[...px(1.5)]}`);
  assert.ok(px(2.5)[0]! > 200 && px(2.5)[1]! < 60, `2.5 s ${[...px(2.5)]}`);
});

test('old text is hidden by bands line by line, joined where lines meet (Sprint 111)', async () => {
  const { bandOfLine, mergeBands, coverFilters, partBands } = await import('./video');
  // A line's band reaches past its box by 0.15 of its height above and below (Sprint 116, the
  // owner: "che đúng bằng chỗ cũ thôi"; 0.35 before), half that aside, in the colour around the
  // line, or the area's when the line has none.
  const line = { x: 20, y: 70, w: 60, h: 4, fromSec: 1, toSec: 3, color: '#112233' };
  const b = bandOfLine(line, '#ffffff');
  assert.deepEqual(b, { x: 19.7, y: 69.4, w: 60.6, h: 5.2, mode: 'color', color: '#112233', fromSec: 1, toSec: 3 });
  assert.equal(bandOfLine({ x: 0, y: 0, w: 10, h: 2 }, '#ffffff').color, '#ffffff');
  assert.equal(bandOfLine({ x: 0, y: 0, w: 10, h: 2 }, '#ffffff').x, 0);
  // Two lines of a title at once become one band, in the colour of the larger; a line elsewhere
  // or at another time stays apart.
  const top = { x: 10, y: 10, w: 80, h: 5, mode: 'color' as const, color: '#aaaaaa', fromSec: 0, toSec: 4 };
  const under = { x: 20, y: 16, w: 40, h: 4, mode: 'color' as const, color: '#bbbbbb', fromSec: 2, toSec: 6 };
  const far = { x: 10, y: 60, w: 80, h: 5, mode: 'color' as const, color: '#cccccc', fromSec: 0, toSec: 4 };
  const later = { x: 10, y: 10, w: 80, h: 5, mode: 'color' as const, color: '#dddddd', fromSec: 7 };
  const merged = mergeBands([top, under, far, later]);
  assert.equal(merged.length, 3);
  assert.deepEqual(merged[0], { x: 10, y: 10, w: 80, h: 10, mode: 'color', color: '#aaaaaa', toSec: 6 });
  assert.deepEqual(merged.slice(1), [far, later]);
  // The filter lays one box per joined band, each while it shows; no band of the whole area.
  const cover = {
    x: 0, y: 60, w: 100, h: 30, mode: 'color' as const, color: '#000000',
    pieces: [{ x: 10, y: 70, w: 80, h: 4, toSec: 2, color: '#123456' }, { x: 30, y: 80, w: 40, h: 4, fromSec: 3 }],
  };
  const g = coverFilters([cover], 1000, 1000)!;
  assert.equal(g.graph.length, 2);
  assert.ok(g.graph[0]!.includes('color=0x123456@1') && g.graph[0]!.includes("between(t,0.000,2.000)"), g.graph[0]);
  assert.ok(g.graph[1]!.includes('color=0x000000@1') && g.graph[1]!.includes("gte(t,3.000)"), g.graph[1]);
  assert.ok(!g.graph.some((l) => l.includes('w=1000:h=300')));
  // A new line sits on the bands that show while its part does.
  assert.deepEqual(partBands({ covers: [cover], start: 0, length: 2 }).map((x) => x.y), [69.4]);
  assert.deepEqual(partBands({ covers: [cover], start: 4, length: 2 }).map((x) => x.y), [79.4]);
  assert.deepEqual(partBands({ covers: [{ ...cover, mode: 'blur' }], start: 4, length: 2 }).map((x) => x.y), [60]);
});

test('lines keep their colour for workers that know it, and unsure text is not covered (Sprint 111)', async () => {
  const { jobInputFor, coversFromTextAreas, COVER_SURE_MIN } = await import('@maris/contracts');
  const covers = [{ x: 0, y: 70, w: 100, h: 10, mode: 'color', color: '#000000', pieces: [{ x: 1, y: 71, w: 50, h: 4, color: '#123456' }] }];
  const input = { clips: [{ assetId: 'a', covers }] };
  const old = jobInputFor('media.assemble', input, ['media.assemble.covers', 'media.assemble.subtitles', 'media.cover_pieces', 'media.assemble.captions']) as { clips: { covers: { pieces: object[] }[] }[] };
  assert.deepEqual(old.clips[0]!.covers[0]!.pieces[0], { x: 1, y: 71, w: 50, h: 4 });
  const now = jobInputFor('media.assemble', input, ['media.assemble.covers', 'media.assemble.subtitles', 'media.cover_pieces', 'media.assemble.captions', 'media.cover_bands']) as typeof old;
  assert.deepEqual(now.clips[0]!.covers[0]!.pieces[0], { x: 1, y: 71, w: 50, h: 4, color: '#123456' });
  const video = jobInputFor('media.video', { covers }, ['media.video.covers', 'media.cover_pieces']) as { covers: { pieces: object[] }[] };
  assert.ok(!('color' in video.covers[0]!.pieces[0]!));
  const area = (sure: number) => ({ x: 10, y: 70, w: 80, h: 5, share: 1, text: 'abc', sure, color: '#101010', pieces: [{ x: 10, y: 70, w: 80, h: 5, first: 0, last: 1, color: '#ABCDEF' }] });
  const found = coversFromTextAreas({ frames: 2, areas: [area(0.95), area(COVER_SURE_MIN - 0.01)] });
  assert.equal(found.length, 1);
  assert.equal(found[0]!.pieces![0]!.color, '#abcdef');
});

test('a line of the script reads at one size on any band, inside the frame (Sprint 111)', async () => {
  const { assembleTexts, CAPTION_SIZE, CAPTION_SHRINK_MIN } = await import('./video');
  const thin = { mid: 75, midX: 50, w: 40, h: 1.5 };
  const text = 'Với hệ thống phanh kép, bạn sẽ dễ dàng bắt được những con cá lớn mà không lo bị rối dây.';
  const ass = assembleTexts([], 1080, 1920, 10, [], [
    { from: 0, to: 5, text, spot: thin, caption: true },
    { from: 5, to: 10, text, spot: thin },
  ]);
  const all = ass.split('\n').filter((l) => l.startsWith('Dialogue'));
  const caption = all[0];
  const subtitle = all[all.length - 1];
  const fs = (l: string) => Number(/\\fs(\d+(?:\.\d+)?)/.exec(l)![1]);
  // The caption shrinks no further than reads (Sprint 112); a subtitle on the same thin band shrinks to it.
  assert.ok(fs(caption!) >= Math.round(Math.round(1080 * 0.08 * CAPTION_SIZE) * CAPTION_SHRINK_MIN), caption);
  assert.ok(fs(subtitle!) < 30, subtitle);
  assert.ok(caption!.includes('\\pos(540,'), caption);
  // A band at the very top still leaves the caption inside the frame.
  const top = assembleTexts([], 1080, 1920, 5, [], [{ from: 0, to: 5, text, spot: { mid: 1, midX: 50, w: 40, h: 2 }, caption: true }]);
  const y = Number(/\\pos\(540,(\d+)\)/.exec(top)![1]);
  assert.ok(y - Math.round(1080 * 0.08 * CAPTION_SIZE) / 2 > 80, top);
});

test('a band never hides most of the picture (Sprint 111)', async () => {
  const { mergeBands, BAND_MAX_H } = await import('./video');
  const band = (y: number, h: number) => ({ x: 10, y, w: 80, h, mode: 'color' as const, color: '#000000' });
  // Too tall to be over a line of text: left out.
  assert.deepEqual(mergeBands([band(10, BAND_MAX_H + 5)]), []);
  // Lines stacked down the frame are joined only up to the tallest band.
  const stacked = mergeBands([band(10, 6), band(16, 6), band(22, 6), band(28, 6), band(34, 6)]);
  assert.ok(stacked.length > 1 && stacked.every((b) => b.h <= BAND_MAX_H), JSON.stringify(stacked));
});

test('a line of the script sits inside a box of its band, grown only to hold it (Sprint 111)', async () => {
  const { assembleTexts } = await import('./video');
  const text = 'Với hệ thống phanh kép, bạn sẽ dễ dàng bắt được những con cá lớn mà không lo bị rối dây.';
  const spot = { mid: 75, midX: 50, w: 70, h: 2, color: '#112233' };
  const ass = assembleTexts([], 1080, 1920, 5, [], [{ from: 0, to: 5, text, spot, caption: true }]);
  const [box, line] = ass.split('\n').filter((l) => l.startsWith('Dialogue'));
  // The box, in the band's colour, under the line: as wide as the band at least, tall enough.
  assert.ok(box!.startsWith('Dialogue: 0,') && box!.includes('\\1c&H332211&') && box!.includes('\\p1}m 0 0 l '), box);
  const [, bw, bh] = /l (\d+) 0 \d+ (\d+) 0/.exec(box!)!.map(Number);
  assert.ok(bw! >= 0.7 * 1080 && bh! > 0.02 * 1920, box);
  const fs = Number(/\\fs(\d+)/.exec(line!)![1]);
  const rows = line!.split('}')[1]!.split('\\N').length;
  assert.ok(bh! >= rows * fs * 1.2, `${bh} ${rows} ${fs}`);
  assert.ok(line!.startsWith('Dialogue: 1,'), line);
  // Without a band colour (a blurred area), no box.
  const plain = assembleTexts([], 1080, 1920, 5, [], [{ from: 0, to: 5, text, spot: { ...spot, color: undefined }, caption: true }]);
  assert.ok(plain.split('\n').filter((l) => l.startsWith('Dialogue')).every((l) => !l.includes('\\p1')), plain);
});

test('a long line of the script shows a phrase at a time, in a box no larger than the band needs (Sprint 112)', async () => {
  const { assembleTexts, captionPieces, phraseRows, lineWidth } = await import('./video');
  const text = 'Bạn có thích câu cá không? Đây là một sản phẩm không thể thiếu cho mỗi người đam mê.';
  // Rows break where a reader pauses.
  assert.deepEqual(phraseRows(text.split(' '), 14).slice(0, 1), ['Bạn có thích câu cá không?']);
  // One line read over two parts, on a band of one row of old subtitles.
  const spot = { mid: 75, midX: 50, w: 74, h: 4.6, color: '#998877' };
  const cues = [
    { from: 0, to: 2.5, text, spot, caption: true },
    { from: 2.5, to: 5, text, spot, caption: true },
  ];
  const pieces = captionPieces(cues, 1080, 1920, Math.round(1080 * 0.08));
  assert.ok(pieces.length >= 3, JSON.stringify(pieces));
  // One row at a time, shown one after another from the start of the line to its end.
  assert.ok(pieces.every((p) => p.rows.length === 1), JSON.stringify(pieces));
  assert.equal(pieces[0]!.from, 0);
  assert.equal(pieces[pieces.length - 1]!.to, 5);
  for (let i = 1; i < pieces.length; i++) assert.ok(Math.abs(pieces[i]!.from - pieces[i - 1]!.to) < 0.01);
  // The box: at least the band, hardly taller than it, and no wider than the words need.
  for (const p of pieces) {
    const b = p.box!;
    const words = Math.max(...p.rows.map(lineWidth)) * p.fs * 1.1;
    assert.ok(b.w >= 0.74 * 1080 - 1 && b.h <= 0.046 * 1920 * 1.3, JSON.stringify(p));
    assert.ok(b.w <= Math.max(0.74 * 1080 + 1, words + 0.6 * p.fs + 1), JSON.stringify(p));
  }
  const ass = assembleTexts([], 1080, 1920, 5, [], cues);
  assert.ok(!ass.includes(text), 'the whole line is never printed at once');
  // Over a part that covers nothing, no box: the words sit at the bottom.
  const bare = captionPieces([{ from: 0, to: 3, text, spot: null, caption: true }], 1080, 1920, 86);
  assert.ok(bare.every((p) => p.box === null && p.rows.length <= 2), JSON.stringify(bare));
});

test('over short old text the box hugs the band of the moment, the letters shrinking to fit (Sprint 112)', async () => {
  const { captionPieces, CAPTION_SIZE, CAPTION_SHRINK_MIN } = await import('./video');
  const text = 'Đầu phao ngắn gọn, phần chân được gia cố chắc nên dùng được lâu.';
  const wide = { mid: 75, midX: 50, w: 74, h: 5, color: '#112233' };
  const short = { mid: 75, midX: 50, w: 25, h: 5, color: '#445566' };
  // The part's widest band is 74 % wide, but only a short line shows in its second half.
  const cue = {
    from: 0,
    to: 6,
    text,
    spot: wide,
    caption: true,
    bands: [
      { from: 0, to: 3, spot: wide },
      { from: 3, to: 6, spot: short },
    ],
  };
  const pieces = captionPieces([cue], 1080, 1920, 86);
  const want = Math.round(86 * CAPTION_SIZE);
  const late = pieces.filter((p) => p.from >= 3);
  assert.ok(late.length > 0, JSON.stringify(pieces));
  for (const p of late) {
    // Far narrower than the widest band, in the short band's colour, letters still readable.
    assert.ok(p.box!.w < 0.6 * 1080, JSON.stringify(p));
    assert.equal(p.box!.color, '#445566');
    assert.ok(p.fs >= Math.round(want * CAPTION_SHRINK_MIN) && p.fs <= want, JSON.stringify(p));
  }
  for (const p of pieces.filter((x) => x.to <= 3)) assert.equal(p.box!.color, '#112233');
});


test('a band near an edge reaches it, and a logo in a corner is covered whole (Sprint 114)', async () => {
  const { bandOfLine, mergeBands, partBands, cornerBand, BAND_MAX_H } = await import('./video');
  // The owner's logo: a mark and a name 16 % tall, 1.6 % from the left edge.
  const logo = bandOfLine({ x: 1.6, y: 3.8, w: 40.3, h: 16.1, fromSec: 0, toSec: 5 }, '#9aa2ba');
  assert.equal(logo.x, 0);
  assert.equal(logo.y, 0);
  assert.ok(logo.h > BAND_MAX_H && cornerBand(logo), JSON.stringify(logo));
  assert.deepEqual(mergeBands([logo]).map((b) => [b.x, b.y]), [[0, 0]]);
  // A band as tall in the middle of the picture is still left out.
  assert.deepEqual(mergeBands([{ ...logo, x: 30 }]), []);
  // A line away from the edges keeps its margins.
  const line = bandOfLine({ x: 20, y: 70, w: 60, h: 4 }, '#000000');
  assert.ok(line.x > 0 && line.x + line.w < 100, JSON.stringify(line));
  // The logo's band is no place for a line of the script.
  const part = { start: 0, length: 5, covers: [{ x: 1.6, y: 3.8, w: 40.3, h: 16.1, mode: 'color' as const, color: '#9aa2ba', pieces: [{ x: 1.6, y: 3.8, w: 40.3, h: 16.1, fromSec: 0, toSec: 5 }] }] };
  assert.deepEqual(partBands(part), []);
});

test('lines of the script at one fixed place, in a dark box that takes in the band under it (Sprint 114)', async () => {
  const { captionPieces, assembleTexts, CAPTION_FIXED_Y } = await import('./video');
  const text = 'Phanh kép chống rối dây: hai hàng mười bi nam châm và phanh ly tâm sáu nấc.';
  const top = { mid: 10, midX: 50, w: 70, h: 5, color: '#112233' };
  const low = { mid: 77, midX: 50, w: 80, h: 4, color: '#445566' };
  const cue = {
    from: 0,
    to: 6,
    text,
    spot: top,
    caption: true,
    bands: [
      { from: 0, to: 3, spot: top },
      { from: 3, to: 6, spot: low },
    ],
  };
  const pieces = captionPieces([cue], 1080, 1920, 86, 'fixed');
  assert.ok(pieces.length >= 2, JSON.stringify(pieces));
  assert.equal(pieces[0]!.from, 0);
  assert.equal(pieces[pieces.length - 1]!.to, 6);
  for (const p of pieces) {
    // Always the same place, dark and see-through, never on the band at the top: on the low band,
    // where the old subtitles were (Sprint 116), even before that band shows.
    assert.equal(p.box!.cy, Math.round(1920 * 0.77));
    assert.equal(p.box!.color, '#000000');
    assert.ok(p.box!.alpha! > 0, JSON.stringify(p));
    // One row in letters about as big as the old subtitles' (Sprint 116: "vẫn to").
    assert.equal(p.rows.length, 1, JSON.stringify(p));
    assert.ok(p.fs < Math.round(86 * 0.72), JSON.stringify(p));
  }
  // While the low band shows, the box covers it whole (no strip of it around the box).
  for (const p of pieces.filter((x) => x.from >= 3)) {
    assert.ok(p.box!.w >= 0.8 * 1080 - 2, JSON.stringify(p));
    assert.ok(p.box!.y <= (0.77 - 0.02) * 1920 + 1 && p.box!.y + p.box!.h >= (0.77 + 0.02) * 1920 - 1, JSON.stringify(p));
  }
  // A new box starts where the sentence pauses.
  assert.equal(pieces[0]!.rows.join(' '), 'Phanh kép chống rối dây:');
  // Before it shows, the box is only as large as its words.
  assert.ok(pieces[0]!.box!.w < 0.8 * 1080 - 2, JSON.stringify(pieces[0]));
  // In the subtitles file the box is drawn nearly solid over the old subtitles (Sprint 116), so
  // the bands under it do not show through, and see-through elsewhere.
  const ass = assembleTexts([], 1080, 1920, 6, [], [cue], undefined, 'fixed');
  assert.ok(ass.includes('\\1c&H000000&\\1a&H18&\\p1'), ass);
  const high = { ...cue, bands: [{ from: 0, to: 6, spot: top }] };
  const open = assembleTexts([], 1080, 1920, 6, [], [high], undefined, 'fixed');
  assert.ok(open.includes('\\1c&H000000&\\1a&H50&\\p1'), open);
});

test('fixed lines move onto old subtitles low in the frame, one row, box no larger than the old line (Sprint 116)', async () => {
  const { captionPieces, CAPTION_FIXED_Y, twoRows, lineWidth } = await import('./video');
  const line = (spots: { mid: number; h: number }[]) => ({
    from: 0,
    to: 4,
    text: 'Rãnh trơn, đâm cá nhanh và ngọt.',
    spot: null,
    caption: true,
    bands: spots.map((s, i) => ({ from: i, to: i + 1, spot: { midX: 50, w: 80, color: '#e0e0e0', ...s } })),
  });
  // Old subtitles one and two rows high at the bottom: the words in one row at their place, the
  // box covering the old line of the moment and no more.
  const spots = [{ mid: 87.6, h: 3.4 }, { mid: 87.7, h: 7 }];
  const low = captionPieces([line(spots)], 1080, 1920, 86, 'fixed');
  for (const p of low) {
    assert.equal(p.rows.length, 1, JSON.stringify(p));
    assert.ok(Math.abs(p.box!.cy - 0.8765 * 1920) < 4, JSON.stringify(p));
    const mid = (p.from + p.to) / 2;
    const s = mid < 2 ? spots[Math.floor(mid)]! : null;
    if (s) {
      assert.ok(p.box!.y <= (s.mid - s.h / 2) * 19.2 + 1 && p.box!.y + p.box!.h >= (s.mid + s.h / 2) * 19.2 - 1, JSON.stringify(p));
      assert.ok(p.box!.w >= 0.8 * 1080 - 2, JSON.stringify(p));
    } else assert.ok(p.box!.h <= p.fs * 1.4 && p.box!.w < 0.8 * 1080, JSON.stringify(p));
  }
  // Old subtitles erased rather than covered: the words just where they were, with no box.
  const gone = line(spots);
  gone.bands = gone.bands.map((b) => ({ ...b, spot: { ...b.spot, color: undefined as unknown as string, erase: true } }));
  for (const p of captionPieces([gone], 1080, 1920, 86, 'fixed')) {
    assert.equal(p.box!.color, undefined, JSON.stringify(p));
    assert.ok(Math.abs(p.box!.cy - 0.8765 * 1920) < 4, JSON.stringify(p));
  }
  // Erased lines low but spread over more than a fifth of the frame: the words on the erased line
  // shown longest, still with no box (the owner's reel video, 12-06).
  const spread = line([{ mid: 72.5, h: 5 }, { mid: 72.5, h: 5 }, { mid: 90, h: 3 }]);
  spread.bands = spread.bands.map((b) => ({ ...b, spot: { ...b.spot, color: undefined as unknown as string, erase: true } }));
  for (const p of captionPieces([spread], 1080, 1920, 86, 'fixed')) {
    assert.equal(p.box!.color, undefined, JSON.stringify(p));
    assert.ok(Math.abs(p.box!.cy - 0.725 * 1920) < 4, JSON.stringify(p));
  }
  // Old text high in the frame, or a tall block low, does not move the place.
  for (const spots of [[{ mid: 12, h: 5 }], [{ mid: 80, h: 30 }]])
    for (const p of captionPieces([line(spots)], 1080, 1920, 86, 'fixed'))
      assert.equal(p.box!.cy, Math.round(1920 * CAPTION_FIXED_Y));
  // Two rows break where the phrase pauses when that is about as even, else as evenly as can be.
  const room = lineWidth('Rãnh trơn, đâm cá nhanh') + 1;
  assert.deepEqual(twoRows('Rãnh trơn, đâm cá nhanh và ngọt.'.split(' '), room), ['Rãnh trơn,', 'đâm cá nhanh và ngọt.']);
  assert.deepEqual(twoRows('một hai ba bốn năm sáu bảy tám'.split(' '), 100), ['một hai ba bốn', 'năm sáu bảy tám']);
});

test('assembling: the owner\'s logo goes over the whole video, under the texts (Sprint 114)', async () => {
  const { assembleArgs } = await import('./video');
  const part = { file: 'a.mp4', start: 0, length: 4, hasAudio: true, width: 1080, height: 1920 };
  const plan = assembleArgs({
    parts: [part],
    music: { file: 'm.mp3', volume: 0.2 },
    clipVolume: 1,
    width: 1080,
    height: 1920,
    fit: 'cover',
    background: '#000000',
    quality: 'standard',
    texts: true,
    logo: { file: 'logo.png', position: 'top-left', sizePct: 20, opacity: 1, marginPct: 3 },
    out: 'out.mp4',
  });
  const inputs = plan.args.flatMap((a, i) => (plan.args[i - 1] === '-i' ? [a] : []));
  assert.deepEqual(inputs, ['a.mp4', 'm.mp3', 'logo.png']);
  const graph = plan.args[plan.args.indexOf('-filter_complex') + 1]!;
  assert.ok(graph.includes('[2:v]scale=216:-2,format=rgba[logo]'), graph);
  assert.ok(graph.includes('[joined][logo]overlay=32:32:'), graph);
  assert.ok(graph.includes('[logoed]subtitles='), graph);
  // Without texts the logo makes the picture itself.
  const bare = assembleArgs({ parts: [part], music: null, clipVolume: 1, width: 1080, height: 1920, fit: 'cover', background: '#000000', quality: 'standard', logo: { file: 'logo.png', position: 'bottom-right', sizePct: 20, opacity: 0.5, marginPct: 3 }, out: 'out.mp4' });
  const bareGraph = bare.args[bare.args.indexOf('-filter_complex') + 1]!;
  assert.ok(/overlay=W-w-32:H-h-32:[^;]*\[v\]/.test(bareGraph) && bareGraph.includes('colorchannelmixer=aa=0.5'), bareGraph);
});

test('features: a fixed place for lines and a logo go only to workers that know them (Sprint 114)', async () => {
  const { jobFeatures, jobInputFor } = await import('@maris/contracts');
  const { ASSEMBLE_FEATURES } = await import('./jobs');
  const id = '00000000-0000-4000-8000-000000000001';
  const input = { clips: [{ assetId: id, caption: 'Xin chào' }], captionAt: 'fixed', logoAssetId: id, logo: { position: 'top-left', sizePct: 20, opacity: 1, marginPct: 3 } };
  const need = jobFeatures('media.assemble', input);
  assert.ok(need.includes('media.assemble.caption_place') && need.includes('media.assemble.logo'), need.join());
  assert.ok(ASSEMBLE_FEATURES.includes('media.assemble.caption_place') && ASSEMBLE_FEATURES.includes('media.assemble.logo'));
  const old = jobInputFor('media.assemble', input, ['media.assemble.captions']) as Record<string, unknown>;
  assert.ok(!('captionAt' in old) && !('logoAssetId' in old) && !('logo' in old), JSON.stringify(old));
  // Lines on the bands need no new feature.
  assert.ok(!jobFeatures('media.assemble', { ...input, captionAt: 'band', logoAssetId: null }).includes('media.assemble.caption_place'));
});

test('unsure text with steady lines is offered to tick, the rest of what was found is not (Sprint 114)', async () => {
  const { maybeCoversFromTextAreas, maybeTextsFromTextAreas, coversFromTextAreas } = await import('@maris/contracts');
  // The owner's video: a title read 0.59, among blips of the product taken for letters.
  const area = {
    x: 13.5, y: 46, w: 65.7, h: 2.1, share: 0.16, text: '双排工颗磁刀立', sure: 0.59, color: '#707585',
    pieces: [
      { x: 39.2, y: 44.1, w: 19.6, h: 5.9, first: 0, last: 0, toSec: 0.5, color: '#868a98' },
      { x: 53.5, y: 46.3, w: 17.5, h: 2.7, first: 35, last: 35, fromSec: 17.05, toSec: 18.05, color: '#666f81' },
      { x: 58.3, y: 47.6, w: 4.5, h: 0.8, first: 36, last: 37, fromSec: 17.55, toSec: 19.05, color: '#606877' },
      { x: 20.2, y: 44.6, w: 59.6, h: 4.3, first: 43, last: 48, fromSec: 21.06, toSec: 24.57, color: '#98a0b7' },
    ],
  };
  const result = { frames: 75, areas: [area, { ...area, sure: 0.3 }] };
  assert.deepEqual(coversFromTextAreas(result), []);
  const maybe = maybeCoversFromTextAreas(result);
  assert.equal(maybe.length, 1);
  assert.deepEqual([maybe[0]!.x, maybe[0]!.y, maybe[0]!.w, maybe[0]!.h, maybe[0]!.fromSec, maybe[0]!.toSec], [20.2, 44.6, 59.6, 4.3, 21.06, 24.57]);
  assert.equal(maybe[0]!.pieces!.length, 1);
  assert.deepEqual(maybeTextsFromTextAreas(result), ['双排工颗磁刀立']);
});
