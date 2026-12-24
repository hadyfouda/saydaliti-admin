// صيدليتي — برنامج المطوّر: a look inside a picked video before it is uploaded. Every phone and browser plays an mp4
// with H.264; an iPhone recording (HEVC, .mov) stays black on many Androids and computers, so it is refused here with
// a clear reason instead of being published. Reads only the file's index («moov»), never the whole video.

export interface VideoLook {
  ok: boolean;
  error?: string;
  sound: boolean;
}

const NOT_MP4 = "الملف ده مش فيديو MP4 سليم. احفظه MP4 وجرّب تاني.";
const MAX_INDEX = 12 * 1024 * 1024;

export async function lookInside(file: Blob): Promise<VideoLook> {
  const bad = (error: string): VideoLook => ({ ok: false, error, sound: false });
  const bytes = async (from: number, to: number) => new Uint8Array(await file.slice(from, to).arrayBuffer());
  const name = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  let at = 0;
  let brand = "";
  for (let i = 0; i < 64 && at + 8 <= file.size; i++) {
    const head = await bytes(at, at + 16);
    const view = new DataView(head.buffer);
    let size = view.getUint32(0);
    const type = name(head, 4);
    if (size === 1 && head.length >= 16) size = Number(view.getBigUint64(8));
    else if (size === 0) size = file.size - at;
    if (size < 8) break;
    if (i === 0) {
      if (type !== "ftyp") return bad(NOT_MP4);
      brand = name(head, 8);
    }
    if (type === "moov") {
      if (size > MAX_INDEX || at + size > file.size) return bad(NOT_MP4);
      const index = new TextDecoder("latin1").decode(await bytes(at, at + size));
      if (/hvc1|hev1|dvh1|dvhe/.test(index)) return bad("الفيديو ده متسجّل بصيغة الآيفون (HEVC)، ومش هيشتغل على موبايلات وأجهزة كتير. احفظه H.264 من برنامج المونتاج وارفعه تاني.");
      if (!/avc1|avc3/.test(index)) return bad("صيغة الفيديو ده مش هتشتغل على كل الأجهزة. احفظه MP4 بصيغة H.264.");
      if (brand === "qt  ") return bad("ده فيديو MOV. احفظه MP4 وارفعه تاني.");
      return { ok: true, sound: /mp4a/.test(index) };
    }
    at += size;
  }
  return bad(NOT_MP4);
}
