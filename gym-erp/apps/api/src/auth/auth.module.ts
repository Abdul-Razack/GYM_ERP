import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { resolveAuthMode } from '../common/config/startup-safety';
import { AUTH_PROVIDER, AuthProvider } from './auth-provider.interface';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { DevHeaderAuthProvider } from './dev-header-auth.provider';
import { GoogleTokenVerifierService } from './google-token-verifier.service';
import { JwtAuthProvider } from './jwt-auth.provider';
import { TenantGuard } from './tenant.guard';

@Module({
  imports: [
    JwtModule.register({}),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 120,
      },
    ]),
  ],
  controllers: [AuthController],
  providers: [
    DevHeaderAuthProvider,
    JwtAuthProvider,
    GoogleTokenVerifierService,
    {
      provide: AUTH_PROVIDER,
      inject: [ConfigService, DevHeaderAuthProvider, JwtAuthProvider],
      useFactory: (
        configService: ConfigService,
        devProvider: DevHeaderAuthProvider,
        jwtProvider: JwtAuthProvider,
      ): AuthProvider => {
        const mode = resolveAuthMode(configService.get<string>('AUTH_MODE'));
        return mode === 'jwt' ? jwtProvider : devProvider;
      },
    },
    AuthGuard,
    TenantGuard,
  ],
  exports: [AUTH_PROVIDER, AuthGuard, TenantGuard, GoogleTokenVerifierService, ThrottlerModule],
})
export class AuthModule {}
