import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ExchangeGoogleTokenDto {
  @ApiProperty({ description: 'Google OIDC id_token issued during Google sign-in' })
  @IsString()
  @IsNotEmpty()
  id_token!: string;
}

