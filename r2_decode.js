// mg2 is a gzip member with a JSON directory line and byte-shuffled atom rows.
// Inputs have already passed the SHA-256 check in remoteParts.
function unpackMGBenchPart(bytes) {
  const raw = fflate.gunzipSync(bytes);
  const nl = raw.indexOf(10);
  if (nl < 1) throw new Error('Missing structure directory');
  const entries = JSON.parse(fflate.strFromU8(raw.subarray(0, nl)));
  const files = Object.create(null);
  let offset = nl + 1;
  for (const [name, size, start, rows, width] of entries) {
    const end = start + rows * width;
    if (![size, start, rows, width].every(x => Number.isSafeInteger(x) && x >= 0) ||
        end > size || offset + size > raw.length || !size || !name || name.includes('/') ||
        name.includes('\\') || name === '__proto__' || Object.hasOwn(files, name))
      throw new Error('Invalid structure directory');
    const data = raw.subarray(offset, offset + size);
    offset += size;
    if (!rows) {
      files[name] = data;
      continue;
    }
    const out = new Uint8Array(size);
    out.set(data.subarray(0, start));
    let n = start;
    for (let i = 0; i < rows; i++) {
      for (let j = start + i; j < end; j += rows) {
        // NUL padding is reserved for variable-width columns.
        if (data[j]) out[n++] = data[j];
      }
    }
    out.set(data.subarray(end), n);
    files[name] = out.subarray(0, n + size - end);
  }
  if (offset !== raw.length) throw new Error('Unexpected structure data');
  return files;
}
