// The JSON contract between the API and the mobile app. Timestamps cross the wire
// as ISO strings, so these are the shapes the app actually receives.

export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    details?: { field: string; message: string }[];
  };
};

export type PageMeta = { limit: number; offset: number; hasMore: boolean };

export type Paginated<T> = { data: T[]; meta: PageMeta };

export type DataResponse<T> = { data: T };

export type NoteDto = {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

export type AdminNoteDto = NoteDto & { ownerName: string; ownerEmail: string };

export type UserDto = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  banned?: boolean | null;
  createdAt: string;
  updatedAt: string;
};

export type TransactionItemDto = {
  id: string;
  productId: string | null;
  productName: string;
  price: number;
  qty: number;
};

export type TransactionDto = {
  id: string;
  noReceipt: string;
  cashierName?: string;
  total: number;
  amountPaid: number;
  change: number;
  soldAt: string;
  createdAt: string;
  items: TransactionItemDto[];
};

export type SyncTransactionsResult = {
  accepted: string[];
  duplicates: string[];
};

export type ProductDto = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SyncProductsResult = {
  accepted: string[];
};

export type DailyReportDto = {
  totalOmzet: number;
  transactionCount: number;
  topProducts: { name: string; qty: number }[];
  transactions: TransactionDto[];
};

export type PeriodProductStat = {
  name: string;
  qty: number;
  revenue: number;
};

export type PeriodDailyRow = {
  date: string;
  totalOmzet: number;
  transactionCount: number;
};

export type PeriodCashierRow = {
  userId: string;
  name: string;
  totalOmzet: number;
  transactionCount: number;
};

export type PeriodReportDto = {
  totalOmzet: number;
  transactionCount: number;
  averageTicket: number;
  topProducts: PeriodProductStat[];
  dailyBreakdown: PeriodDailyRow[];
  cashierBreakdown?: PeriodCashierRow[];
};
