import type { DocumentActionHandlers } from "@/components/documents/document-actions";
import {
  applySalesCredit,
  approveSalesDocument,
  cancelSalesDocument,
  deleteSalesDraft,
  removeSalesApplication,
  sendSalesDocument,
  voidSalesDocument,
} from "@/server/actions/documents";

export const salesHandlers: DocumentActionHandlers = {
  approve: approveSalesDocument,
  voidDoc: voidSalesDocument,
  cancel: cancelSalesDocument,
  deleteDraft: deleteSalesDraft,
  send: sendSalesDocument,
};

export { applySalesCredit, removeSalesApplication };
