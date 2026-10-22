// The user of a request that passed `auth.guard`: set by the guard, read by route handlers.
import type { FastifyRequest } from "fastify";
import type { CurrentUser } from "./roles.ts";

const users = new WeakMap<FastifyRequest, CurrentUser>();

export function setCurrentUser(request: FastifyRequest, user: CurrentUser): void {
  users.set(request, user);
}

/** The user of a request that passed `auth.guard`. Throws on an unguarded route (a bug). */
export function currentUserOf(request: FastifyRequest): CurrentUser {
  const user = users.get(request);
  if (!user) throw new Error("currentUser() on a route without auth.guard()");
  return user;
}

/** The user of a request if it passed `auth.guard`, else `undefined` (the access log, ADR-0085). */
export function requestUserOf(request: FastifyRequest): CurrentUser | undefined {
  return users.get(request);
}
