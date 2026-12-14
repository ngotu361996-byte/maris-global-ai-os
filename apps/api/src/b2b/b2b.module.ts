import { Module } from '@nestjs/common';
import { B2bController } from './b2b.controller';
import { B2bService } from './b2b.service';
import { PartnerController } from './partner.controller';
import { PartnerGuard } from './partner.guard';
import { PartnerSelfService } from './partner-self.service';
import { PartnerService } from './partner.service';
import { TiersService } from './tiers.service';

/** B2B Engine V1.0 (docs/b2b): partners, and the portal their people use. Sprint B1: M01–M06; Sprint B2: papers, invitations, tiers (M07). */
@Module({
  controllers: [B2bController, PartnerController],
  providers: [B2bService, PartnerService, PartnerSelfService, TiersService, PartnerGuard],
})
export class B2bModule {}
