export class BanglaQrError extends Error {
  code: string;
  messageEn: string;
  messageBn: string;
  tag?: string;
  constructor(code: string, messageEn: string, messageBn: string, tag?: string);
}

export interface TlvField {
  tag: string;
  length: number;
  value: string;
  offset: number;
  children?: TlvField[] | null;
}

export interface MerchantAccount {
  tag: string;
  guid: string | undefined;
  data: Record<string, string>;
}

export interface ParsedPayload {
  raw: string;
  fields: TlvField[];
  crc: { present: boolean; valid: boolean; expected: string | null; actual: string | null };
  payloadFormat: string | undefined;
  initiation: string | undefined;
  isDynamic: boolean;
  merchantAccounts: MerchantAccount[];
  mcc: string | undefined;
  currency: string | undefined;
  amount: string | undefined;
  tipIndicator: string | undefined;
  fixedTip: string | undefined;
  percentTip: string | undefined;
  country: string | undefined;
  merchantName: string | undefined;
  merchantCity: string | undefined;
  postalCode: string | undefined;
  billNumber: string | undefined;
  referenceLabel: string | undefined;
  terminalLabel: string | undefined;
  alternateName: string | undefined;
  alternateCity: string | undefined;
}

export interface ValidationIssue {
  code: string;
  messageEn: string;
  messageBn: string;
  tag?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  parsed: ParsedPayload | null;
}

export interface MerchantAccountInput {
  tag?: string;
  guid: string;
  data?: Record<string, string>;
}

export interface BuildOptions {
  merchantName: string;
  merchantCity: string;
  guid?: string;
  merchantId?: string;
  accountTag?: string;
  merchantAccounts?: MerchantAccountInput[];
  mcc?: string;
  currency?: string;
  country?: string;
  amount?: string | number;
  tipIndicator?: "01" | "02" | "03";
  fixedTip?: string | number;
  percentTip?: string | number;
  postalCode?: string;
  billNumber?: string;
  mobileNumber?: string;
  storeLabel?: string;
  loyaltyNumber?: string;
  referenceLabel?: string;
  customerLabel?: string;
  terminalLabel?: string;
  purpose?: string;
  language?: string;
  alternateName?: string;
  alternateCity?: string;
}

export function crc16CcittFalse(text: string): string;
export function encodeTlv(tag: string, value: string): string;
export function decodeTlv(text: string, contextTag?: string): TlvField[];
export function parsePayload(payload: string): ParsedPayload;
export function validatePayload(payload: string): ValidationResult;
export function formatAmount(amount: string | number): string;
export function buildPayload(options: BuildOptions): string;
export function toDynamic(
  payload: string,
  options: { amount: string | number; billNumber?: string; referenceLabel?: string; terminalLabel?: string },
): string;
export function toStatic(payload: string): string;
export function describePayload(payload: string, language?: "en" | "bn"): string[];
