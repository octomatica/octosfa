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
