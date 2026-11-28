import { Module } from '@nestjs/common';
import {
  SpecialtiesController,
  TrainerAssignmentsController,
  TrainersController,
} from './trainers.controller';
import { TrainersService } from './trainers.service';

@Module({
  controllers: [SpecialtiesController, TrainersController, TrainerAssignmentsController],
  providers: [TrainersService],
  exports: [TrainersService],
})
export class TrainersModule {}

