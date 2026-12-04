import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";

import AppShell from "../components/layout/AppShell";
import ModifierPanel from "../components/restaurant/ModifierPanel";
import SplitBillPanel from "../components/restaurant/SplitBillPanel";
import api from "../lib/api";
import { getActiveOutletId, OUTLET_CHANGED_EVENT } from "../lib/outlet";
import { getApiError } from "../lib/apiError";
import { startRestaurantCheckout } from "../lib/restaurantCheckout";
import { useAuthStore } from "../stores/auth";
import type {
  SplitAllocation,
  RestaurantCheck,
  KitchenStation,
  ModifierCatalog,
  ModifierGroup,
  RestaurantOrder,
  RestaurantOrderItem,
  RestaurantProduct,
  RestaurantTable,
} from "../types/restaurant";

const currency = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const kitchenLabel = {
  draft: "Belum dikirim",
  queued: "Antre",
  preparing: "Dimasak",
  ready: "Siap",
  served: "Disajikan",
  cancelled: "Dibatalkan",
};

export default function RestaurantTablesPage() {
  const userId = useAuthStore(state => state.user?.id ?? "");
  const [outletId, setOutletId] = useState(getActiveOutletId);
  useEffect(() => {
    const changed = () => setOutletId(getActiveOutletId());
    window.addEventListener(OUTLET_CHANGED_EVENT, changed);
    return () => window.removeEventListener(OUTLET_CHANGED_EVENT, changed);
  }, []);
  return <RestaurantOutletView key={userId + ":" + outletId} outletId={outletId}/>;
}

