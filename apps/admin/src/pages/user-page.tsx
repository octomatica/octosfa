import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import {
  DeactivateIcon,
  PasswordIcon,
  ReactivateIcon,
  RemoveIcon,
  RevokeIcon,
} from "@/components/icons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmAction } from "@/features/confirm-action";
import { PasswordDialog } from "@/features/password-dialog";
import {
  useProjects,
  useProjectUsers,
  useRemoveMember,
  useResetPassword,
  useRevokeDevice,
  useSetDeactivated,
  useUpdateUser,
  useUserDevices,
} from "@/features/queries";
import { UserForm } from "@/features/user-form";
import { useT } from "@/i18n";
import { ROLE_LABELS } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { errorText } from "@/lib/errors";
import {
  hasSupervisor,
  movedReportsText,
  type ProjectUser,
  statusText,
  supervisorOptions,
  updateRequest,
  userFormErrors,
} from "@/lib/users";
import { localDateTime } from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

type Notice = { error: boolean; text: string };

/**
 * The card of a user (task 4.4, S4-5): name, role and supervisor; «Reset password» with the new
 * password shown once, «Deactivate» / «Reactivate» (ADR-0038), «Remove from project» for a Project
 * admin or observer; the user's phones with «Revoke».
 */
export function UserPage() {
  const { projectId, userId } = useParams({ from: "/app/projects/$projectId/users/$userId" });
  const users = useProjectUsers(projectId);
  const project = useProjects([projectId])[0]?.data;
  const user = users.data?.find((u) => u.id === userId);
  const t = useT().users;
  return (
    <>
      <Link
        to="/projects/$projectId/users"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {t.backToUsers}
      </Link>
      <LoadState isPending={users.isPending} error={users.error} />
      {users.data && !user && (
        <p role="alert" className="text-sm text-destructive">
          {t.notFound}
        </p>
      )}
      {users.data && user && (
        <UserDetails
          key={user.id}
          projectId={projectId}
          timeZone={project?.timezone ?? "UTC"}
          user={user}
          users={users.data}
        />
      )}
    </>
  );
}

