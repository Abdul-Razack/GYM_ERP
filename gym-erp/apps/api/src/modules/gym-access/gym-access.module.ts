import { Module } from '@nestjs/common';
import { GymAccessController } from './gym-access.controller';
import { GymAccessService } from './gym-access.service';

@Module({
  controllers: [GymAccessController],
  providers: [GymAccessService],
  exports: [GymAccessService],
})
export class GymAccessModule {}

