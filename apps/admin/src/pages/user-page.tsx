import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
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
  return (
    <>
      <Link
        to="/projects/$projectId/users"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Users
      </Link>
      <LoadState isPending={users.isPending} error={users.error} />
      {users.data && !user && (
        <p role="alert" className="text-sm text-destructive">
          No such user in this project.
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
        <dt className="text-muted-foreground">Email</dt>
        <dd>{user.email}</dd>
        <dt className="text-muted-foreground">Role</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
        {hasSupervisor(user.role) && (
          <>
            <dt className="text-muted-foreground">Supervisor</dt>
            <dd>{supervisorName(user.supervisor_id) ?? "—"}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Status</dt>
        <dd>
          {statusText(user)}
          {user.deactivated_at &&
            ` since ${localDateTime(user.deactivated_at, timeZone)}` +
              (user.upload_until && Date.parse(user.upload_until) > Date.now()
                ? `; the phone uploads unsent visits until ${localDateTime(user.upload_until, timeZone)}`
                : "")}
        </dd>
      </dl>

      <div className="flex flex-wrap items-start gap-2">
        <ConfirmAction
          label="Reset password"
          onConfirm={() =>
            run(async () => {
              setPassword((await reset.mutateAsync()).password);
              return undefined;
            })
          }
        >
          A new password replaces the old one, and {user.name} is signed out on every phone and in
          the admin. Visits not sent yet stay on the phone and go after signing in with the new
          password.
        </ConfirmAction>
        {deactivated ? (
          <ConfirmAction
            label="Reactivate"
            onConfirm={() =>
              run(async () => {
                await activity.mutateAsync(false);
                return `${user.name} can sign in again.`;
              })
            }
          >
            {user.name} can sign in again with the same password.
          </ConfirmAction>
        ) : (
          <ConfirmAction
            label="Deactivate"
            disabled={self}
            onConfirm={() =>
              run(async () => {
                await activity.mutateAsync(true);
                return `${user.name} is deactivated.`;
              })
            }
          >
            {user.name} can no longer sign in. A phone keeps uploading unsent visits for 7 days; the
            visits, tasks and plan of the user stay.
          </ConfirmAction>
        )}
        {(user.role === "project_admin" || user.role === "observer") && (
          <ConfirmAction
            label="Remove from project"
            disabled={self}
            onConfirm={() =>
              run(async () => {
                await remove.mutateAsync();
                await navigate({ to: "/projects/$projectId/users", params: { projectId } });
                return undefined;
              })
            }
          >
            {user.name} loses access to this project and is signed out.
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
          title={`New password of ${user.name}`}
          password={password}
          onDone={() => setPassword(undefined)}
        >
          Give this password to {user.name}: the old one no longer works.
        </PasswordDialog>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Edit</CardTitle>
        </CardHeader>
        <CardContent>
          <UserForm
            key={formKey}
            user={user}
            supervisors={supervisorOptions(users, user.id, user.supervisor_id)}
            submitLabel="Save"
            lockRole={self}
            onSubmit={async (values) => {
              setNotice(undefined);
              const body = updateRequest(user, values);
              if (!body) {
                setNotice({ error: false, text: "Nothing to save: no field changed." });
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
                  text: [
                    "Saved.",
                    body.role ? `${user.name} signs in again with the new role.` : "",
                    moved ?? "",
                  ]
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
  return (
    <section className="grid gap-3">
      <h2 className="text-xl font-semibold">Devices</h2>
      <LoadState isPending={devices.isPending} error={devices.error} />
      {devices.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">No phone has signed in yet.</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {devices.data && devices.data.length > 0 && (
        <Table aria-label="Devices">
          <TableHeader>
            <TableRow>
              <TableHead>Model</TableHead>
              <TableHead>OS</TableHead>
              <TableHead>App</TableHead>
              <TableHead>Last sign-in</TableHead>
              <TableHead>Status</TableHead>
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
                    `Revoked ${localDateTime(d.revoked_at, timeZone)}`
                  ) : (
                    <ConfirmAction
                      label="Revoke"
                      confirmLabel={`Revoke ${d.model}`}
                      onConfirm={async () => {
                        setError(undefined);
                        try {
                          await revoke.mutateAsync(d.id);
                        } catch (err) {
                          setError(errorText(err));
                        }
                      }}
                    >
                      The phone wipes its data at its next connection. Visits not sent from it are
                      lost; other phones are not touched.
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
