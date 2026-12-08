import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AddCommentDto {
  @ApiProperty({ example: 'Good rhythm, watch the last two reps.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  text: string;
}

export class LinkCoachDto {
  @ApiProperty({
    example: 'K7P2QX',
    description: 'Share code from the athlete',
  })
  @IsString()
  @Matches(/^[A-Z2-9]{6}$/)
  code: string;
}

export class AskAssistantDto {
  @ApiProperty({ example: 'Am I improving?' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  question: string;

  @ApiPropertyOptional({ description: 'Coach asking about one linked athlete' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  athleteUid?: string;
}
