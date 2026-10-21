import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FileImport } from "@/features/file-import";
import { PasswordDialog, useLeaveWarning } from "@/features/password-dialog";
import { useCreateUser, useImportUsers, useProjects, useProjectUsers } from "@/features/queries";
import { UserForm } from "@/features/user-form";
import { ROLE_LABELS } from "@/lib/access";
import { downloadCsv } from "@/lib/outlet-file";
import {
  credentialsCsv,
  credentialsFileName,
  type ImportedCredential,
  USER_TEMPLATE,
} from "@/lib/user-file";
import {
  createRequest,
  filterUsers,
  NO_FILTER,
  type ProjectUser,
  statusText,
  supervisorOptions,
  USER_ROLES,
  type UserFilter,
  type UserRole,
  userFormErrors,
} from "@/lib/users";
import { LoadState, PageTitle } from "./app-layout";

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

/**
 * Platform admin, Project admin: users of a project (task 4.4, S4-2) — a new user with a password
 * shown once, import from CSV or XLSX with the file of passwords, the list with filters by role,
 * supervisor and status; a name opens the user's card.
 */
export function UsersPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/users" });
  const project = useProjects([projectId])[0]?.data;
  const users = useProjectUsers(projectId);
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <PageTitle>Users{project ? `: ${project.name}` : ""}</PageTitle>
      <NewUserCard projectId={projectId} users={users.data ?? []} />
      <ImportCard projectId={projectId} />
      <LoadState isPending={users.isPending} error={users.error} />
      {users.data && <UserList projectId={projectId} users={users.data} />}
    </>
  );
}

function NewUserCard({ projectId, users }: { projectId: string; users: readonly ProjectUser[] }) {
  const create = useCreateUser(projectId);
  const [created, setCreated] = useState<{ name: string; password: string } | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  return (
    <Card>
      <CardHeader>
        <CardTitle>New user</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <UserForm
          supervisors={supervisorOptions(users)}
          submitLabel="Add user"
          onSubmit={async (values) => {
            setNotice(undefined);
            try {
              const result = await create.mutateAsync(createRequest(values));
              if (result.password)
                setCreated({ name: result.user.name, password: result.password });
              else
                setNotice(
                  `${result.user.email} already has an account: added to the project as ${result.user.name}, the password stays the same.`,
                );
              return undefined;
            } catch (err) {
              return userFormErrors(err);
            }
          }}
        />
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {created && (
          <PasswordDialog
            title={`Password of ${created.name}`}
            password={created.password}
            onDone={() => setCreated(undefined)}
          >
            Give this password to {created.name}: with the email it signs in to the app.
          </PasswordDialog>
        )}
      </CardContent>
    </Card>
  );
}

function ImportCard({ projectId }: { projectId: string }) {
  const importUsers = useImportUsers(projectId);
  const [passwords, setPasswords] = useState<
    { fileName: string; credentials: ImportedCredential[] } | undefined
  >();
  return (
    <>
      <FileImport
        title="Import users"
        label="User file"
        upload={(file) => importUsers.mutateAsync(file)}
        pending={importUsers.isPending}
        counts={(r) =>
          `Created: ${r.created}, existing accounts added: ${r.joined}, updated: ${r.updated}, unchanged: ${r.unchanged}`
        }
        template={USER_TEMPLATE}
        onResult={(r) => {
          if (r.credentials.length === 0) return;
          // Saved at once: the passwords are in this response only (ADR-0052 п. 8).
          const file = { fileName: credentialsFileName(new Date()), credentials: r.credentials };
          downloadCsv(file.fileName, credentialsCsv(file.credentials));
          setPasswords(file);
        }}
      >
        CSV (UTF-8) or XLSX, first row — column names: <code>email</code>, <code>name</code>,{" "}
        <code>role</code> (<code>field_worker</code>, <code>supervisor</code>, <code>observer</code>
        , <code>project_admin</code>) and <code>supervisor_email</code> — a supervisor of the
        project or of the same file. Users are matched by email: a known one is updated, a new one
        gets a password. Up to 300 rows per file.
      </FileImport>
      {passwords && (
        <PasswordsFile
          fileName={passwords.fileName}
          credentials={passwords.credentials}
          onClose={() => setPasswords(undefined)}
        />
      )}
    </>
  );
}

/** The passwords of an import, downloaded at once; «Download again» while the page is open. */
function PasswordsFile({
  fileName,
  credentials,
  onClose,
}: {
  fileName: string;
  credentials: ImportedCredential[];
  onClose: () => void;
}) {
  useLeaveWarning(true);
  const count = credentials.length === 1 ? "1 new user" : `${credentials.length} new users`;
  return (
    <section
      aria-label="Passwords of the import"
      className="grid gap-3 rounded-lg border border-amber-500 bg-amber-50 p-4 text-sm dark:bg-amber-950"
    >
      <p className="font-medium">
        Passwords of {count} are saved to {fileName} in your downloads.
      </p>
      <p>
        This file is the only copy: the passwords are not shown again. Give each user their
        password; a lost one is replaced by «Reset password» on the user's card.
      </p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => downloadCsv(fileName, credentialsCsv(credentials))}>
          Download again
        </Button>
        <Button size="sm" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </section>
  );
}

function UserList({ projectId, users }: { projectId: string; users: readonly ProjectUser[] }) {
  const [filter, setFilter] = useState<UserFilter>(NO_FILTER);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const supervisors = users.filter((u) => u.role === "supervisor");
  const shown = filterUsers(users, filter);
  const set = (change: Partial<UserFilter>) => setFilter((f) => ({ ...f, ...change }));
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          aria-label="Search users"
          placeholder="Search by name or email"
          className="max-w-xs"
          value={filter.search}
          onChange={(e) => set({ search: e.target.value })}
        />
        <select
          aria-label="Role filter"
          className={SELECT}
          value={filter.role}
          onChange={(e) => set({ role: e.target.value as UserRole | "" })}
        >
          <option value="">Any role</option>
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <select
          aria-label="Supervisor filter"
          className={SELECT}
          value={filter.supervisor}
          onChange={(e) => set({ supervisor: e.target.value })}
        >
          <option value="">Any supervisor</option>
          <option value="none">No supervisor</option>
          {supervisors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Status filter"
          className={SELECT}
          value={filter.status}
          onChange={(e) => set({ status: e.target.value as UserFilter["status"] })}
        >
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
        </select>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {users.length === 0 ? "No users yet: add a user or import a file." : "No users match."}
        </p>
      ) : (
        <Table aria-label="Users">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Supervisor</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">
                  <Link
                    to="/projects/$projectId/users/$userId"
                    params={{ projectId, userId: u.id }}
                    className="underline"
                  >
                    {u.name}
                  </Link>
                </TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>{ROLE_LABELS[u.role]}</TableCell>
                <TableCell>{u.supervisor_id ? (names.get(u.supervisor_id) ?? "—") : "—"}</TableCell>
                <TableCell>{statusText(u)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
