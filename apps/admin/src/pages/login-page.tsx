import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FormError } from "@/features/field";
import { OctopusBackdrop, useReducedMotion } from "@/features/octopus/octopus-backdrop";
import { t as texts, useT } from "@/i18n";
import { homePath } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { cannotReach } from "@/lib/errors";

/** Text for a refused sign-in. 403: a role that may not use the admin app (ADR-0002). */
export function signInError(status: number, message: string): string {
  const t = texts().login;
  switch (status) {
    case 400:
      return t.enterBoth;
    case 403:
      return t.wrongApp;
    default:
      return message || t.failed;
  }
}

export function LoginPage() {
  const api = useApi();
  const t = useT().login;
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const reduced = useReducedMotion();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) return setError(signInError(400, ""));
    setPending(true);
    setError(undefined);
    try {
      const result = await api.signIn(email.trim(), password);
      if (result.ok) return navigate({ to: homePath(result.session.user) as "/" });
      setError(signInError(result.status, result.message));
    } catch {
      setError(cannotReach());
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="relative flex min-h-svh items-end justify-center overflow-hidden bg-background p-6 md:items-center lg:justify-end lg:pr-[10vw]">
      <OctopusBackdrop />
      {/* The octopus swims behind the form: it stays in front and takes no part in his reactions. */}
      <Card className="relative z-10 w-full max-w-sm shadow-lg">
        <CardHeader>
          <CardTitle>
            <Brand />
          </CardTitle>
          <CardDescription>{t.title}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <Field
              id="email"
              label={t.email}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Field
              id="password"
              label={t.password}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <FormError message={error} />
            <Button type="submit" disabled={pending}>
              {t.submit}
            </Button>
          </form>
        </CardContent>
      </Card>
      {!reduced && (
        <p className="pointer-events-none absolute bottom-6 left-6 z-10 hidden text-muted-foreground text-xs md:block">
          {t.octopusHint}
        </p>
      )}
    </main>
  );
}
