
import { inject, injectable } from 'tsyringe';

import { RefreshToken } from '@core/entities/refresh-token.entity';
import { User } from '@core/entities/user.entity';
import { UnauthorizedError } from '@core/errors/unauthorized.error';
import { RefreshTokenRepository } from '@core/repositories/refresh-token.repository';
import { UserRepository } from '@core/repositories/user.repository';
import { HashService } from '@core/services/hash.service';
import { LoggerService } from '@core/services/logger.service';
import { RefreshTokenService } from '@core/services/refresh-token.service';
import { TokenService } from '@core/services/token.service';
import { Uuid } from '@core/value-objects/uuid.value-object';

import { AuthTokenPayload, LoginDto } from '@application/dto/auth-token.dto';

import { REPOSITORY_SYMBOLS, SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';

export interface AuthResult {
  user: User;
  token: string;
  refreshToken: string;
}

@injectable()
export class LoginUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.UserRepository)
    private readonly userRepository: UserRepository,
    @inject(REPOSITORY_SYMBOLS.RefreshTokenRepository)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @inject(SERVICE_SYMBOLS.HashService)
    private readonly hashService: HashService,
    @inject(SERVICE_SYMBOLS.TokenService)
    private readonly tokenService: TokenService,
    @inject(SERVICE_SYMBOLS.RefreshTokenService)
    private readonly refreshTokenService: RefreshTokenService,
    @inject(SERVICE_SYMBOLS.LoggerService)
    private readonly logger: LoggerService,
  ) {}

  public async execute(dto: LoginDto): Promise<AuthResult> {
    const user = await this.userRepository.findByEmail(
      dto.email.toLowerCase(),
    );

    if (!user || !user.isActive()) {
      // Observabilidad: inicio de sesión fallido.
      this.logger.warn('auth.login_failed', {
        event: 'auth.login_failed',
        reason: 'invalid_credentials',
      });

      throw new UnauthorizedError('Invalid credentials');
    }

    const passwordMatches = await this.hashService.compare(
      dto.password,
      user.getPasswordHash(),
    );

    if (!passwordMatches) {
      // Observabilidad: credenciales incorrectas.
      this.logger.warn('auth.login_failed', {
        event: 'auth.login_failed',
        reason: 'invalid_credentials',
      });

      throw new UnauthorizedError('Invalid credentials');
    }

    const payload: AuthTokenPayload = {
      sub: user.getId().getValue(),
      email: user.getEmail().getValue(),
      role: user.getRole(),
    };

    const token = this.tokenService.sign(payload);

    const rawRefreshToken = this.refreshTokenService.generate();

    await this.refreshTokenRepository.create(
      new RefreshToken({
        id: new Uuid(),
        userId: user.getId().getValue(),
        tokenHash: this.refreshTokenService.hash(rawRefreshToken),
        expiresAt: this.refreshTokenService.getExpiresAt(),
        revokedAt: null,
        createdAt: new Date(),
      }),
    );

    // Observabilidad: inicio de sesión exitoso.
    this.logger.info('auth.login_succeeded', {
      event: 'auth.login_succeeded',
      userId: user.getId().getValue(),
      role: user.getRole(),
    });

    return {
      user,
      token,
      refreshToken: rawRefreshToken,
    };
  }
}
