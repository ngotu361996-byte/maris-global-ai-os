import type { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import request from 'supertest';
import { trustProxy } from '../src/bootstrap-app';
import { REDIS_URL, admin, resetDatabase, startApp } from './helpers';

/**
 * Found by the load test (Sprint 45): behind Caddy with TRUST_PROXY=1 every client looked like the
 * proxy, so all of them shared one rate limit and the audit log held the proxy's address.
 */
describe('Sprint 45 (e2e): client address behind the reverse proxy', () => {
  let app: INestApplication;
  const redis = new Redis(REDIS_URL);

  beforeAll(async () => {
    await resetDatabase();
    process.env.TRUST_PROXY = '1';
    app = await startApp();
  });

  afterAll(async () => {
    delete process.env.TRUST_PROXY;
    await redis.quit();
    await app.close();
  });

  it('reads TRUST_PROXY as a hop count, a flag or an address list', () => {
    expect([trustProxy('1'), trustProxy(' 2 '), trustProxy('true'), trustProxy('false'), trustProxy('loopback'), trustProxy(''), trustProxy(undefined)]).toEqual([
      1,
      2,
      true,
      false,
      'loopback',
      undefined,
      undefined,
    ]);
  });

  it('counts each client behind the proxy on its own', async () => {
    const http = request(app.getHttpServer());
    await http.get('/api/v1/health').set('X-Forwarded-For', '203.0.113.7').expect(200);
    await http.get('/api/v1/health').set('X-Forwarded-For', '198.51.100.9').expect(200);
    const keys = await redis.keys('rl:api:ip:*');
    expect(keys.some((k) => k.startsWith('rl:api:ip:203.0.113.7:'))).toBe(true);
    expect(keys.some((k) => k.startsWith('rl:api:ip:198.51.100.9:'))).toBe(true);
  });

  it('records the client address, not the proxy, in the audit log', async () => {
    const http = request(app.getHttpServer());
    await http
      .post('/api/v1/auth/bootstrap')
      .set('X-Forwarded-For', '203.0.113.50')
      .send({ email: 'owner45@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ', tenantName: 'Maris' })
      .expect(201);
    const sql = admin();
    const rows = await sql`SELECT ip FROM security.audit_logs WHERE action = 'tenant.created'`;
    const [session] = await sql`SELECT ip FROM identity.sessions`;
    await sql.end();
    expect(rows.map((r) => r.ip)).toEqual(['203.0.113.50']);
    expect(session!.ip).toBe('203.0.113.50');
  });
});
