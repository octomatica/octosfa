import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { DownloadIcon, NoMatchIcon, UsersIcon } from "@/components/icons";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useT } from "@/i18n";
import { Rich } from "@/i18n/rich";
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
  const t = useT().users;
  return (
    <>
      <PageTitle>{t.title(project?.name)}</PageTitle>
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
  const t = useT().users;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.newUser}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <UserForm
          supervisors={supervisorOptions(users)}
          submitLabel={t.addUser}
          onSubmit={async (values) => {
            setNotice(undefined);
            try {
              const result = await create.mutateAsync(createRequest(values));
              if (result.password)
                setCreated({ name: result.user.name, password: result.password });
              else setNotice(t.joined(result.user.email, result.user.name));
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
            title={t.passwordOf(created.name)}
            password={created.password}
            onDone={() => setCreated(undefined)}
          >
            {t.givePassword(created.name)}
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
  const t = useT().users;
  return (
    <>
      <FileImport
        title={t.importTitle}
        label={t.fileLabel}
        upload={(file) => importUsers.mutateAsync(file)}
        pending={importUsers.isPending}
        counts={(r) => t.importCounts(r.created, r.joined, r.updated, r.unchanged)}
        template={USER_TEMPLATE}
        onResult={(r) => {
          if (r.credentials.length === 0) return;
          // Saved at once: the passwords are in this response only (ADR-0052 п. 8).
          const file = { fileName: credentialsFileName(new Date()), credentials: r.credentials };
          downloadCsv(file.fileName, credentialsCsv(file.credentials));
          setPasswords(file);
        }}
      >
        <Rich
          text={t.importHelp}
          values={{
            email: <code>email</code>,
            name: <code>name</code>,
            role: <code>role</code>,
            roles: (
              <>
                <code>field_worker</code>, <code>supervisor</code>, <code>observer</code>,{" "}
                <code>project_admin</code>
              </>
            ),
            supervisor_email: <code>supervisor_email</code>,
            can_order: <code>can_order</code>,
          }}
        />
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
  const texts = useT();
  const t = texts.users;
  return (
    <section
      aria-label={t.importPasswords}
      className="grid gap-3 rounded-lg border border-warning bg-warning-surface p-4 text-sm"
    >
      <p className="font-medium">{t.passwordsSaved(credentials.length, fileName)}</p>
      <p>{t.onlyCopy}</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => downloadCsv(fileName, credentialsCsv(credentials))}>
          <DownloadIcon className="size-4" />
          {t.downloadAgain}
        </Button>
        <Button size="sm" variant="outline" onClick={onClose}>
          {texts.common.close}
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
  const t = useT().users;
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          aria-label={t.search}
          placeholder={t.searchPlaceholder}
          className="max-w-xs"
          value={filter.search}
          onChange={(e) => set({ search: e.target.value })}
        />
        <select
          aria-label={t.roleFilter}
          className={SELECT}
          value={filter.role}
          onChange={(e) => set({ role: e.target.value as UserRole | "" })}
        >
          <option value="">{t.anyRole}</option>
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <select
          aria-label={t.supervisorFilter}
          className={SELECT}
          value={filter.supervisor}
          onChange={(e) => set({ supervisor: e.target.value })}
        >
          <option value="">{t.anySupervisor}</option>
          <option value="none">{t.noSupervisor}</option>
          {supervisors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t.statusFilter}
          className={SELECT}
          value={filter.status}
          onChange={(e) => set({ status: e.target.value as UserFilter["status"] })}
        >
          <option value="">{t.anyStatus}</option>
          <option value="active">{t.active}</option>
          <option value="deactivated">{t.deactivated}</option>
        </select>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={users.length === 0 ? UsersIcon : NoMatchIcon}>
          {users.length === 0 ? t.none : t.noMatch}
        </EmptyState>
      ) : (
        <Table aria-label={t.table}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.name}</TableHead>
              <TableHead>{t.email}</TableHead>
              <TableHead>{t.role}</TableHead>
              <TableHead>{t.supervisor}</TableHead>
              <TableHead>{t.status}</TableHead>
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
