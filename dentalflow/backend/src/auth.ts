
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';
import { randomInt } from 'crypto';
import { Repository } from 'typeorm';

import {
  AuthUser,
  CurrentUser,
  JWT_SECRET,
  Public,
} from './common';

import {
  EmailOtp,
  OtpPurpose,
  Patient,
  User,
} from './entities';

import { PatientsService } from './patients';
import { MailService } from './mail/mail.service';

// Password rule: >= 8 chars, one uppercase, one number, one special character
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

const PASSWORD_MSG =
  'Password must be at least 8 characters containing one uppercase letter, one special character and at least one number';

const OTP_EXPIRATION_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

// ==============================
// DTOs
// ==============================

export class RegisterDto {
  @IsString()
  @MinLength(1, { message: 'Please fill in the required fields' })
  firstName: string;

  @IsString()
  @MinLength(1, { message: 'Please fill in the required fields' })
  lastName: string;

  @IsOptional()
  @IsString()
  middleName?: string;

  @IsEmail({}, { message: 'Please enter a valid email' })
  email: string;

  @IsString()
  password: string;

  @IsString()
  confirmPassword: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  sex?: string;

  @IsString({ message: 'Please fill in the required fields' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Birthday must be in YYYY-MM-DD format' })
  birthday: string;

  @IsOptional()
  @IsString()
  allergies?: string;

  @IsOptional()
  @IsString()
  medicalHistory?: string;

  @IsOptional()
  branchId?: number;

  @IsOptional()
  @IsBoolean()
  acceptedTerms?: boolean;

  @IsOptional()
  @IsString()
  policyVersion?: string;
}

export class LoginDto {
  @IsString({ message: 'Please fill the required fields' })
  email: string;

  @IsString({ message: 'Please fill the required fields' })
  password: string;
}

export class VerifyOtpDto {
  @IsEmail()
  email: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: 'OTP must contain exactly 6 digits' })
  code: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  email: string;
}

export class ResetPasswordDto extends VerifyOtpDto {
  @IsString()
  newPassword: string;

  @IsString()
  confirmPassword: string;
}

export class ChangePasswordDto {
  @IsString()
  newPassword: string;

  @IsString()
  confirmPassword: string;
}

export class ConfirmPasswordChangeDto extends VerifyOtpDto {
  @IsString()
  newPassword: string;

  @IsString()
  confirmPassword: string;
}

