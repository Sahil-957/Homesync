"use client";

import type { ReactNode } from "react";
import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";

export function ReportActions({ exports, from, to }: { exports: { value: string; label: string }[]; from: string; to: string }) {
  return (
    <>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer /> Print
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <Download /> Export CSV
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {exports.map((e) => (
            <DropdownMenuItem key={e.value} asChild>
              <a href={`/api/reports/export?type=${e.value}&from=${from}&to=${to}`} download>
                {e.label}
              </a>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** The first column is text and the rest are numbers, unless listed in `text`. */
export function DataTable({ columns, rows, text = [] }: { columns: string[]; rows: ReactNode[][]; text?: number[] }) {
  const align = (i: number) => (i === 0 || text.includes(i) ? "text-left" : "text-right tabular-nums");
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((c, i) => (
            <TableHead key={c} className={cn(align(i), i === 0 && "pl-4 sm:pl-5", i === columns.length - 1 && "pr-4 sm:pr-5")}>
              {c}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, r) => (
          <TableRow key={r}>
            {row.map((cell, i) => (
              <TableCell key={i} className={cn(align(i), i === 0 && "pl-4 font-medium whitespace-normal sm:pl-5", i === row.length - 1 && "pr-4 sm:pr-5")}>
                {cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Every chart has its numbers available as a table. */
export function ChartTable({ children }: { children: ReactNode }) {
  return (
    <details className="-mx-4 mt-4 border-t pt-3 sm:-mx-5 print:hidden">
      <summary className="mx-4 w-fit cursor-pointer rounded text-[0.82rem] font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:mx-5">Show as table</summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
