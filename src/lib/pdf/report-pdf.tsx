import { Document, Page, Text, View } from "@react-pdf/renderer";

import { Footer, Letterhead, type PdfCompany, pdfStyles } from "./document-pdf";
import { paginateRows } from "./paginate";

export interface PdfReportModel {
  company: PdfCompany;
  title: string;
  period: string;
  currency: string;
  columns: { header: string; right: boolean; wide: boolean }[];
  rows: { kind: string; cells: string[] }[];
  notes: string[];
}

const FONT = 8;
const WIDE = 2.4;
const GAP = 6;
/** A4 less the page's own padding and each row's side padding. */
const SIZE = { portrait: { width: 595 - 88, height: 842 - 100 }, landscape: { width: 842 - 88, height: 595 - 100 } };
const LETTERHEAD = 130;
const HEADER = 34;

/** Any report as a table. More than six columns turns the page on its side. */
export function ReportPdf({ m }: { m: PdfReportModel }) {
  const orientation = m.columns.length > 6 ? "landscape" : "portrait";
  const { width, height } = SIZE[orientation];
  const units = m.columns.reduce((a, c) => a + (c.wide ? WIDE : 1), 0);
  const widths = m.columns.map((c) => (width * (c.wide ? WIDE : 1)) / units);
  const pages = paginateRows(m.rows, { widths: widths.map((w) => w - GAP), first: height - LETTERHEAD - HEADER, rest: height - HEADER, glyph: FONT * 0.54, lineHeight: FONT * 1.45, rowPadding: 7 });
  const cell = (i: number) => ({ width: widths[i], textAlign: m.columns[i]!.right ? ("right" as const) : ("left" as const), ...(m.columns[i]!.right ? { paddingLeft: GAP } : { paddingRight: GAP }) });

  return (
    <Document title={m.title} author={m.company.name}>
      {pages.map((rows, n) => (
        <Page key={n} size="A4" orientation={orientation} style={[pdfStyles.page, { fontSize: FONT }]}>
          {n === 0 ? (
            <>
              <Letterhead company={m.company} title={m.title} number={m.period} />
              <Text style={[pdfStyles.muted, { marginBottom: 6 }]}>Amounts in {m.currency}</Text>
            </>
          ) : null}
          <View style={[pdfStyles.th, { backgroundColor: m.company.accent }]}>
            {m.columns.map((c, i) => <Text key={c.header} style={cell(i)}>{c.header}</Text>)}
          </View>
          {m.rows.length === 0 ? <Text style={[pdfStyles.muted, { padding: 12, textAlign: "center" }]}>Nothing to show for these dates.</Text> : null}
          {rows.map((r, i) => (
            <View
              key={i}
              wrap={false}
              style={[
                pdfStyles.tr,
                { paddingVertical: 3 },
                ...(r.kind !== "line" ? [pdfStyles.strong] : []),
                ...(r.kind === "section" ? [{ backgroundColor: "#f3f4f6" }] : []),
                ...(r.kind === "total" ? [{ borderTopWidth: 1, borderColor: "#9ca3af" }] : []),
              ]}
            >
              {m.columns.map((_, k) => <Text key={k} style={cell(k)}>{r.cells[k]}</Text>)}
            </View>
          ))}
          {n === pages.length - 1 && m.notes.length ? <View style={pdfStyles.section}>{m.notes.map((x) => <Text key={x} style={pdfStyles.muted}>{x}</Text>)}</View> : null}
          <Footer company={m.company} />
        </Page>
      ))}
    </Document>
  );
}
