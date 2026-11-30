import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPS, checkTarget, clientAddress, percentile, pick, summarize } from './index';

test('percentile uses the nearest rank', () => {
  const v = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(v, 50), 50);
  assert.equal(percentile(v, 95), 95);
  assert.equal(percentile(v, 99), 99);
  assert.equal(percentile([], 95), 0);
  assert.equal(percentile([7], 99), 7);
});

test('pick follows the weights', () => {
  const ops = [
    { name: 'a', method: 'GET' as const, path: '/a', weight: 1 },
    { name: 'b', method: 'GET' as const, path: '/b', weight: 3 },
  ];
  assert.equal(pick(ops, 0).name, 'a');
  assert.equal(pick(ops, 0.24).name, 'a');
  assert.equal(pick(ops, 0.26).name, 'b');
  assert.equal(pick(ops, 0.999).name, 'b');
  assert.ok(OPS.some((o) => o.method === 'POST'));
});

test('summarize counts errors and splits by operation', () => {
  const s = summarize(
    [
      { op: 'x', ms: 10, status: 200 },
      { op: 'x', ms: 30, status: 200 },
      { op: 'y', ms: 20, status: 500 },
      { op: 'y', ms: 5, status: 429 },
    ],
    2,
  );
  assert.equal(s.requests, 4);
  assert.equal(s.errors, 2);
  assert.equal(s.errorRate, 50);
  assert.equal(s.rps, 2);
  assert.deepEqual(s.byStatus, { 200: 2, 429: 1, 500: 1 });
  assert.deepEqual(
    s.ops.map((o) => [o.op, o.count, o.errors, o.max]),
    [
      ['x', 2, 0, 30],
      ['y', 2, 2, 20],
    ],
  );
});

test('gives each tenant its own client address', () => {
  const seen = new Set(Array.from({ length: 5000 }, (_, i) => clientAddress(i)));
  assert.equal(seen.size, 5000);
  assert.equal(clientAddress(0), '10.0.0.1');
  assert.equal(clientAddress(255), '10.0.1.0');
});

test('refuses a database or API that is not a test one', () => {
  assert.equal(checkTarget({ dbName: 'maris_loadtest', apiUrl: 'http://localhost:4000/api/v1' }), null);
  assert.match(checkTarget({ dbName: 'maris', apiUrl: 'http://localhost:4000/api/v1' })!, /not a load test database/);
  assert.equal(checkTarget({ dbName: 'maris', apiUrl: 'http://127.0.0.1:4000/api/v1', allowDb: 'maris' }), null);
  assert.match(checkTarget({ dbName: 'maris_loadtest', apiUrl: 'https://maris.congty.vn/api/v1' })!, /not on this machine/);
  assert.equal(checkTarget({ dbName: 'maris_loadtest', apiUrl: 'https://test.congty.vn/api/v1', allowRemoteApi: true }), null);
});
