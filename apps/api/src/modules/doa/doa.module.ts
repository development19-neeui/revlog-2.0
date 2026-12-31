import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MasterDataModule } from '../master-data/master-data.module';
import { MetadataService } from '../master-data/metadata.service';
import { DoaController } from './doa.controller';
import { DOA_METADATA_DEPENDENCY_CHECKER, DoaService } from './doa.service';
import { TatSettingsController } from './tat-settings.controller';
import { TatSettingsService } from './tat-settings.service';

// Register `doa_rules` metadata delete-protection checker globally so every
// request-scoped MetadataService instance blocks deleting linked metadata with 409 Conflict.
MetadataService.registerGlobalDependencyChecker(DOA_METADATA_DEPENDENCY_CHECKER);

@Module({
  imports: [AuthModule, MasterDataModule],
  controllers: [DoaController, TatSettingsController],
  providers: [DoaService, TatSettingsService],
  exports: [DoaService, TatSettingsService],
})
export class DoaModule {}
