import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FormError } from "@/features/field";
import { homePath } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { CANNOT_REACH } from "@/lib/errors";

/** Text for a refused sign-in. 403: a role that may not use the admin app (ADR-0002). */
export function signInError(status: number, message: string): string {
  switch (status) {
    case 400:
      return "Enter your email and password";
    case 403:
      return "This account cannot sign in to the admin app. Field staff use the OctoSFA mobile app.";
    default:
      return message || "Sign-in failed, try again";
  }
}

export function LoginPage() {
  const api = useApi();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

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
      setError(CANNOT_REACH);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <Brand />
          </CardTitle>
          <CardDescription>Sign in with your email and password</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <Field
              id="email"
              label="Email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Field
              id="password"
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <FormError message={error} />
            <Button type="submit" disabled={pending}>
              Sign in
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
