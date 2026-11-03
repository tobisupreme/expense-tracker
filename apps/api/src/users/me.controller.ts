import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Patch, Post, Res } from '@nestjs/common';
import argon2 from 'argon2';
import type { Response } from 'express';
import { ChangePasswordRequest, DeleteMeRequest, UpdateMeRequest } from 'shared';
import { REFRESH_COOKIE, refreshCookieOptions, toUserDto } from '../auth/auth.service';
import { UserId } from '../common/auth.decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async get(@UserId() userId: string) {
    return toUserDto(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  @Patch()
  async update(@UserId() userId: string, @Body(new ZodPipe(UpdateMeRequest)) body: UpdateMeRequest) {
    return toUserDto(await this.prisma.user.update({ where: { id: userId }, data: body }));
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(
    @UserId() userId: string,
    @Body(new ZodPipe(ChangePasswordRequest)) body: { currentPassword?: string; newPassword: string },
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    // Google-only accounts can set a first password without one; everyone else must prove the old one.
    if (user.passwordHash && !(body.currentPassword && (await argon2.verify(user.passwordHash, body.currentPassword)))) {
      throw new BadRequestException([{ path: 'currentPassword', message: 'Current password is incorrect' }]);
    }
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await argon2.hash(body.newPassword) } });
  }

  @Delete()
  @HttpCode(204)
  async remove(
    @UserId() userId: string,
    @Body(new ZodPipe(DeleteMeRequest)) _body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.prisma.user.delete({ where: { id: userId } }); // FK cascades remove all user data
    res.clearCookie(REFRESH_COOKIE, refreshCookieOptions);
  }
}
