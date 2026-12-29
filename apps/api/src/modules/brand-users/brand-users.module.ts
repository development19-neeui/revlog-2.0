import { Module } from '@nestjs/common';
import { BrandUsersController } from './brand-users.controller';
import { BrandUsersService } from './brand-users.service';

@Module({
  controllers: [BrandUsersController],
  providers: [BrandUsersService],
  exports: [BrandUsersService],
})
export class BrandUsersModule {}
