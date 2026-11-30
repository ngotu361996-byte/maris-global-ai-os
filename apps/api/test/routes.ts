import type { INestApplication } from '@nestjs/common';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { ModulesContainer } from '@nestjs/core';
import { ZodPipe } from '../src/common/zod.pipe';

export interface Route {
  method: string;
  path: string;
  handler: string;
  guards: string;
  permission: string | null;
  /** The handler reads the request body: 'zod' when a ZodPipe checks it, 'raw' when nothing does. */
  body: 'zod' | 'raw' | null;
  /** The Zod schema that checks the body, when there is one (for the API documentation). */
  bodySchema?: unknown;
}

/** Every route of the running app, read from Nest's metadata (the same table the router uses). */
export function routes(app: INestApplication): Route[] {
  const out: Route[] = [];
  for (const m of app.get(ModulesContainer).values())
    for (const c of m.controllers.values()) {
      const cls = c.metatype as any;
      if (!cls?.prototype) continue;
      const base = Reflect.getMetadata(PATH_METADATA, cls) ?? '';
      const classGuards = (Reflect.getMetadata(GUARDS_METADATA, cls) ?? []) as { name: string }[];
      for (const key of Object.getOwnPropertyNames(cls.prototype)) {
        // Getters are skipped: reading one on the prototype can throw.
        const d = Object.getOwnPropertyDescriptor(cls.prototype, key);
        if (key === 'constructor' || typeof d?.value !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, d.value);
        if (path === undefined) continue;
        const guards = [...classGuards, ...((Reflect.getMetadata(GUARDS_METADATA, d.value) ?? []) as { name: string }[])];
        const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, cls, key) ?? {}) as Record<string, { pipes?: unknown[] }>;
        const bodyArgs = Object.entries(args).filter(([k]) => Number(k.split(':')[0]) === RouteParamtypes.BODY);
        out.push({
          method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, d.value)]!,
          path: `${base}/${path}`.replace(/\/+/g, '/').replace(/^\/|\/$/g, ''),
          handler: `${cls.name}.${key}`,
          guards: guards.map((g) => g.name).join('+'),
          permission: Reflect.getMetadata('maris:permission', d.value) ?? Reflect.getMetadata('maris:permission', cls) ?? null,
          body: !bodyArgs.length ? null : bodyArgs.every(([, a]) => (a.pipes ?? []).some((p) => p instanceof ZodPipe)) ? 'zod' : 'raw',
          bodySchema: (bodyArgs[0]?.[1].pipes?.find((p) => p instanceof ZodPipe) as { schema?: unknown } | undefined)?.schema,
        });
      }
    }
  return out.sort((a, b) => `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`));
}
