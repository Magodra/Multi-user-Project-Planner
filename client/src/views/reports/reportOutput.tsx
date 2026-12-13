/** Running a report: downloading a file, and the HTML preview. */
import type { ReportDefinition, ReportFormat } from "@planning/shared";
import { api } from "../../api/client";

/** Run the report, or one element of it, and download the file. */
export async function downloadReport(
  report: ReportDefinition,
  format: ReportFormat,
  element?: { id: string; title: string },
): Promise<void> {
  const blob = await api.reports.run(report.id, {
    format,
    ...(element ? { elementId: element.id } : {}),
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${element ? `${report.name} - ${element.title}` : report.name}.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportPreview({ html }: { html: string }) {
  return <iframe className="pp-report-preview" title="Report preview" sandbox="" srcDoc={html} />;
}
