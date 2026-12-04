export type ModifierOption = {id: string; label: string; price: number};
export type ModifierGroup = {id: string; name: string; min: number; max: number; options: ModifierOption[]};
export type ModifierCatalog = {version: string; groups: ModifierGroup[]};
export type ModifierSnapshot = {optionId: string; group: string; label: string; price: number};

export type KitchenStation = "kitchen" | "bar";

export type KitchenStatus =
  | "draft"
  | "queued"
  | "preparing"
  | "ready"
  | "served"
  | "cancelled";

export type RestaurantTable = {
  id: string;
  code: string;
  name: string;
  capacity: number;
  active: boolean;
  sortOrder: number;
  status: "available" | "occupied";
  openOrderId: string | null;
  openOrderNumber: string | null;
  openOrderSubtotal: number;
  kitchenPendingItems: number;
  kitchenReadyItems?: number;
  guestCount?: number | null;
  openedAt?: string | null;
};

export type RestaurantOrderItem = {
  voidReason?: string | null;
  voidPreviousStatus?: KitchenStatus | null;
  voidedAt?: string | null;
  voidAcknowledgedAt?: string | null;
  kitchenStation?: KitchenStation;
  dispatchRevision?: number | null;
  modifiers?: ModifierSnapshot[];
  id: string;
  productId: string;
  nama: string;
  hargaJual: number;
  qty: number;
  subtotal: number;
  note: string;
  kitchenStatus: KitchenStatus;
  createdAt: string;
  queuedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
};

export type RestaurantOrder = {
  splitPlan?: RestaurantSplitPlan | null;
  guestCount?: number | null;
  version?: number;
  id: string;
  orderNumber: string;
  tableId: string | null;
  orderType?: "dine_in" | "takeaway";
  tableCode: string;
  tableName: string;
  status: "open" | "closed" | "cancelled";
  transactionId: string | null;
  cancellationReason: string | null;
  openedAt: string;
  updatedAt: string;
  closedAt: string | null;
  cancelledAt: string | null;
  subtotal: number;
  items: RestaurantOrderItem[];
};

export type KitchenQueueItem = Omit<RestaurantOrderItem, "hargaJual" | "subtotal" | "modifiers"> & { modifiers?: (string | ModifierSnapshot)[] };

export type KitchenQueueOrder = {
  orderId: string;
  orderNumber: string;
  tableId: string | null;
  orderType?: "dine_in" | "takeaway";
  tableCode: string;
  tableName: string;
  openedAt: string;
  items: KitchenQueueItem[];
};

export type RestaurantProduct = {
  id: string;
  kode: string;
  barcode?: string;
  nama: string;
  kategori: string;
  hargaJual: number;
  stok: number;
  tracksStock?: boolean;
};


export type RestaurantCheckLine = {itemId:string;productId:string;name:string;quantity:number;unitPrice:number;subtotal:number};
export type RestaurantCheck = {id:string;number:number;lines:RestaurantCheckLine[];subtotal:number;transactionId?:string|null;paidAt?:string|null;paidBy?:string|null;transactionNo?:string|null;discountAmount?:number;taxAmount?:number;total?:number|null;cashAttempt?:{id:string;actorId:string;shiftId?:string|null;cash:number;preparedAt:string}|null};
export type RestaurantSplitPlan = {id:string;requestId:string;createdBy:string;expectedVersion:number;createdAt:string;checks:RestaurantCheck[];subtotal:number;discountRate?:number;taxRate?:number|null;discountAmount?:number;taxAmount?:number;total?:number|null};
export type SplitAllocation = {itemId:string;quantity:number};
