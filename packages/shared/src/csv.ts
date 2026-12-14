export type CsvTransactionItem = {
  productName: string;
  price: number;
  qty: number;
};

export type CsvTransactionRow = {
  noReceipt: string;
  cashierName?: string;
  soldAt: string;
  total: number;
  amountPaid: number;
  change: number;
  items: CsvTransactionItem[];
};

const CSV_HEADER = "no_receipt,sold_at,total,amount_paid,change,items";
const CSV_HEADER_WITH_CASHIER =
  "no_receipt,cashier,sold_at,total,amount_paid,change,items";

function quote(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

// A cell whose first non-whitespace character is =, +, -, @ (or starts with
// tab/CR/LF) is read as a formula by Excel/Sheets (OWASP C13635), so prefix
// it with an apostrophe before quoting.
function neutralizeFormula(value: string): string {
  return /^(?:[ \t\r\n]*[=+\-@]|[\t\r\n])/.test(value) ? `'${value}` : value;
}

function escapeCell(value: string): string {
  const safe = neutralizeFormula(value);
  return /[",\n\r]/.test(safe) ? quote(safe) : safe;
}

// The items cell is a compound field, so it is always quoted.
function escapeItemsCell(value: string): string {
  return quote(neutralizeFormula(value));
}

function shifted(date: Date, utcOffsetMinutes: number): Date {
  return new Date(date.getTime() + utcOffsetMinutes * 60 * 1000);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function localDateKey(
  isoOrDate: string | Date,
  utcOffsetMinutes: number,
): string {
  const d = shifted(new Date(isoOrDate), utcOffsetMinutes);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function formatLocalTimestamp(iso: string, utcOffsetMinutes: number): string {
  const d = shifted(new Date(iso), utcOffsetMinutes);
  return `${localDateKey(iso, utcOffsetMinutes)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function formatTransactionsCsv(
  rows: CsvTransactionRow[],
  utcOffsetMinutes: number,
  includeHeader = true,
  includeCashier = false,
): string {
  const lines: string[] = [];
  if (includeHeader) {
    lines.push(includeCashier ? CSV_HEADER_WITH_CASHIER : CSV_HEADER);
  }

  for (const row of rows) {
    const itemsCell = row.items
      .map((item) => `${item.qty}x ${item.productName} (${item.price})`)
      .join("; ");
    const fields: (string | number)[] = [escapeCell(row.noReceipt)];
    if (includeCashier) fields.push(escapeCell(row.cashierName ?? ""));
    fields.push(
      formatLocalTimestamp(row.soldAt, utcOffsetMinutes),
      row.total,
      row.amountPaid,
      row.change,
      escapeItemsCell(itemsCell),
    );
    lines.push(fields.join(","));
  }
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}
