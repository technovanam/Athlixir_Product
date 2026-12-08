import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Phase 1 cap: 120 s per session (see docs/SLEEVE_API_CONTRACT.md). */
export const MAX_SESSION_SEC = 120;
export const MAX_EMG_SAMPLES = 1000 * (MAX_SESSION_SEC + 1);
export const MAX_ACC_SAMPLES = 400 * (MAX_SESSION_SEC + 1);

export const SLEEVE_ACTIVITIES = [
  'running',
  'walking',
  'jumps',
  'drills',
  'other',
] as const;

export class SleeveLegDto {
  @ApiPropertyOptional({ example: 'ATHLIXIR-L' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  deviceName?: string;

  @ApiProperty({ example: 1000 })
  @IsNumber()
  @Min(100)
  @Max(4000)
  emgFs: number;

  @ApiProperty({ description: 'Raw EMG ADC counts (0-4095)' })
  @IsArray()
  @ArrayMaxSize(MAX_EMG_SAMPLES)
  @IsNumber({}, { each: true })
  emg: number[];

  @ApiProperty({ example: 200 })
  @IsNumber()
  @Min(10)
  @Max(3200)
  accFs: number;

  @ApiProperty({ description: 'Accelerometer rows [x, y, z] in g' })
  @IsArray()
  @ArrayMaxSize(MAX_ACC_SAMPLES)
  acc: number[][];

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  startOffsetMs?: number;
}

export class SleeveLegsDto {
  @ApiPropertyOptional({ type: SleeveLegDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SleeveLegDto)
  L?: SleeveLegDto;

  @ApiPropertyOptional({ type: SleeveLegDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SleeveLegDto)
  R?: SleeveLegDto;
}

export class CreateSensorSessionDto {
  @ApiProperty({ enum: SLEEVE_ACTIVITIES })
  @IsIn(SLEEVE_ACTIVITIES)
  activity: (typeof SLEEVE_ACTIVITIES)[number];

  @ApiProperty({ example: 'gastrocnemius_medial' })
  @IsString()
  @MaxLength(60)
  muscle: string;

  @ApiProperty({ example: '2026-12-08T06:00:00.000Z' })
  @IsISO8601()
  startedAt: string;

  @ApiProperty({ example: 60 })
  @IsNumber()
  @Min(1)
  @Max(MAX_SESSION_SEC + 1)
  durationSec: number;

  @ApiProperty({ description: 'true when data came from the demo simulator' })
  @IsBoolean()
  simulated: boolean;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsInt()
  firmwareVersion?: number;

  @ApiPropertyOptional({ description: 'Session RPE 1-10 (how hard it felt)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  rpe?: number;

  @ApiPropertyOptional({ example: 'synthetic track' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  surface?: string;

  @ApiPropertyOptional({ example: 'spikes' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  footwear?: string;

  @ApiPropertyOptional({ example: '6 x 60 m sprints' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiProperty({ type: SleeveLegsDto })
  @ValidateNested()
  @Type(() => SleeveLegsDto)
  legs: SleeveLegsDto;
}
