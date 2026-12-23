import type { DocumentActionHandlers } from "@/components/documents/document-actions";
import {
  applyPurchaseCredit,
  approvePurchaseDocument,
  cancelPurchaseDocument,
  deletePurchaseDraft,
  removePurchaseApplication,
  sendPurchaseDocument,
  voidPurchaseDocument,
} from "@/server/actions/purchases";

export const purchaseHandlers: DocumentActionHandlers = {
  approve: approvePurchaseDocument,
  voidDoc: voidPurchaseDocument,
  cancel: cancelPurchaseDocument,
  deleteDraft: deletePurchaseDraft,
  send: sendPurchaseDocument,
};

export { applyPurchaseCredit, removePurchaseApplication };
