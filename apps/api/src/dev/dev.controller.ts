import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  devCommitSchema,
  devFileWriteSchema,
  devPathQuerySchema,
  devRepoCreateSchema,
  devSearchQuerySchema,
  devWorkspaceCreateSchema,
  type DevCommit,
  type DevCommitInput,
  type DevDiffResponse,
  type DevFile,
  type DevFileWriteInput,
  type DevPathQuery,
  type DevPushResponse,
  type DevRepo,
  type DevRepoCreateInput,
  type DevRepoDetail,
  type DevSearchQuery,
  type DevSearchResponse,
  type DevTreeResponse,
  type DevWorkspace,
  type DevWorkspaceCreateInput,
  type DevWorkspaceDetail,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuthGuard } from '../auth/auth.guard';
import { clientIp, CurrentTenant, CurrentUser, type AuthUser, type TenantContext } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { RequirePermission, TenantGuard } from '../tenancy/tenant.guard';
import { DevService } from './dev.service';

const ctxOf = (user: AuthUser, tenant: TenantContext, req: Request): Ctx => ({ tenantId: tenant.id, userId: user.id, ip: clientIp(req) });

/**
 * AI Development Studio: repositories and the Git Manager (spec Part 28, 31, M36). Reading needs
 * dev.read; workspaces, file edits and commits need dev.write; adding, re-reading and removing
 * repositories and pushing branches need dev.manage.
 */
@Controller('dev')
@UseGuards(AuthGuard, TenantGuard)
export class DevController {
  constructor(private readonly dev: DevService) {}

  @Get('repos')
  @RequirePermission('dev.read')
  repos(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request): Promise<DevRepo[]> {
    return this.dev.listRepos(ctxOf(u, t, req));
  }

  @Post('repos')
  @RequirePermission('dev.manage')
  addRepo(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Body(new ZodPipe(devRepoCreateSchema)) body: DevRepoCreateInput,
  ): Promise<DevRepo> {
    return this.dev.createRepo(ctxOf(u, t, req), body);
  }

  @Get('repos/:id')
  @RequirePermission('dev.read')
  repo(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevRepoDetail> {
    return this.dev.repo(ctxOf(u, t, req), id);
  }

  @Post('repos/:id/fetch')
  @HttpCode(200)
  @RequirePermission('dev.manage')
  fetch(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevRepo> {
    return this.dev.fetch(ctxOf(u, t, req), id);
  }

  @Delete('repos/:id')
  @HttpCode(204)
  @RequirePermission('dev.manage')
  async removeRepo(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.dev.removeRepo(ctxOf(u, t, req), id);
  }

  @Post('repos/:id/workspaces')
  @RequirePermission('dev.write')
  createWorkspace(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devWorkspaceCreateSchema)) body: DevWorkspaceCreateInput,
  ): Promise<DevWorkspace> {
    return this.dev.createWorkspace(ctxOf(u, t, req), id, body);
  }

  @Get('workspaces/:id')
  @RequirePermission('dev.read')
  workspace(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevWorkspaceDetail> {
    return this.dev.workspace(ctxOf(u, t, req), id);
  }

  @Get('workspaces/:id/tree')
  @RequirePermission('dev.read')
  tree(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(devPathQuerySchema)) q: DevPathQuery,
  ): Promise<DevTreeResponse> {
    return this.dev.tree(ctxOf(u, t, req), id, q.path);
  }

  @Get('workspaces/:id/file')
  @RequirePermission('dev.read')
  file(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(devPathQuerySchema)) q: DevPathQuery,
  ): Promise<DevFile> {
    return this.dev.readFile(ctxOf(u, t, req), id, q.path);
  }

  @Put('workspaces/:id/file')
  @RequirePermission('dev.write')
  saveFile(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devFileWriteSchema)) body: DevFileWriteInput,
  ): Promise<DevFile> {
    return this.dev.writeFile(ctxOf(u, t, req), id, body);
  }

  @Delete('workspaces/:id/file')
  @HttpCode(204)
  @RequirePermission('dev.write')
  async deleteFile(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(devPathQuerySchema)) q: DevPathQuery,
  ): Promise<void> {
    await this.dev.deleteFile(ctxOf(u, t, req), id, q.path);
  }

  @Get('workspaces/:id/search')
  @RequirePermission('dev.read')
  search(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(devSearchQuerySchema)) q: DevSearchQuery,
  ): Promise<DevSearchResponse> {
    return this.dev.search(ctxOf(u, t, req), id, q.q);
  }

  @Get('workspaces/:id/diff')
  @RequirePermission('dev.read')
  diff(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevDiffResponse> {
    return this.dev.diff(ctxOf(u, t, req), id);
  }

  @Post('workspaces/:id/commit')
  @RequirePermission('dev.write')
  commit(
    @CurrentUser() u: AuthUser,
    @CurrentTenant() t: TenantContext,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(devCommitSchema)) body: DevCommitInput,
  ): Promise<DevCommit> {
    return this.dev.commit(ctxOf(u, t, req), id, body);
  }

  @Post('workspaces/:id/push')
  @HttpCode(200)
  @RequirePermission('dev.manage')
  push(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<DevPushResponse> {
    return this.dev.push(ctxOf(u, t, req), id);
  }

  @Post('workspaces/:id/discard')
  @HttpCode(204)
  @RequirePermission('dev.write')
  async discard(@CurrentUser() u: AuthUser, @CurrentTenant() t: TenantContext, @Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.dev.discard(ctxOf(u, t, req), id);
  }
}
