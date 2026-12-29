import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

/**
 * Printed documents. The template is pure: everything arrives formatted, so
 * the PDF shows exactly the figures and dates the app shows.
 */

export interface PdfCompany {
  name: string;
  lines: string[];
  logo: string | null;
  accent: string;
  footer: string | null;
}

export interface PdfDocumentModel {
  company: PdfCompany;
  title: string;
  number: string;
  meta: { label: string; value: string }[];
  partyLabel: string;
  party: { name: string; lines: string[] };
  shipTo: { name: string; lines: string[] } | null;
  priced: boolean;
  columns: { discount: boolean; tax: boolean };
  lines: { no: string; description: string; detail: string | null; quantity: string; rate: string; discount: string; tax: string; amount: string }[];
  totals: { label: string; value: string; strong?: boolean }[];
  amountInWords: string | null;
  notes: string | null;
  terms: string | null;
  status: string | null;
  /** FBR Digital Invoicing (D43): set once FBR has accepted the invoice. */
  fbr: { invoiceNumber: string; qr: string; logo: string | null; lines: string[] } | null;
  /** Said instead when the document should be with FBR but is not yet. */
  fbrNotice: string | null;
}

export interface PdfStatementModel {
  company: PdfCompany;
  party: { name: string; lines: string[] };
  period: string;
  currency: string;
  summary: { label: string; value: string }[];
  rows: { date: string; reference: string; description: string; debit: string; credit: string; balance: string }[];
  aging: { label: string; value: string }[];
}

export const pdfStyles = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 56, paddingHorizontal: 40, fontSize: 9, fontFamily: "Helvetica", color: "#1f2937", lineHeight: 1.35 },
  head: { flexDirection: "row", justifyContent: "space-between", marginBottom: 18 },
  logo: { width: 96, height: 48, objectFit: "contain", marginBottom: 6 },
  company: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  muted: { color: "#6b7280" },
  title: { fontSize: 18, fontFamily: "Helvetica-Bold", textAlign: "right", lineHeight: 1.15 },
  number: { fontSize: 10, textAlign: "right", marginTop: 4 },
  badge: { marginTop: 6, alignSelf: "flex-end", paddingVertical: 2, paddingHorizontal: 6, borderWidth: 1, borderRadius: 3, fontSize: 8 },
  blocks: { flexDirection: "row", gap: 16, marginBottom: 16 },
  block: { flex: 1 },
  label: { fontSize: 7.5, color: "#6b7280", marginBottom: 3 },
  strong: { fontFamily: "Helvetica-Bold" },
  metaRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 1.5 },
  table: { borderTopWidth: 1, borderColor: "#e5e7eb" },
  th: { flexDirection: "row", paddingVertical: 5, paddingHorizontal: 4, fontFamily: "Helvetica-Bold", fontSize: 8, color: "#ffffff" },
  tr: { flexDirection: "row", paddingVertical: 5, paddingHorizontal: 4, borderBottomWidth: 0.5, borderColor: "#e5e7eb" },
  right: { textAlign: "right" },
  totals: { marginTop: 10, marginLeft: "auto", width: 220 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 },
  grand: { borderTopWidth: 1, borderColor: "#d1d5db", marginTop: 3, paddingTop: 5, fontFamily: "Helvetica-Bold", fontSize: 10.5 },
  words: { marginTop: 10, fontSize: 8.5 },
  section: { marginTop: 16 },
  fbr: { marginTop: 14, flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 0.5, borderColor: "#d1d5db", borderRadius: 3, padding: 8 },
  fbrLogo: { width: 72, height: 48, objectFit: "contain" },
  /** 1 × 1 inch, as PRAL's spec asks (guide §6.4). */
  fbrQr: { width: 72, height: 72 },
  fbrNotice: { marginTop: 14, borderWidth: 1, borderColor: "#b45309", color: "#92400e", borderRadius: 3, padding: 8, fontSize: 8.5 },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: "#9ca3af" },
});

