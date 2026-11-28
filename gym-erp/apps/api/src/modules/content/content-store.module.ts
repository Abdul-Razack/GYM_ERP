import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { validateFakeContentStoreStartup } from '../../common/config/startup-safety';
import { CONTENT_STORE, ContentStore } from './content-store.interface';
import { InMemoryFakeContentStore } from './in-memory-fake-content.store';
import { SanityContentStore } from './sanity-content.store';

@Module({
  providers: [
    SanityContentStore,
    InMemoryFakeContentStore,
    {
      provide: CONTENT_STORE,
      inject: [ConfigService, SanityContentStore, InMemoryFakeContentStore],
      useFactory: (
        configService: ConfigService,
        sanityStore: SanityContentStore,
        fakeStore: InMemoryFakeContentStore,
      ): ContentStore => {
        const useFake = validateFakeContentStoreStartup({
          nodeEnv: configService.get<string>('NODE_ENV'),
          authMode: configService.get<string>('AUTH_MODE'),
          devAuth: configService.get<string>('DEV_AUTH'),
          fakeContentStore: configService.get<string>('FAKE_CONTENT_STORE'),
        });
        return useFake ? fakeStore : sanityStore;
      },
    },
  ],
  exports: [CONTENT_STORE, SanityContentStore, InMemoryFakeContentStore],
})
export class ContentStoreModule {}

