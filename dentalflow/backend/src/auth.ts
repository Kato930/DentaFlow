import {
  BadRequestException, Body, Controller, Get, Injectable, Post, UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { IsBoolean, IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { Repository } from 'typeorm';
import { AuthUser, CurrentUser, JWT_SECRET, Public } from './common';
import { Patient, User } from './entities';
import { PatientsService } from './patients';

// UC-01 password rule: >= 8 chars, one uppercase, one number, one special character
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const PASSWORD_MSG =
  'Password must be at least 8 characters containing one uppercase letter, one special character and at least one number';

export class RegisterDto {
  @IsString() @MinLength(1, { message: 'Please fill in the required fields' }) firstName: string;
  @IsString() @MinLength(1, { message: 'Please fill in the required fields' }) lastName: string;
  @IsOptional() @IsString() middleName?: string;
  @IsEmail({}, { message: 'Please enter a valid email' }) email: string;
  @IsString() password: string;
  @IsString() confirmPassword: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() sex?: string;
  @IsString({ message: 'Please fill in the required fields' }) birthday: string;
  @IsOptional() @IsString() allergies?: string;
  @IsOptional() @IsString() medicalHistory?: string;
  @IsOptional() branchId?: number;
  @IsOptional() @IsBoolean() acceptedTerms?: boolean;
  @IsOptional() @IsString() policyVersion?: string;
}

export class LoginDto {
  @IsString({ message: 'Please fill the required fields' }) email: string;
  @IsString({ message: 'Please fill the required fields' }) password: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private users: Repository<User>,
    @InjectRepository(Patient) private patients: Repository<Patient>,
    private jwt: JwtService,
    private patientsSvc: PatientsService,
  ) {}

  token(u: User) {
    const payload: AuthUser = { id: u.id, role: u.role, email: u.email, branchId: u.branchId };
    return this.jwt.sign(payload, { secret: JWT_SECRET, expiresIn: '8h' });
  }

  async register(dto: RegisterDto) {
    if (dto.acceptedTerms !== true) throw new BadRequestException('Please agree to the Terms and Conditions and Privacy Policy to create an account');
    if (!PASSWORD_RULE.test(dto.password)) throw new BadRequestException(PASSWORD_MSG);
    if (dto.password !== dto.confirmPassword) throw new BadRequestException('Passwords do not match');
    const email = dto.email.trim().toLowerCase();
    if (await this.users.findOne({ where: { email } })) {
      throw new BadRequestException('An account with this email already exists');
    }
    const user = await this.users.save(this.users.create({
      email,
      passwordHash: await bcrypt.hash(dto.password, 10),
      role: 'patient',
      firstName: dto.firstName.trim(),
      lastName: dto.lastName.trim(),
    }));
    // Link to an existing clinic record (same name + birthday) instead of duplicating (REQ-20)
    let patient = await this.patientsSvc.findDuplicate(dto.firstName, dto.lastName, dto.birthday);
    if (patient && !patient.userId) {
      patient.userId = user.id;
      patient.email = patient.email || email;
      patient.termsAcceptedAt = new Date().toISOString(); patient.policyVersion = String(dto.policyVersion || '').slice(0, 20);
      await this.patients.save(patient);
    } else {
      await this.patientsSvc.create({
        userId: user.id, branchId: dto.branchId || 1,
        firstName: dto.firstName, middleName: dto.middleName, lastName: dto.lastName,
        sex: dto.sex, birthday: dto.birthday, address: dto.address, email, phone: dto.phone,
        allergies: dto.allergies, medicalHistory: dto.medicalHistory,
        termsAcceptedAt: new Date().toISOString(), policyVersion: String(dto.policyVersion || '').slice(0, 20),
      });
    }
    return { message: 'Registration Successful' };
  }

  async login(dto: LoginDto) {
    const user = await this.users.findOne({ where: { email: (dto.email || '').trim().toLowerCase() } });
    if (!user || !(await bcrypt.compare(dto.password || '', user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return { token: this.token(user), user: this.publicUser(user) };
  }

  publicUser(u: User) {
    return { id: u.id, email: u.email, role: u.role, firstName: u.firstName, lastName: u.lastName, branchId: u.branchId };
  }

  async me(id: number) {
    const u = await this.users.findOne({ where: { id } });
    if (!u) throw new UnauthorizedException();
    return this.publicUser(u);
  }
}

@Controller('auth')
export class AuthController {
  constructor(private svc: AuthService) {}
  @Public() @Post('register') register(@Body() dto: RegisterDto) { return this.svc.register(dto); }
  @Public() @Post('login') login(@Body() dto: LoginDto) { return this.svc.login(dto); }
  @Get('me') me(@CurrentUser() u: AuthUser) { return this.svc.me(u.id); }
}