function RestaurantOutletView({outletId}: {outletId: string}) {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const isAdmin = user?.role === "owner" || user?.role === "admin";

  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [takeaways, setTakeaways] = useState<RestaurantOrder[]>([]);
  const [takeawayId, setTakeawayId] = useState<string | null>(null);
  const [takeawayMode, setTakeawayMode] = useState(false);
  const orderLoad = useRef(0);
  const openingTakeaway = useRef(false);
  const pendingKey = "nfpos:takeaway:" + (user?.id ?? "") + ":" + outletId;
  const [pendingRequest, setPendingRequest] = useState(() => sessionStorage.getItem(pendingKey) ?? "");

  const [products, setProducts] = useState<RestaurantProduct[]>([]);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [order, setOrder] = useState<RestaurantOrder | null>(null);

  const [loading, setLoading] = useState(true);
  const [orderLoading, setOrderLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [success, setSuccess] = useState("");

  const [search, setSearch] = useState("");
  const [tableView, setTableView] = useState<"list" | "map">("list");
  const [guestCount, setGuestCount] = useState("1");
  const [noteDraft, setNoteDraft] = useState("");
  const [modifierTarget,setModifierTarget] = useState<{product:RestaurantProduct; catalog:ModifierCatalog; editing:boolean; orderId?:string} | null>(null);
  const [manageProduct,setManageProduct] = useState("");
  const [stationEditor,setStationEditor] = useState<{product:RestaurantProduct; original:KitchenStation; station:KitchenStation} | null>(null);
  const stationLock = useRef(false);

  const modifierLock = useRef(false);

  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [voidTarget,setVoidTarget] = useState<{orderId:string; itemId:string; version:number; reason:string} | null>(null);
  const voidLock = useRef(false);
  const [moveTarget,setMoveTarget] = useState<{orderId:string; sourceTableId:string; targetTableId:string; expectedVersion:number; requestId:string} | null>(null);
  const moveLock = useRef(false);
  const [splitOrderId,setSplitOrderId]=useState<string|null>(null);
  const splitLock=useRef(false);
  const paymentRecoveryKey="nfpos:split-cash:"+ (user?.id??"")+":"+outletId;
  const [uncertainPayment,setUncertainPayment]=useState<string|null>(()=>sessionStorage.getItem(paymentRecoveryKey));
  const [splitTaxRate,setSplitTaxRate]=useState<number|null>(null);
  const paymentLock=useRef(false);
  const splitAttempt=useRef<{orderId:string;fingerprint:string;requestId:string;expectedVersion:number}|null>(null);




  const [showTableForm, setShowTableForm] = useState(false);
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [tableCode, setTableCode] = useState("");
  const [tableName, setTableName] = useState("");
  const [tableCapacity, setTableCapacity] = useState("4");
  const [tableSortOrder, setTableSortOrder] = useState("0");
  const [tableActive, setTableActive] = useState(true);

  const selectedTable = useMemo(
    () => tables.find((table) => table.id === selectedTableId) ?? null,
    [tables, selectedTableId]
  );

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return products;
    }

    return products.filter((product) =>
      [product.nama, product.kode, product.kategori]
        .some((value) => value.toLowerCase().includes(query))
    );
  }, [products, search]);

  const activeItems = useMemo(
    () =>
      order?.items.filter(
        (item) => item.kitchenStatus !== "cancelled"
      ) ?? [],
    [order]
  );

  const hasDraft = activeItems.some(
    (item) => item.kitchenStatus === "draft"
  );

  const loadBase = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");

    try {
      const [tableResponse, productResponse, openResponse] = await Promise.all([
        api.get<RestaurantTable[]>("/api/restaurant/tables", { signal }),
        api.get<RestaurantProduct[]>("/api/products", { signal }),
        api.get<RestaurantOrder[]>("/api/restaurant/orders/open", { signal }),
      ]);

      if (signal?.aborted) return;
      setTakeaways(openResponse.data.filter(o => o.orderType === "takeaway"));
      setTables(tableResponse.data);
      setProducts(productResponse.data);

      setSelectedTableId((current) => {
        if (
          current &&
          tableResponse.data.some((table) => table.id === current)
        ) {
          return current;
        }

        return (
          tableResponse.data.find((table) => table.status === "occupied")?.id ??
          tableResponse.data[0]?.id ??
          ""
        );
      });
    } catch (requestError: unknown) {
      if (!signal?.aborted) {
        setError(getApiError(requestError).message);
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const loadOrder = useCallback(async (orderId: string | null) => {
    const generation = ++orderLoad.current;
    if (!orderId) {
      setOrderLoading(false);
      setOrder(null);
      setDraftNotes({});
      return;
    }

    setOrder(null);
    setOrderLoading(true);
    setActionError("");

    try {
      const { data } = await api.get<RestaurantOrder>(
        `/api/restaurant/orders/${orderId}`, {headers: outletId ? {"X-Outlet-Id": outletId} : {}}
      );

      if (generation !== orderLoad.current) return;
      setOrder(data.status === "open" ? data : null);
      setDraftNotes(
        Object.fromEntries(
          data.items.map((item) => [item.id, item.note])
        )
      );
    } catch (requestError: unknown) {
      if (generation === orderLoad.current) setActionError(getApiError(requestError).message);
    } finally {
      if (generation === orderLoad.current) setOrderLoading(false);
    }
  }, [outletId]);

  useEffect(() => {
    const controller = new AbortController();
    // Async network loader is intentionally started once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadBase(controller.signal);
    return () => controller.abort();
  }, [loadBase]);

  useEffect(() => {
    // Selected-table changes intentionally trigger async order loading.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadOrder(takeawayMode ? takeawayId : selectedTable?.openOrderId ?? null);
  }, [selectedTable?.openOrderId, takeawayMode, takeawayId, loadOrder]);

  async function refreshAfterOrder(nextOrder?: RestaurantOrder | null) {
    if (nextOrder !== undefined) {
      setOrder(nextOrder);
      if (nextOrder) {
        setDraftNotes(
          Object.fromEntries(
            nextOrder.items.map((item) => [item.id, item.note])
          )
        );
      }
    }

    const [tableResponse, openResponse] = await Promise.all([
      api.get<RestaurantTable[]>("/api/restaurant/tables"),
      api.get<RestaurantOrder[]>("/api/restaurant/orders/open"),
    ]);
    setTables(tableResponse.data);
    setTakeaways(openResponse.data.filter(o => o.orderType === "takeaway"));
  }

  async function openTakeaway() {
    if (openingTakeaway.current || actionBusy || !outletId || !user?.id) return;
    const requestId = pendingRequest || crypto.randomUUID();
    openingTakeaway.current = true;
    setActionBusy(true); setActionError(""); setSuccess("");
    try {
      sessionStorage.setItem(pendingKey, requestId);
      setPendingRequest(requestId);
      const {data} = await api.post<RestaurantOrder>("/api/restaurant/orders",
        {orderType:"takeaway", requestId}, {headers:outletId?{"X-Outlet-Id":outletId}:{}});
      sessionStorage.removeItem(pendingKey); setPendingRequest("");
      setTakeawayMode(true); setTakeawayId(data.status === "open" ? data.id : null);
      await refreshAfterOrder(data.status === "open" ? data : null);
      setSuccess(data.status === "open" ? `Pesanan bungkus ${data.orderNumber} dibuka.` : "Permintaan sebelumnya sudah selesai.");
    } catch(e) {
      setActionError(getApiError(e).message + " Ulangi referensi yang sama untuk mencegah pesanan ganda.");
    } finally { openingTakeaway.current = false; setActionBusy(false); }
  }

  async function openOrder() {
    if (!selectedTable || actionBusy || !Number.isInteger(Number(guestCount)) || Number(guestCount) < 1 || Number(guestCount) > selectedTable.capacity) return;

    setActionBusy(true);
    setActionError("");
    setSuccess("");

    try {
      const { data } = await api.post<RestaurantOrder>(
        "/api/restaurant/orders",
        { tableId: selectedTable.id, guestCount: Number(guestCount) }
      );

      await refreshAfterOrder(data);
      setSuccess(`Pesanan ${data.orderNumber} dibuka.`);
    } catch (requestError: unknown) {
      setActionError(getApiError(requestError).message);
    } finally {
      setActionBusy(false);
    }
  }

  function versionConfig(current: RestaurantOrder) {
    const headers: Record<string, string> = {};
    if (outletId) headers["X-Outlet-Id"] = outletId;
    if (current.version !== undefined) headers["X-Order-Version"] = String(current.version);
    return {headers};
  }

  async function handleOrderError(error: unknown, current: RestaurantOrder) {
    const problem = getApiError(error);
    if (problem.code === "RESTAURANT_ORDER_STALE") {
      await loadOrder(current.id);
      setActionError("Pesanan berubah di perangkat lain. Data terbaru dimuat; periksa sebelum mengulangi.");
    } else {
      setActionError(problem.message);
    }
  }

  async function addProduct(product: RestaurantProduct, catalog?:ModifierCatalog, ids:string[] = []) {
    if (!order || order.splitPlan || actionBusy || modifierLock.current) return;
    modifierLock.current = true;

    setActionBusy(true);
    setActionError("");
    setSuccess("");

    try {
      const current = catalog ?? (await api.get<ModifierCatalog>(`/api/restaurant/modifiers/${product.id}`)).data;
      if (!catalog && current.groups.length) {
        setModifierTarget({product,catalog:current,editing:false,orderId:order.id});
        return;
      }
      const { data } = await api.post<RestaurantOrder>(
        `/api/restaurant/orders/${order.id}/items`,
        {
          productId: product.id,
          qty: 1,
          note: noteDraft.trim(), modifierOptionIds:ids, modifierCatalogVersion:current.version,
        }, versionConfig(order)
      );

      setNoteDraft("");
      setModifierTarget(null);
      await refreshAfterOrder(data);
    } catch (requestError: unknown) {
      await handleOrderError(requestError, order);
    } finally {
      modifierLock.current = false;
      setActionBusy(false);
    }
  }

  async function editStation(product: RestaurantProduct) {
    if (!isAdmin || actionBusy || stationLock.current) return;
    stationLock.current = true; setActionBusy(true); setActionError("");
    try {
      const {data} = await api.get<{station:KitchenStation}>(`/api/restaurant/stations/${product.id}`,{headers:outletId?{"X-Outlet-Id":outletId}:{}});
      setStationEditor({product,original:data.station,station:data.station});
      setModifierTarget(null);
    } catch(e) {setActionError(getApiError(e).message);}
    finally {stationLock.current=false;setActionBusy(false);}
  }
  async function saveStation() {
    if (!stationEditor || actionBusy || stationLock.current) return;
    stationLock.current=true;setActionBusy(true);setActionError("");
    try {
      await api.put(`/api/restaurant/stations/${stationEditor.product.id}`,
        {expectedStation:stationEditor.original,station:stationEditor.station},{headers:outletId?{"X-Outlet-Id":outletId}:{}});
      setStationEditor(null);setSuccess("Station menu disimpan. Pesanan lama tidak berubah.");
    } catch(e) {setActionError(getApiError(e).message);}
    finally {stationLock.current=false;setActionBusy(false);}
  }

  async function editModifiers(product: RestaurantProduct) {
    if (!isAdmin || actionBusy || modifierLock.current) return;
    modifierLock.current = true; setActionBusy(true); setActionError("");
    try {
      const {data} = await api.get<ModifierCatalog>(`/api/restaurant/modifiers/${product.id}`);
      setModifierTarget({product,catalog:data,editing:true});
      setStationEditor(null);
    } catch(e) { setActionError(getApiError(e).message); }
    finally {modifierLock.current=false;setActionBusy(false);}
  }
  async function saveModifiers(groups:ModifierGroup[]) {
    if (!modifierTarget?.editing || actionBusy || modifierLock.current) return;
    modifierLock.current=true;setActionBusy(true);setActionError("");
    try {
      await api.put(`/api/restaurant/modifiers/${modifierTarget.product.id}`,{version:modifierTarget.catalog.version,groups});
      setModifierTarget(null);setSuccess("Modifier menu disimpan.");
    } catch(e) {setActionError(getApiError(e).message);}
    finally {modifierLock.current=false;setActionBusy(false);}
  }

  async function updateDraftItem(
    item: RestaurantOrderItem,
    qty: number,
    note = draftNotes[item.id] ?? item.note
  ) {
    if (!order || actionBusy || item.kitchenStatus !== "draft") return;

    if (qty <= 0) {
      await removeDraftItem(item);
      return;
    }

    setActionBusy(true);
    setActionError("");
    setSuccess("");

    try {
      const { data } = await api.put<RestaurantOrder>(
        `/api/restaurant/orders/${order.id}/items/${item.id}`,
        { qty, note: note.trim() }, versionConfig(order)
      );

      await refreshAfterOrder(data);
    } catch (requestError: unknown) {
      await handleOrderError(requestError, order);
    } finally {
      setActionBusy(false);
    }
  }

  async function removeDraftItem(item: RestaurantOrderItem) {
    if (!order || actionBusy || item.kitchenStatus !== "draft") return;

    setActionBusy(true);
    setActionError("");
    setSuccess("");

    try {
      const { data } = await api.delete<RestaurantOrder>(
        `/api/restaurant/orders/${order.id}/items/${item.id}`, versionConfig(order)
      );

      await refreshAfterOrder(data);
    } catch (requestError: unknown) {
      await handleOrderError(requestError, order);
    } finally {
      setActionBusy(false);
    }
  }

  async function sendToKitchen() {
    if (!order || actionBusy || !hasDraft) return;

    setActionBusy(true);
    setActionError("");
    setSuccess("");

    try {
      const { data } = await api.post<RestaurantOrder>(
        `/api/restaurant/orders/${order.id}/send-to-kitchen`, undefined, versionConfig(order)
      );

      await refreshAfterOrder(data);
      setSuccess("Item draft sudah dikirim ke dapur.");
    } catch (requestError: unknown) {
      await handleOrderError(requestError, order);
    } finally {
      setActionBusy(false);
    }
  }

  async function voidItem() {
    if(!order || !isAdmin || !voidTarget || voidTarget.orderId!==order.id ||
       voidTarget.version!==order.version || actionBusy || voidLock.current || voidTarget.reason.trim().length<3) return;
    voidLock.current=true;setActionBusy(true);setActionError("");setSuccess("");
    try {
      const {data}=await api.post<RestaurantOrder>(
        `/api/restaurant/orders/${order.id}/items/${voidTarget.itemId}/void`,
        {reason:voidTarget.reason.trim(),expectedVersion:voidTarget.version},versionConfig(order));
      setVoidTarget(null);await refreshAfterOrder(data);
      setSuccess("Item dibatalkan. Dapur akan menerima pemberitahuan.");
    } catch(e){await handleOrderError(e,order);}
    finally{voidLock.current=false;setActionBusy(false);}
  }

  async function openSplitPanel() {
    if(!order || actionBusy)return;
    setSplitOrderId(order.id);setSplitTaxRate(null);
    try {
      const {data}=await api.get<{showTax:boolean;defaultTax:number}>("/api/settings");
      setSplitTaxRate(data.showTax===false ? 0 : Number(data.defaultTax));
    }catch(e){setActionError(getApiError(e).message);}
  }
  async function saveSplit(checks:SplitAllocation[][],discountRate:number) {
    if(!order || order.version==null || actionBusy || splitLock.current || splitTaxRate===null)return;
    const fingerprint=JSON.stringify({checks,discountRate,expectedTaxRate:splitTaxRate});
    const previous=splitAttempt.current;
    const attempt=previous?.orderId===order.id && previous.fingerprint===fingerprint ? previous:
      {orderId:order.id,fingerprint,requestId:crypto.randomUUID(),expectedVersion:order.version};
    splitAttempt.current=attempt;splitLock.current=true;setActionBusy(true);setActionError("");
    try {
      const {data}=await api.post<RestaurantOrder>(`/api/restaurant/orders/${order.id}/split${discountRate>0?"/discounted":""}`,
        {requestId:attempt.requestId,expectedVersion:attempt.expectedVersion,checks,discountRate,expectedTaxRate:splitTaxRate},versionConfig(order));
      splitAttempt.current=null;await refreshAfterOrder(data);setSuccess("Pembagian tagihan tersimpan.");
    } catch(e) {
      const problem=getApiError(e);
      if(problem.code==="RESTAURANT_ORDER_STALE" || problem.code==="RESTAURANT_SPLIT_ACTIVE" || problem.code==="RESTAURANT_SPLIT_REPLAY_CONFLICT" || problem.code==="RESTAURANT_SPLIT_TAX_STALE") {
        splitAttempt.current=null;
        await loadOrder(order.id);
        if(problem.code==="RESTAURANT_SPLIT_TAX_STALE") {setSplitOrderId(null);setSplitTaxRate(null);}
        setActionError(problem.message);
      } else await handleOrderError(e,order);
    }
    finally {splitLock.current=false;setActionBusy(false);}
  }
  async function refreshSplitPayment() {
    const id=uncertainPayment;
    if(!id || actionBusy || paymentLock.current)return;
    paymentLock.current=true;setActionBusy(true);
    try {
      const {data}=await api.get<RestaurantOrder>(`/api/restaurant/orders/${id}`,{headers:outletId?{"X-Outlet-Id":outletId}:{}});
      sessionStorage.removeItem(paymentRecoveryKey);
      setUncertainPayment(null);
      if(data.status==="open"){
        ++orderLoad.current;
        setTakeawayMode(!data.tableId);
        if(data.tableId)setSelectedTableId(data.tableId);else setTakeawayId(data.id);
        setSplitOrderId(data.id);
        await refreshAfterOrder(data);
        setSuccess("Status terbaru dimuat. Cocokkan kas fisik dan status lunas sebelum melanjutkan.");
      } else {setSplitOrderId(null);await refreshAfterOrder(null);setSuccess("Pesanan sudah ditutup. Periksa riwayat transaksi.");}
    } catch(e){setActionError(getApiError(e).message+" Status belum terkonfirmasi.");}
    finally{paymentLock.current=false;setActionBusy(false);}
  }
  async function prepareCheck(check:RestaurantCheck,cash:number) {
    if(!order?.splitPlan || order.version==null || check.transactionId || check.cashAttempt ||
      actionBusy || paymentLock.current || uncertainPayment || !outletId)return;
    const current=order;
    paymentLock.current=true;setActionBusy(true);setActionError("");setSuccess("");
    try {
      sessionStorage.setItem(paymentRecoveryKey,current.id);
      setUncertainPayment(current.id);
      const {data}=await api.post<RestaurantOrder>(`/api/restaurant/orders/${current.id}/split/${check.id}/prepare`,
        {planId:current.splitPlan!.id,attemptId:crypto.randomUUID(),expectedVersion:current.version,cash},versionConfig(current));
      await refreshAfterOrder(data);
      sessionStorage.removeItem(paymentRecoveryKey);setUncertainPayment(null);
      setSuccess("Pembayaran disiapkan. Terima uang fisik lalu konfirmasi sekali.");
    }catch(e){setActionError(getApiError(e).message+" Periksa status sebelum menerima uang.");}
    finally{paymentLock.current=false;setActionBusy(false);}
  }
  async function abandonCheck(check:RestaurantCheck,reason:string) {
    if(!order?.splitPlan || !check.cashAttempt || !isAdmin || actionBusy || paymentLock.current || uncertainPayment)return;
    paymentLock.current=true;setActionBusy(true);setActionError("");
    try {
      const {data}=await api.post<RestaurantOrder>(`/api/restaurant/orders/${order.id}/split/${check.id}/abandon`,
        {planId:order.splitPlan.id,attemptId:check.cashAttempt.id,reason},versionConfig(order));
      await refreshAfterOrder(data);setSuccess("Percobaan dibatalkan setelah rekonsiliasi fisik.");
    }catch(e){await handleOrderError(e,order);}
    finally{paymentLock.current=false;setActionBusy(false);}
  }
  async function payCheck(check:RestaurantCheck,cash:number) {
    if(!order?.splitPlan || order.version==null || order.status!=="open" || check.transactionId || !check.cashAttempt || check.cashAttempt.actorId!==user?.id || check.cashAttempt.cash!==cash ||
      actionBusy || paymentLock.current || uncertainPayment || !outletId || (order.splitPlan.taxRate==null && splitTaxRate!==0 && !order.splitPlan.checks.some(c=>c.transactionId || c.cashAttempt)))return;
    const current=order;
    const plan=order.splitPlan;
    paymentLock.current=true;setActionBusy(true);setActionError("");setSuccess("");
    const payload={
      outletId,restaurantOrderId:current.id,restaurantOrderVersion:current.version,
      restaurantSplitPlanId:plan.id,restaurantCheckId:check.id,restaurantCashAttemptId:check.cashAttempt.id,
      items:check.lines.map(l=>({id:l.productId,restaurantOrderItemId:l.itemId,nama:l.name,qty:l.quantity,quantity:l.quantity,hargaJual:l.unitPrice,subtotal:l.subtotal})),
      subtotal:check.subtotal,total:check.total??check.subtotal,disc:plan.discountRate??0,tax:plan.taxRate??0,discAmt:check.discountAmount??0,taxAmt:check.taxAmount??0,
      metodePembayaran:"tunai",dibayar:cash,kembalian:Math.round((cash-(check.total??check.subtotal))*100)/100
    };
    try{
      sessionStorage.setItem(paymentRecoveryKey,current.id);
      setUncertainPayment(current.id);
      const {data}=await api.post<{id:string;noTrx:string}>("/api/transactions",payload);
      setSuccess(`Tagihan ${check.number} lunas · ${data.noTrx}. Struk tersedia di riwayat transaksi.`);
      const fresh=(await api.get<RestaurantOrder>(`/api/restaurant/orders/${current.id}`,{headers:{"X-Outlet-Id":outletId}})).data;
      if(fresh.status==="open")await refreshAfterOrder(fresh);
      else {setSplitOrderId(null);if(takeawayMode)setTakeawayId(null);await refreshAfterOrder(null);}
      sessionStorage.removeItem(paymentRecoveryKey);setUncertainPayment(null);
    }catch(e){
      const problem=getApiError(e);
      setActionError(problem.message+" Jangan terima pembayaran ulang sebelum status diperiksa.");
    }finally{paymentLock.current=false;setActionBusy(false);}
  }

  async function resetSplit() {
    if(!order?.splitPlan || order.version==null || actionBusy || splitLock.current || uncertainPayment || !isAdmin)return;
    splitLock.current=true;setActionBusy(true);setActionError("");
    try {
      const {data}=await api.post<RestaurantOrder>(`/api/restaurant/orders/${order.id}/split/reset`,
        {planId:order.splitPlan.id,expectedVersion:order.version},versionConfig(order));
      splitAttempt.current=null;setSplitOrderId(null);await refreshAfterOrder(data);
      setSuccess("Pembagian dibatalkan. Pesanan dapat diubah kembali.");
    } catch(e){await handleOrderError(e,order);}
    finally{splitLock.current=false;setActionBusy(false);}
  }

  async function moveTable() {
    if (!order || !moveTarget || moveTarget.orderId!==order.id || !moveTarget.targetTableId || actionBusy || moveLock.current) return;
    moveLock.current=true;setActionBusy(true);setActionError("");setSuccess("");
    try {
      const {orderId,...payload}=moveTarget;
      const {data}=await api.post<RestaurantOrder>(`/api/restaurant/orders/${orderId}/move-table`,
        payload,versionConfig(order));
      setMoveTarget(null);
      if(data.status==="open" && data.tableId){
        ++orderLoad.current;
        setTakeawayMode(false);setSelectedTableId(data.tableId);
        await refreshAfterOrder(data);
        setSuccess(`Pesanan ${data.orderNumber} sekarang di ${data.tableName}.`);
      } else {
        await refreshAfterOrder(null);
        setSuccess("Pesanan sudah tidak aktif. Daftar meja diperbarui.");
      }
    } catch(e){
      const problem=getApiError(e);
      setActionError(problem.message+" Periksa status sebelum mengulang.");
      if(problem.code==="RESTAURANT_ORDER_STALE" || problem.code==="RESTAURANT_TABLE_MOVE_STALE" || problem.code==="RESTAURANT_TABLE_OCCUPIED"){
        setMoveTarget(null);
        try {
          const {data}=await api.get<RestaurantOrder>(`/api/restaurant/orders/${order.id}`,
            {headers:outletId?{"X-Outlet-Id":outletId}:{}});
          ++orderLoad.current;
          if(data.status==="open" && data.tableId){
            setTakeawayMode(false);setSelectedTableId(data.tableId);
            await refreshAfterOrder(data);
          } else await refreshAfterOrder(null);
        } catch { setOrder(null); }
        setActionError(problem.message);
      }
    } finally {moveLock.current=false;setActionBusy(false);}
  }

  async function cancelOrder() {
    if (!order || order.splitPlan || !isAdmin || actionBusy) return;

    const reason = window.prompt(
      `Alasan membatalkan ${order.orderNumber}?`
    )?.trim();

    if (!reason) return;

    if (
      !window.confirm(
        `Batalkan pesanan ${order.orderNumber} di ${order.tableName}?`
      )
    ) {
      return;
    }

    setActionBusy(true);
    setActionError("");
    setSuccess("");

    try {
      await api.post(
        `/api/restaurant/orders/${order.id}/cancel`,
        { reason }, versionConfig(order)
      );

      setOrder(null);
      if (takeawayMode) setTakeawayId(null);
      await refreshAfterOrder(null);
      setSuccess(takeawayMode ? "Pesanan bungkus dibatalkan." : "Pesanan dibatalkan dan meja kembali tersedia.");
    } catch (requestError: unknown) {
      await handleOrderError(requestError, order);
    } finally {
      setActionBusy(false);
    }
  }

  function payAtCashier() {
    if (!order || order.splitPlan || activeItems.length === 0) return;

    if (hasDraft) {
      setActionError(
        "Masih ada item draft. Kirim ke dapur dulu sebelum pembayaran."
      );
      return;
    }

    startRestaurantCheckout(
      order.id,
      order.orderNumber,
      order.tableName,
      outletId
    );

    navigate(`/kasir?restaurantOrder=${order.id}`);
  }

  function resetTableForm() {
    setEditingTableId(null);
    setTableCode("");
    setTableName("");
    setTableCapacity("4");
    setTableSortOrder("0");
    setTableActive(true);
    setShowTableForm(false);
  }

  function editTable(table: RestaurantTable) {
    setEditingTableId(table.id);
    setTableCode(table.code);
    setTableName(table.name);
    setTableCapacity(String(table.capacity));
    setTableSortOrder(String(table.sortOrder));
    setTableActive(table.active);
    setShowTableForm(true);
  }

  async function saveTable(event: FormEvent) {
    event.preventDefault();

    const capacity = Number(tableCapacity);
    const sortOrder = Number(tableSortOrder);

    if (!tableCode.trim() || !tableName.trim()) {
      setActionError("Kode dan nama meja wajib diisi.");
      return;
    }

    setActionBusy(true);
    setActionError("");
    setSuccess("");

    try {
      const payload = {
        code: tableCode.trim(),
        name: tableName.trim(),
        capacity,
        sortOrder,
        active: tableActive,
      };

      if (editingTableId) {
        await api.put(
          `/api/restaurant/tables/${editingTableId}`,
          payload
        );
        setSuccess("Data meja diperbarui.");
      } else {
        await api.post("/api/restaurant/tables", payload);
        setSuccess("Meja baru ditambahkan.");
      }

      resetTableForm();
      await loadBase();
    } catch (requestError: unknown) {
      setActionError(getApiError(requestError).message);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <AppShell>
      <section className="restaurant-page">
        <div className="content-header restaurant-heading">
          <div>
            <h1>Meja & Pesanan</h1>
            <p>Buka pesanan meja, kirim item ke dapur, lalu bayar lewat Kasir.</p>
          </div>

          {isAdmin ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                if (showTableForm) {
                  resetTableForm();
                } else {
                  setShowTableForm(true);
                }
              }}
            >
              {showTableForm ? "Tutup Form" : "Kelola Meja"}
            </button>
          ) : null}
        </div>

        {error ? (
          <div className="finance-state finance-error" role="alert">
            <strong>Data restoran belum dapat dimuat</strong>
            <p>{error}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void loadBase()}
            >
              Coba Lagi
            </button>
          </div>
        ) : null}

        {uncertainPayment && <div className="finance-inline-error" role="alert">
          Status pembayaran split perlu diperiksa. Jangan terima uang lagi sebelum rekonsiliasi.
          <button type="button" className="btn btn-secondary" disabled={actionBusy} onClick={()=>void refreshSplitPayment()}>Periksa status</button>
        </div>}
        {actionError ? (
          <div className="finance-inline-error" role="alert">
            {actionError}
          </div>
        ) : null}

        {success ? (
          <div className="finance-success" role="status">
            {success}
          </div>
        ) : null}

        {showTableForm && isAdmin ? (
          <section className="finance-panel restaurant-table-form-panel">
            <h2>{editingTableId ? "Ubah Meja" : "Tambah Meja"}</h2>
            <form
              className="restaurant-table-form"
              onSubmit={saveTable}
            >
              <label>
                Kode meja
                <input
                  value={tableCode}
                  onChange={(event) => setTableCode(event.target.value)}
                  placeholder="A1"
                />
              </label>

              <label>
                Nama meja
                <input
                  value={tableName}
                  onChange={(event) => setTableName(event.target.value)}
                  placeholder="Meja A1"
                />
              </label>

              <label>
                Kapasitas
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={tableCapacity}
                  onChange={(event) => setTableCapacity(event.target.value)}
                />
              </label>

              <label>
                Urutan
                <input
                  type="number"
                  min={0}
                  value={tableSortOrder}
                  onChange={(event) => setTableSortOrder(event.target.value)}
                />
              </label>

              <label className="restaurant-checkbox-label">
                <input
                  type="checkbox"
                  checked={tableActive}
                  onChange={(event) => setTableActive(event.target.checked)}
                />
                Meja aktif
              </label>

              <div className="restaurant-table-form-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={resetTableForm}
                  disabled={actionBusy}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={actionBusy}
                >
                  {actionBusy ? "Menyimpan..." : "Simpan Meja"}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {loading ? (
          <div className="finance-state" role="status">
            Memuat meja...
          </div>
        ) : !error ? (
          <div className="restaurant-layout">
            <aside className="finance-panel restaurant-table-panel">
              <div className="finance-panel-heading">
                <div>
                  <h2>Daftar Meja</h2>
                  <p>{tables.length} meja terdaftar</p>
                </div>
              </div>

              {isAdmin && <details><summary>Pengaturan menu</summary>
                <select aria-label="Pilih menu untuk modifier" value={manageProduct} onChange={e=>setManageProduct(e.target.value)}>
                  <option value="">Pilih menu</option>{products.map(p=><option key={p.id} value={p.id}>{p.nama}</option>)}
                </select>
                <button type="button" className="btn btn-secondary" disabled={actionBusy || !manageProduct}
                  onClick={()=>{const p=products.find(p=>p.id===manageProduct);if(p)void editModifiers(p);}}>Atur pilihan</button>
                <button type="button" className="btn btn-secondary" disabled={actionBusy || !manageProduct}
                  onClick={()=>{const p=products.find(p=>p.id===manageProduct);if(p)void editStation(p);}}>Atur station</button>
              </details>}
              <section className="restaurant-open-order-state">
                <h3>Takeaway</h3>
                <button type="button" className="btn btn-primary" disabled={actionBusy || !outletId}
                  onClick={() => void openTakeaway()}>{pendingRequest ? "Pulihkan pesanan bungkus" : "Pesanan bungkus baru"}</button>
                {takeaways.map(t => <button type="button" className="btn btn-secondary" key={t.id}
                  disabled={actionBusy} aria-pressed={takeawayMode && takeawayId === t.id}
                  onClick={() => {if (takeawayMode && takeawayId === t.id) return; ++orderLoad.current; setOrder(null); setTakeawayMode(true);setTakeawayId(t.id);}}>
                  {t.orderNumber} · {currency.format(t.subtotal)}
                </button>)}
              </section>
              <div className="restaurant-table-view-switch" role="group" aria-label="Tampilan meja">
                <button type="button" className={tableView === "list" ? "active" : ""}
                  aria-pressed={tableView === "list"} onClick={() => setTableView("list")}>Daftar</button>
                <button type="button" className={tableView === "map" ? "active" : ""}
                  aria-pressed={tableView === "map"} onClick={() => setTableView("map")}>Denah</button>
              </div>
              {tableView === "map" ? (
                <p className="restaurant-map-hint">Denah skematis mengikuti urutan meja, bukan ukuran ruangan sebenarnya. Owner dapat mengatur posisi melalui kolom Urutan di Ubah Meja.</p>
              ) : null}

              {tables.length === 0 ? (
                <div className="finance-empty">
                  <strong>Belum ada meja</strong>
                  {isAdmin ? (
                    <>
                      <p>Buat meja pertama agar kasir dapat menerima pesanan dine-in.</p>
                      <button type="button" className="btn btn-primary" onClick={() => setShowTableForm(true)}>
                        Tambah Meja
                      </button>
                    </>
                  ) : (
                    <p>Hubungi owner/admin untuk menambahkan meja terlebih dahulu.</p>
                  )}
                </div>
              ) : tableView === "map" ? (
                <div className="restaurant-table-map" role="group" aria-label="Denah meja ringkas">
                  {tables.map((table) => (
                    <button key={table.id} type="button" disabled={actionBusy} onClick={() => { if (!takeawayMode && selectedTableId === table.id) return; ++orderLoad.current; setOrder(null); setTakeawayMode(false); setSelectedTableId(table.id); }}
                      className={`restaurant-map-slot ${table.status}${selectedTableId === table.id ? " selected" : ""}`}
                      aria-label={`${table.code}, ${table.name}, ${table.status === "occupied" ? "terisi" : "kosong"}`}
                      aria-pressed={selectedTableId === table.id}>
                      <span className="restaurant-map-slot-code">{table.code}</span>
                      <small>{table.name}</small>
                      <span className="restaurant-map-slot-status">{table.status === "occupied" ? "Terisi" : "Kosong"}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="restaurant-table-grid">
                  {tables.map((table) => (
                    <button
                      key={table.id}
                      type="button"
                      className={
                        selectedTableId === table.id
                          ? "restaurant-table-card selected"
                          : "restaurant-table-card"
                      }
                      disabled={actionBusy} onClick={() => { if (!takeawayMode && selectedTableId === table.id) return; ++orderLoad.current; setOrder(null); setTakeawayMode(false); setSelectedTableId(table.id); }}
                    >
                      <span className="restaurant-table-card-top">
                        <strong>{table.code}</strong>
                        <span
                          className={
                            table.status === "occupied"
                              ? "restaurant-table-status occupied"
                              : "restaurant-table-status available"
                          }
                        >
                          {table.status === "occupied" ? "Terisi" : "Kosong"}
                        </span>
                      </span>

                      <span>{table.name}</span>
                      <small>Kapasitas {table.capacity}</small>

                      {table.status === "occupied" ? (
                        <>
                          <small>{table.openOrderNumber}</small>
                          {table.guestCount != null && <small>{table.guestCount} tamu</small>}
                          {!!table.kitchenReadyItems && <small>{table.kitchenReadyItems} item siap disajikan</small>}
                          {table.openedAt && <small>Buka {new Date(table.openedAt).toLocaleTimeString("id-ID", {hour:"2-digit",minute:"2-digit"})}</small>}
                          <strong>{currency.format(table.openOrderSubtotal)}</strong>
                          {table.kitchenPendingItems > 0 ? (
                            <small>
                              {table.kitchenPendingItems} item aktif di dapur
                            </small>
                          ) : null}
                        </>
                      ) : null}

                      {isAdmin ? (
                        <span
                          role="button"
                          tabIndex={0}
                          className="restaurant-table-edit"
                          onClick={(event) => {
                            event.stopPropagation();
                            editTable(table);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.stopPropagation();
                              editTable(table);
                            }
                          }}
                        >
                          Ubah
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </aside>

            <main className="finance-panel restaurant-order-panel">
              {stationEditor && <section className="finance-panel" style={{padding:16}}>
                <h3>Station menu · {stationEditor.product.nama}</h3>
                <p>Pengaturan berlaku untuk item baru di semua outlet bisnis. Item yang sudah dibuat tetap di station awal.</p>
                <label>Tujuan persiapan
                  <select value={stationEditor.station} disabled={actionBusy} onChange={e=>setStationEditor(old=>old?{...old,station:e.target.value as KitchenStation}:null)}>
                    <option value="kitchen">Kitchen</option><option value="bar">Bar</option>
                  </select>
                </label>
                <button type="button" className="btn btn-primary" disabled={actionBusy || stationEditor.station===stationEditor.original} onClick={()=>void saveStation()}>Simpan station</button>
                <button type="button" className="btn btn-secondary" disabled={actionBusy} onClick={()=>setStationEditor(null)}>Tutup</button>
              </section>}

              {modifierTarget && (modifierTarget.editing || modifierTarget.orderId===order?.id) && <ModifierPanel
                key={modifierTarget.product.id+":"+modifierTarget.catalog.version+":"+String(modifierTarget.editing)}
                product={modifierTarget.product} catalog={modifierTarget.catalog} editing={modifierTarget.editing} busy={actionBusy}
                onClose={()=>setModifierTarget(null)} onSelect={ids=>void addProduct(modifierTarget.product,modifierTarget.catalog,ids)}
                onSave={groups=>void saveModifiers(groups)}/>}

              {!selectedTable && !takeawayMode ? (
                <div className="finance-empty">
                  <strong>Pilih meja</strong>
                  <p>Pilih meja untuk melihat atau membuka pesanan.</p>
                </div>
              ) : orderLoading ? (
                <div className="finance-state" role="status">
                  Memuat pesanan...
                </div>
              ) : !order && takeawayMode ? (
                <div className="finance-empty"><strong>Pesanan bungkus</strong><p>Pilih pesanan aktif atau buat pesanan baru.</p></div>
              ) : !order && selectedTable ? (
                <div className="restaurant-open-order-state">
                  <span
                    className={
                      selectedTable.active
                        ? "restaurant-table-status available"
                        : "restaurant-table-status inactive"
                    }
                  >
                    {selectedTable.active ? "Meja tersedia" : "Meja nonaktif"}
                  </span>
                  <h2>{selectedTable.name}</h2>
                  <p>
                    Kapasitas {selectedTable.capacity}. Belum ada pesanan aktif.
                  </p>
                  <label>Jumlah tamu
                    <input type="number" min={1} max={selectedTable.capacity} step={1} value={guestCount}
                      onChange={e => setGuestCount(e.target.value)} disabled={actionBusy}/>
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!selectedTable.active || actionBusy || !Number.isInteger(Number(guestCount)) || Number(guestCount) < 1 || Number(guestCount) > selectedTable.capacity}
                    onClick={() => void openOrder()}
                  >
                    {actionBusy ? "Membuka..." : "Buka Pesanan"}
                  </button>
                </div>
              ) : order ? (
                <>
                  <div className="restaurant-order-header">
                    <div>
                      <span className="platform-eyebrow">
                        {order.orderNumber}
                      </span>
                      <h2>{order.tableName}</h2>
                      <p>
                        {order.guestCount != null && `${order.guestCount} tamu · `}{activeItems.length} baris item ·{" "}
                        {currency.format(order.subtotal)}
                      </p>
                    </div>

                    {order.splitPlan && <p role="status">Pembagian tagihan tersimpan. Buka split bill untuk melihat rincian.</p>}
                    <div className="restaurant-order-actions">
                      <button type="button" className="btn btn-secondary" disabled={actionBusy || (!order.splitPlan && (hasDraft || activeItems.reduce((sum,item)=>sum+item.qty,0)<2))}
                        onClick={()=>void openSplitPanel()}>{order.splitPlan?"Lihat split bill":"Split bill"}</button>

                      {order.tableId && order.version!=null && <button type="button" className="btn btn-secondary" disabled={actionBusy}
                        onClick={()=>setMoveTarget({orderId:order.id,sourceTableId:order.tableId!,targetTableId:"",expectedVersion:order.version!,requestId:crypto.randomUUID()})}>
                        Pindah meja
                      </button>}

                      {isAdmin ? (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={actionBusy || !!order.splitPlan}
                          onClick={() => void cancelOrder()}
                        >
                          Batalkan Pesanan
                        </button>
                      ) : null}

                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={
                          actionBusy ||
                          !!order.splitPlan ||
                          activeItems.length === 0 ||
                          hasDraft
                        }
                        onClick={payAtCashier}
                      >
                        Bayar di Kasir
                      </button>
                    </div>
                  </div>

                  {splitOrderId===order.id && <SplitBillPanel
                    key={order.id+":"+(order.splitPlan?.id??"draft")+":"+String(order.version)} order={order} busy={actionBusy} isAdmin={isAdmin}
                    onSave={(checks,discountRate)=>void saveSplit(checks,discountRate)} onReset={()=>void resetSplit()} onClose={()=>setSplitOrderId(null)}
                    onPay={(check,cash)=>void payCheck(check,cash)} onPrepare={(check,cash)=>void prepareCheck(check,cash)} onAbandon={(check,reason)=>void abandonCheck(check,reason)} actorId={user?.id??""} paymentBlocked={!!uncertainPayment} taxRate={splitTaxRate} taxAllowed={order.splitPlan?.taxRate!=null || splitTaxRate===0 || !!order.splitPlan?.checks.some(c=>c.transactionId)} onRefresh={()=>void refreshSplitPayment()}/>}
                  {moveTarget?.orderId===order.id && <section className="finance-panel" style={{padding:16,marginBottom:12}}>
                    <h3>Pindah meja</h3>
                    <p>Meja asal: {order.tableName}. Semua item, harga, dan batch dapur tetap sama.</p>
                    <label>Meja tujuan
                      <select value={moveTarget.targetTableId} disabled={actionBusy} onChange={e=>setMoveTarget(old=>old?{...old,targetTableId:e.target.value,requestId:crypto.randomUUID()}:null)}>
                        <option value="">Pilih meja kosong</option>
                        {tables.filter(t=>t.id!==moveTarget.sourceTableId && t.active && t.status==="available" && (order.guestCount??0)<=t.capacity).map(t=>
                          <option key={t.id} value={t.id}>{t.name} · {t.capacity} tamu</option>)}
                      </select>
                    </label>
                    <button type="button" className="btn btn-primary" disabled={actionBusy || !moveTarget.targetTableId} onClick={()=>void moveTable()}>Konfirmasi pindah</button>
                    <button type="button" className="btn btn-secondary" disabled={actionBusy} onClick={()=>setMoveTarget(null)}>Batal</button>
                  </section>}
                  <section className="restaurant-order-items">
                    <div className="finance-panel-heading">
                      <div>
                        <h3>Item Pesanan</h3>
                        <p>
                          Draft masih dapat diubah. Item yang sudah dikirim
                          dikontrol dari Dapur.
                        </p>
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!!order.splitPlan || !hasDraft || actionBusy}
                        onClick={() => void sendToKitchen()}
                      >
                        Kirim {activeItems.filter(item => item.kitchenStatus === "draft").length} item baru ke dapur
                      </button>
                    </div>

                    {activeItems.length === 0 ? (
                      <div className="finance-empty">
                        <strong>Pesanan masih kosong</strong>
                        <p>Tambahkan produk dari daftar di bawah.</p>
                      </div>
                    ) : (
                      <div className="restaurant-order-item-list">
                        {activeItems.map((item) => (
                          <div
                            key={item.id}
                            className="restaurant-order-item"
                          >
                            <div className="restaurant-order-item-main">
                              <strong>{item.nama}</strong>
                              <small>{item.kitchenStation==="bar"?"Bar":"Kitchen"}{item.dispatchRevision!=null?` · Batch ${item.dispatchRevision}`:""}</small>
                              {item.modifiers?.map(m=><small key={m.optionId}>{m.group}: {m.label}{m.price>0?" + "+currency.format(m.price):""}</small>)}
                              <small>
                                {currency.format(item.hargaJual)} × {item.qty}
                              </small>

                              {item.kitchenStatus === "draft" ? (
                                <div className="restaurant-draft-note">
                                  <input
                                    aria-label={`Catatan ${item.nama}`}
                                    value={draftNotes[item.id] ?? item.note}
                                    onChange={(event) =>
                                      setDraftNotes((current) => ({
                                        ...current,
                                        [item.id]: event.target.value,
                                      }))
                                    }
                                    placeholder="Catatan dapur"
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    disabled={actionBusy}
                                    onClick={() =>
                                      void updateDraftItem(item, item.qty)
                                    }
                                  >
                                    Simpan
                                  </button>
                                </div>
                              ) : item.note ? (
                                <small>Catatan: {item.note}</small>
                              ) : null}
                            </div>

                            <div className="restaurant-order-item-end">
                              <span
                                className={`restaurant-kitchen-status ${item.kitchenStatus}`}
                              >
                                {kitchenLabel[item.kitchenStatus]}
                              </span>

                              <strong>{currency.format(item.subtotal)}</strong>
                              {isAdmin && order.version!==undefined && ["queued","preparing","ready"].includes(item.kitchenStatus) &&
                                <button type="button" className="btn btn-secondary" disabled={actionBusy}
                                  onClick={()=>setVoidTarget({orderId:order.id,itemId:item.id,version:order.version!,reason:""})}>Void item</button>}
                              {voidTarget?.orderId===order.id && voidTarget.itemId===item.id && <fieldset disabled={actionBusy}>
                                <legend>Konfirmasi void {item.nama}</legend>
                                <p>Seluruh jumlah pada baris ini dibatalkan. Item tetap tercatat, tidak ditagihkan, dan dapur menerima pemberitahuan. Barang yang terlanjur dibuat perlu ditangani terpisah.</p>
                                <label>Alasan<textarea value={voidTarget.reason} maxLength={500}
                                  onChange={e=>setVoidTarget(old=>old?{...old,reason:e.target.value}:null)}/></label>
                                {voidTarget.version!==order.version && <p role="alert">Pesanan berubah. Tutup dan buka ulang konfirmasi.</p>}
                                <button type="button" className="btn btn-primary" disabled={voidTarget.reason.trim().length<3 || voidTarget.version!==order.version} onClick={()=>void voidItem()}>Konfirmasi void</button>
                                <button type="button" className="btn btn-secondary" onClick={()=>setVoidTarget(null)}>Kembali</button>
                              </fieldset>}

                              {item.kitchenStatus === "draft" ? (
                                <div className="restaurant-qty-actions">
                                  <button
                                    type="button"
                                    aria-label={`Kurangi ${item.nama}`}
                                    disabled={actionBusy}
                                    onClick={() =>
                                      void updateDraftItem(item, item.qty - 1)
                                    }
                                  >
                                    −
                                  </button>
                                  <span>{item.qty}</span>
                                  <button
                                    type="button"
                                    aria-label={`Tambah ${item.nama}`}
                                    disabled={actionBusy}
                                    onClick={() =>
                                      void updateDraftItem(item, item.qty + 1)
                                    }
                                  >
                                    +
                                  </button>
                                  <button
                                    type="button"
                                    className="restaurant-remove-item"
                                    disabled={actionBusy}
                                    onClick={() => void removeDraftItem(item)}
                                  >
                                    Hapus
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {!!order.items.filter(i=>i.kitchenStatus==="cancelled").length && <details>
                    <summary>Riwayat item dibatalkan</summary>
                    {order.items.filter(i=>i.kitchenStatus==="cancelled").map(i=><div key={i.id} className="restaurant-order-item">
                      <div><strong>{i.qty}× {i.nama}</strong><p>{i.voidReason??"Pembatalan lama"}</p>
                        <small>{i.kitchenStation==="bar"?"Bar":"Kitchen"} · {i.voidAcknowledgedAt?"Dikonfirmasi":i.voidedAt?"Menunggu konfirmasi dapur":"Status lama"}</small>
                      </div>
                      <span className="restaurant-kitchen-status cancelled">Void</span>
                    </div>)}
                  </details>}
                  <section className="restaurant-product-picker">
                    <div className="finance-panel-heading">
                      <div>
                        <h3>Tambah Item</h3>
                        <p>Harga dan stok mengikuti katalog POS saat ini.</p>
                      </div>
                    </div>

                    <div className="restaurant-product-controls">
                      <input
                        aria-label="Cari menu"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Cari menu..."
                      />
                      <input
                        aria-label="Catatan item berikutnya"
                        value={noteDraft}
                        onChange={(event) => setNoteDraft(event.target.value)}
                        placeholder="Catatan item berikutnya (opsional)"
                      />
                    </div>

                    <div className="restaurant-product-grid">
                      {visibleProducts.map((product) => (
                        <article
                          key={product.id}
                          className="restaurant-product-card"
                        >
                          <div>
                            <strong>{product.nama}</strong>
                            <small>{product.kategori}</small>
                          </div>
                          <div>
                            <strong>{currency.format(product.hargaJual)}</strong>
                            <small>
                              {product.tracksStock === false ? "Tanpa pelacakan stok" : product.stok > 0
                                ? `Stok ${product.stok}`
                                : "Habis"}
                            </small>
                          </div>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={!!order.splitPlan || product.tracksStock !== false && product.stok <= 0 || actionBusy}
                            onClick={() => void addProduct(product)}
                          >
                            Tambah
                          </button>
                        </article>
                      ))}
                    </div>
                  </section>
                </>
              ) : null}
            </main>
          </div>
        ) : null}
      </section>
    </AppShell>
  );
}
