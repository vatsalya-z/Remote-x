import { Global, Module } from '@nestjs/common';
import { UnattendedAccessController } from './unattended-access.controller';
import { UnattendedAccessService } from './unattended-access.service';

@Global()
@Module({
  controllers: [UnattendedAccessController],
  providers: [UnattendedAccessService],
  exports: [UnattendedAccessService],
})
export class UnattendedAccessModule {}
