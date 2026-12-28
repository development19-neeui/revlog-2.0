import { Controller, Get, UseGuards } from '@nestjs/common';
import type { AuthMeResponse } from '@revlog/shared-types';
import { CurrentAuth } from '../../common/decorators/auth.decorators';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { AuthService } from './auth.service';

@Controller('auth')
@UseGuards(SupabaseAuthGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('me')
  getMe(@CurrentAuth() authContext: ResolvedAuthContext): AuthMeResponse {
    return this.authService.getMe(authContext);
  }
}
