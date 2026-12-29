import {
  useEffect,
  useRef,
  useState,
} from "react";

import AppShell from "../components/layout/AppShell";
import api from "../lib/api";
import type { Outlet } from "../lib/outlet";
import { useAuthStore } from "../stores/auth";
import { drawChart } from "../lib/chart";

type Period =
  | "harian"
  | "mingguan"
  | "bulanan"
  | "tahunan";

type Summary = {
  omzet: number;
  restaurantRefunds?: number;
  laundryDepositsApplied?:number;
  laundryDepositsReceived?:number;
  laundryDepositsRefunded?:number;
  laundryDepositLiability?:number;
  laundryDepositOutstandingCount?:number;
  laundryDepositBalanceAsOf?:string;
  laundrySettlementCash?:number;
  salesAfterRestaurantRefunds?: number;
  transaksi: number;
  avg: number;
  pelanggan: number;
  // Optional for compatibility with older backend deployments.
  costIncomplete?: boolean;
  estimatedGrossProfit?: number | null;
};

type ChartItem = {
  date: string;
  label: string;
  total: number;
};

type TopProduct = {
  nama: string;
  qty: number;
  revenue: number;
};

const periodLabels: Record<Period, string> = {
  harian: "Harian",
  mingguan: "Mingguan",
  bulanan: "Bulanan",
  tahunan: "Tahunan",
};

function rupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function getErrorMessage(error: unknown) {
  if (
    typeof error !== "object" ||
    error === null
  ) {
    return "Terjadi kesalahan.";
  }

  const apiError = error as {
    message?: string;
    response?: {
      data?: {
        message?: string;
        title?: string;
      };
    };
  };

  return (
    apiError.response?.data?.message ??
    apiError.response?.data?.title ??
    apiError.message ??
    "Terjadi kesalahan."
  );
}

