import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { FirebaseAuthGuard } from '../../../auth/guards/firebase-auth.guard';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { SensorSessionsService } from '../services/sensor-sessions.service';
import { CreateSensorSessionDto } from '../dto/create-sensor-session.dto';
import {
  AddCommentDto,
  AskAssistantDto,
  LinkCoachDto,
} from '../dto/sleeve-misc.dto';
import { SleeveCoachService } from '../services/sleeve-coach.service';

@ApiTags('Sensor Sessions (ATHLIXIR sleeve)')
@ApiBearerAuth()
@Controller('sensor-sessions')
@UseGuards(FirebaseAuthGuard)
export class SensorSessionsController {
  constructor(
    private readonly service: SensorSessionsService,
    private readonly coach: SleeveCoachService,
  ) {}

  @Get('warmup')
  @ApiOperation({ summary: 'Wake the analysis service before an upload (free hosting sleeps)' })
  warmup() {
    return this.service.warmup();
  }

  @Get('trends')
  @ApiOperation({ summary: 'One point per session for progress charts' })
  trends(
    @CurrentUser() user: DecodedIdToken,
    @Query('includeSimulated') sim?: string,
  ) {
    return this.service.trends(user.uid, sim === 'true');
  }

  @Post('assistant')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: "Ask about your own (or a linked athlete's) sleeve data",
  })
  ask(@CurrentUser() user: DecodedIdToken, @Body() dto: AskAssistantDto) {
    return this.service.ask(user.uid, dto.question, dto.athleteUid);
  }

  @Post('share-code')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Athlete: create a 24 h code to share sessions with a coach',
  })
  shareCode(@CurrentUser() user: DecodedIdToken) {
    return this.coach.createShareCode(user.uid);
  }

  @Get('coaches')
  @ApiOperation({ summary: 'Athlete: coaches who can see my sessions' })
  myCoaches(@CurrentUser() user: DecodedIdToken) {
    return this.coach.myCoaches(user.uid);
  }

  @Delete('coaches/:coachUid')
  @ApiOperation({ summary: 'Athlete: stop sharing with a coach' })
  revoke(
    @CurrentUser() user: DecodedIdToken,
    @Param('coachUid') coachUid: string,
  ) {
    return this.coach.revoke(user.uid, coachUid);
  }

  @Post('coach/link')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Coach: link an athlete with their share code' })
  link(@CurrentUser() user: DecodedIdToken, @Body() dto: LinkCoachDto) {
    return this.coach.linkWithCode(user.uid, dto.code);
  }

  @Get('coach/athletes')
  @ApiOperation({ summary: 'Coach: linked athletes with status' })
  coachAthletes(@CurrentUser() user: DecodedIdToken) {
    return this.service.coachAthletes(user.uid);
  }

  @Get('coach/athletes/:athleteUid/sessions')
  @ApiOperation({ summary: "Coach: a linked athlete's sessions" })
  coachSessions(
    @CurrentUser() user: DecodedIdToken,
    @Param('athleteUid') a: string,
  ) {
    return this.service.coachAthleteSessions(user.uid, a);
  }

  @Get('coach/athletes/:athleteUid/trends')
  @ApiOperation({ summary: "Coach: a linked athlete's progress points" })
  coachTrends(
    @CurrentUser() user: DecodedIdToken,
    @Param('athleteUid') a: string,
  ) {
    return this.service.coachAthleteTrends(user.uid, a);
  }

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

  @Get('ml/status')
  @ApiOperation({ summary: 'Activity ML model status and training data count' })
  mlStatus() {
    return this.service.mlStatus();
  }

  @Post('ml/train')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @ApiOperation({ summary: 'Admin: train the activity model on real sessions' })
  train(@CurrentUser() user: DecodedIdToken) {
    return this.service.train(user.uid);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one sleeve session (owner only)' })
  get(@CurrentUser() user: DecodedIdToken, @Param('id') id: string) {
    return this.service.get(id, user);
  }

  @Post(':id/comments')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Owner or linked coach adds a comment' })
  comment(
    @CurrentUser() user: DecodedIdToken,
    @Param('id') id: string,
    @Body() dto: AddCommentDto,
  ) {
    return this.service.addComment(id, user, dto.text);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete one sleeve session (owner only)' })
  remove(@CurrentUser() user: DecodedIdToken, @Param('id') id: string) {
    return this.service.remove(id, user);
  }
}
