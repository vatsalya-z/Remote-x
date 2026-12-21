import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CreateAddressBookEntryDto, UpdateAddressBookEntryDto } from './address-book.dto';
import { AddressBookService } from './address-book.service';

@Controller('address-book')
@UseGuards(SupabaseAuthGuard)
export class AddressBookController {
  constructor(
    @Inject(AddressBookService) private readonly addressBookService: AddressBookService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser, @Query('q') search?: string) {
    return {
      items: await this.addressBookService.listEntries(user.id, search),
    };
  }

  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateAddressBookEntryDto) {
    return this.addressBookService.createEntry(user.id, dto);
  }

  @Patch(':entryId')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('entryId') entryId: string,
    @Body() dto: UpdateAddressBookEntryDto,
  ) {
    return this.addressBookService.updateEntry(user.id, entryId, dto);
  }

  @Delete(':entryId')
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('entryId') entryId: string) {
    return this.addressBookService.removeEntry(user.id, entryId);
  }
}
