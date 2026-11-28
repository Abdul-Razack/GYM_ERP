import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface ProviderSecretPayload {
  apiKey: string;
  dataset?: string;
}

const KEY_HEX_REGEX = /^[0-9a-fA-F]{64}$/;
const CIPHER_PREFIX = 'v1';

export function parseProviderEncryptionKey(rawKey?: string | null): Buffer {
  const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!KEY_HEX_REGEX.test(trimmed)) {
    throw new Error(
      'Invalid or missing PROVIDER_ENCRYPTION_KEY: expected a 64-character hex string (32 bytes for AES-256-GCM).',
    );
  }
  return Buffer.from(trimmed, 'hex');
}

@Injectable()
export class ProviderCryptoService implements OnModuleInit {
  private readonly key: Buffer;

  constructor(private readonly configService: ConfigService) {
    const rawKey = this.configService.get<string>('PROVIDER_ENCRYPTION_KEY');
    this.key = parseProviderEncryptionKey(rawKey);
  }

  onModuleInit(): void {
    // Key presence & length already verified fail-closed in constructor.
    if (this.key.length !== 32) {
      throw new Error('PROVIDER_ENCRYPTION_KEY must be exactly 32 bytes.');
    }
  }

  /**
   * Encrypts provider credentials using AES-256-GCM with a fresh 96-bit random IV
   * and AAD bound to `${gymId}:${providerType}` to prevent ciphertext transplant attacks.
   */
  encrypt(payload: ProviderSecretPayload, aadContext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aadContext, 'utf8'));

    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return `${CIPHER_PREFIX}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  decrypt(ciphertext: string, aadContext: string): ProviderSecretPayload {
    const parts = ciphertext.split(':');
    if (parts.length !== 4 || parts[0] !== CIPHER_PREFIX) {
      throw new Error('Unsupported encrypted provider payload format.');
    }

    const [, ivHex, tagHex, dataHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(dataHex, 'hex');

    if (iv.length !== 12 || authTag.length !== 16) {
      throw new Error('Corrupted AES-256-GCM envelope parameters.');
    }

    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAAD(Buffer.from(aadContext, 'utf8'));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8')) as ProviderSecretPayload;
    if (!parsed || typeof parsed.apiKey !== 'string' || parsed.apiKey.length === 0) {
      throw new Error('Decrypted provider payload missing apiKey.');
    }
    return parsed;
  }
}

