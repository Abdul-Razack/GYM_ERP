import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';

export interface VerifiedGoogleIdentity {
  email: string;
  name?: string | null;
  avatarUrl?: string | null;
}

@Injectable()
export class GoogleTokenVerifierService {
  private readonly oauthClient = new OAuth2Client();

  constructor(private readonly configService: ConfigService) {}

  async verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim();
    if (!clientId) {
      throw new UnauthorizedException('Google sign-in is not configured on the server.');
    }

    let payload;
    try {
      const ticket = await this.oauthClient.verifyIdToken({
        idToken,
        audience: clientId,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Invalid Google ID token.');
    }

    if (!payload || payload.email_verified !== true) {
      throw new UnauthorizedException('Google account email is not verified.');
    }

    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email) {
      throw new UnauthorizedException('Google account email is missing.');
    }

    const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null;
    const avatarUrl =
      typeof payload.picture === 'string' && payload.picture.trim() ? payload.picture.trim() : null;

    return { email, name, avatarUrl };
  }
}

