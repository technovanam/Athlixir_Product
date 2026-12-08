import { Module } from '@nestjs/common';
import { FirebaseModule } from '../../firebase/firebase.module';
import { SensorSessionsController } from './controllers/sensor-sessions.controller';
import { SensorSessionsService } from './services/sensor-sessions.service';
import { SleeveCoachService } from './services/sleeve-coach.service';
import { SleeveAssistantService } from './services/sleeve-assistant.service';
import { DataCleanupService } from './services/data-cleanup.service';

@Module({
  imports: [FirebaseModule],
  controllers: [SensorSessionsController],
  providers: [
    SensorSessionsService,
    SleeveCoachService,
    SleeveAssistantService,
    DataCleanupService,
  ],
  exports: [SensorSessionsService],
})
export class SensorSessionsModule {}
