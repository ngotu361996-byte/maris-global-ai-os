import { Module } from '@nestjs/common';
import { GoogleModule } from '../google/google.module';
import { SecretsModule } from '../secrets/secrets.module';
import { AdsMultiController } from './ads-multi.controller';
import { AdsMultiService } from './ads-multi.service';
import { AdsSyncService } from './ads-sync.service';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';
import { TiktokAdsApiService } from './tiktok-ads-api.service';

/** Phase 8 (Sprint 30): Google Ads and TikTok Ads in the Ads Command Center (spec Parts 16, 17
 * and 19), read only, and the shared publishing calendar of every platform (M16). */
@Module({
  imports: [GoogleModule, SecretsModule],
  controllers: [AdsMultiController, CalendarController],
  providers: [TiktokAdsApiService, AdsSyncService, AdsMultiService, CalendarService],
})
export class AdsModule {}
