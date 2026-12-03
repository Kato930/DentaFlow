import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common';
import { NotesService } from './notes.service';

@Controller('patients/:id/notes')
export class NotesController {
  constructor(private svc: NotesService) {}

  @Roles('secretary', 'dentist')
  @Get()
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.listForPatient(id);
  }

  // Dentist-only clinical treatment notes (REQ-27 / REQ-28)
  @Roles('dentist')
  @Post()
  add(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() u: AuthUser,
    @Body() body: any,
  ) {
    return this.svc.add(id, u.id, body || {});
  }

  @Roles('dentist')
  @Patch(':noteId')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Param('noteId', ParseIntPipe) noteId: number,
    @CurrentUser() u: AuthUser,
    @Body() body: any,
  ) {
    return this.svc.update(id, noteId, u.id, body || {});
  }
}