// ==============================
// AUTH SERVICE
// ==============================

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private users: Repository<User>,

    @InjectRepository(Patient)
    private patients: Repository<Patient>,

    @InjectRepository(EmailOtp)
    private emailOtps: Repository<EmailOtp>,

    private jwt: JwtService,

    private patientsSvc: PatientsService,

    private mailService: MailService,
  ) {}

  token(u: User) {
    const payload = {
      sub: u.id,
      user_type: u.role,
      branch_id: u.branchId ?? null,
      id: u.id,
      role: u.role,
      email: u.email,
      branchId: u.branchId ?? undefined,
    };

    return this.jwt.sign(payload, {
      secret: JWT_SECRET,
      expiresIn: '8h',
    });
  }

  publicUser(u: User) {
    return {
      id: u.id,
      email: u.email,
      role: u.role,
      firstName: u.firstName,
      lastName: u.lastName,
      branchId: u.branchId,
    };
  }

  // ==============================
  // OTP GENERATION AND DELIVERY
  // ==============================

  private async issueOtp(
    user: User,
    purpose: OtpPurpose,
  ) {
    const latestOtp = await this.emailOtps.findOne({
      where: {
        userId: user.id,
        purpose,
      },
      order: {
        createdAt: 'DESC',
      },
    });

    // Prevent repeated OTP requests within 60 seconds
    if (latestOtp) {
      const lastSent = new Date(latestOtp.lastSentAt).getTime();

      if (Date.now() - lastSent < OTP_RESEND_COOLDOWN_MS) {
        throw new BadRequestException(
          'Please wait 60 seconds before requesting another OTP',
        );
      }
    }

    // Invalidate previously unused OTPs for this purpose
    await this.emailOtps.update(
      {
        userId: user.id,
        purpose,
        used: false,
      },
      {
        used: true,
      },
    );

    // Generate a cryptographically random six-digit code
    const code = randomInt(100000, 1000000).toString();

    // Store only the bcrypt hash
    const codeHash = await bcrypt.hash(code, 10);

    const now = new Date();

    const otp = this.emailOtps.create({
      userId: user.id,
      email: user.email,
      purpose,
      codeHash,
      expiresAt: new Date(
        now.getTime() + OTP_EXPIRATION_MS,
      ).toISOString(),
      attempts: 0,
      used: false,
      lastSentAt: now.toISOString(),
    });

    await this.emailOtps.save(otp);

    // Send the actual code through Gmail SMTP
    await this.mailService.sendOtpEmail(
      user.email,
      code,
      purpose,
    );
  }

  // ==============================
  // OTP VERIFICATION
  // ==============================

  private async verifyOtp(
    email: string,
    code: string,
    purpose: OtpPurpose,
  ): Promise<EmailOtp> {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await this.users.findOne({
      where: { email: normalizedEmail },
    });

    if (!user) {
      throw new BadRequestException('Invalid or expired OTP');
    }

    const otp = await this.emailOtps.findOne({
      where: {
        userId: user.id,
        email: normalizedEmail,
        purpose,
        used: false,
      },
      order: {
        createdAt: 'DESC',
      },
    });

    if (!otp) {
      throw new BadRequestException('Invalid or expired OTP');
    }

    if (Date.now() > new Date(otp.expiresAt).getTime()) {
      otp.used = true;
      await this.emailOtps.save(otp);

      throw new BadRequestException('OTP has expired');
    }

    if (otp.attempts >= OTP_MAX_ATTEMPTS) {
      otp.used = true;
      await this.emailOtps.save(otp);

      throw new BadRequestException(
        'Maximum OTP attempts exceeded. Request a new OTP.',
      );
    }

    const isValid = await bcrypt.compare(code, otp.codeHash);

    if (!isValid) {
      otp.attempts += 1;

      if (otp.attempts >= OTP_MAX_ATTEMPTS) {
        otp.used = true;
      }

      await this.emailOtps.save(otp);

      throw new BadRequestException(
        'Invalid OTP. Please try again.',
      );
    }

    return otp;
  }

  // ==============================
  // REGISTRATION
  // ==============================

  async register(dto: RegisterDto) {
    if (
      !dto.firstName?.trim() ||
      !dto.lastName?.trim() ||
      !dto.email?.trim() ||
      !dto.birthday?.trim() ||
      !dto.password ||
      !dto.confirmPassword
    ) {
      throw new BadRequestException('Please fill in the required fields');
    }

    if (!dto.acceptedTerms) {
      throw new BadRequestException(
        'Please agree to the Terms and Conditions and Privacy Policy to create an account.',
      );
    }

    if (!PASSWORD_RULE.test(dto.password)) {
      throw new BadRequestException(PASSWORD_MSG);
    }

    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    const email = dto.email.trim().toLowerCase();

    if (await this.users.findOne({ where: { email } })) {
      throw new BadRequestException(
        'An account with this email already exists',
      );
    }

    const user = await this.users.save(
      this.users.create({
        email,
        passwordHash: await bcrypt.hash(dto.password, 10),
        role: 'patient',
        firstName: dto.firstName.trim(),
        middleName: dto.middleName?.trim() || null,
        lastName: dto.lastName.trim(),
        contactNumber: dto.phone?.trim() || null,
        address: dto.address?.trim() || null,
        dateOfBirth: dto.birthday.trim(),
        sex: dto.sex || null,
        status: 'active',
        emailVerified: false,
      }),
    );

    const acceptedAt = new Date().toISOString();
    const policyVersion = dto.policyVersion || '2026-11-25';

    // Preserve existing patient-record linking logic
    const patient = await this.patientsSvc.findDuplicate(
      dto.firstName,
      dto.lastName,
      dto.birthday,
    );

    if (patient && !patient.userId) {
      patient.userId = user.id;
      patient.email = patient.email || email;
      patient.termsAcceptedAt = acceptedAt;
      patient.policyVersion = policyVersion;

      await this.patients.save(patient);
    } else {
      await this.patientsSvc.create({
        userId: user.id,
        branchId: dto.branchId || 1,
        firstName: dto.firstName.trim(),
        middleName: dto.middleName?.trim(),
        lastName: dto.lastName.trim(),
        sex: dto.sex,
        birthday: dto.birthday.trim(),
        address: dto.address?.trim(),
        email,
        phone: dto.phone?.trim(),
        allergies: dto.allergies,
        medicalHistory: dto.medicalHistory,
        termsAcceptedAt: acceptedAt,
        policyVersion,
      });
    }

    await this.issueOtp(user, 'registration');

    return {
      message: 'Registration successful. Please check your email for the verification code.',
      requiresVerification: true,
      email,
    };
  }

  async verifyRegistration(dto: VerifyOtpDto) {
    const otp = await this.verifyOtp(
      dto.email,
      dto.code,
      'registration',
    );

    const user = await this.users.findOne({
      where: { id: otp.userId },
    });

    if (!user) {
      throw new BadRequestException('Account not found');
    }

    user.emailVerified = true;

    await this.users.save(user);

    otp.used = true;
    await this.emailOtps.save(otp);

    return {
      message: 'Email successfully verified. You can now log in.',
    };
  }

  async resendRegistrationOtp(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();

    const user = await this.users.findOne({
      where: { email },
    });

    if (!user) {
      throw new BadRequestException('Account not found');
    }

    if (user.emailVerified) {
      throw new BadRequestException('Email is already verified');
    }

    await this.issueOtp(user, 'registration');

    return {
      message: 'A new verification code has been sent.',
    };
  }

  // ==============================
  // LOGIN
  // ==============================

  async login(dto: LoginDto) {
    if (!dto.email?.trim() || !dto.password) {
      throw new BadRequestException('Please fill the required fields');
    }

    const user = await this.users.findOne({
      where: {
        email: dto.email.trim().toLowerCase(),
      },
    });

    if (!user || !(await bcrypt.compare(
      dto.password,
      user.passwordHash,
    ))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.status && user.status !== 'active') {
      throw new UnauthorizedException('Your account is not active. Please contact the clinic.');
    }

    if (!user.emailVerified) {
      throw new UnauthorizedException(
        'Please verify your email before logging in.',
      );
    }

    return {
      token: this.token(user),
      user: this.publicUser(user),
    };
  }

  // ==============================
  // FORGOT PASSWORD
  // ==============================

  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();

    const user = await this.users.findOne({
      where: { email },
    });

    // Generic response prevents account enumeration
    if (user && user.emailVerified) {
      await this.issueOtp(user, 'reset_password');
    }

    return {
      message: 'If the account exists, a password reset code will be sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    if (!PASSWORD_RULE.test(dto.newPassword)) {
      throw new BadRequestException(PASSWORD_MSG);
    }

    if (dto.newPassword !== dto.confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    const otp = await this.verifyOtp(
      dto.email,
      dto.code,
      'reset_password',
    );

    const user = await this.users.findOne({
      where: { id: otp.userId },
    });

    if (!user) {
      throw new BadRequestException('Account not found');
    }

    user.passwordHash = await bcrypt.hash(dto.newPassword, 10);

    await this.users.save(user);

    otp.used = true;
    await this.emailOtps.save(otp);

    return {
      message: 'Password successfully reset.',
    };
  }

  // ==============================
  // CHANGE PASSWORD
  // ==============================

  async requestPasswordChange(userId: number) {
    const user = await this.users.findOne({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (!user.emailVerified) {
      throw new BadRequestException('Please verify your email first');
    }

    await this.issueOtp(user, 'change_password');

    return {
      message: 'A password change verification code has been sent to your email.',
    };
  }

  async confirmPasswordChange(
    userId: number,
    dto: ConfirmPasswordChangeDto,
  ) {
    if (!PASSWORD_RULE.test(dto.newPassword)) {
      throw new BadRequestException(PASSWORD_MSG);
    }

    if (dto.newPassword !== dto.confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    const user = await this.users.findOne({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const otp = await this.verifyOtp(
      user.email,
      dto.code,
      'change_password',
    );

    if (otp.userId !== user.id) {
      throw new BadRequestException('Invalid OTP');
    }

    user.passwordHash = await bcrypt.hash(dto.newPassword, 10);

    await this.users.save(user);

    otp.used = true;
    await this.emailOtps.save(otp);

    return {
      message: 'Password successfully changed.',
    };
  }

  // ==============================
  // CURRENT USER
  // ==============================

  async me(id: number) {
    const user = await this.users.findOne({
      where: { id },
    });

    if (!user) {
      throw new UnauthorizedException();
    }

    return this.publicUser(user);
  }
}

// ==============================
// AUTH CONTROLLER
// ==============================

@Controller('auth')
export class AuthController {
  constructor(private svc: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.svc.register(dto);
  }

  @Public()
  @Post('verify-registration')
  verifyRegistration(@Body() dto: VerifyOtpDto) {
    return this.svc.verifyRegistration(dto);
  }

  @Public()
  @Post('resend-otp')
  resendOtp(@Body() dto: ForgotPasswordDto) {
    return this.svc.resendRegistrationOtp(dto);
  }

  @Public()
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.svc.login(dto);
  }

  @Public()
  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.svc.forgotPassword(dto);
  }

  @Public()
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.svc.resetPassword(dto);
  }

  @Post('change-password')
  requestPasswordChange(@CurrentUser() user: AuthUser) {
    return this.svc.requestPasswordChange(user.id);
  }

  @Post('confirm-password-change')
  confirmPasswordChange(
    @CurrentUser() user: AuthUser,
    @Body() dto: ConfirmPasswordChangeDto,
  ) {
    return this.svc.confirmPasswordChange(user.id, dto);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.svc.me(user.id);
  }
}
