import { Global, Module } from '@nestjs/common';
import { RelayController } from './relay.controller';
import { RelayService } from './relay.service';

@Global()
@Module({
  controllers: [RelayController],
  providers: [RelayService],
  exports: [RelayService],
})
export class RelayModule {}
