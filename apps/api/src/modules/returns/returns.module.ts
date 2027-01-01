import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DoaModule } from '../doa/doa.module';
import { MasterDataModule } from '../master-data/master-data.module';
import { MetadataService } from '../master-data/metadata.service';
import { StorageModule } from '../storage/storage.module';
import { ReturnsController } from './returns.controller';
import {
  RETURN_TICKETS_METADATA_DEPENDENCY_CHECKER,
  ReturnsService,
} from './returns.service';
import { TrackerDashboardService } from './tracker-dashboard.service';

// Register `return_tickets` metadata delete-protection checker globally so
// deleting any metadata referenced by a return throws 409 Conflict.
MetadataService.registerGlobalDependencyChecker(
  RETURN_TICKETS_METADATA_DEPENDENCY_CHECKER,
);

@Module({
  imports: [AuthModule, MasterDataModule, DoaModule, StorageModule],
  controllers: [ReturnsController],
  providers: [ReturnsService, TrackerDashboardService],
  exports: [ReturnsService, TrackerDashboardService],
})
export class ReturnsModule {}
