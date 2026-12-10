import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import {
  EnableTwoFactorDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResendVerificationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';
import { CurrentUser, RequestUser } from './auth.types';
import { JwtAuthGuard } from './guards';

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  const isSecure = process.env.COOKIE_SECURE === 'true';
  const sameSite: 'none' | 'lax' = isSecure ? 'none' : 'lax';
  res.cookie('shopgen_access_token', accessToken, {
    httpOnly: true,
    sameSite,
    secure: isSecure,
    maxAge: 15 * 60 * 1000,
    path: '/',
  });
  res.cookie('shopgen_refresh_token', refreshToken, {
    httpOnly: true,
    sameSite,
    secure: isSecure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) { }

  @Post('register')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('verify-email')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(200)
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto);
  }

  @Post('resend-verification')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @HttpCode(200)
  resendVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerificationOtp(dto.email);
  }

  @Post('login')
  @Throttle({ default: { limit: 35, ttl: 60000 } })
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      dto,
      req.ip,
      req.headers['user-agent'],
    );
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Get('founder/status')
  getFounderStatus() {
    return this.authService.getFounderStatus();
  }

  @Post('founder/login')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(200)
  async founderLogin(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.founderLogin(
      dto,
      req.ip,
      req.headers['user-agent'],
    );
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Body('refreshToken') bodyToken: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = bodyToken || req.cookies?.shopgen_refresh_token;
    const result = await this.authService.refresh(
      token,
      req.ip,
      req.headers['user-agent'],
    );
    setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() req: Request,
    @Body('refreshToken') bodyToken: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = bodyToken || req.cookies?.shopgen_refresh_token;
    const isSecure = process.env.COOKIE_SECURE === 'true';
    const sameSite: 'none' | 'lax' = isSecure ? 'none' : 'lax';
    res.clearCookie('shopgen_access_token', { path: '/', sameSite, secure: isSecure });
    res.clearCookie('shopgen_refresh_token', { path: '/', sameSite, secure: isSecure });
    return this.authService.logout(token);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(200)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getMe(@CurrentUser() user: RequestUser) {
    return this.authService.getMe(user.id);
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard)
  setupTwoFactor(@CurrentUser() user: RequestUser) {
    return this.authService.setupTwoFactor(user.id);
  }

  @Post('2fa/enable')
  @UseGuards(JwtAuthGuard)
  enableTwoFactor(
    @CurrentUser() user: RequestUser,
    @Body() dto: EnableTwoFactorDto,
  ) {
    return this.authService.enableTwoFactor(user.id, dto.code);
  }

  @Get('privacy/export')
  @UseGuards(JwtAuthGuard)
  exportData(@CurrentUser() user: RequestUser) {
    return this.authService.exportPersonalData(user.id);
  }

  @Post('privacy/delete-account')
  @UseGuards(JwtAuthGuard)
  deleteAccount(@CurrentUser() user: RequestUser) {
    return this.authService.requestAccountDeletion(user.id);
  }
}
