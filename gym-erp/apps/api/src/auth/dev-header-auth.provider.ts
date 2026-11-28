import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserStatus } from '@gym-erp/database';
import { Request } from 'express';
import { PrismaService } from '../database/prisma.service';
import { AuthProvider, AuthenticatedUser } from './auth-provider.interface';

@Injectable()
export class DevHeaderAuthProvider implements AuthProvider {
  public readonly name = 'DEV_HEADER';

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async authenticate(request: Request): Promise<AuthenticatedUser> {
    if (!this.prisma.devAuthEnabled) {
      throw new UnauthorizedException('Authentication provider is disabled (DEV_AUTH is off).');
    }

    const rawHeader = request.headers['x-user-id'];
    if (Array.isArray(rawHeader)) {
      throw new UnauthorizedException('Multiple x-user-id headers are not allowed.');
    }

    const userId = typeof rawHeader === 'string' ? rawHeader.trim() : '';
    if (!userId) {
      throw new UnauthorizedException('Missing x-user-id header.');
    }

    const user = await this.prisma.lookupUserById(userId);
    if (!user) {
      throw new UnauthorizedException('Invalid x-user-id user.');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(`User account is ${user.status}.`);
    }

    return user;
  }
}