export function Letterhead({ company, title, number, status }: { company: PdfCompany; title: string; number?: string; status?: string | null }) {
  return (
    <View style={pdfStyles.head}>
      <View style={{ maxWidth: 280 }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf's Image has no alt; the company name follows as text */}
        {company.logo ? <Image src={company.logo} style={pdfStyles.logo} /> : null}
        <Text style={pdfStyles.company}>{company.name}</Text>
        {company.lines.map((l) => <Text key={l} style={pdfStyles.muted}>{l}</Text>)}
      </View>
      <View>
        <Text style={[pdfStyles.title, { color: company.accent }]}>{title}</Text>
        {number ? <Text style={pdfStyles.number}>{number}</Text> : null}
        {status ? <Text style={[pdfStyles.badge, { borderColor: company.accent, color: company.accent }]}>{status}</Text> : null}
      </View>
    </View>
  );
}

export function Footer({ company }: { company: PdfCompany }) {
  return (
    <View style={pdfStyles.footer} fixed>
      <Text>{company.footer ?? company.name}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

function Party({ label, party }: { label: string; party: { name: string; lines: string[] } }) {
  return (
    <View style={pdfStyles.block}>
      <Text style={pdfStyles.label}>{label}</Text>
      <Text style={pdfStyles.strong}>{party.name}</Text>
      {party.lines.map((l) => <Text key={l}>{l}</Text>)}
    </View>
  );
}

export function DocumentPdf({ m }: { m: PdfDocumentModel }) {
  const w = { no: 22, qty: 50, rate: 62, disc: m.columns.discount ? 50 : 0, tax: m.columns.tax ? 56 : 0, amount: 72 };
  return (
    <Document title={`${m.title} ${m.number}`} author={m.company.name}>
      <Page size="A4" style={pdfStyles.page}>
        <Letterhead company={m.company} title={m.title} number={m.number} status={m.status} />
        <View style={pdfStyles.blocks}>
          <Party label={m.partyLabel} party={m.party} />
          {m.shipTo ? <Party label="Ship to" party={m.shipTo} /> : null}
          <View style={pdfStyles.block}>
            {m.meta.map((x) => (
              <View key={x.label} style={pdfStyles.metaRow}>
                <Text style={pdfStyles.muted}>{x.label}</Text>
                <Text>{x.value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={pdfStyles.table}>
          <View style={[pdfStyles.th, { backgroundColor: m.company.accent }]} fixed>
            <Text style={{ width: w.no }}>#</Text>
            <Text style={{ flex: 1 }}>Description</Text>
            <Text style={[pdfStyles.right, { width: w.qty }]}>Qty</Text>
            {m.priced ? <Text style={[pdfStyles.right, { width: w.rate }]}>Rate</Text> : null}
            {m.priced && w.disc ? <Text style={[pdfStyles.right, { width: w.disc }]}>Discount</Text> : null}
            {m.priced && w.tax ? <Text style={[pdfStyles.right, { width: w.tax }]}>Tax</Text> : null}
            {m.priced ? <Text style={[pdfStyles.right, { width: w.amount }]}>Amount</Text> : null}
          </View>
          {m.lines.map((l) => (
            <View key={l.no} style={pdfStyles.tr} wrap={false}>
              <Text style={{ width: w.no }}>{l.no}</Text>
              <View style={{ flex: 1, paddingRight: 6 }}>
                <Text>{l.description}</Text>
                {l.detail ? <Text style={[pdfStyles.muted, { fontSize: 7.5 }]}>{l.detail}</Text> : null}
              </View>
              <Text style={[pdfStyles.right, { width: w.qty }]}>{l.quantity}</Text>
              {m.priced ? <Text style={[pdfStyles.right, { width: w.rate }]}>{l.rate}</Text> : null}
              {m.priced && w.disc ? <Text style={[pdfStyles.right, { width: w.disc }]}>{l.discount}</Text> : null}
              {m.priced && w.tax ? <Text style={[pdfStyles.right, { width: w.tax }]}>{l.tax}</Text> : null}
              {m.priced ? <Text style={[pdfStyles.right, { width: w.amount }]}>{l.amount}</Text> : null}
            </View>
          ))}
        </View>

        {m.totals.length > 0 ? (
          <View style={pdfStyles.totals} wrap={false}>
            {m.totals.map((t) => (
              <View key={t.label} style={[pdfStyles.totalRow, ...(t.strong ? [pdfStyles.grand] : [])]}>
                <Text>{t.label}</Text>
                <Text>{t.value}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {m.amountInWords ? <Text style={pdfStyles.words}>Amount in words: {m.amountInWords}</Text> : null}
        {m.fbr ? (
          <View style={pdfStyles.fbr} wrap={false}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf's Image has no alt; the text beside it says what it is */}
            {m.fbr.logo ? <Image src={m.fbr.logo} style={pdfStyles.fbrLogo} /> : <View style={{ width: 80 }}><Text style={pdfStyles.strong}>FBR Digital</Text><Text style={pdfStyles.strong}>Invoicing System</Text></View>}
            {/* eslint-disable-next-line jsx-a11y/alt-text -- the FBR invoice number it encodes is printed beside it */}
            <Image src={m.fbr.qr} style={pdfStyles.fbrQr} />
            <View style={{ flex: 1 }}>
              <Text style={pdfStyles.label}>FBR invoice number</Text>
              <Text style={[pdfStyles.strong, { fontSize: 10.5 }]}>{m.fbr.invoiceNumber}</Text>
              {m.fbr.lines.map((l) => <Text key={l} style={pdfStyles.muted}>{l}</Text>)}
            </View>
          </View>
        ) : m.fbrNotice ? (
          <Text style={pdfStyles.fbrNotice} wrap={false}>{m.fbrNotice}</Text>
        ) : null}
        {m.notes ? (
          <View style={pdfStyles.section} wrap={false}>
            <Text style={pdfStyles.label}>Notes</Text>
            <Text>{m.notes}</Text>
          </View>
        ) : null}
        {m.terms ? (
          <View style={pdfStyles.section} wrap={false}>
            <Text style={pdfStyles.label}>Terms and conditions</Text>
            <Text>{m.terms}</Text>
          </View>
        ) : null}
        <Footer company={m.company} />
      </Page>
    </Document>
  );
}

export function StatementPdf({ m }: { m: PdfStatementModel }) {
  return (
    <Document title={`Statement ${m.party.name}`} author={m.company.name}>
      <Page size="A4" style={pdfStyles.page}>
        <Letterhead company={m.company} title="Statement of account" number={m.period} />
        <View style={pdfStyles.blocks}>
          <Party label="Statement for" party={m.party} />
          <View style={pdfStyles.block}>
            {m.summary.map((x) => (
              <View key={x.label} style={pdfStyles.metaRow}>
                <Text style={pdfStyles.muted}>{x.label}</Text>
                <Text style={pdfStyles.strong}>{x.value}</Text>
              </View>
            ))}
            <Text style={[pdfStyles.muted, { marginTop: 4 }]}>Amounts in {m.currency}</Text>
          </View>
        </View>
        <View style={pdfStyles.table}>
          <View style={[pdfStyles.th, { backgroundColor: m.company.accent }]} fixed>
            <Text style={{ width: 62 }}>Date</Text>
            <Text style={{ width: 78 }}>Reference</Text>
            <Text style={{ flex: 1 }}>Details</Text>
            <Text style={[pdfStyles.right, { width: 70 }]}>Debit</Text>
            <Text style={[pdfStyles.right, { width: 70 }]}>Credit</Text>
            <Text style={[pdfStyles.right, { width: 76 }]}>Balance</Text>
          </View>
          {m.rows.map((r, i) => (
            <View key={i} style={pdfStyles.tr} wrap={false}>
              <Text style={{ width: 62 }}>{r.date}</Text>
              <Text style={{ width: 78 }}>{r.reference}</Text>
              <Text style={{ flex: 1, paddingRight: 6 }}>{r.description}</Text>
              <Text style={[pdfStyles.right, { width: 70 }]}>{r.debit}</Text>
              <Text style={[pdfStyles.right, { width: 70 }]}>{r.credit}</Text>
              <Text style={[pdfStyles.right, { width: 76 }]}>{r.balance}</Text>
            </View>
          ))}
        </View>
        {m.aging.length > 0 ? (
          <View style={[pdfStyles.section, { flexDirection: "row", borderWidth: 0.5, borderColor: "#e5e7eb" }]} wrap={false}>
            {m.aging.map((a) => (
              <View key={a.label} style={{ flex: 1, padding: 6 }}>
                <Text style={pdfStyles.label}>{a.label}</Text>
                <Text style={pdfStyles.strong}>{a.value}</Text>
              </View>
            ))}
          </View>
        ) : null}
        <Footer company={m.company} />
      </Page>
    </Document>
  );
}
