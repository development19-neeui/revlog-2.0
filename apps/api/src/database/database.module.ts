import { Global, Module } from '@nestjs/common';
import {
  RequestSupabaseService,
  SupabaseUserClientFactory,
} from './supabase-user-client.factory';

@Global()
@Module({
  providers: [SupabaseUserClientFactory, RequestSupabaseService],
  exports: [SupabaseUserClientFactory, RequestSupabaseService],
})
export class DatabaseModule {}
