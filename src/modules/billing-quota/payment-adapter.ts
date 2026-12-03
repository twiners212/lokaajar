import type { PaymentChannel } from "../../db/schema/types";
import { getEnv, type Env } from "../../lib/env";
import { BillingQuotaError, type PaymentInstructionDto } from "./schemas";

export interface PaymentAdapterCreateInput {
  transactionId: string;
  invoiceNumber: string;
  amountIdr: number;
  channel: PaymentChannel;
  expiresAt: Date;
  description: string;
}

export interface PaymentAdapter {
  readonly mode: Env["PAYMENT_MODE"];
  createPaymentInstruction(input: PaymentAdapterCreateInput): PaymentInstructionDto;
}

function buildNumericDigitsFromSeed(seed: string, length: number): string {
  const digits: string[] = [];
  let acc = 0;
  for (let i = 0; i < seed.length; i++) {
    acc = (acc * 31 + seed.charCodeAt(i)) % 1_000_000_007;
    digits.push(String(acc % 10));
  }
  while (digits.length < length) {
    acc = (acc * 17 + 7) % 1_000_000_007;
    digits.push(String(acc % 10));
  }
  return digits.slice(0, length).join("");
}

function formatIdrPlain(amount: number): string {
  return `Rp${new Intl.NumberFormat("id-ID").format(amount)}`;
}

/**
 * Strictly guards demo payment confirmation (`FR-005`):
 * Permitted outside production (`NODE_ENV !== "production"`), OR in production
 * ONLY when `PAYMENT_MODE=demo_simulation` AND `ALLOW_PORTFOLIO_DEMO_BILLING=true`.
 */
export function isDemoConfirmationAllowed(
  env: Pick<Env, "NODE_ENV" | "PAYMENT_MODE" | "ALLOW_PORTFOLIO_DEMO_BILLING"> = getEnv()
): boolean {
  if (env.NODE_ENV !== "production") {
    return true;
  }
  return env.PAYMENT_MODE === "demo_simulation" && env.ALLOW_PORTFOLIO_DEMO_BILLING === true;
}

export function assertDemoConfirmationAllowed(
  env: Pick<Env, "NODE_ENV" | "PAYMENT_MODE" | "ALLOW_PORTFOLIO_DEMO_BILLING"> = getEnv()
): void {
  if (!isDemoConfirmationAllowed(env)) {
    throw new BillingQuotaError(
      "FORBIDDEN_ROLE",
      "Konfirmasi pembayaran demo dinonaktifkan di lingkungan produksi.",
      403
    );
  }
}

export function resolveDefaultPaymentChannel(
  requestedChannel?: PaymentChannel,
  env: Pick<Env, "PAYMENT_MODE"> = getEnv()
): PaymentChannel {
  if (requestedChannel) {
    return requestedChannel;
  }
  return env.PAYMENT_MODE === "demo_simulation" ? "DEMO_SIMULATION" : "VA_SANDBOX";
}

class ModularSandboxPaymentAdapter implements PaymentAdapter {
  readonly mode: Env["PAYMENT_MODE"];

  constructor(mode: Env["PAYMENT_MODE"]) {
    this.mode = mode;
  }

  createPaymentInstruction(input: PaymentAdapterCreateInput): PaymentInstructionDto {
    const expiresIso = input.expiresAt.toISOString();
    const numericSuffix = buildNumericDigitsFromSeed(input.transactionId, 11);
    const amountLabel = formatIdrPlain(input.amountIdr);

    if (input.channel === "VA_SANDBOX") {
      const vaNumber = `88081${numericSuffix}`;
      return {
        channel: "VA_SANDBOX",
        provider_mode: this.mode,
        reference_code: `LA-VA-${input.invoiceNumber.replace(/[^A-Z0-9]/gi, "")}`,
        virtual_account_number: vaNumber,
        bank_label: "Virtual Account Bank Mitra (Sandbox)",
        qris_payload: null,
        demo_action_hint:
          this.mode === "demo_simulation"
            ? "Dalam mode simulasi demo, Anda dapat menekan tombol Konfirmasi Pembayaran Demo untuk melunasi tagihan VA ini secara instan."
            : null,
        amount_idr: input.amountIdr,
        expires_at: expiresIso,
        instructions: [
          `Salin nomor Virtual Account ${vaNumber}.`,
          `Transfer tepat sebesar ${amountLabel} untuk ${input.description}.`,
          "Simpan bukti transfer atau unduh Kwitansi SPJ setelah status berubah menjadi PAID.",
        ],
      };
    }

    if (input.channel === "QRIS_SANDBOX") {
      const refCode = `LA-QRIS-${numericSuffix.slice(0, 8)}`;
      const qrisPayload = `00020101021226590014ID.LOKAAJAR.WWW01189360000000000000010215${refCode}520482995303360540${input.amountIdr}5802ID5912LOKAAJAR EDU6007JAKARTA6304ABCD`;
      return {
        channel: "QRIS_SANDBOX",
        provider_mode: this.mode,
        reference_code: refCode,
        virtual_account_number: null,
        bank_label: "QRIS Nasional (Sandbox)",
        qris_payload: qrisPayload,
        demo_action_hint:
          this.mode === "demo_simulation"
            ? "Dalam mode simulasi demo, gunakan tombol Konfirmasi Pembayaran Demo untuk menyelesaikan pembayaran QRIS sandbox."
            : null,
        amount_idr: input.amountIdr,
        expires_at: expiresIso,
        instructions: [
          `Pindai kode QRIS referensi ${refCode} melalui aplikasi pembayaran sandbox.`,
          `Pastikan nominal tagihan tertera ${amountLabel} untuk ${input.description}.`,
          "Kwitansi SPJ PDF tersedia segera setelah pembayaran terkonfirmasi PAID.",
        ],
      };
    }

    return {
      channel: "DEMO_SIMULATION",
      provider_mode: this.mode,
      reference_code: `LA-DEMO-${numericSuffix.slice(0, 8)}`,
      virtual_account_number: null,
      bank_label: "Simulasi Pembayaran Portofolio LokaAjar",
      qris_payload: null,
      demo_action_hint:
        "Klik Konfirmasi Pembayaran Demo untuk mensimulasikan pelunasan tagihan dan aktivasi kuota secara instan.",
      amount_idr: input.amountIdr,
      expires_at: expiresIso,
      instructions: [
        `Tagihan ${input.invoiceNumber} senilai ${amountLabel} siap disimulasikan.`,
        "Gunakan tombol Konfirmasi Pembayaran Demo untuk mengaktifkan paket atau menambah kuota AI.",
        "Setelah status PAID, unduh Kwitansi SPJ ber-kop sekolah dalam format PDF.",
      ],
    };
  }
}

export function createPaymentAdapter(env: Pick<Env, "PAYMENT_MODE"> = getEnv()): PaymentAdapter {
  return new ModularSandboxPaymentAdapter(env.PAYMENT_MODE);
}
