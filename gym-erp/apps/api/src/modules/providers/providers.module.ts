import { Module } from '@nestjs/common';
import { ContentStoreModule } from '../content/content-store.module';
import { ProviderCryptoService } from './provider-crypto.service';
import { ProvidersController } from './providers.controller';
import { ProvidersService } from './providers.service';
import { VendorVerifierService } from './vendor-verifier.service';

@Module({
  imports: [ContentStoreModule],
  controllers: [ProvidersController],
  providers: [ProviderCryptoService, VendorVerifierService, ProvidersService],
  exports: [ProvidersService, ProviderCryptoService],
})
export class ProvidersModule {}

