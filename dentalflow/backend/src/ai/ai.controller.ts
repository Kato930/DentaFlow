import { Body, Controller, Param, ParseIntPipe, Post } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common';
import { AiService } from './ai.service';

@Controller('ai')
export class AiController {
  constructor(private ai: AiService) {}

  /** Staff-only Clinic Q&A Chatbot (Secretary & Dentist; Patient receives 403). */
  @Roles('secretary', 'dentist')
  @Post('chat')
  chat(@CurrentUser() u: AuthUser, @Body() body: { message?: string }) {
    return this.ai.chat(u, body?.message || '');
  }

  /** Dentist-only De-Identified Patient Summary Draft (<=200 words; Patient & Secretary receive 403). */
  @Roles('dentist')
  @Post('summarize/:patientId')
  summarize(@CurrentUser() u: AuthUser, @Param('patientId', ParseIntPipe) patientId: number) {
    return this.ai.summarizePatient(u, patientId);
  }
}
