import { loadConfig } from './config';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/maris',
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  VAULT_MASTER_KEY: Buffer.alloc(32, 2).toString('base64'),
};

describe('loadConfig', () => {
  it('treats an empty value as not set (deploy/compose.yaml passes every setting)', () => {
    const c = loadConfig({ ...base, MARIS_UPDATE_URL: '', MARIS_VERSION: '', API_PORT: '' });
    expect(c.MARIS_UPDATE_URL).toBeUndefined();
    expect(c.MARIS_VERSION).toBeUndefined();
    expect(c.API_PORT).toBe(4000);
  });

  it('still refuses a missing required value', () => {
    expect(() => loadConfig({ ...base, VAULT_MASTER_KEY: '' })).toThrow(/VAULT_MASTER_KEY/);
  });
});
