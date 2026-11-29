import { Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@maris/db';
import type { DesktopUpdateOffer, MarisAbout, UpdateManifest } from '@maris/contracts';
import { DevicesService } from '../devices/devices.service';
import { LicenseService } from '../license/license.service';
import { canonical } from '../license/license-rules';
import { compareSemver } from './update-rules';
import { UpdatesService } from './updates.service';

const { updateDownloads } = schema;

/**
 * MARIS Desktop Pro (spec Part 36): a paired Desktop asks its own server for a newer Desktop. Only
 * packages this install downloaded and checked (signature, SHA-256) and an administrator made ready
 * are offered; the Desktop checks the signature again with the issuer key it pinned.
 */
@Injectable()
export class DesktopUpdatesService {
  constructor(
    private readonly devices: DevicesService,
    private readonly updates: UpdatesService,
    private readonly license: LicenseService,
  ) {}

  about(): MarisAbout {
    return { product: 'MARIS', version: this.updates.serverVersion, issuerKeys: this.license.trustedKeys() };
  }

  async offer(deviceKey: string | undefined, current: string): Promise<{ offer: DesktopUpdateOffer | null }> {
    return this.devices.withDevice(deviceKey, async (tx, device) => {
      const rows = await tx
        .select()
        .from(updateDownloads)
        .where(
          and(
            eq(updateDownloads.tenantId, device.tenantId),
            inArray(updateDownloads.status, ['ready', 'installed']),
            sql`${updateDownloads.manifest}->>'component' = 'desktop'`,
          ),
        );
      const best = rows
        .map((r) => ({ r, m: r.manifest as unknown as UpdateManifest }))
        .filter(({ r, m }) => r.storageKey && compareSemver(m.version, current) > 0 && this.updates.manifestTrusted(m, r.signature))
        .sort((a, b) => compareSemver(b.m.version, a.m.version))[0];
      return { offer: best ? { downloadId: best.r.id, manifest: canonical(best.m), signature: best.r.signature } : null };
    });
  }

  async file(deviceKey: string | undefined, id: string) {
    const row = await this.devices.withDevice(deviceKey, async (tx, device) => {
      const [r] = await tx
        .select()
        .from(updateDownloads)
        .where(and(eq(updateDownloads.id, id), eq(updateDownloads.tenantId, device.tenantId), inArray(updateDownloads.status, ['ready', 'installed'])));
      return r;
    });
    const m = row?.manifest as unknown as UpdateManifest | undefined;
    if (!row?.storageKey || m?.component !== 'desktop' || !this.updates.manifestTrusted(m, row.signature))
      throw new NotFoundException({ code: 'UPDATE_NO_FILE', message: 'Không có bản Desktop này' });
    const { stream, size } = await this.updates.openStored(row.storageKey);
    return { stream, size, fileName: m.fileName, sha256: m.sha256 };
  }
}
