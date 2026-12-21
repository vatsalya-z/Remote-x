import { IsEmail, IsOptional, IsString, Length, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(10)
  password!: string;

  @IsString()
  @Length(2, 80)
  displayName!: string;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class RefreshTokenDto {
  @IsString()
  @MinLength(10)
  refreshToken!: string;
}

export class PasswordResetDto {
  @IsEmail()
  email!: string;
}

export class VerifyMfaDto {
  @IsString()
  @MinLength(4)
  factorId!: string;

  @IsString()
  @Length(6, 12)
  code!: string;

  @IsOptional()
  @IsString()
  challengeId?: string;
}
