export type LaundryStatus =
  | "received"
  | "in_progress"
  | "ready"
  | "completed"
  | "cancelled";

export type LaundryPaymentStatus = "unpaid" | "paid";

export type LaundryWorkOrderItem = {
  intakeCondition?:string|null;
  isPackageFee?:boolean;
  id: string;
  productId: string;
  nama: string;
  productType: "goods" | "service";
  unit: string;
  quantity: number;
  quantityPrecision: number;
  unitPrice: number;
  subtotal: number;
};

export type LaundryStatusHistory = {
  id: string;
  fromStatus: string;
  toStatus: LaundryStatus;
  actorName: string;
  reason: string;
  at: string;
};

export type LaundryBag = {code:string;number:number;rack?:string|null};

export type LaundryQualityCheck={revision:number;result:"passed"|"failed";reason:string;checkedAt:string;checkedBy:string};

export type LaundryDepositRefund={requestId:string;actorId:string;shiftId:string;amount:number;reason:string;preparedAt:string;confirmedAt?:string|null;cashMovementId?:string|null};

export type LaundryDeposit={requestId:string;actorId:string;shiftId:string;amount:number;preparedAt:string;confirmedAt?:string|null;cashMovementId?:string|null;refund?:LaundryDepositRefund|null;settlement?:{requestId:string;actorId:string;shiftId:string;cash:number;preparedAt:string;transactionId?:string|null;confirmedAt?:string|null}|null};

export type LaundryPickupReceipt={requestId:string;actorId:string;actorName:string;collectorName:string;relationship:"customer"|"representative";proofType:string;bagCodes:string[];transactionId:string;at:string};

export type LaundryFullPayment={requestId:string;actorId:string;shiftId:string;cash:number;preparedAt:string;transactionId?:string|null;confirmedAt?:string|null};

export type LaundryWorkOrder = {
  fullPayment?:LaundryFullPayment|null;
  fullPaymentEnabled?:boolean;
  pickup?:LaundryPickupReceipt|null;
  requiresPickupVerification?:boolean;
  deposit?:LaundryDeposit|null;
  outstandingBalance?:number;
  requiresQualityCheck?:boolean;
  qualityCheck?:LaundryQualityCheck|null;
  bags?:LaundryBag[];
  servicePlan?:LaundryPlanSnapshot|null;
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  status: LaundryStatus;
  paymentStatus: LaundryPaymentStatus;
  transactionId: string | null;
  total: number;
  notes: string;
  cancellationReason: string | null;
  receivedAt: string;
  promisedAt: string;
  updatedAt: string;
  paidAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  items: LaundryWorkOrderItem[];
  statusHistory: LaundryStatusHistory[];
};


export type LaundryCalendarPolicy={serviceWeekdays:number[];cutoff:string;promiseTime:string;feeProducts?:Record<string,string>|null};
export type LaundryCalendarView={version:string;timeZone:string;configured:boolean;policy:LaundryCalendarPolicy};
export type LaundryPlanSnapshot={serviceDays:number;name:string;timeZone:string;calendarVersion:string;policy:LaundryCalendarPolicy;receivedAt:string;promisedAt:string;feeProductId?:string|null;fee?:number;feeName?:string|null};
