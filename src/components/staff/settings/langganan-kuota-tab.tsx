"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CreditCard, Download, FileText, Receipt, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PAYMENT_CHANNELS, type PaymentChannel, type PaymentTxStatus } from "@/db/schema/types";
import { cn } from "@/lib/utils";
import type {
  BillingCheckoutResultDto,
  BillingDemoConfirmResultDto,
  BillingSummaryDto,
  BillingTopupAiResultDto,
  BillingTransactionDto,
  PaidBillingCycle,
  PaymentInstructionDto,
  UpgradeablePlanCode,
} from "@/modules/billing-quota/schemas";
import { ApiClientError, fetchApiJson } from "../providers";
import { useStaffContext } from "../staff-shell";

const CHANNEL_LABELS: Record<PaymentChannel, string> = {
  DEMO_SIMULATION: "Simulasi Pembayaran Demo (Instan)",
  VA_SANDBOX: "Virtual Account Bank (Sandbox)",
  QRIS_SANDBOX: "QRIS Nasional (Sandbox)",
};

const TX_STATUS_LABELS: Record<PaymentTxStatus, string> = {
  PENDING: "Menunggu Pembayaran",
  PAID: "Lunas",
  EXPIRED: "Kedaluwarsa",
  FAILED: "Gagal",
};

const TX_STATUS_VARIANTS: Record<PaymentTxStatus, "warning" | "success" | "outline" | "danger"> = {
  PENDING: "warning",
  PAID: "success",
  EXPIRED: "outline",
  FAILED: "danger",
};

const PLAN_HIGHLIGHTS: Record<UpgradeablePlanCode, string[]> = {
  HEMAT: [
    "≤10 akun guru",
    "500 unit AI/bulan",
    "Maks. 60 peserta ujian serentak",
    "Di bawah batas Rp1 Juta BOS per transaksi",
  ],
  STANDAR: [
    "≤25 akun guru",
    "1.500 unit AI/bulan",
    "Maks. 200 peserta ujian serentak",
    "Cocok untuk SMP/SMA/SMK menengah",
  ],
  BESAR: [
    "≤50 akun guru",
    "3.500 unit AI/bulan",
    "Maks. 500 peserta ujian serentak",
    "Kapasitas penuh sekolah besar & multi-ruang",
  ],
};

