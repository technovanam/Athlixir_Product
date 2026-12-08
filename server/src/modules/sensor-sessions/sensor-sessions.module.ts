import { Module } from '@nestjs/common';
import { FirebaseModule } from '../../firebase/firebase.module';
import { SensorSessionsController } from './controllers/sensor-sessions.controller';
import { SensorSessionsService } from './services/sensor-sessions.service';

@Module({
  imports: [FirebaseModule],
  controllers: [SensorSessionsController],
  providers: [SensorSessionsService],
  exports: [SensorSessionsService],
})
export class SensorSessionsModule {}
