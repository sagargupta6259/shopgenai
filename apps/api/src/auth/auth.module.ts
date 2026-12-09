import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { resolveJwtSecret } from '../common/secret-redact.util';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import {
  FounderGuard,
  JwtAuthGuard,
  RolesGuard,
  SubscriptionGuard,
} from './guards';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: resolveJwtSecret(),
        signOptions: { expiresIn: '15m' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtAuthGuard,
    FounderGuard,
    RolesGuard,
    SubscriptionGuard,
  ],
  exports: [
    AuthService,
    JwtModule,
    JwtAuthGuard,
    FounderGuard,
    RolesGuard,
    SubscriptionGuard,
  ],
})
export class AuthModule {}
