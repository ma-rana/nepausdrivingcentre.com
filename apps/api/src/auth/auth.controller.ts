import { Body, Controller, Get, HttpCode, Inject, Ip, Post } from "@nestjs/common";
import {
  BackupCodesResponse, NewPhoneConfirm, NewPhoneResponse, ProveItsYou, TwoStepLoginRequest, TwoStepLoginResponse, TwoStepStatus,
  ChallengeRequest, EmailRequest, LoginRequest, LogoutRequest, LoginResponse, RefreshRequest, RegisterRequest, ResetPasswordRequest,
  Tokens, TwoStepConfirmResponse, TwoStepRequest, TwoStepSetupResponse, VerifyEmailRequest,
} from "@lms/shared";
import { parse } from "../core/errors";
import { LoggedIn, Public, Who, type Principal } from "./access";
import { AuthService } from "./auth.service";
import { Sessions } from "./sessions";

const ok = { ok: true } as const;

@Controller("auth")
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Public() @Post("register") @HttpCode(202)
  async register(@Body() body: unknown, @Ip() ip: string) {
    await this.auth.register(parse(RegisterRequest, body), ip);
    return ok;
  }

  @Public() @Post("login") @HttpCode(200)
  async login(@Body() body: unknown, @Ip() ip: string) {
    return LoginResponse.parse(await this.auth.login(parse(LoginRequest, body), ip));
  }

  @Public() @Post("two-step") @HttpCode(200)
  async twoStep(@Body() body: unknown, @Ip() ip: string) {
    const { challenge, code, ...o } = parse(TwoStepLoginRequest, body);
    return TwoStepLoginResponse.parse(await this.auth.twoStepLogin(challenge, code, ip, o));
  }

  @Public() @Post("two-step/setup") @HttpCode(200)
  async twoStepSetup(@Body() body: unknown) {
    return TwoStepSetupResponse.parse(await this.auth.twoStepSetup(parse(ChallengeRequest, body).challenge));
  }

  @Public() @Post("two-step/confirm") @HttpCode(200)
  async twoStepConfirm(@Body() body: unknown, @Ip() ip: string) {
    const { challenge, code } = parse(TwoStepRequest, body);
    return TwoStepConfirmResponse.parse(await this.auth.twoStepConfirm(challenge, code, ip));
  }

  @LoggedIn() @Get("my-two-step")
  async twoStepStatus(@Who() who: Principal) {
    return TwoStepStatus.parse(await this.auth.twoStepStatus(who));
  }
  @LoggedIn() @Post("my-two-step/backup-codes") @HttpCode(200)
  async renewBackupCodes(@Who() who: Principal, @Body() body: unknown, @Ip() ip: string) {
    return BackupCodesResponse.parse(await this.auth.renewBackupCodes(who, parse(ProveItsYou, body), ip));
  }
  @LoggedIn() @Post("my-two-step/forget-devices") @HttpCode(200)
  async forgetDevices(@Who() who: Principal, @Ip() ip: string) {
    await this.auth.forgetDevices(who, ip);
    return ok;
  }
  @LoggedIn() @Post("my-two-step/new-phone") @HttpCode(200)
  async newPhone(@Who() who: Principal, @Body() body: unknown, @Ip() ip: string) {
    return NewPhoneResponse.parse(await this.auth.newPhone(who, parse(ProveItsYou, body), ip));
  }
  @LoggedIn() @Post("my-two-step/new-phone/confirm") @HttpCode(200)
  async confirmNewPhone(@Who() who: Principal, @Body() body: unknown, @Ip() ip: string) {
    const { change, code } = parse(NewPhoneConfirm, body);
    return BackupCodesResponse.parse(await this.auth.confirmNewPhone(who, change, code, ip));
  }

  @Public() @Post("refresh") @HttpCode(200)
  async refresh(@Body() body: unknown, @Ip() ip: string) {
    return Tokens.parse(await this.sessions.refresh(parse(RefreshRequest, body).refreshToken, ip));
  }

  @LoggedIn() @Post("logout") @HttpCode(200)
  async logout(@Who() who: Principal, @Body() body: unknown) {
    await this.auth.logout(who, parse(LogoutRequest, body ?? {}).pushToken);
    return ok;
  }

  @LoggedIn() @Post("logout-all") @HttpCode(200)
  async logoutAll(@Who() who: Principal, @Ip() ip: string) {
    await this.auth.logoutAll(who, ip);
    return ok;
  }

  @Public() @Post("verify-email") @HttpCode(200)
  async verifyEmail(@Body() body: unknown) {
    await this.auth.verifyEmail(parse(VerifyEmailRequest, body).token);
    return ok;
  }

  @Public() @Post("resend-verification") @HttpCode(202)
  async resend(@Body() body: unknown, @Ip() ip: string) {
    await this.auth.sendLink(parse(EmailRequest, body), "VERIFY_EMAIL", ip);
    return ok;
  }

  @Public() @Post("forgot-password") @HttpCode(202)
  async forgot(@Body() body: unknown, @Ip() ip: string) {
    await this.auth.sendLink(parse(EmailRequest, body), "RESET_PASSWORD", ip);
    return ok;
  }

  @Public() @Post("reset-password") @HttpCode(200)
  async reset(@Body() body: unknown, @Ip() ip: string) {
    await this.auth.resetPassword(parse(ResetPasswordRequest, body), ip);
    return ok;
  }
}