function formatIdr(amount: number): string {
  return `Rp${new Intl.NumberFormat("id-ID").format(amount)}`;
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

function describeTransaction(tx: BillingTransactionDto): string {
  if (tx.tx_type === "AI_TOPUP") {
    const units =
      typeof tx.metadata?.units_to_credit === "number" ? tx.metadata.units_to_credit : 100;
    return `Top-Up +${units} Unit AI`;
  }
  const planName =
    typeof tx.metadata?.plan_name === "string"
      ? tx.metadata.plan_name
      : String(tx.metadata?.plan_code ?? "Paket");
  const cycleLabel = tx.metadata?.billing_cycle === "MONTHLY" ? "Bulanan" : "Tahunan";
  return `Langganan ${cycleLabel} Paket ${planName}`;
}

type PendingCheckoutIntent =
  | { kind: "PLAN"; planCode: UpgradeablePlanCode; planName: string; amountIdr: number }
  | { kind: "TOPUP" };

/**
 * SCR-03 `Langganan & Kuota` tab (`FR-005`): plan upgrades, +100 AI unit top-up,
 * Sandbox VA/QRIS/Demo payment modal, immediate demo confirmation, and SPJ PDF downloads.
 */
export function LanggananKuotaTab() {
  const context = useStaffContext();
  const queryClient = useQueryClient();

  const [billingCycle, setBillingCycle] = React.useState<PaidBillingCycle>("YEARLY");
  const [checkoutIntent, setCheckoutIntent] = React.useState<PendingCheckoutIntent | null>(null);
  const [intentIdempotencyKey, setIntentIdempotencyKey] = React.useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = React.useState<PaymentChannel>("DEMO_SIMULATION");
  const [topupPacks, setTopupPacks] = React.useState(1);
  const [activeTx, setActiveTx] = React.useState<BillingTransactionDto | null>(null);
  const [activeInstructions, setActiveInstructions] = React.useState<PaymentInstructionDto | null>(
    null
  );
  const [checkoutError, setCheckoutError] = React.useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = React.useState<string | null>(null);

  const summaryQuery = useQuery({
    queryKey: ["billing-summary", context.tenant.id],
    queryFn: () => fetchApiJson<BillingSummaryDto>("/api/v1/billing/summary"),
  });

  const planCheckoutMutation = useMutation({
    mutationFn: (params: {
      plan_code: UpgradeablePlanCode;
      billing_cycle: PaidBillingCycle;
      idempotency_key: string;
    }) =>
      fetchApiJson<BillingCheckoutResultDto>("/api/v1/billing/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `ui-plan-${context.tenant.id}-${params.plan_code}-${params.billing_cycle}-${params.idempotency_key}`,
        },
        body: JSON.stringify({
          plan_code: params.plan_code,
          billing_cycle: params.billing_cycle,
          payment_channel: selectedChannel,
        }),
      }),
    onSuccess: async (data) => {
      setCheckoutError(null);
      setIntentIdempotencyKey(null);
      setActiveTx(data.transaction);
      setActiveInstructions(data.payment_instructions);
      await queryClient.invalidateQueries({ queryKey: ["billing-summary"] });
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : "Gagal membuat tagihan paket."
      );
    },
  });

  const topupMutation = useMutation({
    mutationFn: (params: { packs: number; idempotency_key: string }) =>
      fetchApiJson<BillingTopupAiResultDto>("/api/v1/billing/topup-ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `ui-topup-${context.tenant.id}-${params.packs}-${params.idempotency_key}`,
        },
        body: JSON.stringify({
          quantity_packs: params.packs,
          payment_channel: selectedChannel,
        }),
      }),
    onSuccess: async (data) => {
      setCheckoutError(null);
      setIntentIdempotencyKey(null);
      setActiveTx(data.transaction);
      setActiveInstructions(data.payment_instructions);
      await queryClient.invalidateQueries({ queryKey: ["billing-summary"] });
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : "Gagal membuat tagihan top-up AI."
      );
    },
  });

  const demoConfirmMutation = useMutation({
    mutationFn: (transactionId: string) =>
      fetchApiJson<BillingDemoConfirmResultDto>("/api/v1/billing/demo-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transaction_id: transactionId }),
      }),
    onSuccess: async (data) => {
      setCheckoutError(null);
      setIntentIdempotencyKey(null);
      setActiveTx(data.transaction);
      setCheckoutIntent(null);
      setActiveInstructions(null);
      setBannerMessage(
        data.ai_units_credited > 0
          ? `Pembayaran ${data.transaction.invoice_number} lunas! +${data.ai_units_credited} unit AI telah ditambahkan.`
          : `Pembayaran ${data.transaction.invoice_number} lunas! Paket ${data.subscription.plan_name} aktif.`
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["billing-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
      ]);
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : "Gagal mengonfirmasi pembayaran demo."
      );
    },
  });

  const sub = summaryQuery.data?.subscription ?? null;
  const plans = summaryQuery.data?.plans ?? [];
  const transactions = summaryQuery.data?.transactions ?? [];
  const ledgerEntries = summaryQuery.data?.ledger_entries ?? [];

  const paidPlans = plans.filter(
    (p): p is typeof p & { code: UpgradeablePlanCode } =>
      p.code === "HEMAT" || p.code === "STANDAR" || p.code === "BESAR"
  );

  const aiBalance = sub?.ai_units_balance ?? context.subscription?.ai_units_balance ?? 0;
  const aiMonthly = sub?.monthly_ai_units ?? context.subscription?.monthly_ai_units ?? 0;
  const aiPercent = aiMonthly > 0 ? Math.min(100, Math.round((aiBalance / aiMonthly) * 100)) : 0;

  const openTopupModal = () => {
    setCheckoutError(null);
    setActiveTx(null);
    setActiveInstructions(null);
    setTopupPacks(1);
    setIntentIdempotencyKey(crypto.randomUUID());
    setCheckoutIntent({ kind: "TOPUP" });
  };

  const openPlanModal = (planCode: UpgradeablePlanCode, planName: string, amountIdr: number) => {
    setCheckoutError(null);
    setActiveTx(null);
    setActiveInstructions(null);
    setIntentIdempotencyKey(crypto.randomUUID());
    setCheckoutIntent({ kind: "PLAN", planCode, planName, amountIdr });
  };

  const openExistingPendingModal = (tx: BillingTransactionDto) => {
    setCheckoutError(null);
    setIntentIdempotencyKey(null);
    setActiveTx(tx);
    const maybeInstructions = tx.metadata?.payment_instructions as
      PaymentInstructionDto | undefined;
    setActiveInstructions(maybeInstructions ?? null);
    setCheckoutIntent(
      tx.tx_type === "AI_TOPUP"
        ? { kind: "TOPUP" }
        : {
            kind: "PLAN",
            planCode: (tx.metadata?.plan_code as UpgradeablePlanCode) ?? "HEMAT",
            planName: String(tx.metadata?.plan_name ?? "Hemat"),
            amountIdr: tx.amount_idr,
          }
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Langganan &amp; Kuota AI Sekolah
          </h1>
          <p className="text-text-secondary mt-1 text-sm leading-6">
            Kelola paket langganan sekolah, top-up +100 unit AI (Rp25.000), dan unduh dokumen SPJ
            resmi (Surat Penawaran, Invoice, &amp; Kwitansi).
          </p>
        </div>
      </header>

      {bannerMessage && (
        <div
          role="status"
          className="border-hairline bg-success-bg text-success-fg flex items-center gap-2 rounded-md border px-4 py-3 text-sm font-medium"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bannerMessage}</span>
        </div>
      )}

      {/* Current Plan Summary Card */}
      <Card>
        <CardContent className="grid grid-cols-1 items-center gap-6 p-5 lg:grid-cols-12">
          <div className="flex flex-col gap-1.5 lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">
                {sub?.status === "ACTIVE" ? "Langganan Aktif" : (sub?.status ?? "ACTIVE")}
              </Badge>
              <span className="text-text-secondary text-xs tabular-nums">
                Berlaku s.d.{" "}
                {formatDateShort(
                  sub?.current_period_end ?? context.subscription?.current_period_end
                )}{" "}
                · Tanpa perpanjangan otomatis
              </span>
            </div>
            <h2 className="text-text-primary text-xl font-semibold tracking-tight tabular-nums">
              {sub?.plan_name ?? context.subscription?.plan_name ?? "Uji Coba Gratis"}
            </h2>
            <p className="text-text-secondary text-xs tabular-nums">
              ≤{sub?.max_teachers ?? context.subscription?.max_teachers ?? 10} akun guru (
              {sub?.active_teachers_count ?? 1} aktif) · Maks.{" "}
              {sub?.max_concurrent_exam ?? context.subscription?.max_concurrent_exam ?? 60} peserta
              ujian serentak
            </p>
          </div>

          <div className="border-hairline flex flex-col justify-between gap-4 sm:flex-row sm:items-center lg:col-span-6 lg:border-l lg:pl-6">
            <div className="flex flex-1 flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-text-primary font-medium">Kuota AI Bulanan</span>
                <span
                  data-testid="billing-ai-balance"
                  className="text-text-secondary font-semibold tabular-nums"
                >
                  {aiBalance} / {aiMonthly} unit tersisa
                </span>
              </div>
              <div className="bg-subtle h-2.5 w-full overflow-hidden rounded-full">
                <div
                  className="bg-brand h-full rounded-full transition-all motion-reduce:transition-none"
                  style={{ width: `${aiPercent}%` }}
                />
              </div>
            </div>

            <Button type="button" onClick={openTopupModal} className="shrink-0 tabular-nums">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>+100 Unit AI (Rp25.000)</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 3 Tier Comparison Cards */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="text-text-primary text-lg font-semibold">Pilihan Paket Sekolah</h2>

          <div
            role="group"
            aria-label="Siklus tagihan langganan"
            className="border-hairline bg-subtle inline-flex items-center gap-1 self-start rounded-md border p-1"
          >
            <button
              type="button"
              onClick={() => setBillingCycle("YEARLY")}
              className={cn(
                "cursor-pointer rounded px-3 py-1.5 text-xs font-semibold transition-colors",
                billingCycle === "YEARLY"
                  ? "bg-brand text-primary-foreground"
                  : "text-text-secondary hover:text-text-primary"
              )}
            >
              Tahunan (Hemat 2 Bulan)
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("MONTHLY")}
              className={cn(
                "cursor-pointer rounded px-3 py-1.5 text-xs font-semibold transition-colors",
                billingCycle === "MONTHLY"
                  ? "bg-brand text-primary-foreground"
                  : "text-text-secondary hover:text-text-primary"
              )}
            >
              Bulanan
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-3">
          {paidPlans.map((plan) => {
            const isCurrent = sub?.plan_code === plan.code && sub?.billing_cycle === billingCycle;
            const price =
              billingCycle === "YEARLY" ? plan.price_yearly_idr : plan.price_monthly_idr;
            const cycleSuffix = billingCycle === "YEARLY" ? "/tahun" : "/bulan";
            const highlights = PLAN_HIGHLIGHTS[plan.code];

            return (
              <Card
                key={plan.id}
                className={cn(
                  "flex flex-col justify-between",
                  isCurrent ? "border-brand border-2" : "border-hairline"
                )}
              >
                <CardContent className="flex flex-1 flex-col justify-between gap-5 p-5">
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-text-primary text-base font-semibold">{plan.name}</h3>
                      {isCurrent && <Badge variant="brand">Aktif</Badge>}
                    </div>

                    <p className="text-text-primary text-2xl font-bold tracking-tight tabular-nums">
                      {formatIdr(price)}
                      <span className="text-text-secondary text-sm font-medium">{cycleSuffix}</span>
                    </p>

                    <ul className="text-text-secondary flex flex-col gap-1.5 text-xs leading-5 tabular-nums">
                      {highlights.map((item) => (
                        <li key={item}>• {item}</li>
                      ))}
                    </ul>
                  </div>

                  <Button
                    type="button"
                    variant={isCurrent ? "secondary" : "default"}
                    disabled={isCurrent}
                    onClick={() => openPlanModal(plan.code, plan.name, price)}
                    className="w-full"
                  >
                    {isCurrent ? "Paket Saat Ini" : `Pilih ${plan.name}`}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Transaction History & SPJ PDF Table */}
      <Card>
        <CardHeader className="border-hairline border-b px-5 py-4">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <CreditCard className="text-brand h-4 w-4" aria-hidden="true" />
            <span>Riwayat Transaksi &amp; Dokumen SPJ</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {summaryQuery.isLoading ? (
            <div className="text-text-secondary p-5 text-sm">Memuat riwayat transaksi...</div>
          ) : transactions.length === 0 ? (
            <div className="text-text-secondary p-6 text-sm">
              Belum ada transaksi pembayaran. Gunakan tombol top-up AI atau pilih paket di atas
              untuk membuat Surat Penawaran / Invoice SPJ.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead>Nominal</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Dokumen SPJ &amp; Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell className="text-text-secondary text-xs tabular-nums">
                        {formatDateShort(tx.created_at)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="text-text-primary text-sm font-semibold">
                            {describeTransaction(tx)}
                          </span>
                          <span className="text-text-secondary font-mono text-xs">
                            {tx.invoice_number} · {tx.payment_channel}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-text-primary text-sm font-semibold tabular-nums">
                        {formatIdr(tx.amount_idr)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={TX_STATUS_VARIANTS[tx.status]}>
                          {TX_STATUS_LABELS[tx.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {tx.status === "PENDING" && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openExistingPendingModal(tx)}
                            >
                              Bayar / Konfirmasi Demo
                            </Button>
                          )}
                          <a
                            href={`/api/v1/billing/transactions/${tx.id}/pdf?type=quotation`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button type="button" size="sm" variant="secondary">
                              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Penawaran</span>
                            </Button>
                          </a>
                          <a
                            href={`/api/v1/billing/transactions/${tx.id}/pdf?type=invoice`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button type="button" size="sm" variant="secondary">
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Invoice</span>
                            </Button>
                          </a>
                          {tx.status === "PAID" && (
                            <a
                              href={`/api/v1/billing/transactions/${tx.id}/pdf?type=receipt`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Button type="button" size="sm" variant="default">
                                <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Kwitansi SPJ</span>
                              </Button>
                            </a>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* AI Quota Ledger */}
      {ledgerEntries.length > 0 && (
        <Card>
          <CardHeader className="border-hairline border-b px-5 py-4">
            <CardTitle className="text-base font-semibold">Mutasi Kuota AI Terbaru</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Alasan</TableHead>
                  <TableHead className="text-right">Perubahan Unit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledgerEntries.slice(0, 10).map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="text-text-secondary text-xs tabular-nums">
                      {formatDateShort(entry.created_at)}
                    </TableCell>
                    <TableCell className="text-text-primary text-xs font-medium">
                      {entry.reason}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right text-xs font-semibold tabular-nums",
                        entry.delta_units >= 0 ? "text-success-fg" : "text-text-primary"
                      )}
                    >
                      {entry.delta_units >= 0 ? `+${entry.delta_units}` : entry.delta_units} unit
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Checkout / Sandbox / Demo Confirmation Dialog */}
      <Dialog
        open={Boolean(checkoutIntent)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setCheckoutIntent(null);
            setIntentIdempotencyKey(null);
            setActiveTx(null);
            setActiveInstructions(null);
            setCheckoutError(null);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {checkoutIntent?.kind === "TOPUP"
                ? "Top-Up Kuota AI Sekolah"
                : `Checkout ${checkoutIntent?.planName ?? "Paket"}`}
            </DialogTitle>
            <DialogDescription>
              Buat tagihan resmi ber-invoice untuk administrasi BOS/SPJ atau selesaikan dengan
              Konfirmasi Pembayaran Demo.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-4">
            {checkoutError && (
              <div
                role="alert"
                className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs font-medium"
              >
                {checkoutError}
              </div>
            )}

            {!activeTx ? (
              <>
                {checkoutIntent?.kind === "TOPUP" ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="topup-packs-input">
                      Jumlah Paket (+100 unit AI / Rp25.000)
                    </Label>
                    <Input
                      id="topup-packs-input"
                      type="number"
                      min={1}
                      max={10}
                      value={topupPacks}
                      onChange={(e) =>
                        setTopupPacks(Math.max(1, Math.min(10, Number(e.target.value) || 1)))
                      }
                    />
                    <p className="text-text-secondary text-xs tabular-nums">
                      Total: <strong>+{topupPacks * 100} unit AI</strong> ·{" "}
                      <strong>{formatIdr(topupPacks * 25_000)}</strong>
                    </p>
                  </div>
                ) : (
                  <div className="border-hairline bg-subtle/50 rounded-md border p-3 text-xs">
                    <p className="text-text-primary font-semibold">
                      {checkoutIntent?.planName} (
                      {billingCycle === "YEARLY" ? "Tahunan" : "Bulanan"})
                    </p>
                    <p className="text-brand mt-1 text-base font-bold tabular-nums">
                      {formatIdr(checkoutIntent?.amountIdr ?? 0)}
                    </p>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="payment-channel-select">Metode Pembayaran</Label>
                  <Select
                    id="payment-channel-select"
                    value={selectedChannel}
                    onChange={(e) => setSelectedChannel(e.target.value as PaymentChannel)}
                  >
                    {PAYMENT_CHANNELS.map((ch) => (
                      <option key={ch} value={ch}>
                        {CHANNEL_LABELS[ch]}
                      </option>
                    ))}
                  </Select>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setCheckoutIntent(null);
                      setIntentIdempotencyKey(null);
                      setCheckoutError(null);
                    }}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    disabled={planCheckoutMutation.isPending || topupMutation.isPending}
                    onClick={() => {
                      const key = intentIdempotencyKey ?? crypto.randomUUID();
                      if (!intentIdempotencyKey) {
                        setIntentIdempotencyKey(key);
                      }
                      if (checkoutIntent?.kind === "TOPUP") {
                        topupMutation.mutate({ packs: topupPacks, idempotency_key: key });
                      } else if (checkoutIntent?.kind === "PLAN") {
                        planCheckoutMutation.mutate({
                          plan_code: checkoutIntent.planCode,
                          billing_cycle: billingCycle,
                          idempotency_key: key,
                        });
                      }
                    }}
                  >
                    {planCheckoutMutation.isPending || topupMutation.isPending
                      ? "Membuat Tagihan..."
                      : "Buat Tagihan & Instruksi Bayar"}
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <>
                <div className="border-hairline bg-subtle/50 flex flex-col gap-2 rounded-md border p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold">{activeTx.invoice_number}</span>
                    <Badge variant={TX_STATUS_VARIANTS[activeTx.status]}>
                      {TX_STATUS_LABELS[activeTx.status]}
                    </Badge>
                  </div>
                  <p className="text-text-primary text-lg font-bold tabular-nums">
                    {formatIdr(activeTx.amount_idr)}
                  </p>
                  {activeInstructions?.virtual_account_number && (
                    <p className="text-text-primary font-mono text-sm font-semibold">
                      VA: {activeInstructions.virtual_account_number}
                    </p>
                  )}
                  {activeInstructions?.qris_payload && (
                    <p className="text-text-secondary font-mono text-[11px] break-all">
                      QRIS Payload: {activeInstructions.qris_payload}
                    </p>
                  )}
                  {activeInstructions?.instructions && (
                    <ul className="text-text-secondary mt-1 list-disc space-y-1 pl-4">
                      {activeInstructions.instructions.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <DialogFooter className="flex-wrap gap-2">
                  <a
                    href={`/api/v1/billing/transactions/${activeTx.id}/pdf?type=invoice`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Button type="button" variant="secondary">
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unduh Invoice PDF</span>
                    </Button>
                  </a>

                  {activeTx.status === "PENDING" && (
                    <Button
                      type="button"
                      disabled={demoConfirmMutation.isPending}
                      onClick={() => demoConfirmMutation.mutate(activeTx.id)}
                    >
                      {demoConfirmMutation.isPending
                        ? "Mengonfirmasi..."
                        : "Konfirmasi Pembayaran Demo"}
                    </Button>
                  )}
                </DialogFooter>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
