import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { FirebaseAuthGuard } from '../../../auth/guards/firebase-auth.guard';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { SensorSessionsService } from '../services/sensor-sessions.service';
import { CreateSensorSessionDto } from '../dto/create-sensor-session.dto';

@ApiTags('Sensor Sessions (ATHLIXIR sleeve)')
@ApiBearerAuth()
@Controller('sensor-sessions')
@UseGuards(FirebaseAuthGuard)
export class SensorSessionsController {
  constructor(private readonly service: SensorSessionsService) {}

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Upload one sleeve recording (L/R EMG + accel) and analyse it',
  })
  create(
    @CurrentUser() user: DecodedIdToken,
    @Body() dto: CreateSensorSessionDto,
  ) {
    return this.service.create(user.uid, dto);
  }

  @Get()
  @ApiOperation({ summary: "List the athlete's own sleeve sessions" })
  list(@CurrentUser() user: DecodedIdToken) {
    return this.service.list(user.uid);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one sleeve session (owner only)' })
  get(@CurrentUser() user: DecodedIdToken, @Param('id') id: string) {
    return this.service.get(id, user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete one sleeve session (owner only)' })
  remove(@CurrentUser() user: DecodedIdToken, @Param('id') id: string) {
    return this.service.remove(id, user);
  }
}
