import {
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateTransporterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  regions!: string[];

  @IsEmail()
  @MaxLength(160)
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsObject()
  requirements?: Record<string, unknown>;
}

export class UpdateTransporterDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  regions?: string[];

  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsObject()
  requirements?: Record<string, unknown>;
}