function UserDetails({
  projectId,
  timeZone,
  user,
  users,
}: {
  projectId: string;
  timeZone: string;
  user: ProjectUser;
  users: readonly ProjectUser[];
}) {
  const self = useApi().session.get()?.user.id === user.id;
  const update = useUpdateUser(projectId, user.id);
  const reset = useResetPassword(projectId, user.id);
  const activity = useSetDeactivated(projectId, user.id);
  const remove = useRemoveMember(projectId, user.id);
  const navigate = useNavigate();
  const [notice, setNotice] = useState<Notice | undefined>();
  const [password, setPassword] = useState<string | undefined>();
  // The form starts again from the saved user after each save.
  const [formKey, setFormKey] = useState(0);
  const deactivated = user.deactivated_at !== null;
  const supervisorName = (id: string | null) => users.find((u) => u.id === id)?.name;
  const t = useT().users;

  const run = async (action: () => Promise<string | undefined>) => {
    setNotice(undefined);
    try {
      const text = await action();
      if (text) setNotice({ error: false, text });
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    }
  };

  return (
    <>
      <PageTitle>{user.name}</PageTitle>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{t.email}</dt>
        <dd>{user.email}</dd>
        <dt className="text-muted-foreground">{t.role}</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
        {hasSupervisor(user.role) && (
          <>
            <dt className="text-muted-foreground">{t.supervisor}</dt>
            <dd>{supervisorName(user.supervisor_id) ?? "—"}</dd>
          </>
        )}
        <dt className="text-muted-foreground">{t.status}</dt>
        <dd>
          {statusText(user)}
          {user.deactivated_at &&
            t.since(localDateTime(user.deactivated_at, timeZone)) +
              (user.upload_until && Date.parse(user.upload_until) > Date.now()
                ? t.uploadsUntil(localDateTime(user.upload_until, timeZone))
                : "")}
        </dd>
      </dl>

      <div className="flex flex-wrap items-start gap-2">
        <ConfirmAction
          label={t.resetPassword}
          icon={PasswordIcon}
          onConfirm={() =>
            run(async () => {
              setPassword((await reset.mutateAsync()).password);
              return undefined;
            })
          }
        >
          {t.resetHelp(user.name)}
        </ConfirmAction>
        {deactivated ? (
          <ConfirmAction
            label={t.reactivate}
            icon={ReactivateIcon}
            onConfirm={() =>
              run(async () => {
                await activity.mutateAsync(false);
                return t.canSignIn(user.name);
              })
            }
          >
            {t.reactivateHelp(user.name)}
          </ConfirmAction>
        ) : (
          <ConfirmAction
            label={t.deactivate}
            icon={DeactivateIcon}
            disabled={self}
            onConfirm={() =>
              run(async () => {
                await activity.mutateAsync(true);
                return t.isDeactivated(user.name);
              })
            }
          >
            {t.deactivateHelp(user.name)}
          </ConfirmAction>
        )}
        {(user.role === "project_admin" || user.role === "observer") && (
          <ConfirmAction
            label={t.remove}
            icon={RemoveIcon}
            disabled={self}
            onConfirm={() =>
              run(async () => {
                await remove.mutateAsync();
                await navigate({ to: "/projects/$projectId/users", params: { projectId } });
                return undefined;
              })
            }
          >
            {t.removeHelp(user.name)}
          </ConfirmAction>
        )}
      </div>
      {notice && (
        <p
          role={notice.error ? "alert" : "status"}
          className={notice.error ? "text-sm text-destructive" : "text-sm"}
        >
          {notice.text}
        </p>
      )}
      {password && (
        <PasswordDialog
          title={t.newPasswordOf(user.name)}
          password={password}
          onDone={() => setPassword(undefined)}
        >
          {t.giveNewPassword(user.name)}
        </PasswordDialog>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t.edit}</CardTitle>
        </CardHeader>
        <CardContent>
          <UserForm
            key={formKey}
            user={user}
            supervisors={supervisorOptions(users, user.id, user.supervisor_id)}
            submitLabel={t.save}
            lockRole={self}
            onSubmit={async (values) => {
              setNotice(undefined);
              const body = updateRequest(user, values);
              if (!body) {
                setNotice({ error: false, text: t.nothingToSave });
                return undefined;
              }
              try {
                const saved = await update.mutateAsync(body);
                const moved = movedReportsText(
                  saved.moved_reports,
                  supervisorName(user.supervisor_id),
                );
                setNotice({
                  error: false,
                  text: [t.saved, body.role ? t.newRole(user.name) : "", moved ?? ""]
                    .filter(Boolean)
                    .join(" "),
                });
                setFormKey((k) => k + 1);
                return undefined;
              } catch (err) {
                return userFormErrors(err, false);
              }
            }}
          />
        </CardContent>
      </Card>

      <Devices projectId={projectId} userId={user.id} timeZone={timeZone} />
    </>
  );
}

function Devices({
  projectId,
  userId,
  timeZone,
}: {
  projectId: string;
  userId: string;
  timeZone: string;
}) {
  const devices = useUserDevices(projectId, userId);
  const revoke = useRevokeDevice(projectId, userId);
  const [error, setError] = useState<string | undefined>();
  const t = useT().users;
  return (
    <section className="grid gap-3">
      <h2 className="text-xl font-semibold">{t.devices}</h2>
      <LoadState isPending={devices.isPending} error={devices.error} />
      {devices.data?.length === 0 && <p className="text-sm text-muted-foreground">{t.noDevices}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {devices.data && devices.data.length > 0 && (
        <Table aria-label={t.devices}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.model}</TableHead>
              <TableHead>{t.os}</TableHead>
              <TableHead>{t.app}</TableHead>
              <TableHead>{t.lastSignIn}</TableHead>
              <TableHead>{t.status}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {devices.data.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="font-medium">{d.model}</TableCell>
                <TableCell>{d.os_version}</TableCell>
                <TableCell>{d.app_version}</TableCell>
                <TableCell>{localDateTime(d.last_sign_in_at, timeZone)}</TableCell>
                <TableCell>
                  {d.revoked_at ? (
                    t.revokedAt(localDateTime(d.revoked_at, timeZone))
                  ) : (
                    <ConfirmAction
                      label={t.revoke}
                      icon={RevokeIcon}
                      confirmLabel={t.revokeOf(d.model)}
                      onConfirm={async () => {
                        setError(undefined);
                        try {
                          await revoke.mutateAsync(d.id);
                        } catch (err) {
                          setError(errorText(err));
                        }
                      }}
                    >
                      {t.revokeHelp}
                    </ConfirmAction>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
