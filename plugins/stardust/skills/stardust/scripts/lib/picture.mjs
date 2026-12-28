/**
 * skills/stardust/scripts/lib/picture.mjs — owns when bytes are a picture. Pure, no I/O.
 *
 * A live server under load answers an image address with an error page, sometimes with status 200 and an image's
 * content type; saved as x.webp it was uploaded and became the social picture of a whole site. Neither the name nor the
 * status nor the type says what a file holds: its first bytes do.
 * Consumers: deploy's da-media-upload.mjs (before a file is kept or uploaded), rollout's record-delivery.mjs (the
 * pictures named in a page's head, the picture files in the repository) and media-reconcile.mjs.
 */
const starts = (b, ...codes) => codes.every((c, i) => b[i] === c);
const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

/** What picture these bytes are: jpeg, png, gif, webp, avif, heic, bmp, ico, svg; or null. */
export function pictureKind(bytes) {
  const b = bytes || new Uint8Array();
  if (starts(b, 0xff, 0xd8, 0xff)) return 'jpeg'; if (starts(b, 0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (ascii(b, 0, 4) === 'GIF8') return 'gif'; if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  if (ascii(b, 4, 8) === 'ftyp') { const brands = ascii(b, 8, 40); return /avi[fs]/.test(brands) ? 'avif' : /hei[cfsx]|mif1|msf1/.test(brands) ? 'heic' : null; }
  if (ascii(b, 0, 2) === 'BM') return 'bmp'; if (starts(b, 0, 0, 1, 0) || starts(b, 0, 0, 2, 0)) return 'ico';
  const text = new TextDecoder().decode(b.subarray(0, 65536)).replace(/^\uFEFF/, '').trimStart();
  return text.startsWith('<') && !/^<(!doctype\s+html|html)\b/i.test(text) && /<(\w+:)?svg[\s>]/i.test(text) ? 'svg' : null;
}

/** null for a picture, else what the bytes are, in words, with the start of a text ("a text: <!DOCTYPE HTML …"). */
export function pictureFault(bytes) {
  if (!bytes || !bytes.length) return 'empty'; if (pictureKind(bytes)) return null;
  const start = new TextDecoder().decode(bytes.subarray(0, 400));
  if (/[\u0000-\u0008\u000e-\u001f\uFFFD]/.test(start)) return `${bytes.length} bytes of no known picture format`; // eslint-disable-line no-control-regex
  const title = /<title[^>]*>([^<]{1,80})/i.exec(start); return `a text, not a picture: ${(title ? title[1] : start).replace(/\s+/g, ' ').trim().slice(0, 80)}`;
}
