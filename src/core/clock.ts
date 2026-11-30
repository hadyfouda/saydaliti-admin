// صيدليتي — برنامج المطوّر: never sign with a wrong phone clock. A license carries its issue DAY and the apps refuse
// it while their clock is more than 2 days before that day; a support pass / device ticket carries minutes.
import { MAX_CLOCK_SKEW_MS } from "../config";

export interface ClockCheck {
  ok: boolean;
  /** phone − server (ms); null when the server could not be asked */
  skewMs: number | null;
  message: string;
}

/**
 * serverIso = the server's now() read at the middle of the round trip (sentAt..receivedAt on the phone clock).
 */
export function compareClock(serverIso: string | null | undefined, sentAtMs: number, receivedAtMs: number, maxSkewMs = MAX_CLOCK_SKEW_MS): ClockCheck {
  const serverMs = serverIso ? Date.parse(serverIso) : NaN;
  if (!Number.isFinite(serverMs) || !Number.isFinite(sentAtMs) || !Number.isFinite(receivedAtMs) || receivedAtMs < sentAtMs) {
    return { ok: false, skewMs: null, message: "مقدرتش أتأكد من ساعة الموبايل (مفيش نت؟). اتأكد من التاريخ والوقت ووافق قبل التوقيع." };
  }
  const phoneAtServer = sentAtMs + (receivedAtMs - sentAtMs) / 2;
  const skewMs = Math.round(phoneAtServer - serverMs);
  if (Math.abs(skewMs) > maxSkewMs) {
    const minutes = Math.round(Math.abs(skewMs) / 60000);
    return {
      ok: false,
      skewMs,
      message: `ساعة الموبايل ${skewMs > 0 ? "قدّام" : "ورا"} الوقت الحقيقي بحوالي ${minutes} دقيقة. اضبط التاريخ والوقت (تلقائي من الشبكة) وحاول تاني.`,
    };
  }
  return { ok: true, skewMs, message: "ساعة الموبايل مظبوطة." };
}
