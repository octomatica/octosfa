// Import of a CSV or XLSX file (outlets, SKU, SKU lists, plan rules, users): choose a file, send it as
// base64, show the counts of the result and the rows with errors. Row errors share one shape across
// imports (only their codes differ).
import type { components } from "@sfa/api-client";
import { type ChangeEvent, type ReactNode, useState } from "react";
import { ImportIcon, TemplateFileIcon } from "@/components/icons";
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
import { useT } from "@/i18n";
import { errorText } from "@/lib/errors";
import {
  downloadCsv,
  fileBase64,
  fileFormat,
  MAX_FILE_BYTES,
  type Template,
} from "@/lib/outlet-file";

type ImportRowError =
  | components["schemas"]["ImportRowError"]
  | components["schemas"]["PlanImportRowError"]
  | components["schemas"]["UserImportRowError"]
  | components["schemas"]["OrderImportRowError"];

export interface ImportFile {
  format: "csv" | "xlsx";
  content_base64: string;
}

/**
 * A card with the file input, «Import» and «Download template». `upload` sends the file;
 * `counts` is the text of a result without its errors, e.g. «Created: 2, updated: 1».
 */
export function FileImport<R extends { errors: ImportRowError[] }>({
  title,
  label,
  children,
  upload,
  pending,
  counts,
  template,
  onResult,
}: {
  title: string;
  /** Accessible name of the file input. */
  label: string;
  /** What the file holds. */
  children: ReactNode;
  upload: (file: ImportFile) => Promise<R>;
  pending: boolean;
  counts: (result: R) => string;
  template: Template;
  /** Called with each result, e.g. to save the passwords of a user import. */
  onResult?: (result: R) => void;
}) {
  const t = useT().fileImport;
  const [file, setFile] = useState<File | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [result, setResult] = useState<R | undefined>();

  async function send() {
    if (!file) return;
    const format = fileFormat(file.name);
    if (!format) return setError(t.chooseFile);
    if (file.size > MAX_FILE_BYTES) return setError(t.tooLarge);
    setError(undefined);
    setResult(undefined);
    try {
      const imported = await upload({ format, content_base64: await fileBase64(file) });
      setResult(imported);
      onResult?.(imported);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">{children}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="file"
            aria-label={label}
            accept=".csv,.xlsx"
            className="max-w-sm"
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setFile(e.target.files?.[0]);
              setResult(undefined);
              setError(undefined);
            }}
          />
          <Button onClick={() => void send()} disabled={!file || pending}>
            <ImportIcon className="size-4" />
            {pending ? t.importing : t.import}
          </Button>
          <Button variant="link" onClick={() => downloadCsv(template.fileName, template.csv())}>
            <TemplateFileIcon className="size-4" />
            {t.downloadTemplate}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {result && <ImportSummary counts={counts(result)} errors={result.errors} />}
      </CardContent>
    </Card>
  );
}

function ImportSummary({ counts, errors }: { counts: string; errors: ImportRowError[] }) {
  const t = useT().fileImport;
  return (
    <div className="grid gap-2">
      <p role="status" className="text-sm">
        {counts}
        {errors.length > 0 && t.rowsWithErrors(new Set(errors.map((e) => e.row)).size)}
      </p>
      {errors.length > 0 && (
        <Table aria-label={t.errorsTable}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.row}</TableHead>
              <TableHead>{t.column}</TableHead>
              <TableHead>{t.problem}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {errors.map((e) => (
              <TableRow key={`${e.row}-${e.column ?? ""}-${e.code}`}>
                <TableCell>{e.row}</TableCell>
                <TableCell>{e.column ?? ""}</TableCell>
                <TableCell>{e.message}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
