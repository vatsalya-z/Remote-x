import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ORG_ROLES, type OrgRole } from './organizations.service';

export class CreateOrganizationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsString()
  @Matches(/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/)
  slug!: string;
}

export class UpdateOrganizationDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsBoolean()
  enforceMfa?: boolean;

  @IsOptional()
  @IsBoolean()
  aiEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  aiMonthlyBudgetMicroUsd?: number;
}

export class InviteMemberDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsIn(ORG_ROLES as unknown as string[])
  role!: OrgRole;
}

export class AcceptInvitationDto {
  @IsUUID()
  invitationId!: string;

  @IsString()
  @MinLength(20)
  @MaxLength(128)
  token!: string;
}

export class AssignRoleDto {
  @IsIn(ORG_ROLES as unknown as string[])
  role!: OrgRole;
}

export class CreateTeamDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
}