export default function LaporanPage() {
  const role = useAuthStore((state) => state.user?.role);
  const [availableOutlets, setAvailableOutlets] = useState<Outlet[]>([]);
  const [selectedReportOutlet, setSelectedReportOutlet] = useState("");
  const [appliedReportOutlet, setAppliedReportOutlet] = useState("");

  useEffect(() => {
    let active = true;
    void api.get<Outlet[]>("/api/outlets").then((response) => {
      if (active) setAvailableOutlets(response.data);
    }).catch(() => {
      if (active) setAvailableOutlets([]);
    });
    return () => { active = false; };
  }, []);
  const canvasRef =
    useRef<HTMLCanvasElement | null>(
      null
    );

  const [selectedPeriod, setSelectedPeriod] =
    useState<Period>("harian");

  const [appliedPeriod, setAppliedPeriod] =
    useState<Period>("harian");
  const [dateRange, setDateRange] = useState({ startDate: "", endDate: "" });
  const [appliedDateRange, setAppliedDateRange] = useState({ startDate: "", endDate: "" });
  const [dateRangeError, setDateRangeError] = useState("");

  const [reloadKey, setReloadKey] =
    useState(0);

  const [summary, setSummary] =
    useState<Summary | null>(null);

  const [chart, setChart] =
    useState<ChartItem[]>([]);

  const [topProducts, setTopProducts] =
    useState<TopProduct[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setLoadError("");

      try {
        const reportOptions = appliedReportOutlet
          ? { headers: { "X-Outlet-Id": appliedReportOutlet } }
          : {};
        const params = {
          period: appliedPeriod,
          ...(appliedDateRange.startDate && appliedDateRange.endDate ? appliedDateRange : {}),
        };
        const [
          summaryResponse,
          chartResponse,
          topProductsResponse,
        ] = await Promise.all([
          api.get<Summary>(
            "/api/laporan/summary",
            {
              params, ...reportOptions,
            }
          ),
          api.get<ChartItem[]>(
            "/api/laporan/chart",
            { params, ...reportOptions }
          ),
          api.get<TopProduct[]>(
            "/api/laporan/top-products",
            {
              params, ...reportOptions,
            }
          ),
        ]);

        if (!active) {
          return;
        }

        setSummary(
          summaryResponse.data
        );

        setChart(
          chartResponse.data
        );

        setTopProducts(
          topProductsResponse.data
        );
      } catch (error) {
        if (!active) {
          return;
        }

        setLoadError(
          getErrorMessage(error)
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [
    appliedPeriod,
    appliedDateRange,
    appliedReportOutlet,
    reloadKey,
  ]);

  useEffect(() => {
    function renderChart() {
      if (!canvasRef.current) {
        return;
      }

      drawChart(
        canvasRef.current,
        chart.map(
          (item) => item.label
        ),
        chart.map(
          (item) => item.total
        )
      );
    }

    renderChart();

    window.addEventListener(
      "resize",
      renderChart
    );

    return () => {
      window.removeEventListener(
        "resize",
        renderChart
      );
    };
  }, [chart]);

  function generate() {
    const { startDate, endDate } = dateRange;
    if (Boolean(startDate) !== Boolean(endDate)) {
      setDateRangeError("Isi tanggal mulai dan tanggal selesai.");
      return;
    }
    if (startDate && endDate) {
      const days = (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000;
      if (days < 0 || days > 365) {
        setDateRangeError(days < 0 ? "Tanggal mulai harus sebelum tanggal selesai." : "Rentang maksimal 366 hari.");
        return;
      }
    }
    setDateRangeError("");
    if (selectedPeriod === appliedPeriod &&
        selectedReportOutlet === appliedReportOutlet &&
        startDate === appliedDateRange.startDate && endDate === appliedDateRange.endDate) {
      setReloadKey((value) => value + 1);
      return;
    }
    setAppliedPeriod(selectedPeriod);
    setAppliedReportOutlet(selectedReportOutlet);
    setAppliedDateRange({ startDate, endDate });
  }

  return (
    <AppShell>
      <section
        id="sec-laporan"
        className="content-section active"
      >
        <div className="section-header">
          <div>
            <h2 className="section-title">
              Laporan
            </h2>

            <p className="section-sub">
              Ringkasan dan analitik bisnis
            </p>
          </div>

          <div className="section-actions">
            <label htmlFor="laporan-outlet" style={{ fontSize: 12 }}>Cakupan outlet</label>
            <select
              id="laporan-outlet"
              aria-label="Cakupan outlet laporan"
              value={selectedReportOutlet}
              onChange={(event) => setSelectedReportOutlet(event.target.value)}
            >
              <option value="">{role === "owner" ? "Semua outlet" : "Semua outlet tugas"}</option>
              {availableOutlets.map((outlet) => (
                <option key={outlet.id} value={outlet.id}>{outlet.name}</option>
              ))}
            </select>
            <select
              id="laporan-period"
              value={selectedPeriod}
              onChange={(event) =>
                setSelectedPeriod(
                  event.target
                    .value as Period
                )
              }
            >
              <option value="harian">
                Harian
              </option>

              <option value="mingguan">
                Mingguan
              </option>

              <option value="bulanan">
                Bulanan
              </option>

              <option value="tahunan">
                Tahunan
              </option>
            </select>

            <button
              type="button"
              className="btn-primary"
              id="btn-generate-laporan"
              disabled={loading}
              onClick={generate}
            >
              {loading
                ? "Memuat..."
                : "Terapkan"}
            </button>
          </div>
        </div>

        <div className="report-date-filters" aria-label="Filter tanggal laporan">
          <label htmlFor="laporan-start-date">Dari tanggal
            <input id="laporan-start-date" type="date" value={dateRange.startDate} onChange={(event) => setDateRange((previous) => ({ ...previous, startDate: event.target.value }))} />
          </label>
          <label htmlFor="laporan-end-date">Sampai tanggal
            <input id="laporan-end-date" type="date" value={dateRange.endDate} onChange={(event) => setDateRange((previous) => ({ ...previous, endDate: event.target.value }))} />
          </label>
          <button type="button" className="btn-secondary" disabled={loading || (!dateRange.startDate && !dateRange.endDate && !appliedDateRange.startDate)} onClick={() => {
            setDateRange({ startDate: "", endDate: "" });
            setAppliedDateRange({ startDate: "", endDate: "" });
            setDateRangeError("");
          }}>Reset Tanggal</button>
          {dateRangeError ? <p role="alert" className="financial-validation-error">{dateRangeError}</p> : null}
        </div>

        {loadError ? (
          <div className="table-card">
            <div className="table-empty">
              <p>{loadError}</p>

              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setReloadKey(
                    (value) =>
                      value + 1
                  )
                }
              >
                Coba Lagi
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="dashboard-bottom">
              <div className="dashboard-chart-card">
                <div className="card-header">
                  <div>
                    <h3>
                      Tren Penjualan {appliedDateRange.startDate ? "Rentang Tanggal" : periodLabels[appliedPeriod]}
                    </h3>

                    <p>
                      Grafik mengikuti periode laporan yang dipilih (WIB).
                    </p>
                  </div>
                </div>

                <div className="chart-container">
                  <canvas
                    id="laporan-chart"
                    ref={canvasRef}
                  />
                </div>
              </div>

              <div className="dashboard-side">
                <div className="card-panel">
                  <div className="card-header">
                    <div>
                      <h3>
                        Ringkasan
                      </h3>
                      <p>
                        Periode: {appliedDateRange.startDate ? `${appliedDateRange.startDate} s.d. ${appliedDateRange.endDate}` : periodLabels[appliedPeriod]}
                      </p>
                    </div>
                  </div>

                  <div id="laporan-summary">
                    {loading &&
                    !summary ? (
                      <p>
                        Memuat laporan...
                      </p>
                    ) : (
                      <>
                        <div className="summary-row">
                          <span>
                            Total Penjualan
                          </span>

                          <strong>
                            {rupiah(
                              summary
                                ?.omzet ??
                                0
                            )}
                          </strong>
                        </div>

                        {summary && (!!summary.laundryDepositsReceived||!!summary.laundryDepositsRefunded||!!summary.laundryDepositLiability||!!summary.laundryDepositsApplied)&&<>
                          <div className="summary-row"><span>DP laundry diterima (periode)</span><strong>{rupiah(summary.laundryDepositsReceived??0)}</strong></div>
                          <div className="summary-row"><span>Refund DP laundry (periode)</span><strong>{rupiah(summary.laundryDepositsRefunded??0)}</strong></div>
                          <div className="summary-row"><span>Saldo titipan DP ({summary.laundryDepositOutstandingCount??0} pesanan)</span><strong>{rupiah(summary.laundryDepositLiability??0)}</strong></div>
                          <p className="section-sub">Saldo pada akhir periode atau waktu laporan, jika lebih awal. DP diterima dan refund DP bukan omzet.</p>
                        </>}
                        {summary && !!summary.laundryDepositsApplied && <>
                          <div className="summary-row"><span>DP laundry digunakan (tanggal pelunasan)</span><strong>{rupiah(summary.laundryDepositsApplied)}</strong></div>
                          <div className="summary-row"><span>Kas pelunasan laundry</span><strong>{rupiah(summary.laundrySettlementCash??0)}</strong></div>
                          <p className="section-sub">Keduanya bagian dari omzet laundry yang sama, bukan tambahan omzet. DP belum lunas tidak masuk angka ini.</p>
                        </>}
                        {summary && summary.restaurantRefunds !== undefined && <>
                          <div className="summary-row"><span>Refund restoran (tanggal pengembalian)</span><strong>{rupiah(summary.restaurantRefunds)}</strong></div>
                          <div className="summary-row"><span>Penjualan setelah refund restoran</span><strong>{rupiah(summary.salesAfterRestaurantRefunds ?? summary.omzet)}</strong></div>
                          <p className="section-sub">Ringkasan ini mengurangi refund restoran saja; grafik, jumlah transaksi, dan estimasi laba tetap berdasarkan penjualan asli.</p>
                        </>}
                        <div className="summary-row">
                          <span>
                            Total Transaksi
                          </span>

                          <strong>
                            {summary
                              ?.transaksi ??
                              0}
                          </strong>
                        </div>

                        <div className="summary-row">
                          <span>
                            Rata-rata
                          </span>

                          <strong>
                            {rupiah(
                              summary?.avg ??
                                0
                            )}
                          </strong>
                        </div>

                        <div className="summary-row">
                          <span>
                            Pelanggan
                          </span>

                          <strong>
                            {summary
                              ?.pelanggan ??
                              0}
                          </strong>
                        </div>

                        {summary &&
                          (typeof summary.costIncomplete === "boolean" ||
                            summary.estimatedGrossProfit !== undefined) && (
                            <>
                              <div className="summary-row">
                                <span>Estimasi laba kotor</span>
                                <strong>
                                  {summary.costIncomplete ||
                                  summary.estimatedGrossProfit == null
                                    ? "Belum dapat dihitung"
                                    : rupiah(summary.estimatedGrossProfit)}
                                </strong>
                              </div>
                              <p className="section-sub" role="note">
                                {summary.costIncomplete ||
                                summary.estimatedGrossProfit == null
                                  ? "Sebagian transaksi belum punya snapshot harga modal. Laba tidak dihitung menggunakan harga modal produk saat ini."
                                  : "Estimasi setelah diskon, sebelum pajak; bukan laba bersih akuntansi."}
                              </p>
                            </>
                          )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div
              className="table-card"
              id="laporan-top-products"
            >
              <div className="card-header">
                <div>
                  <h3>
                    Produk Terlaris
                  </h3>

                  <p>
                    Periode: {periodLabels[appliedPeriod]}
                  </p>
                </div>
              </div>

              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Produk</th>
                      <th>Qty</th>
                      <th>Revenue</th>
                    </tr>
                  </thead>

                  <tbody>
                    {loading &&
                    topProducts.length ===
                      0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="text-center"
                        >
                          Memuat produk...
                        </td>
                      </tr>
                    ) : topProducts.length ===
                      0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="text-center"
                        >
                          Belum ada data.
                        </td>
                      </tr>
                    ) : (
                      topProducts.map(
                        (product) => (
                          <tr
                            key={
                              product.nama
                            }
                          >
                            <td>
                              {
                                product.nama
                              }
                            </td>

                            <td>
                              {
                                product.qty
                              }
                            </td>

                            <td>
                              {rupiah(
                                product.revenue
                              )}
                            </td>
                          </tr>
                        )
                      )
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>
    </AppShell>
  );
}
