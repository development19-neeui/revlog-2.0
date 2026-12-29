import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DealersController } from './dealers.controller';
import { DealersService } from './dealers.service';
import { MetadataController } from './metadata.controller';
import { MetadataService } from './metadata.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { TransportersController } from './transporters.controller';
import { TransportersService } from './transporters.service';

@Module({
  imports: [AuthModule],
  controllers: [
    MetadataController,
    ProductsController,
    DealersController,
    TransportersController,
  ],
  providers: [
    MetadataService,
    ProductsService,
    DealersService,
    TransportersService,
  ],
  exports: [
    MetadataService,
    ProductsService,
    DealersService,
    TransportersService,
  ],
})
export class MasterDataModule {}
