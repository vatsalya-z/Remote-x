import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/auth.guard';
import { RelayService } from './relay.service';

@Controller('relay')
export class RelayController {
  constructor(@Inject(RelayService) private readonly relay: RelayService) {}

  @Get('regions')
  @UseGuards(SupabaseAuthGuard)
  listRegions() {
    return { items: this.relay.listRegionsHealth() };
  }
}
