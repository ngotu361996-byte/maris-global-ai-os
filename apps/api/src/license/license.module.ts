import { Global, Module } from '@nestjs/common';
import { LicenseCheckController, LicenseController } from './license.controller';
import { LicenseService } from './license.service';

/** Phase 11, Sprint 39: License Engine (spec Part 35). Global: the tenant guard and limits use it. */
@Global()
@Module({ controllers: [LicenseController, LicenseCheckController], providers: [LicenseService], exports: [LicenseService] })
export class LicenseModule {}
