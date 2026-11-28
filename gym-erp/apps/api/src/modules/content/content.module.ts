import { Module } from '@nestjs/common';
import { ProvidersModule } from '../providers/providers.module';
import {
  AnnouncementsController,
  ExercisesController,
  WorkoutPlansController,
} from './content.controller';
import { ContentService } from './content.service';
import { ContentStoreModule } from './content-store.module';

@Module({
  imports: [ContentStoreModule, ProvidersModule],
  controllers: [ExercisesController, WorkoutPlansController, AnnouncementsController],
  providers: [ContentService],
  exports: [ContentService],
})
export class ContentModule {}

