import { ArrayMaxSize, IsArray, IsOptional, IsString, Length, MaxLength } from 'class-validator';

export class CreateAddressBookEntryDto {
  @IsString()
  @Length(9, 15)
  targetPublicDeviceId!: string;

  @IsString()
  @Length(1, 80)
  alias!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  tags?: string[];
}

export class UpdateAddressBookEntryDto {
  @IsOptional()
  @IsString()
  @Length(1, 80)
  alias?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  tags?: string[];
}
