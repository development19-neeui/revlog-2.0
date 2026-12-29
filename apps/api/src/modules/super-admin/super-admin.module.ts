import { Module } from '@nestjs/common';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { SuperAdminBootstrapService } from './super-admin-bootstrap.service';
import { SuperAdminController } from './super-admin.controller';
import { SuperAdminService } from './super-admin.service';

@Module({
  controllers: [SuperAdminController],
  providers: [SuperAdminService, SuperAdminBootstrapService, SuperAdminGuard],
  exports: [SuperAdminService],
})
export class SuperAdminModule {}
