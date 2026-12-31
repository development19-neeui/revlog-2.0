import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { GlobalHttpExceptionFilter } from './common/filters/global-http-exception.filter';
import { ReadOnlySuperAdminGuard } from './common/guards/read-only-super-admin.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { SuperAdminGuard } from './common/guards/super-admin.guard';
import { SupabaseAuthGuard } from './common/guards/supabase-auth.guard';
import { TenantGuard } from './common/guards/tenant.guard';
import { TransformResponseInterceptor } from './common/interceptors/transform-response.interceptor';
import { validateEnv } from './config/env.schema';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './modules/auth/auth.module';
import { BrandUsersModule } from './modules/brand-users/brand-users.module';
import { DoaModule } from './modules/doa/doa.module';
import { HealthController } from './modules/health/health.controller';
import { MasterDataModule } from './modules/master-data/master-data.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { ReturnsModule } from './modules/returns/returns.module';
import { StorageModule } from './modules/storage/storage.module';
import { SuperAdminModule } from './modules/super-admin/super-admin.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', 'apps/api/.env'],
      validate: validateEnv,
    }),
    DatabaseModule,
    AuthModule,
    OnboardingModule,
    SuperAdminModule,
    BrandUsersModule,
    MasterDataModule,
    DoaModule,
    StorageModule,
    ReturnsModule,
  ],
  controllers: [HealthController],
  providers: [
    SupabaseAuthGuard,
    SuperAdminGuard,
    ReadOnlySuperAdminGuard,
    TenantGuard,
    RolesGuard,
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformResponseInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalHttpExceptionFilter,
    },
  ],
})
export class AppModule {}
