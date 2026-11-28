import {
  ForbiddenException,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@gym-erp/database';
import { Request } from 'express';
import { MIN_JWT_SECRET_LENGTH, resolveAuthMode } from '../common/config/startup-safety';
import { PrismaService } from '../database/prisma.service';
import { AuthProvider, AuthenticatedUser } from './auth-provider.interface';

export const EXPECTED_JWT_ISSUER = 'gym-erp-web';
export const EXPECTED_JWT_AUDIENCE = 'gym-erp-api';

interface ApiAccessJwtPayload {
  sub?: unknown;
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
}

@Injectable()
export class JwtAuthProvider implements AuthProvider, OnModuleInit {
  public readonly name = 'JWT_BEARER';

  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    const mode = resolveAuthMode(this.configService.get<string>('AUTH_MODE'));
    if (mode === 'jwt') {
      const secret = this.configService.get<string>('AUTH_JWT_SECRET') ?? '';
      if (secret.length < MIN_JWT_SECRET_LENGTH) {
        throw new Error(
          `Refusing startup: AUTH_JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters when AUTH_MODE=jwt.`,
        );
      }
    }
  }

  async authenticate(request: Request): Promise<AuthenticatedUser> {
    const authHeader = request.headers['authorization'];
    if (Array.isArray(authHeader) || typeof authHeader !== 'string') {
      throw new UnauthorizedException('Missing Authorization Bearer token.');
    }

    const match = authHeader.trim().match(/^Bearer\s+(\S+)$/i);
    const token = match?.[1];
    if (!token) {
      throw new UnauthorizedException('Invalid Authorization header format.');
    }

    const secret = this.configService.get<string>('AUTH_JWT_SECRET') ?? '';
    if (secret.length < MIN_JWT_SECRET_LENGTH) {
      throw new UnauthorizedException('JWT authentication secret is not configured.');
    }

    let payload: ApiAccessJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<ApiAccessJwtPayload>(token, {
        secret,
        algorithms: ['HS256'],
        issuer: EXPECTED_JWT_ISSUER,
        audience: EXPECTED_JWT_AUDIENCE,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired authentication token.');
    }

    const userId = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    if (!userId) {
      throw new UnauthorizedException('Authentication token missing subject.');
    }

    const user = await this.prisma.lookupUserById(userId);
    if (!user) {
      throw new UnauthorizedException('Authenticated user not found.');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(`User account is ${user.status}.`);
    }

    return user;
  }
}

